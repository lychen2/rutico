import type { OrchestrationV2TurnItem, ThreadId } from "@t3tools/contracts";
import { hostPreviewMimeTypeFromExtension } from "@t3tools/shared/filePreview";
import { isNetworkPath } from "@t3tools/shared/path";
import { classifyMarkdownImageSource } from "@t3tools/shared/markdownLinks";
import * as Effect from "effect/Effect";
import * as Semaphore from "effect/Semaphore";
import * as Schedule from "effect/Schedule";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import { makeIsServerInternalPath } from "../auth/serverInternalPaths.ts";
import { ServerConfig } from "../config.ts";
import { ProjectStoreV2 } from "../orchestration-v2/ProjectStore.ts";
import type { ProjectionStoreV2 } from "../orchestration-v2/ProjectionStore.ts";
import { openMediaFile, realPathWithoutNativeResolver } from "./MediaFile.ts";
import {
  imageHistory,
  imageMime,
  markdownImages,
  maxImageBytes,
  toolBytes,
} from "./ImageHistory.ts";

export function viewedPath(value: string, root: string) {
  const source = classifyMarkdownImageSource(
    /^file:/i.test(value) ? value : value.replace(/[%#?]/g, encodeURIComponent),
    root,
  );
  return source._tag === "WorkspaceFile" ? source.path : null;
}

export const captureFile = Effect.fn("captureFile")(function* (file: string, output?: unknown) {
  const path = yield* Path.Path;
  if (
    !path.isAbsolute(file) ||
    isNetworkPath(file) ||
    file.length > 1024 ||
    !hostPreviewMimeTypeFromExtension(path.extname(file))?.startsWith("image/")
  )
    return null;
  const canonical = yield* realPathWithoutNativeResolver(file);
  const internal = yield* makeIsServerInternalPath;
  if (yield* internal(file)) return null;
  if (
    canonical !== null &&
    (isNetworkPath(canonical) ||
      !hostPreviewMimeTypeFromExtension(path.extname(canonical))?.startsWith("image/") ||
      (yield* internal(canonical)))
  )
    return null;
  const embedded = output === undefined ? null : toolBytes(output);
  if (embedded) return embedded;
  if (!canonical) return null;
  const opened = yield* openMediaFile(canonical);
  if (!opened || opened.info.size > BigInt(maxImageBytes) || !opened.info.size) return null;
  return yield* Effect.promise(async () => {
    const bytes = Buffer.alloc(Number(opened.info.size));
    const { bytesRead } = await opened.handle.read(bytes, 0, bytes.length, 0);
    const after = await opened.handle.stat({ bigint: true });
    return bytesRead === bytes.length &&
      after.size === opened.info.size &&
      after.mtimeNs === opened.info.mtimeNs &&
      imageMime(bytes)
      ? bytes
      : null;
  });
}, Effect.scoped);

type ImageEvent =
  | OrchestrationV2TurnItem
  | {
      type: "assistant_message";
      threadId: ThreadId;
      messageId: string;
      text: string;
    };
export function hasImageMarkup(text: string, streaming: boolean) {
  if (streaming && !/[)>]\s*$/.test(text)) return false;
  return text.includes("![") || /<img\b/i.test(text);
}

export const makeCapture = Effect.gen(function* () {
  const config = yield* Effect.serviceOption(ServerConfig);
  const projects = yield* Effect.serviceOption(ProjectStoreV2);
  const path = yield* Effect.serviceOption(Path.Path);
  if (Option.isNone(config) || Option.isNone(path)) return null;
  const store = imageHistory(config.value.stateDir);
  const platform = path.value;
  const recent = new Set<string>();
  const io = Semaphore.makeUnsafe(3);
  const parsed = new Map<string, string>();
  return (item: ImageEvent, projections: ProjectionStoreV2["Service"]) =>
    Effect.gen(function* () {
      if (item.type === "assistant_message") {
        const key = item.threadId.length + "|" + item.threadId + item.messageId;
        if (parsed.get(key) === item.text) return;
        if (item.text.length < 32768) parsed.set(key, item.text);
        if (parsed.size > 16) parsed.delete(parsed.keys().next().value!);
      }
      const tool = item.type === "dynamic_tool" ? item : undefined;
      // Absolute tool paths do not need a project lookup before opening the file.
      let root: string | undefined;
      if (!tool?.viewedImagePath || !platform.isAbsolute(tool.viewedImagePath)) {
        const thread = yield* projections.getThread(item.threadId);
        if (thread.deletedAt !== null) return;
        root =
          thread.worktreePath ??
          (Option.isSome(projects)
            ? Option.getOrNull(yield* projects.value.get(thread.projectId))?.workspaceRoot
            : undefined);
      }
      const id = tool
        ? "tool:" + tool.id
        : item.type === "assistant_message"
          ? "message:" + item.messageId
          : null;
      if (!id) return;
      const files = tool?.viewedImagePath
        ? [viewedPath(tool.viewedImagePath, root ?? ".")]
        : item.type === "assistant_message"
          ? markdownImages(item.text, root)
          : [];
      yield* Effect.forEach(
        files,
        (file) =>
          Effect.gen(function* () {
            if (!file || !platform.isAbsolute(file)) return;
            const key =
              item.threadId.length +
              "|" +
              item.threadId +
              id.length +
              "|" +
              id +
              platform.normalize(file);
            if (recent.has(key)) return;
            recent.add(key);
            if (recent.size > 2048) recent.delete(recent.values().next().value!);
            const bytes = yield* captureFile(file, tool?.output).pipe(
              Effect.provideService(ServerConfig, config.value),
              Effect.provideService(Path.Path, platform),
              Effect.catchCause(() => Effect.succeed(null)),
              Effect.repeat({
                while: (value) => value === null,
                times: 2,
                schedule: Schedule.spaced("150 millis"),
              }),
            );
            if (!bytes) {
              recent.delete(key);
              return;
            }
            yield* Effect.promise(() =>
              store.save(item.threadId, id, platform.normalize(file), bytes),
            );
          }).pipe(io.withPermits(1)),
        { concurrency: 3 },
      );
    }).pipe(Effect.ignoreCause({ log: false }));
});
