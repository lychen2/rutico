// @effect-diagnostics nodeBuiltinImport:off - bounded zlib inflation with CRC verification.
import { crc32, inflateSync } from "node:zlib";

const signature = "89504e470d0a1a0a";
function valid(ok: boolean) {
  if (!ok) throw new Error("unsupported PNG");
}

// PNG specification, filter type 4 (Paeth). Input bytes use zero for absent neighbours.
function paeth(a: number, b: number, c: number) {
  const p = a + b - c;
  const da = Math.abs(p - a),
    db = Math.abs(p - b),
    dc = Math.abs(p - c);
  return da <= db && da <= dc ? a : db <= dc ? b : c;
}

/** Deliberately narrow input: static, non-interlaced RGB/RGBA, eight bits per channel.
 * Check the image and compressed stream boundaries before allocating a pixel buffer. */
export function png(data: Buffer, w?: number, h?: number) {
  valid(data.length >= 45 && data.subarray(0, 8).toString("hex") === signature);
  const width = data.readUInt32BE(16),
    height = data.readUInt32BE(20);
  valid(
    width > 0 &&
      height > 0 &&
      width <= 4096 &&
      height <= 4096 &&
      width * height <= 2_000_000 &&
      (w === undefined || width === w) &&
      (h === undefined || height === h) &&
      data[24] === 8 &&
      (data[25] === 2 || data[25] === 6) &&
      data[26] === 0 &&
      data[27] === 0 &&
      data[28] === 0,
  );
  let ended = false,
    count = 0;
  const parts: Buffer[] = [];
  for (let i = 8; i < data.length;) {
    const n = data.readUInt32BE(i),
      type = data.toString("latin1", i + 4, i + 8);
    valid(
      ++count <= 1024 &&
        i + n + 12 <= data.length &&
        (i === 8
          ? type === "IHDR" && n === 13
          : ["IDAT", "IEND", "gAMA", "sRGB", "pHYs", "cHRM", "tEXt"].includes(type)),
    );
    valid(crc32(data.subarray(i + 4, i + 8 + n)) === data.readUInt32BE(i + 8 + n));
    if (type === "IDAT") parts.push(data.subarray(i + 8, i + 8 + n));
    else if (type !== "IEND") valid(parts.length === 0);
    i += n + 12;
    if (type === "IEND") {
      valid(n === 0 && i === data.length);
      ended = true;
    }
  }
  valid(ended && parts.length > 0);
  const channels = data[25] === 2 ? 3 : 4;
  const stride = width * channels;
  const size = (stride + 1) * height;
  const raw = inflateSync(Buffer.concat(parts), { maxOutputLength: size });
  valid(raw.length === size);
  const rgba = Buffer.alloc(width * height * 4, 255);
  for (let y = 0; y < height; y++) {
    const row = y * (stride + 1);
    const filter = raw[row]!;
    valid(filter <= 4);
    for (let x = 0; x < stride; x++) {
      const i = row + 1 + x;
      const a = x < channels ? 0 : raw[i - channels]!;
      const b = y === 0 ? 0 : raw[i - stride - 1]!;
      const c = y === 0 || x < channels ? 0 : raw[i - stride - 1 - channels]!;
      const predictor =
        filter === 0
          ? 0
          : filter === 1
            ? a
            : filter === 2
              ? b
              : filter === 3
                ? (a + b) >>> 1
                : paeth(a, b, c);
      raw[i] = (raw[i]! + predictor) & 255;
    }
    const line = raw.subarray(row + 1, row + 1 + stride);
    const start = y * width * 4;
    if (channels === 4) line.copy(rgba, start);
    else
      for (let i = 0; i < width; i++) {
        for (let k = 0; k < 3; k++) rgba[start + i * 4 + k] = line[i * 3 + k]!;
      }
  }
  return { data: rgba };
}
