// @effect-diagnostics nodeBuiltinImport:off - resolve only explicitly referenced local text files.
import * as fs from "node:fs";
import * as path from "node:path";
import * as Schema from "effect/Schema";
import { OrgArticleBrief, type OrchestrationV2ThreadProjection } from "@t3tools/contracts";
import { resolveAttachmentPath } from "../attachmentStore.ts";
import { digest, directory, invalid, reader } from "./ArticleFiles.ts";

export const ArticleLocator = Schema.Struct({
  kind: Schema.Literals(["message", "file", "attachment", "title"]),
  messageId: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(200)),
  location: Schema.optionalKey(
    Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(2048)),
  ),
});
export type ArticleLocator = typeof ArticleLocator.Type;
export const ArticleSource = Schema.Struct({
  kind: ArticleLocator.fields.kind,
  messageId: Schema.String,
  sha256: Schema.String,
  file: Schema.optionalKey(
    Schema.Struct({
      root: Schema.String,
      rootId: Schema.String,
      relative: Schema.String,
      revision: Schema.String,
    }),
  ),
});
export type ArticleSource = typeof ArticleSource.Type;
type Message = OrchestrationV2ThreadProjection["messages"][number];
export const unreadable = () =>
  invalid("没读到原稿，请在当前项目中指定可读的 .md、.txt 文件，或提供含标题和正文的用户消息。");

function readFile(root: string, relative: string) {
  if (process.platform === "win32") relative = relative.replaceAll("\\", "/");
  if (
    relative.includes(":") ||
    path.isAbsolute(relative) ||
    relative.includes("\\") ||
    !/[.](md|txt)$/iu.test(relative) ||
    relative.split("/").some((s) => !s || s === "." || s === ".." || s.startsWith("."))
  )
    throw unreadable();
  const rootId = directory(root);
  const target = path.join(root, relative);
  const name = path.basename(target);
  const handle = reader(path.dirname(target), name);
  const bytes = handle.read(name);
  handle.verify();
  if (directory(root) !== rootId) throw unreadable();
  return { bytes, file: { root, rootId, relative, revision: handle.files.get(name)!.revision } };
}

// Identity checks belong to a single read. Editors commonly replace the file on save.
export function currentOriginal(
  source: ArticleSource,
  workspaceRoot: string,
  brief: OrgArticleBrief,
) {
  if (source.kind === "message") return { source, brief, changed: false };
  try {
    if (!source.file || (source.kind !== "attachment" && source.file.root !== workspaceRoot))
      throw unreadable();
    const { bytes, file } = readFile(source.file.root, source.file.relative);
    const sha256 = digest(bytes);
    if (sha256 === source.sha256) return { source, brief, changed: false };
    const next = parseOriginal(bytes);
    return {
      source: { ...source, file, sha256 },
      brief: next,
      changed: next.title !== brief.title || next.body !== brief.body,
    };
  } catch {
    throw unreadable();
  }
}

export function parseOriginal(bytes: Buffer) {
  if (bytes.length === 0 || bytes.length > 128 * 1024) throw unreadable();
  const raw = new TextDecoder("utf-8", { fatal: true }).decode(bytes).replace(/\r\n?/gu, "\n");
  if (raw.includes("\0")) throw unreadable();
  const lines = raw.split("\n");
  const heading = lines.findIndex((l) => /^#\s+\S/u.test(l));
  const start = heading < 0 ? lines.findIndex((l) => l.trim().length > 0) : heading;
  const title = lines[start]?.replace(/^#\s+/u, "").trim();
  const body = lines.slice(start + 1).join("\n");
  if (!title || !body.trim()) throw unreadable();
  return Schema.decodeSync(OrgArticleBrief)({ title, body });
}

// No path supplied by the model is authorization. Match the complete path, not
// a suffix of a different file the user mentioned. A quoted path may contain spaces.
function mentioned(text: string, location: string) {
  if (!location.trim() || location !== location.trim() || /[\n\r\0]/u.test(location)) return false;
  if (/\s/u.test(location))
    return ['"', "'", "“", "「", "`"].some((q, i) =>
      text.includes(q + location + ['"', "'", "”", "」", "`"][i]),
    );
  return text.split(/[\s"'“”‘’「」【】《》。，、；：？！,;:!?`()[\]<>]+/u).includes(location);
}

export function resolveOriginal(
  locator: ArticleLocator,
  message: Message,
  workspaceRoot: string,
  attachmentsDir?: string,
) {
  try {
    let data: { bytes: Buffer; file?: NonNullable<ArticleSource["file"]> };
    if (locator.kind === "message") {
      if (locator.location !== undefined) throw unreadable();
      data = { bytes: Buffer.from(message.text) };
    } else if (locator.kind === "file") {
      const name = locator.location;
      if (!name || !mentioned(message.text, name)) throw unreadable();
      const relative = path.isAbsolute(name)
        ? name.startsWith(workspaceRoot + path.sep)
          ? name.slice(workspaceRoot.length + 1)
          : ""
        : name;
      data = readFile(workspaceRoot, relative);
    } else if (locator.kind === "attachment") {
      const matches = message.attachments.filter(
        (a) =>
          a.type === "file" &&
          /[.](md|txt)$/iu.test(a.name) &&
          (!locator.location || locator.location === a.name || locator.location === a.id),
      );
      const attachment = matches[0];
      if (!attachmentsDir || matches.length !== 1 || !attachment) throw unreadable();
      const target = resolveAttachmentPath({ attachmentsDir, attachment });
      if (!target || path.dirname(target) !== attachmentsDir) throw unreadable();
      data = readFile(attachmentsDir, path.basename(target));
      if (attachment.sizeBytes !== data.bytes.length) throw unreadable();
    } else throw unreadable();
    const source: ArticleSource = {
      kind: locator.kind,
      messageId: message.id,
      sha256: digest(data.bytes),
      ...(data.file ? { file: data.file } : {}),
    };
    return { source, brief: parseOriginal(data.bytes) };
  } catch {
    throw unreadable();
  }
}

// Only search for an article name the user actually supplied. A partial scan
// cannot establish uniqueness. File contents never appear in the choices.
export const ArticleChoice = Schema.Struct({
  status: Schema.Literal("choose"),
  message: Schema.String,
  candidates: Schema.Array(Schema.String),
});
export function findArticle(locator: ArticleLocator, message: Message, root: string) {
  const name = locator.location;
  if (
    !name?.trim() ||
    name.length > 204 ||
    /[\r\n\0/\\]/u.test(name) ||
    !(
      mentioned(message.text, name) ||
      message.text.includes("《" + name + "》") ||
      message.text.trim() === name ||
      message.text.includes("「" + name + "」") ||
      message.text.includes("“" + name + "”")
    )
  )
    throw unreadable();
  const matches: string[] = [];
  const choices: string[] = [];
  let entries = 0,
    files = 0,
    incomplete = false;
  // Keep a single validated snapshot, never re-open a candidate by name
  // and silently dispatch different bytes after the scan.
  let match: ReturnType<typeof resolveOriginal> | undefined;
  const visit = (folder: string, depth: number) => {
    const id = directory(folder);
    const dir = fs.opendirSync(folder);
    try {
      if (directory(folder) !== id) throw unreadable();
      for (let e; (e = dir.readSync());) {
        if (++entries > 512 || files > 64) {
          incomplete = true;
          break;
        }
        if (
          e.name.startsWith(".") ||
          e.name === "node_modules" ||
          /^result-[a-f0-9-]{36}$/u.test(e.name) ||
          /[\r\n\0\\]/u.test(e.name)
        )
          continue;
        const target = path.join(folder, e.name);
        if (e.isDirectory()) {
          if (depth < 4) visit(target, depth + 1);
          else incomplete = true;
          continue;
        }
        if (!e.isFile() || !/[.](md|txt)$/iu.test(e.name)) continue;
        if (++files > 64) {
          incomplete = true;
          break;
        }
        const relative = path.relative(root, target);
        const byName = e.name === name || path.parse(e.name).name === name;
        try {
          const { bytes, file } = readFile(root, relative);
          const brief = parseOriginal(bytes);
          const heading = /^#[^\S\r\n]+\S/mu.test(bytes.toString("utf8").replace(/^\uFEFF/u, ""));
          if (choices.length < 8) choices.push(relative);
          if (byName || (heading && brief.title === name)) {
            matches.push(relative);
            match = {
              brief,
              source: { kind: "file", messageId: message.id, sha256: digest(bytes), file },
            };
          }
        } catch {
          incomplete = true;
        }
      }
      if (directory(folder) !== id) throw unreadable();
    } finally {
      dir.closeSync();
    }
  };
  try {
    visit(root, 0);
  } catch {
    throw unreadable();
  }
  if (!incomplete && matches.length === 1 && match) return match;
  return {
    status: "choose" as const,
    message:
      (incomplete ? "项目未查全" : matches.length ? "有多篇同名文章" : "没有找到同名文章") +
      "，请让用户指定原稿的项目相对路径或发来附件。",
    candidates: (matches.length ? matches : choices).sort().slice(0, 8),
  };
}
