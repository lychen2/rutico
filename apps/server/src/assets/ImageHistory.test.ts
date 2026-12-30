// oxlint-disable effecttsgo/node-builtin-import -- Exercise native inode sharing and the real temporary filesystem.
import { expect, it } from "vite-plus/test";
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { ImageHistory, imageMime, markdownImages, toolBytes } from "./ImageHistory.ts";

const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
  "base64",
);
const gif = Buffer.from("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7", "base64");
it("keeps the first bytes across overwrite, deletion and restart, then releases references", async () => {
  const root = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "history-"));
  try {
    const file = NodePath.join(root, "中文 截图.png");
    const history = new ImageHistory(root);
    await NodeFSP.writeFile(file, png);
    await history.save("a", "1", file, png);
    await history.save("b", "2", file, png);
    await NodeFSP.writeFile(file, gif);
    await history.save("a", "1", file, gif);
    await NodeFSP.unlink(file);
    const restart = new ImageHistory(root);
    expect(await restart.read("a", "1", file)).toEqual(png);
    await restart.remove("a");
    expect(await restart.read("a", "1", file)).toBeNull();
    expect(await restart.read("b", "2", file)).toEqual(png);
    await restart.remove("b");
    expect(await restart.read("b", "2", file)).toBeNull();
  } finally {
    await NodeFSP.rm(root, { recursive: true, force: true });
  }
});
it("evicts oldest and rejects partial, corrupt and oversized data", async () => {
  const root = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "quota-"));
  try {
    const cache = new ImageHistory(root, png.length + 1);
    await cache.save("a", "1", "a.png", png);
    await cache.save("a", "2", "b.gif", gif);
    expect(await cache.read("a", "1", "a.png")).toBeNull();
    expect(await cache.read("a", "2", "b.gif")).toEqual(gif);
    expect(imageMime(png.subarray(0, 40))).toBeNull();
    expect(imageMime(Buffer.alloc(100))).toBeNull();
    expect(imageMime(Buffer.alloc(17 * 1024 * 1024))).toBeNull();
  } finally {
    await NodeFSP.rm(root, { recursive: true, force: true });
  }
});
it("recovers both tool encodings and parses only local markdown images", () => {
  const data = png.toString("base64");
  expect(toolBytes({ file: { base64: data } })).toEqual(png);
  expect(toolBytes({ content: [{ source: { data } }] })).toEqual(png);
  expect(
    markdownImages(
      "![a](</tmp/中文 一.png>) ![b](./my%20file.png) ![](https://example.org/a.png) `![](/skip.png)`",
    ),
  ).toEqual(["/tmp/中文 一.png", "./my file.png"]);
});

it("honors Markdown references, escaping and code fences", () => {
  expect(
    markdownImages(
      "![图][ref]\n\n[ref]: /tmp/kept.png\n\n\\![](/ignored.png)\n\n~~~\n![](/code.png)\n~~~",
    ),
  ).toEqual(["/tmp/kept.png"]);
  const corrupt = Buffer.from(png);
  corrupt[42] = corrupt[42]! ^ 1;
  expect(imageMime(corrupt)).toBeNull();
});

it("reading a copy protects it from eviction before an untouched newer copy", async () => {
  const root = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "recent-"));
  try {
    const cache = new ImageHistory(root, png.length + gif.length);
    const secondGif = Buffer.from(gif);
    secondGif[13] = 120;
    await cache.save("t", "1", "a.png", png);
    await cache.save("t", "2", "b.gif", gif);
    expect(await cache.read("t", "1", "a.png")).toEqual(png);
    await cache.save("t", "3", "c.gif", secondGif);
    expect(await cache.read("t", "2", "b.gif")).toBeNull();
    expect(await cache.read("t", "1", "a.png")).toEqual(png);
    expect(await cache.read("t", "3", "c.gif")).toEqual(secondGif);
  } finally {
    await NodeFSP.rm(root, { recursive: true, force: true });
  }
});

it.each(["EPERM", "EXDEV", "ENOTSUP"])(
  "retains independent copies without links (%s)",
  async (code) => {
    const root = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "图片 缓存-"));
    try {
      const store = new ImageHistory(root, 4096, async () => {
        throw Object.assign(new Error(), { code });
      });
      const name = "D:\\示例 用户\\图.PNG";
      await store.save("a", "1", name, png);
      await store.save("a", "1", name, gif);
      await store.save("b", "1", name, gif);
      await store.remove("b");
      expect(await new ImageHistory(root).read("a", "1", name)).toEqual(png);
      await store.remove("a");
      expect(await store.read("a", "1", name)).toBeNull();
    } finally {
      await NodeFSP.rm(root, { recursive: true, force: true });
    }
  },
);
