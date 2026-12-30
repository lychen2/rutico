// @effect-diagnostics nodeBuiltinImport:off - isolated synthetic fixtures only.
import * as fs from "node:fs";
import * as path from "node:path";
import { crc32, deflateSync } from "node:zlib";
import { digest } from "./ArticleFiles.ts";
import type { OrgArticleBrief, OrgResultCard } from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { OrgResultCard as WireCard } from "@t3tools/contracts";

export const html =
  '<article><h1>下雨天</h1><img src="cover.png"/><p>雨停了，<strong>去散步</strong>。</p></article>';
function encode(width: number, pixels: Buffer) {
  const chunk = (name: string, body: Buffer) => {
    const out = Buffer.alloc(body.length + 12);
    out.writeUInt32BE(body.length);
    out.write(name, 4);
    body.copy(out, 8);
    out.writeUInt32BE(crc32(out.subarray(4, -4)), body.length + 8);
    return out;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width);
  header.writeUInt32BE(383, 4);
  header[8] = 8;
  header[9] = 6;
  const stride = width * 4;
  const rows = Buffer.alloc((stride + 1) * 383);
  for (let y = 0; y < 383; y++)
    pixels.copy(rows, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  return Buffer.concat([
    Buffer.from("89504e470d0a1a0a", "hex"),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(rows)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}
export function artwork() {
  const cover = Buffer.alloc(900 * 383 * 4, 255);
  // A small synthetic bitmap title. Keep the exact drawn bounds in the dispatch brief.
  const glyphs = [
    ["1111111", "0001000", "0001000", "0001100", "0001010", "0001000", "0001000"],
    ["1111111", "0001000", "1111111", "1001001", "1101101", "1001001", "1101111"],
    ["0111110", "0001000", "1111111", "0001000", "0010100", "0100010", "1000001"],
  ];
  glyphs.forEach((rows, g) =>
    rows.forEach((row, y) =>
      [...row].forEach((bit, x) => {
        if (bit === "1")
          for (let j = 0; j < 8; j++)
            for (let i = 0; i < 8; i++) {
              const start = ((160 + 8 * y + j) * 900 + 350 + 72 * g + 8 * x + i) * 4;
              cover.fill(32, start, start + 3);
            }
      }),
    ),
  );
  const square = Buffer.alloc(383 * 383 * 4);
  for (let y = 0; y < 383; y++)
    cover.copy(square, y * 383 * 4, (900 * y + 258) * 4, (900 * y + 641) * 4);
  const bytes = encode(900, cover);
  const brief: OrgArticleBrief = {
    title: "下雨天",
    body: "雨停了，去散步。",
    titleBox: { coverSha256: digest(bytes), x: 350, y: 160, width: 200, height: 56 },
  };
  function write(dir: string, layout = html) {
    fs.writeFileSync(path.join(dir, "cover.png"), bytes);
    fs.writeFileSync(path.join(dir, "square.png"), encode(383, square));
    fs.writeFileSync(path.join(dir, "article.html"), layout);
    fs.writeFileSync(
      path.join(dir, "sources.json"),
      JSON.stringify({
        "cover.png": { generation: "synthetic-001" },
        "square.png": { file: "cover.png" },
      }),
    );
  }
  return { brief, write };
}

export const exampleDirectory = () => process.env.RESULT_CARD_EXAMPLES;

export function example(name: string, card: OrgResultCard) {
  const verified = Schema.decodeSync(WireCard)(card);
  const out = exampleDirectory();
  if (out) fs.writeFileSync(path.join(out, name + ".json"), JSON.stringify(verified, null, 2));
  return (
    verified.status +
    " · 第 " +
    verified.version +
    " 版 · " +
    (verified.receipt?.checks.map((c) => c.name + " " + c.status).join(" / ") ?? "需重新核对")
  );
}
