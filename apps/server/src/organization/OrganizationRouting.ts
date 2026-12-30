import {
  isProviderAvailable,
  type ModelSelection,
  type OrgAssignment,
  type ServerProvider,
} from "@t3tools/contracts";
import { startupCoolingDown } from "../orchestration-v2/ProviderStartupHealth.ts";
import { exhaustedUsageWindow } from "@t3tools/shared/usageLimits";

// Use the project's filtered catalog, never probe accounts or run a model to create a quote.
export function assignmentModels(
  goal: string,
  snapshots: readonly ServerProvider[],
  at: number,
  preferred: ModelSelection | null,
  workerPin?: ModelSelection | null,
  reviewerPin?: ModelSelection | null,
  articleCover = false,
): OrgAssignment | null {
  const choices = snapshots.flatMap((p) =>
    p.enabled &&
    p.status === "ready" &&
    isProviderAvailable(p) &&
    !startupCoolingDown(p.instanceId, at)
      ? p.models
          .filter((m) => !m.isLegacy && !exhaustedUsageWindow(p, at, m.slug))
          .map(({ slug }) => ({
            account: p.displayName ?? p.instanceId,
            driver: p.driver,
            selection:
              preferred?.instanceId === p.instanceId && preferred.model === slug
                ? preferred
                : { instanceId: p.instanceId, model: slug },
          }))
      : [],
  );
  const lookup = (pin: ModelSelection) => {
    const match = choices.find(
      ({ selection }) => pin.instanceId === selection.instanceId && pin.model === selection.model,
    );
    return match && { ...match, selection: pin };
  };
  const configured = preferred && lookup(preferred);
  // Prefer configured accounts within a family. Don't rotate accounts for a second opinion.
  const candidates = configured ? [configured, ...choices] : choices;
  const sonnet = candidates.find(
    (x) => x.driver === "claudeAgent" && /sonnet/i.test(x.selection.model),
  );
  const codex =
    candidates.find((x) => x.driver === "codex" && !/mini|nano|lite/i.test(x.selection.model)) ??
    candidates.find((x) => x.driver === "codex");
  const grok = candidates.find((x) => x.driver === "grok");
  const antigravity =
    candidates.find(
      (x) => x.driver === "antigravity" && !/mini|nano|lite/i.test(x.selection.model),
    ) ?? candidates.find((x) => x.driver === "antigravity");
  const omp =
    candidates.find((x) => x.driver === "omp" && !/mini|nano|lite/i.test(x.selection.model)) ??
    candidates.find((x) => x.driver === "omp");
  const pi =
    candidates.find((x) => x.driver === "pi" && !/mini|nano|lite/i.test(x.selection.model)) ??
    candidates.find((x) => x.driver === "pi");
  const visual = /界面|视觉|动效|动画|配色|排版|原型|审美|\b(?:ui|ux|design|animation)\b/i.test(
    goal,
  );
  const research = /调研|舆情|检索|搜集|竞品|\bresearch\b/i.test(goal);
  const writing = /文案|文章|选题|自媒体|推文|公众号|写作|\b(?:article|blog|copywriting)\b/i.test(
    goal,
  );
  const engineering =
    /安装包|构建|编译|测试|打包|发版|巡检|排查|程序|代码|修复|部署|\b(?:build|release|package|compile|code|fix|audit)\b/i.test(
      goal,
    );
  const fallback = configured && !/opus/i.test(configured.selection.model) ? configured : undefined;
  const first =
    articleCover && codex
      ? codex
      : visual
        ? sonnet
        : research
          ? (grok ?? sonnet)
          : writing
            ? sonnet
            : engineering
              ? codex
              : undefined;
  const worker = workerPin
    ? lookup(workerPin)
    : (first ??
      fallback ??
      codex ??
      sonnet ??
      grok ??
      antigravity ??
      omp ??
      pi ??
      (articleCover ? candidates.find((x) => !/opus/i.test(x.selection.model)) : undefined));
  if (!worker) return null;
  const second = (
    visual || writing
      ? [codex, sonnet, grok, antigravity, omp, pi]
      : [sonnet, codex, grok, antigravity, omp, pi]
  ).find((x) => x && x.driver !== worker.driver);
  const reviewer = reviewerPin ? lookup(reviewerPin) : (second ?? worker);
  if (!reviewer) return null;
  return {
    usesCodex: worker.driver === "codex" || reviewer.driver === "codex",
    worker: worker.selection,
    reviewer: reviewer.selection,
    workerAccount: worker.account,
    reviewerAccount: reviewer.account,
  };
}
