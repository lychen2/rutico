// oxlint-disable effecttsgo/node-builtin-import -- Atomic, no-replace publication and disk space checks.
import * as NodeCrypto from "node:crypto";
import * as NodeFSP from "node:fs/promises";
import * as NodeZlib from "node:zlib";
import * as NodePath from "node:path";
import { readImageDimensions } from "@t3tools/shared/imageDimensions";
import { chatMarkdownImageSources } from "@t3tools/shared/markdownPipeline";
import { classifyMarkdownImageSource } from "@t3tools/shared/markdownLinks";
import { MAX_TOOL_OUTPUT_IMAGE_BASE64_LENGTH, toolOutputImages } from "@t3tools/shared/toolOutput";

function linkUnsupported(error: unknown) {
  return [
    "EXDEV",
    "EPERM",
    "EACCES",
    "EMLINK",
    "ENOSYS",
    "ENOTSUP",
    "EINVAL",
    "EOPNOTSUPP",
  ].includes((error as NodeJS.ErrnoException)?.code ?? "");
}
async function removeFile(file: string) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await NodeFSP.unlink(file);
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === "ENOENT") return;
      if (attempt >= 3 || (code !== "EBUSY" && code !== "EPERM")) throw error;
      // oxlint-disable-next-line effecttsgo/global-timers -- Short bounded unlink retry outside Effect runtime.
      await new Promise((resolve) => setTimeout(resolve, 30 * (attempt + 1)));
    }
  }
}

export const maxImageBytes = 16 * 1024 * 1024;
function completePng(bytes: Buffer) {
  let offset = 8,
    pixels = false;
  while (offset + 12 <= bytes.length) {
    const length = bytes.readUInt32BE(offset);
    const end = offset + 8 + length;
    if (
      end + 4 > bytes.length ||
      NodeZlib.crc32(bytes.subarray(offset + 4, end)) !== bytes.readUInt32BE(end)
    )
      return false;
    const tag = bytes.toString("ascii", offset + 4, offset + 8);
    if (tag === "IDAT" && length > 0) pixels = true;
    if (tag === "IEND") return pixels && length === 0 && end + 4 === bytes.length;
    offset = end + 4;
  }
  return false;
}
export function imageMime(bytes: Buffer) {
  if (bytes.length > maxImageBytes) return null;
  const size = readImageDimensions(bytes);
  if (!size || size.width * size.height > 100_000_000) return null;
  if (bytes.subarray(0, 8).toString("hex") === "89504e470d0a1a0a" && completePng(bytes))
    return "image/png";
  if (bytes.readUInt16BE(0) === 0xffd8 && bytes.readUInt16BE(bytes.length - 2) === 0xffd9)
    return "image/jpeg";
  if (bytes.toString("ascii", 0, 4) === "RIFF" && bytes.readUInt32LE(4) + 8 === bytes.length)
    return "image/webp";
  if (/^GIF8[79]a/.test(bytes.toString("ascii", 0, 6)) && bytes.at(-1) === 59) return "image/gif";
  return null;
}

export function toolBytes(output: unknown) {
  const raw = output as {
    file?: { base64?: unknown };
    content?: { source?: { data?: unknown } }[];
  } | null;
  const data =
    raw?.content?.[0]?.source?.data ?? raw?.file?.base64 ?? toolOutputImages(output)[0]?.data;
  if (typeof data !== "string" || data.length > MAX_TOOL_OUTPUT_IMAGE_BASE64_LENGTH) return null;
  const bytes = Buffer.from(data, "base64");
  return imageMime(bytes) ? bytes : null;
}

export function markdownImages(text: string, root = ".") {
  const images = new Set<string>();
  for (const destination of chatMarkdownImageSources(text)) {
    const source = classifyMarkdownImageSource(destination, root);
    if (source._tag === "WorkspaceFile") images.add(source.path.replace(/^\.\/\.\//, "./"));
    if (images.size >= 64) break;
  }
  return [...images];
}

const hash = (text: string) => NodeCrypto.createHash("sha256").update(text).digest("hex");
const key = (thread: string, id: string, path: string) =>
  hash(thread) + "-" + hash(JSON.stringify([id, path]));
const stores = new Map<string, ImageHistory>();
export function imageHistory(root: string) {
  let store = stores.get(root);
  if (!store) {
    store = new ImageHistory(root);
    stores.set(root, store);
  }
  return store;
}

// All names are opaque. One link per occurrence, one canonical link per digest.
// The inode shares last-access time and link count across threads. No database migration.
export class ImageHistory {
  private readonly dir: string;
  private tail = Promise.resolve();
  private last = 0;
  // Some volumes round utimes to seconds. Hard links must share one recency
  // even when several images were saved or viewed during the same clock tick.
  private readonly recentByInode = new Map<bigint, number>();
  private touch(ino: bigint) {
    this.last = Math.max(performance.timeOrigin + performance.now(), this.last + 1);
    this.recentByInode.delete(ino);
    this.recentByInode.set(ino, this.last);
    if (this.recentByInode.size > 8192)
      this.recentByInode.delete(this.recentByInode.keys().next().value!);
    return this.last / 1000; // fs.utimes takes seconds, including fractions.
  }
  private total: number | undefined;
  private queuedBytes = 0;
  private readonly maxQueuedBytes = 64 * 1024 * 1024;
  private readonly limit: number;
  private readonly link: typeof NodeFSP.link;
  constructor(root: string, limit = 1024 ** 3, link = NodeFSP.link) {
    this.link = link;
    this.limit = limit;
    this.dir = NodePath.join(root, "image-history");
  }
  private serialize(job: () => Promise<void>) {
    this.tail = this.tail.then(job).catch(() => {
      this.total = undefined;
    });
    return this.tail;
  }

  async read(thread: string, id: string, path: string) {
    const file = NodePath.join(this.dir, key(thread, id, path));
    try {
      if (!(await NodeFSP.lstat(this.dir)).isDirectory()) return null;
      const info = await NodeFSP.lstat(file, { bigint: true });
      if (!info.isFile() || info.size > maxImageBytes) return null;
      const bytes = await NodeFSP.readFile(file);
      if (!imageMime(bytes)) return null;
      const now = this.touch(info.ino);
      await NodeFSP.utimes(file, now, now).catch(() => {});
      return bytes;
    } catch {
      return null;
    }
  }

  save(thread: string, id: string, path: string, bytes: Buffer) {
    if (!imageMime(bytes) || bytes.length > this.limit) return Promise.resolve();
    if (this.queuedBytes + bytes.length > this.maxQueuedBytes) return Promise.resolve();
    this.queuedBytes += bytes.length;
    return this.serialize(async () => {
      try {
        await NodeFSP.mkdir(this.dir, { recursive: true, mode: 0o700 });
        if (!(await NodeFSP.lstat(this.dir)).isDirectory()) return;
        const space = await NodeFSP.statfs(this.dir);
        if (space.bavail * space.bsize < 2 * 1024 ** 3 + bytes.length) return;
        const ref = NodePath.join(this.dir, key(thread, id, path));
        if (await NodeFSP.lstat(ref).catch(() => null)) return;
        if (this.total === undefined) await this.sweep();
        const digest = Buffer.from(
          await NodeCrypto.webcrypto.subtle.digest(
            "SHA-256",
            new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength),
          ),
        ).toString("hex");
        const blob = NodePath.join(this.dir, digest);
        if (!(await NodeFSP.lstat(blob).catch(() => null))) {
          const tmp = NodePath.join(this.dir, NodeCrypto.randomUUID() + ".tmp");
          try {
            await NodeFSP.writeFile(tmp, bytes, { flag: "wx", mode: 0o600 });
            try {
              await this.link(tmp, blob);
            } catch (error) {
              if (!linkUnsupported(error)) throw error;
              await NodeFSP.copyFile(tmp, ref, NodeFSP.constants.COPYFILE_EXCL);
              this.total = (this.total ?? 0) + bytes.length;
              if (this.total > this.limit) await this.sweep();
              return;
            }
            this.total = (this.total ?? 0) + bytes.length;
          } finally {
            await removeFile(tmp).catch(() => {});
          }
        }
        try {
          await this.link(blob, ref);
        } catch (error) {
          if (!linkUnsupported(error)) throw error;
          await NodeFSP.copyFile(blob, ref, NodeFSP.constants.COPYFILE_EXCL);
          this.total = (this.total ?? 0) + bytes.length;
        }
        const now = this.touch((await NodeFSP.lstat(ref, { bigint: true })).ino);
        await NodeFSP.utimes(ref, now, now);
        if ((this.total ?? 0) > this.limit) await this.sweep();
      } finally {
        this.queuedBytes = Math.max(0, this.queuedBytes - bytes.length);
      }
    });
  }

  remove(thread: string) {
    return this.serialize(async () => {
      if (!(await NodeFSP.lstat(this.dir)).isDirectory()) return;
      const prefix = hash(thread) + "-";
      const remaining: string[] = [];
      let removed = 0;
      for (const name of await NodeFSP.readdir(this.dir)) {
        if (name.startsWith(prefix)) {
          await removeFile(NodePath.join(this.dir, name));
          removed += 1;
        } else {
          remaining.push(name);
        }
      }
      if (removed > 0) await this.sweep(remaining);
    });
  }

  private async sweep(names?: readonly string[]) {
    const files = new Map<bigint, { size: number; last: number; names: string[] }>();
    for (const name of names ?? (await NodeFSP.readdir(this.dir))) {
      const file = NodePath.join(this.dir, name);
      if (/^[0-9a-f-]{36}\.tmp$/.test(name)) {
        await removeFile(file);
        continue;
      }
      if (!/^[a-f0-9]{64}(-[a-f0-9]{64})?$/.test(name)) continue;
      const stat = await NodeFSP.lstat(file, { bigint: true });
      if (!stat.isFile()) continue;
      this.last = Math.max(this.last, Number(stat.mtimeMs));
      const entry = files.get(stat.ino) ?? {
        size: Number(stat.size),
        last: Math.max(Number(stat.mtimeMs), this.recentByInode.get(stat.ino) ?? 0),
        names: [],
      };
      entry.names.push(name);
      files.set(stat.ino, entry);
    }
    // Leave a little headroom after an overflow to amortize directory scans.
    const target =
      (this.total ?? 0) > this.limit && this.limit > maxImageBytes ? this.limit * 0.95 : this.limit;
    this.total = 0;
    for (const entry of [...files.values()].sort((a, b) => b.last - a.last)) {
      if (
        (entry.names.length === 1 && entry.names[0]!.length === 64) ||
        this.total + entry.size > target
      ) {
        for (const name of entry.names) await removeFile(NodePath.join(this.dir, name));
      } else this.total += entry.size;
    }
  }
}
