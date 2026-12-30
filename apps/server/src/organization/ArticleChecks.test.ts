// @effect-diagnostics nodeBuiltinImport:off - scoped fixture files.
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { expect, it } from "@effect/vitest";
import { inspect, allPassed, differences, parseArticle } from "./ArticleChecks.ts";
import { findArticle, parseOriginal, resolveOriginal } from "./ArticleSource.ts";
import { renderArticle } from "./ArticleLayout.ts";
import { reader } from "./ArticleFiles.ts";
import { articleTitle, beginArticle, resolveArticle } from "./ArticleRecord.ts";
import { artwork, html } from "./ArticleFixture.ts";

const id = "00000000-0000-0000-0000-000000000001";
function fixture(fn: (dir: string, art: ReturnType<typeof artwork>, root: string) => void) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "card-")));
  try {
    const art = artwork();
    const record = beginArticle(root, id, art.brief);
    const dir = path.join(resolveArticle(root, record), "v1");
    art.write(dir);
    fn(dir, art, root);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}
it("uses a fixed five-item list, exact heading, local origins and a bound crop", () =>
  fixture((dir, { brief, write }) => {
    const check = () => inspect(dir, brief).receipt;
    const r = check();
    expect(allPassed(r)).toBe(true);
    expect(r.checks.map((c) => c.name)).toEqual([
      "文件都在",
      "标题在",
      "图和来源在",
      "正文没改",
      "小图不缺字",
    ]);
    expect(r.checks.every((c) => c.hash === r.hash)).toBe(true);
    expect(r.unchecked).toEqual(
      expect.arrayContaining([
        "好不好看，要你来定",
        "公众号后台里的样子",
        "错别字、封面上的字、图片来源真假",
      ]),
    );
    expect(
      inspect(dir, { ...brief, titleBox: { ...brief.titleBox!, x: 0 } }).receipt.checks[4]?.status,
    ).toBe("fail");
    expect(
      inspect(dir, { ...brief, titleBox: { ...brief.titleBox!, coverSha256: "fake" } }).receipt
        .checks[4]?.status,
    ).toBeUndefined();
    write(dir, html.replace("下雨天", "下雨天 "));
    expect(check().checks[1]?.status).toBe("fail");
    write(dir, html.replace("cover.png", "missing.png"));
    expect(check().checks[2]?.status).toBe("fail");
    write(dir);
    fs.writeFileSync(
      dir + "/sources.json",
      '{"cover.png":{"file":"../x.png"},"square.png":{"file":"cover.png"}}',
    );
    expect(check().checks[2]?.status).toBe("fail");
    fs.writeFileSync(dir + "/original.txt", "换了原稿");
    expect(check().checks[3]?.status).toBe("fail");
  }));
it("normalizes layout whitespace and tags only, counts punctuation and Unicode edit spans", () => {
  expect(differences("雨 停\n了，去散步。", parseArticle(html).body)).toEqual([]);
  expect(differences("🌧停了，去散步。", "🌧停了。去散步！")).toEqual([
    { at: 4, removed: 1, added: 1 },
    { at: 8, removed: 1, added: 1 },
  ]);
  expect(differences("甲乙丙", "甲新乙丙")).toEqual([{ at: 2, removed: 0, added: 1 }]);
  expect(differences("甲".repeat(500), "乙".repeat(500))).toEqual([
    { at: 1, removed: 500, added: 500 },
  ]);
});
it("rejects script, active attributes, external references, traversal, entities and duplicate headings", () => {
  for (const src of [
    "../cover.png",
    "/tmp/a.png",
    "%2e%2e/a.png",
    "https://example.invalid/a.png",
    "file:///tmp/a.png",
    "a\\b.png",
    "data:image/png,x",
  ])
    expect(() => parseArticle(html.replace("cover.png", src))).toThrow();
  for (const injection of [
    "<script/>",
    "<svg/>",
    "<p style='display:none'/>",
    "<img src='a.png' onerror='x'/>",
    "<h1>假</h1>",
    "<iframe/>",
  ])
    expect(() => parseArticle(html.replace("<p>", injection + "<p>"))).toThrow();
  expect(() => parseArticle("<!DOCTYPE article>" + html)).toThrow();
});
it("rejects symlinks, hard links, swapped directories, oversize, corrupt and wrong dimensions", () =>
  fixture((dir, { brief, write }, root) => {
    const fail = () => expect(inspect(dir, brief).receipt.checks[0]?.status).toBe("fail");
    const file = dir + "/cover.png";
    expect(() => reader(dir).read("../cover.png")).toThrow();
    fs.copyFileSync(dir + "/square.png", file);
    fail();
    write(dir);
    fs.truncateSync(file, 60);
    fail();
    fs.truncateSync(file, 0);
    fail();
    fs.truncateSync(file, 4194305);
    fail();
    fs.unlinkSync(file);
    fs.symlinkSync(dir + "/square.png", file);
    fail();
    fs.unlinkSync(file);
    write(dir);
    fs.linkSync(file, root + "/linked.png");
    fail();
    fs.renameSync(dir, root + "/other");
    fs.symlinkSync(root + "/other", dir);
    fail();
  }));

it("detects altered PNG payloads, invalid dimensions and a forged title area in worker sources", () =>
  fixture((dir, { brief, write }) => {
    const square = fs.readFileSync(dir + "/square.png");
    square[48] = square[48]! ^ 1;
    fs.writeFileSync(dir + "/square.png", square);
    expect(inspect(dir, brief).receipt.checks[0]?.status).toBe("fail");
    write(dir);
    const sources = JSON.parse(fs.readFileSync(dir + "/sources.json", "utf8"));
    fs.writeFileSync(
      dir + "/sources.json",
      JSON.stringify({ ...sources, titleBox: brief.titleBox, checks: ["全过"], status: "ready" }),
    );
    const receipt = inspect(dir, { title: brief.title, body: brief.body }).receipt;
    expect(receipt.checks).toHaveLength(4);
    expect(receipt.unchecked).toContain("小图里的标题全不全，要你看一眼");
    expect(allPassed(receipt)).toBe(true);
    const cover = fs.readFileSync(dir + "/cover.png");
    cover.writeUInt32BE(0xffffffff, 16);
    fs.writeFileSync(dir + "/cover.png", cover);
    expect(inspect(dir, brief).receipt.checks[0]?.status).toBe("fail");
  }));

it("reads only named project text with a fixed H1 or first line and enforces byte and identity limits", () =>
  fixture((_dir, _art, root) => {
    expect(parseOriginal(Buffer.from("前言\r\n# 标题\r\n原文，\r\n第二行"))).toEqual({
      title: "标题",
      body: "原文，\n第二行",
    });
    expect(parseOriginal(Buffer.from("\n原题\n正文。"))).toEqual({ title: "原题", body: "正文。" });
    const read = (location: string, text = location) =>
      resolveOriginal({ kind: "file", messageId: "m", location }, { id: "m", text } as never, root);
    fs.writeFileSync(root + "/文稿.txt", "原题\n正文。");
    expect(read(root + "/文稿.txt").brief.body).toBe("正文。");
    expect(() => read("文稿.txt", "别的文稿.txt")).toThrow();
    expect(() => read("文稿.txt", root + "/文稿.txt")).toThrow();
    fs.symlinkSync(root + "/文稿.txt", root + "/shortcut.md");
    fs.mkdirSync(root + "/folder");
    fs.symlinkSync(root, root + "/link");
    for (const item of [
      "../文稿.txt",
      "folder/../文稿.txt",
      "link/文稿.txt",
      "shortcut.md",
      "/tmp/文稿.txt",
      "文稿.html",
    ])
      expect(() => read(item)).toThrow();
    fs.truncateSync(root + "/文稿.txt", 128 * 1024 + 1);
    expect(() => read("文稿.txt")).toThrow();
    expect(() => parseOriginal(Buffer.from("只有标题"))).toThrow();
  }));

it("generates deterministic inert inline styles, keeps literal escaped text, and labels provenance", () =>
  fixture((dir, { brief }) => {
    const layout = parseArticle(
      '<article><h1>书</h1><h2>章</h2><p>甲 &amp; &lt;script&gt;<br/>乙</p><img src="cover.png"/></article>',
    ).layout;
    const first = renderArticle(layout);
    expect(first).toEqual(renderArticle(layout));
    expect(first.html).toContain("font-size:16px;line-height:1.75");
    expect(first.html).toContain("font-size:19px");
    expect(first.html).toContain("width:100%");
    expect(first.html).toContain("border-radius:10px");
    expect(first.html).toContain("&lt;script&gt;");
    expect(first.html).not.toMatch(/<script|class=|https?:|javascript:/iu);
    expect(first.plainText).toContain("甲 & <script>\n乙");
    const result = inspect(dir, brief);
    expect(result.receipt.checks[2]?.evidence).toContain(
      "来源由执行的助手填写，Muteki 只核对记录是否齐全",
    );
    fs.writeFileSync(dir + "/wechat.html", "<script>fake</script>");
    expect(inspect(dir, brief).copy).toEqual(result.copy);
    expect(inspect(dir, brief).receipt.hash).toBe(result.receipt.hash);
  }));

it("bounds title discovery, never follows links, and truncates only the title", () =>
  fixture((_dir, _art, root) => {
    expect(articleTitle("长".repeat(150))).toHaveLength(100);
    const find = () =>
      findArticle(
        { kind: "title", messageId: "current", location: "书桌" },
        { text: "排版《书桌》", id: "m" } as never,
        root,
      );
    fs.mkdirSync(root + "/子目录");
    fs.writeFileSync(root + "/子目录/书桌.txt", "标题\n正文");
    fs.symlinkSync(root + "/子目录/书桌.txt", root + "/书桌.md");
    expect(find()).toMatchObject({ brief: { title: "标题" } });
    fs.mkdirSync(root + "/1/2/3/4/5", { recursive: true });
    expect(find()).toMatchObject({ status: "choose" });
    fs.rmdirSync(root + "/1/2/3/4/5");
    for (let i = 0; i < 65; i++) fs.writeFileSync(root + "/" + i + ".md", "文\n字");
    expect(find()).toMatchObject({ status: "choose" });
  }));
