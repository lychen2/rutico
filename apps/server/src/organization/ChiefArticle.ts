import {
  OrchestratorMcpFailure,
  type OrgError,
  type OrchestrationV2ThreadProjection,
} from "@t3tools/contracts";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import { assertLiveCaller, readCaller } from "../mcp/threadAccess.ts";
import { chiefTurn, personal } from "../orchestration-v2/chiefRouting.ts";
import { latestActiveRun } from "../orchestration-v2/ThreadManagementService.ts";
import type { ArticleLocator, ArticleChoice } from "./ArticleSource.ts";

type Projection = OrchestrationV2ThreadProjection;
export type ChiefDispatch = (
  locator: ArticleLocator,
  message: Projection["messages"][number],
  thread: Projection["thread"],
  run: Projection["runs"][number],
) => Effect.Effect<{ itemId: string; version: number } | typeof ArticleChoice.Type, OrgError>;
export const ChiefArticleAccess = Context.Reference<ChiefDispatch | null>(
  "muteki/ChiefArticleAccess",
  { defaultValue: () => null },
);
const denied = () =>
  new OrchestratorMcpFailure({
    code: "invalid_request",
    message: "请在总管家的当前用户会话里交办公众号封面和排版。",
  });
export const chiefArticle = Effect.fn("chief_article")(function* (input: ArticleLocator) {
  const context = yield* readCaller();
  const { scope, caller, threads } = context;
  const dispatch = yield* ChiefArticleAccess;
  if (
    !dispatch ||
    !scope.thread ||
    scope.client ||
    scope.thread.subagent ||
    scope.deliveryScope ||
    !caller ||
    caller.interactionMode !== "default" ||
    caller.lineage.parentThreadId !== null ||
    caller.linkOrigin
  )
    return yield* denied();
  yield* assertLiveCaller(context);
  const history = yield* threads
    .getThreadRecords(scope.thread.threadId, ["messages", "runs"], { messageRoles: ["user"] })
    .pipe(Effect.mapError(denied));
  const run = latestActiveRun(history);
  if (
    !run ||
    run.status !== "running" ||
    run.id !== caller.activeRunId ||
    run.providerInstanceId !== scope.thread.providerInstanceId ||
    history.thread.projectId !== caller.projectId ||
    !chiefTurn(history, run)
  )
    return yield* denied();
  const current = history.messages.find((m) => m.id === run.userMessageId);
  const message =
    input.messageId === "current"
      ? current
      : history.messages.find((m) => m.id === input.messageId);
  if (
    !current ||
    !personal(current) ||
    !message ||
    !personal(message) ||
    message.threadId !== caller.id ||
    !history.runs.some(
      (r) =>
        r.userMessageId === message.id && r.ordinal <= run.ordinal && r.status !== "rolled_back",
    )
  )
    return yield* denied();
  return yield* dispatch(input, message, history.thread, run).pipe(
    Effect.mapError(
      (e) => new OrchestratorMcpFailure({ code: "invalid_request", message: e.message }),
    ),
  );
});
