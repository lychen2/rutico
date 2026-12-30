import { renderArticle, layoutVersion } from "./ArticleLayout.ts";
import { png } from "./ArticlePng.ts";
import { SaxesParser } from "saxes";
import { diffChars } from "diff";
import type { OrgArticleBrief, OrgCardCheck, OrgCardReceipt } from "@t3tools/contracts";
import { digest, imageName, reader, type Snapshot } from "./ArticleFiles.ts";

const text = (data: Buffer) => new TextDecoder("utf-8", { fatal: true }).decode(data);
function assertValid(value: unknown): asserts value {
  if (!value) throw new Error("invalid article");
}
const normalize = (s: string) => s.replace(/\p{White_Space}/gu, "");

// Static XHTML subset. No DOM, stylesheet, URL resolution, entity loader or script engine.
export function parseArticle(html: string) {
  const parser = new SaxesParser();
  const stack: string[] = [];
  const layout: { kind: "open" | "close" | "text" | "image" | "break"; value: string }[] = [];
  let title = "",
    body = "",
    heading = false,
    nodes = 0;
  const images = new Set<string>();
  const reject = () => {
    throw new Error("unsafe markup");
  };
  parser.on("comment", reject);
  parser.on("doctype", reject);
  parser.on("processinginstruction", reject);
  parser.on("cdata", reject);
  parser.on("xmldecl", reject);
  parser.on("opentag", (tag) => {
    const name = tag.name;
    assertValid(++nodes <= 4096 && stack.length < 32);
    if (!stack.length) assertValid(name === "article");
    else if (!heading) {
      assertValid(name === "h1" && stack.length === 1);
      heading = true;
    } else
      assertValid(
        !stack.includes("h1") &&
          !["img", "br"].includes(stack.at(-1)!) &&
          [
            "p",
            "section",
            "strong",
            "em",
            "span",
            "br",
            "h2",
            "h3",
            "blockquote",
            "ol",
            "ul",
            "li",
            "img",
          ].includes(name),
      );
    if (name === "img") {
      const src = tag.attributes.src;
      assertValid(
        Object.keys(tag.attributes).length === 1 && typeof src === "string" && imageName.test(src),
      );
      layout.push({ kind: "image", value: src });
      images.add(src);
      assertValid(images.size <= 10);
    } else assertValid(Object.keys(tag.attributes).length === 0);
    if (name === "br") layout.push({ kind: "break", value: "" });
    else if (name !== "img") layout.push({ kind: "open", value: name });
    stack.push(name);
  });
  parser.on("closetag", () => {
    const tag = stack.pop()!;
    if (tag !== "img" && tag !== "br") layout.push({ kind: "close", value: tag });
  });
  parser.on("text", (s) => {
    if (!heading || stack.length === 0 || ["img", "br"].includes(stack.at(-1)!))
      assertValid(!s.trim());
    else {
      layout.push({ kind: "text", value: s });
      if (stack.at(-1) === "h1") title += s;
      else body += s;
    }
  });
  parser.write(html).close();
  assertValid(heading && !!normalize(body));
  return { title, body, layout, images: [...images] };
}

export function differences(original: string, layout: string) {
  const a = normalize(original),
    b = normalize(layout);
  const spans: { at: number; removed: number; added: number }[] = [];
  const parts = diffChars(a, b, { maxEditLength: 256 });
  let at = 1;
  if (!parts) {
    // Bounded fallback for extensive edits. Positions are Unicode code points.
    const left = [...a],
      right = [...b];
    for (let i = 0; i < Math.max(left.length, right.length); i++)
      if (left[i] !== right[i]) {
        const last = spans.at(-1);
        const span =
          last && last.at + Math.max(last.removed, last.added) === i + 1
            ? last
            : { at: i + 1, removed: 0, added: 0 };
        if (span !== last) spans.push(span);
        span.removed += Number(i < left.length);
        span.added += Number(i < right.length);
      }
  } else {
    let current: (typeof spans)[number] | undefined;
    for (const part of parts) {
      const size = [...part.value].length;
      if (!part.added && !part.removed) {
        current = undefined;
        at += size;
        continue;
      }
      if (!current) {
        current = { at, removed: 0, added: 0 };
        spans.push(current);
      }
      if (part.removed) {
        current.removed += size;
        at += size;
      } else current.added += size;
    }
  }
  return spans;
}

const uncheckedDefaults = [
  "好不好看，要你来定",
  "公众号后台里的样子",
  "错别字、封面上的字、图片来源真假",
];
function attempt<A>(fn: () => A) {
  try {
    return fn();
  } catch {
    return undefined;
  }
}
export function inspect(
  folder: string,
  brief: OrgArticleBrief,
  source?: { sha256: string; changed: boolean },
) {
  const input = attempt(() => reader(folder));
  const files: Snapshot = input?.files ?? new Map();
  const read = (name: string) => {
    assertValid(input);
    return input.read(name);
  };
  const cover = attempt(() => png(read("cover.png"), 900, 383));
  const square = attempt(() => png(read("square.png"), 383, 383));
  const article = attempt(() => parseArticle(text(read("article.html"))));
  const original = attempt(() => text(read("original.txt")) === brief.title + "\n" + brief.body);
  const checks: Omit<OrgCardCheck, "hash">[] = [];
  const check = (name: OrgCardCheck["name"], status: boolean | null, evidence: string) =>
    checks.push({
      name,
      status: status === null ? "unchecked" : status ? "pass" : "fail",
      evidence,
    });
  const missing = [
    !cover && "封面 900×383",
    !square && "小图 383×383",
    !article && "安全排版稿",
  ].filter(Boolean);
  check(
    "文件都在",
    !missing.length,
    missing.length
      ? !cover || !square
        ? "请把封面裁成 900×383、方形小图裁成 383×383，并保存为可打开的 PNG。"
        : "请按约定标签重新交付能打开的排版稿。"
      : "封面 900×383、小图 383×383 已解码，排版稿已解析",
  );
  check(
    "标题在",
    article ? article.title === brief.title : null,
    !article
      ? "无法读取排版稿"
      : article.title === brief.title
        ? "首行标题逐字一致：" + brief.title
        : "排版稿标题与约定不一致",
  );
  const names = new Set(["cover.png", "square.png", ...(article?.images ?? [])]);
  const decoded = new Set<string>();
  if (cover) decoded.add("cover.png");
  if (square) decoded.add("square.png");
  let pixelsLeft = 8_000_000;
  function validateImage(name: string) {
    if (decoded.has(name)) return;
    const bytes = read(name);
    pixelsLeft -= bytes.readUInt32BE(16) * bytes.readUInt32BE(20);
    assertValid(pixelsLeft >= 0);
    png(bytes);
    decoded.add(name);
  }
  const sources = attempt(() => {
    const records: unknown = JSON.parse(text(read("sources.json")));
    assertValid(records && typeof records === "object" && !Array.isArray(records));
    const origins: string[] = [];
    for (const name of names) {
      validateImage(name);
      const record = (records as Record<string, { generation?: unknown; file?: unknown }>)[name];
      assertValid(record && typeof record === "object");
      if (
        typeof record.generation === "string" &&
        /^[a-zA-Z0-9_-]{1,100}$/.test(record.generation)
      ) {
        origins.push(name + " ← 生成 " + record.generation);
      } else {
        assertValid(
          typeof record.file === "string" && imageName.test(record.file) && record.file !== name,
        );
        validateImage(record.file);
        origins.push(name + " ← " + record.file);
      }
    }
    return origins.join("，");
  });
  check(
    "图和来源在",
    article ? !!(cover && square && sources) : null,
    "来源由执行的助手填写，Muteki 只核对记录是否齐全。" +
      (article && cover && square && sources ? sources : "请补齐引用图、来源记录或来源文件。"),
  );
  const spans = article && original ? differences(brief.body, article.body) : [];
  check(
    "正文没改",
    !original ? false : article ? !spans.length : null,
    !original
      ? "原稿副本与交办内容不符"
      : !article
        ? "无法读取正文"
        : [...normalize(brief.body)].length +
          " 字，" +
          spans.length +
          " 处不同（含标点）" +
          (spans.length
            ? "，原稿第 " +
              spans
                .slice(0, 12)
                .map((s) => s.at)
                .join("、") +
              " 字附近"
            : ""),
  );
  const box = brief.titleBox;
  // Without a verified frame the crop belongs in the manual list, never as a pass.
  if (
    cover &&
    square &&
    box &&
    box.coverSha256 === files.get("cover.png")?.sha256 &&
    [box.x, box.y, box.width, box.height].every(Number.isSafeInteger) &&
    box.width > 0 &&
    box.height > 0 &&
    box.x >= 0 &&
    box.y >= 0 &&
    box.x + box.width <= 900 &&
    box.y + box.height <= 383
  ) {
    const x = 258;
    const fits = box.x >= x && box.x + box.width <= x + 383;
    let same = true;
    for (let y = 0; y < 383; y++) {
      const start = (900 * y + x) * 4;
      if (
        !cover.data
          .subarray(start, start + 383 * 4)
          .equals(square.data.subarray(y * 383 * 4, (y + 1) * 383 * 4))
      ) {
        same = false;
        break;
      }
    }
    check(
      "小图不缺字",
      fits && same,
      !fits
        ? "约定标题区域超出裁切范围"
        : !same
          ? "小图不是约定的中央裁切"
          : "约定标题区域完整位于中央裁切内，383×383 像素逐行一致",
    );
  }
  const stable = attempt(() => {
    assertValid(input);
    input.verify();
    return true;
  });
  if (!stable)
    checks[0] = { name: "文件都在", status: "fail", evidence: "读取期间文件变化或目录不可用" };
  const copy = article ? renderArticle(article.layout) : undefined;
  if (copy) {
    const data = Buffer.from(copy.html);
    const sha256 = digest(data);
    files.set("wechat.html", { data, sha256, revision: sha256 });
  }
  const list = [...files].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const hashes = list.map(([name, f]) => ({ name, sha256: f.sha256 }));
  const geometry = box ? [box.coverSha256, box.x, box.y, box.width, box.height] : null;
  const hash = digest(
    JSON.stringify([brief.title, brief.body, geometry, hashes, layoutVersion, source?.sha256]),
  );
  const receipt: OrgCardReceipt = {
    hash,
    layoutVersion,
    ...(source ? { sourceSha256: source.sha256, sourceChanged: source.changed } : {}),
    revision: digest(JSON.stringify(hashes)),
    files: hashes,
    checks: checks.map((c) => ({ ...c, hash })),
    differences: spans,
    unchecked: [
      ...uncheckedDefaults,
      ...(checks.length === 4 ? ["小图里的标题全不全，要你看一眼"] : []),
      ...checks.filter((c) => c.status === "unchecked").map((c) => c.name),
    ],
  };
  return { receipt, files, article, copy };
}
export const allPassed = (r: OrgCardReceipt) =>
  [4, 5].includes(r.checks.length) &&
  r.checks.every(
    (c, i) =>
      c.name === ["文件都在", "标题在", "图和来源在", "正文没改", "小图不缺字"][i] &&
      c.status === "pass",
  );
