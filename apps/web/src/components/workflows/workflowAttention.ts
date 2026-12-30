import { groupWorkflowRuns, type WorkflowRunNode } from "@t3tools/client-runtime/workflows";
import type { WorkflowRunsSnapshot } from "@t3tools/contracts";

// A paused step stays accessible in All. Only an open question calls for a person.
export const hasWorkflowQuestion = (node: WorkflowRunNode): boolean =>
  node.questions.length > 0 || node.children.some(hasWorkflowQuestion);
export function workflowAttention(snapshot: WorkflowRunsSnapshot) {
  return groupWorkflowRuns(snapshot.workflows, snapshot.runs, snapshot.questions).needsYou.filter(
    hasWorkflowQuestion,
  );
}
