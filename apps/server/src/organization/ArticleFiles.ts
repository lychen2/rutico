// @effect-diagnostics nodeBuiltinImport:off - descriptor-bound reads and atomic directory promotion.
import * as fs from "node:fs";
import * as path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { artifactRevision } from "../artifacts/verification.ts";
import { OrgError } from "@t3tools/contracts";

export const digest = (bytes: string | Buffer) => createHash("sha256").update(bytes).digest("hex");
export const invalid = (message: string) => new OrgError({ reason: "invalid", message });
const unsafe = () => invalid("无法安全打开任务产物，请核对项目、目录、大小和文件类型。");
export const imageName = /^[a-zA-Z0-9_\-\p{Script=Han}]{1,64}\.png$/u;
export const fileName = (name: string) =>
  imageName.test(name) || ["article.html", "sources.json", "wechat.html"].includes(name);
const { O_NONBLOCK, O_NOFOLLOW, O_RDONLY, O_WRONLY, O_EXCL, O_CREAT } = fs.constants;
const noLinks = process.platform === "darwin" ? 0x20000000 : O_NOFOLLOW; // Darwin O_NOFOLLOW_ANY
const identity = (s: fs.BigIntStats) => String(s.dev) + ":" + String(s.ino);
export function sameDirectory(dir: string, real: string, platform: NodeJS.Platform) {
  if (platform !== "win32") return dir === real;
  if (!/^[a-z]:[\\/]/i.test(dir) || dir.slice(2).includes(":")) return false;
  return path.win32.relative(dir, real) === "" && !dir.split(/[\\/]/).includes("..");
}
export function directory(dir: string) {
  if (
    (!O_NOFOLLOW && process.platform !== "win32") ||
    !path.isAbsolute(dir) ||
    path.dirname(dir) === dir ||
    !sameDirectory(dir, fs.realpathSync.native(dir), process.platform)
  )
    throw unsafe();
  const s = fs.lstatSync(dir, { bigint: true });
  if (!s.isDirectory()) throw unsafe();
  return identity(s);
}
export function taskFolder(root: string, id: string) {
  if (!/^[a-f0-9-]{36}$/.test(id)) throw unsafe();
  directory(root);
  return path.join(root, "result-" + id);
}
export function makeVersion(dir: string, version: number, title: string, body: string) {
  directory(dir);
  const folder = path.join(dir, "v" + version);
  const original = Buffer.from(title + "\n" + body);
  if (exists(folder)) {
    // Recovery after an interrupted revision reservation, before the SQLite commit.
    const prior = reader(folder);
    const handle = fs.opendirSync(folder);
    try {
      if (
        handle.readSync()?.name !== "original.txt" ||
        handle.readSync() !== null ||
        !prior.read("original.txt").equals(original)
      )
        throw unsafe();
    } finally {
      handle.closeSync();
    }
    prior.verify();
    return;
  }
  fs.mkdirSync(folder, { mode: 0o700 });
  directory(folder);
  writeNew(folder, "original.txt", original);
}
function writeNew(folder: string, name: string, bytes: Buffer) {
  const fd = fs.openSync(path.join(folder, name), O_WRONLY | O_CREAT | O_EXCL | noLinks, 0o600);
  try {
    fs.writeFileSync(fd, bytes);
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
}
export type Snapshot = Map<string, { data: Buffer; sha256: string; revision: string }>;
export function reader(folder: string, sourceName?: string) {
  if (
    sourceName !== undefined &&
    (path.basename(sourceName) !== sourceName || sourceName.includes(":") || !/^([^/\\\0]+)\.(md|txt)$/iu.test(sourceName))
  )
    throw unsafe();
  const dirId = directory(folder);
  const files: Snapshot = new Map();
  let left = 12 * 1024 * 1024;
  function read(name: string) {
    const existing = files.get(name);
    if (existing) return existing.data;
    if (
      (sourceName !== undefined
        ? name !== sourceName
        : !fileName(name) && name !== "original.txt") ||
      files.size >= 16 ||
      directory(folder) !== dirId
    )
      throw unsafe();
    const target = path.join(folder, name);
    const before = fs.lstatSync(target, { bigint: true });
    const max = name.endsWith(".png")
      ? 4 * 1024 * 1024
      : name === "wechat.html"
        ? 1024 * 1024
        : 128 * 1024;
    if (
      !before.isFile() ||
      before.nlink !== 1n ||
      before.size <= 0n ||
      before.size > (name === "wechat.html" ? max : Math.min(max, left))
    )
      throw unsafe();
    const fd = fs.openSync(target, O_RDONLY | O_NONBLOCK | noLinks);
    try {
      const revision = artifactRevision(before);
      if (artifactRevision(fs.fstatSync(fd, { bigint: true })) !== revision) throw unsafe();
      const data = Buffer.alloc(Number(before.size));
      if (
        fs.readSync(fd, data, 0, data.length, 0) !== data.length ||
        artifactRevision(fs.fstatSync(fd, { bigint: true })) !== revision
      )
        throw unsafe();
      if (name !== "wechat.html") left -= data.length;
      files.set(name, { data, sha256: digest(data), revision });
      return data;
    } finally {
      fs.closeSync(fd);
    }
  }
  function verify() {
    if (directory(folder) !== dirId) throw unsafe();
    for (const [name, file] of files)
      if (
        artifactRevision(fs.lstatSync(path.join(folder, name), { bigint: true })) !== file.revision
      )
        throw unsafe();
  }
  return { files, read, verify };
}

// Never follow or replace an unknown adopted folder. The database selects a specific
// prepared generation. Recovery can finish the rename in either direction after a crash.
export function prepare(dir: string, files: Snapshot) {
  directory(dir);
  if (exists(path.join(dir, "采用版"))) throw invalid("采用版目录已有内容，已停止，未覆盖。");
  const key = randomUUID();
  const stage = path.join(dir, ".copy-" + key);
  fs.mkdirSync(stage, { mode: 0o700 });
  for (const [name, { data }] of files) {
    if (!fileName(name)) continue;
    directory(stage);
    writeNew(stage, name, data);
  }
  return key;
}
function exists(target: string) {
  return fs.lstatSync(target, { throwIfNoEntry: false }) !== undefined;
}
export function syncCopy(
  dir: string,
  key: string,
  adopt: boolean,
  hashes: readonly { name: string; sha256: string }[],
) {
  if (!/^[a-f0-9-]{36}$/.test(key)) throw unsafe();
  directory(dir);
  const stage = path.join(dir, ".copy-" + key);
  const live = path.join(dir, "采用版");
  const [from, to] = adopt ? [stage, live] : [live, stage];
  const moved = exists(to);
  if (exists(from) === moved) throw unsafe();
  const source = moved ? to : from;
  const copy = reader(source);
  const expected = hashes.filter((f) => fileName(f.name));
  const handle = fs.opendirSync(source);
  try {
    for (let n = 0; n <= expected.length; n++)
      if (!!handle.readSync() !== n < expected.length) throw unsafe();
  } finally {
    handle.closeSync();
  }
  for (const f of expected) if (digest(copy.read(f.name)) !== f.sha256) throw unsafe();
  copy.verify();
  if (!moved) fs.renameSync(from, to);
}
