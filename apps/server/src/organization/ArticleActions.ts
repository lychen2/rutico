import {
  ProjectId,
  orgSensitive,
  type OrgResultCardInput,
  type OrgResultCard,
  type OrgWorkItem,
} from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as DateTime from "effect/DateTime";
import { currentOriginal } from "./ArticleSource.ts";
import { allPassed } from "./ArticleChecks.ts";
import { digest, invalid, makeVersion, prepare, syncCopy } from "./ArticleFiles.ts";
import {
  articleTitle,
  inspectVersion,
  local,
  replaceCard,
  resolveArticle,
  type ArticleRecord,
  type Version,
} from "./ArticleRecord.ts";
import type { makeDelivery } from "./OrganizationDelivery.ts";
import type { OrganizationStore } from "./OrganizationStore.ts";
import type { ProjectService } from "../project/ProjectService.ts";

const stale = () => invalid("结果卡已变化，请刷新后再试。");
const command = (input: OrgResultCardInput) =>
  digest(
    JSON.stringify([
      input.action,
      input.sequence,
      input.hash,
      input.version,
      input.text,
      ...(input.currentSourceSha256 ? [input.currentSourceSha256] : []),
    ]),
  );
function reconcile(root: string, record: ArticleRecord) {
  const copy = record.copy;
  if (!copy) return;
  const v = record.versions.find((v) => v.version === copy.version && v.receipt.hash === copy.hash);
  if (!v) throw stale();
  syncCopy(resolveArticle(root, record), copy.key, copy.adopted, v.receipt.files);
}
function view(
  root: string,
  record: ArticleRecord,
  worker: OrgWorkItem,
  preview: boolean,
): OrgResultCard {
  const version = worker.resultVersion!;
  const current = record.versions.find((v) => v.version === version);
  const base = {
    itemId: worker.id,
    version,
    sequence: record.sequence,
    adoptedHash: record.copy?.adopted ? record.copy.hash : null,
    versions: record.versions.map((v) => ({
      version: v.version,
      hash: v.receipt.hash,
      reviewed: v.reviewed,
    })),
  };
  if (!current)
    return {
      ...base,
      status: worker.status === "blocked" || worker.status === "cancelled" ? "blocked" : "working",
      receipt: null,
    };
  const { receipt, files, article, copy } = inspectVersion(root, record, version);
  const saved = current.receipt;
  if (receipt.sourceChanged && !receipt.currentSourceSha256)
    return { ...base, status: "stale", receipt };
  if (
    receipt.hash !== saved.hash ||
    JSON.stringify(receipt.checks) !== JSON.stringify(saved.checks)
  )
    return { ...base, status: "stale", receipt: null };
  function status(): OrgResultCard["status"] {
    if (worker.status === "cancelled" || worker.status === "blocked") return "blocked";
    if (receipt.checks.some((c) => c.status === "unchecked")) return "unchecked";
    if (receipt.checks.some((c) => c.status === "fail")) return "failed";
    if (!allPassed(receipt)) return "unchecked";
    if (!current?.reviewed) return "failed";
    if (record.copy?.adopted) return "adopted";
    if (worker.status !== "waiting_user") return "blocked";
    return record.copy?.version === version ? "undone" : "ready";
  }
  return {
    ...base,
    status: status(),
    receipt,
    ...(preview && copy && allPassed(receipt) && current.reviewed ? { copy } : {}),
    ...(preview &&
    article &&
    receipt.checks[0]?.status === "pass" &&
    receipt.checks[2]?.status === "pass"
      ? {
          preview: {
            title: article.title,
            body: article.body,
            layout: article.layout,
            images: [...new Set(["cover.png", "square.png", ...article.images])].map((name) => ({
              name,
              pngBase64: files.get(name)!.data.toString("base64"),
            })),
          },
        }
      : {}),
  };
}

// Use the same mutation permit and decision IDs as the human acceptance path.
// A command is idempotent for one state sequence, including after reconnect.
export function articleActions(
  store: OrganizationStore["Service"],
  projects: ProjectService["Service"],
  delivery: Effect.Success<typeof makeDelivery>,
) {
  const reopen = Effect.fn("Article.reopen")(function* (
    worker: OrgWorkItem,
    target: Version,
    record: ArticleRecord,
  ) {
    const at = yield* DateTime.now.pipe(Effect.map(DateTime.formatIso));
    yield* store.update((state) => {
      if (!state.decisions.some((d) => d.id === target.decisionId && d.workItemId === worker.id))
        throw stale();
      const {
        evidence: _,
        reviewEvidence: _r,
        reviewThreadId: _t,
        reviewSummary: _s,
        ...base
      } = worker;
      const next: OrgWorkItem = {
        ...base,
        status: "waiting_user",
        updatedAt: at,
        resultVersion: target.version,
        title: articleTitle(record.brief.title),
        ...(target.reviewThreadId ? { reviewThreadId: target.reviewThreadId } : {}),
        ...(target.reviewSummary ? { reviewSummary: target.reviewSummary } : {}),
        ...(target.evidence ? { evidence: target.evidence } : {}),
        ...(target.reviewEvidence ? { reviewEvidence: target.reviewEvidence } : {}),
        resultSummary: target.resultSummary,
        revisionCount: target.revisionCount,
      };
      return [
        undefined,
        {
          ...state,
          articles: replaceCard(state.articles, record),
          workItems: state.workItems.map((w) => (w.id === worker.id ? next : w)),
          decisions: state.decisions.map((d) =>
            d.id === target.decisionId
              ? { ...d, status: "open", answer: null }
              : d.workItemId === worker.id && d.status === "open"
                ? { ...d, status: "dismissed" }
                : d,
          ),
        },
      ];
    });
  });
  return Effect.fn("OrganizationService.resultCard")(function* (input: OrgResultCardInput) {
    const state = yield* store.read;
    const worker = state.workItems.find((w) => w.id === input.itemId);
    const record = state.articles?.find((c) => c.id === input.itemId);
    if (!worker?.resultVersion || !record) return yield* invalid("找不到该任务的结果卡。");
    const project = yield* projects
      .getById(ProjectId.make(worker.projectId))
      .pipe(Effect.mapError(() => invalid("项目不可用。")));
    if (Option.isNone(project)) return yield* invalid("项目不可用。");
    const root = project.value.workspaceRoot;
    yield* local(() => reconcile(root, record));
    const version = worker.resultVersion;
    const current = record.versions.find((v) => v.version === version);
    if (input.action !== "get" && record.lastCommand !== command(input)) {
      if (!current || input.sequence !== record.sequence || input.hash !== current.receipt.hash)
        return yield* stale();
      const decision = state.decisions.find(
        (d) => d.id === current.decisionId && d.workItemId === worker.id,
      );
      if (!decision) return yield* stale();
      const next: ArticleRecord = {
        ...record,
        sequence: record.sequence + 1,
        lastCommand: command(input),
      };
      if (input.action === "undo") {
        if (worker.status !== "done" || !record.copy?.adopted || record.copy.version !== version)
          return yield* stale();
        yield* reopen(worker, current, { ...next, copy: { ...record.copy, adopted: false } });
      } else {
        if (worker.status !== "waiting_user" || decision.status !== "open" || record.copy?.adopted)
          return yield* stale();
        if (input.action === "revise" || input.action === "redoOriginal") {
          const latest =
            record.source &&
            (yield* local(() => currentOriginal(record.source!, root, record.brief)));
          const redo = input.action === "redoOriginal";
          if (redo && (!latest?.changed || latest.source.sha256 !== input.currentSourceSha256))
            return yield* stale();
          const brief = redo ? latest!.brief : record.brief;
          const message = redo
            ? "按新原稿重做，以本版 original.txt 的标题和正文为准。"
            : input.text?.trim();
          if (!message || orgSensitive(message)) return yield* invalid("请仅填写本地修改要求。");
          const number = record.versions.length + 1;
          yield* local(() =>
            makeVersion(resolveArticle(root, record), number, brief.title, brief.body),
          );
          yield* delivery.answer(
            decision,
            { decisionId: decision.id, optionId: "return", text: message },
            {
              record: redo
                ? {
                    ...next,
                    brief,
                    source: latest!.source,
                    // Backfill snapshots made before per-version originals were stored.
                    versions: next.versions.map((v) =>
                      v.brief
                        ? v
                        : {
                            ...v,
                            brief: record.brief,
                            ...(record.source ? { source: record.source } : {}),
                          },
                    ),
                  }
                : next,
              version: number,
            },
          );
        } else if (input.action === "select") {
          const target = record.versions.find((v) => v.version === input.version);
          if (!target || target.version === version) return yield* stale();
          const fresh = yield* local(() => inspectVersion(root, record, target.version).receipt);
          if (
            fresh.hash !== target.receipt.hash ||
            (fresh.sourceChanged && !fresh.currentSourceSha256)
          )
            return yield* stale();
          yield* reopen(worker, target, {
            ...next,
            brief: target.brief ?? record.brief,
            ...(target.source ? { source: target.source } : {}),
          });
        } else {
          const { receipt, files } = yield* local(() => inspectVersion(root, record, version));
          if (receipt.sourceChanged && !receipt.currentSourceSha256) return yield* stale();
          if (receipt.hash !== current.receipt.hash)
            return yield* invalid("内容已变化，请用「改一下」重新提交复核。");
          if (input.action === "recheck") {
            yield* store.update((s) => [
              undefined,
              {
                ...s,
                articles: replaceCard(s.articles, {
                  ...next,
                  versions: record.versions.map((v) =>
                    v.version === version ? { ...v, receipt } : v,
                  ),
                }),
              },
            ]);
          } else if (input.action === "adopt") {
            if (
              !current.reviewed ||
              !allPassed(receipt) ||
              !allPassed(current.receipt) ||
              receipt.currentSourceSha256 !== input.currentSourceSha256
            )
              return yield* stale();
            const key =
              record.copy?.version === version
                ? record.copy.key
                : yield* local(() => prepare(resolveArticle(root, record), files));
            const fresh = yield* local(() => inspectVersion(root, record, version).receipt);
            if (
              fresh.hash !== receipt.hash ||
              fresh.sourceChanged !== receipt.sourceChanged ||
              fresh.currentSourceSha256 !== receipt.currentSourceSha256 ||
              !allPassed(fresh)
            )
              return yield* stale();
            yield* delivery.answer(
              decision,
              { decisionId: decision.id, optionId: "accept", text: null },
              {
                record: { ...next, copy: { key, version, hash: receipt.hash, adopted: true } },
                version,
              },
            );
          } else return yield* invalid("不支持此操作。");
        }
      }
    }
    const latest = yield* store.read;
    const saved = latest.articles?.find((c) => c.id === worker.id);
    const item = latest.workItems.find((w) => w.id === worker.id);
    if (!saved || !item) return yield* stale();
    return yield* local(() => {
      if (saved !== record) reconcile(root, saved);
      return view(root, saved, item, !!input.preview);
    });
  }, store.mutations.withPermit);
}
