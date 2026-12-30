import { expect, it } from "vite-plus/test";
import { matchDraftPair } from "./matchDraftPair";
const options = [
  { id: "A", previewPath: "/one/version.png" },
  { id: "B", previewPath: "/two/version.png" },
];
const a = { id: "art1", kind: "image", threadId: "t", path: "/one/version.png" } as const;
const b = { ...a, id: "art2", path: "/two/version.png" };
it("keeps explicit option order with identical filenames", () => {
  expect(matchDraftPair("t", options, [b, a])).toEqual(["art1", "art2"]);
});
it("falls back on missing, ambiguous, non-image, duplicated or unrelated files", () => {
  for (const rows of [
    [a],
    [a, b, a],
    [a, { ...b, kind: "page" } as const],
    [a, { ...b, threadId: "other" }],
    [a, { ...b, id: a.id }],
  ]) {
    expect(matchDraftPair("t", options, rows)).toBeNull();
  }
  expect(matchDraftPair("t", [...options, { id: "C" }], [a, b])).toBeNull();
  expect(matchDraftPair("t", [{ id: "A" }, options[1]!], [a, b])).toBeNull();
});
