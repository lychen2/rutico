// @effect-diagnostics nodeBuiltinImport:off - task-local directory ownership.
import * as fs from "node:fs";
import * as path from "node:path";
import { OrgArticleBrief, OrgCardReceipt, OrgError, type OrgWorkItem } from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import * as Effect from "effect/Effect";
import { directory, invalid, makeVersion, taskFolder } from "./ArticleFiles.ts";
import { ArticleSource, currentOriginal, unreadable } from "./ArticleSource.ts";
import { inspect } from "./ArticleChecks.ts";

export const articleTitle = (title: string) =>
  title.slice(0, 92).replace(/[\uD800-\uDBFF]$/u, "") + " · 封面和排版";
const Version = Schema.Struct({
  version: Schema.Int,
  brief: Schema.optionalKey(OrgArticleBrief),
  source: Schema.optionalKey(ArticleSource),
  receipt: OrgCardReceipt,
  decisionId: Schema.String,
  reviewed: Schema.Boolean,
  evidence: Schema.optionalKey(Schema.String),
  reviewEvidence: Schema.optionalKey(Schema.String),
  reviewThreadId: Schema.optionalKey(Schema.String),
  reviewSummary: Schema.optionalKey(Schema.String),
  resultSummary: Schema.NullOr(Schema.String),
  revisionCount: Schema.Int,
});
export type Version = typeof Version.Type;
export const ArticleRecord = Schema.Struct({
  id: Schema.String,
  brief: OrgArticleBrief,
  source: Schema.optionalKey(ArticleSource),
  directoryId: Schema.String,
  sequence: Schema.Int,
  submitted: Schema.optionalKey(OrgCardReceipt),
  versions: Schema.Array(Version),
  copy: Schema.optionalKey(
    Schema.Struct({
      key: Schema.String,
      adopted: Schema.Boolean,
      hash: Schema.String,
      version: Schema.Int,
    }),
  ),
  lastCommand: Schema.optionalKey(Schema.String),
});
export type ArticleRecord = typeof ArticleRecord.Type;
export const local = <A>(fn: () => A) =>
  Effect.try({
    try: fn,
    catch: (e) =>
      Schema.is(OrgError)(e) ? e : invalid("无法安全访问本地结果卡，请检查目录和权限。"),
  });
export function beginArticle(
  root: string,
  id: string,
  brief: OrgArticleBrief,
  source?: ArticleSource,
): ArticleRecord {
  if (source && currentOriginal(source, root, brief).changed) throw unreadable();
  if (
    !brief.title.trim() ||
    !brief.body.trim() ||
    /[\r\n\0]/.test(brief.title) ||
    brief.body.includes("\0")
  )
    throw invalid("请提供单行标题和正文。");
  const dir = taskFolder(root, id);
  fs.mkdirSync(dir, { mode: 0o700 });
  const directoryId = directory(dir);
  makeVersion(dir, 1, brief.title, brief.body);
  return { id, directoryId, brief, ...(source ? { source } : {}), sequence: 0, versions: [] };
}
export function resolveArticle(root: string, record: ArticleRecord) {
  const folder = taskFolder(root, record.id);
  if (directory(folder) !== record.directoryId) throw invalid("任务产物目录已被替换，请核对项目。");
  return folder;
}
export function inspectVersion(root: string, record: ArticleRecord, version: number) {
  const saved = record.versions.find((v) => v.version === version);
  const brief = saved?.brief ?? record.brief;
  const source = saved?.source ?? record.source;
  const result = inspect(
    path.join(resolveArticle(root, record), "v" + version),
    brief,
    source ? { sha256: source.sha256, changed: false } : undefined,
  );
  if (!source) return result;
  try {
    const latest = currentOriginal(source, root, brief);
    if (!latest.changed) return result;
    return {
      ...result,
      receipt: {
        ...result.receipt,
        sourceChanged: true,
        currentSourceSha256: latest.source.sha256,
      },
    };
  } catch {
    // An unsafe or unreadable source cannot authorize a new version or adoption.
    return { ...result, receipt: { ...result.receipt, sourceChanged: true } };
  }
}
export function saveVersion(
  record: ArticleRecord,
  item: OrgWorkItem,
  decisionId: string,
  reviewed: boolean,
  receipt: OrgCardReceipt,
) {
  const { submitted: _, ...rest } = record;
  const version: Version = {
    version: item.resultVersion!,
    brief: record.brief,
    ...(record.source ? { source: record.source } : {}),
    receipt,
    decisionId,
    reviewed,
    ...(item.evidence ? { evidence: item.evidence } : {}),
    ...(item.reviewThreadId ? { reviewThreadId: item.reviewThreadId } : {}),
    ...(item.reviewEvidence ? { reviewEvidence: item.reviewEvidence } : {}),
    ...(item.reviewSummary ? { reviewSummary: item.reviewSummary } : {}),
    resultSummary: item.resultSummary,
    revisionCount: item.revisionCount ?? 0,
  };
  return { ...rest, sequence: record.sequence + 1, versions: [...record.versions, version] };
}
export function replaceCard(cards: readonly ArticleRecord[] | undefined, card: ArticleRecord) {
  return [...(cards ?? []).filter((c) => c.id !== card.id), card];
}
