import { msg } from "gt-react";

import type { MessageResolver } from "../../i18n/messages";

// The default roles are stored as Chinese text. Only an untouched default is translated.
/* oxlint-disable t3code/no-hardcoded-ui-han -- these keys match stored data, they are not UI copy */
const defaultRoles = new Map([
  ["帮你拆分任务、跟进进度，需要你决定时提醒你", msg("Plans your tasks, tracks progress, and asks when you need to decide")],
  ["帮你核对文件、清单和交付结果", msg("Checks files, checklists, and completed work")],
  ["帮你起草、整理和修改文字", msg("Drafts, organizes, and edits text")],
  ["帮你查资料、核实出处和整理变化", msg("Researches topics, verifies sources, and summarizes changes")],
]);

export function botRoleText(role: string, m: MessageResolver): string {
  const source = defaultRoles.get(role);
  return source ? m(source) : role;
}
