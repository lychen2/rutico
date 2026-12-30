import type { OrgDecisionOption } from "@t3tools/contracts";
import type { WallArtifact } from "../../useWallArtifacts";
/** Do not infer A/B from dates or basenames. Only use unique image IDs listed by this thread. */
export function matchDraftPair(
  threadId: string,
  options: ReadonlyArray<Pick<OrgDecisionOption, "id" | "previewPath">>,
  artifacts: ReadonlyArray<Pick<WallArtifact, "id" | "kind" | "threadId" | "path">>,
) {
  if (options.length !== 2 || options[0]!.id === options[1]!.id) return null;
  const pair = options.map((option) => {
    if (!option.previewPath) return null;
    const matches = artifacts.filter(
      (a) => a.threadId === threadId && a.kind === "image" && a.path === option.previewPath,
    );
    return matches.length === 1 ? matches[0]!.id : null;
  });
  const [first, second] = pair;
  return first && second && first !== second ? ([first, second] as const) : null;
}
