import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { withChiefSoul } from "./chiefRouting.ts";
import { withInlineContext } from "./ContextHandoffDelivery.ts";

it.effect("refreshes the chief persona without changing ordinary turns or losing the request", () =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const file = `${yield* fs.makeTempDirectoryScoped()}/SOUL.md`;
    const brief = "Chief instructions";
    expect(yield* withChiefSoul(brief, file)).toBe(brief);
    yield* fs.writeFileString(file, "用中文回答");
    expect(withInlineContext(yield* withChiefSoul("", file), "question")).toBe("question");
    const text = withInlineContext(yield* withChiefSoul(brief, file), "question");
    expect(text).toMatch(/^Chief instructions[\s\S]*用中文回答\n\nUser message:\nquestion$/);
    yield* fs.writeFileString(file, "新风格");
    const updated = yield* withChiefSoul(brief, file);
    expect(updated).toContain("新风格");
    expect(updated).not.toContain("用中文回答");
    yield* fs.writeFileString(file, " ");
    expect(yield* withChiefSoul(brief, file)).toBe(brief);
    yield* fs.writeFileString(file, "x".repeat(16385));
    expect(yield* withChiefSoul(brief, file)).toBe(brief);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);
