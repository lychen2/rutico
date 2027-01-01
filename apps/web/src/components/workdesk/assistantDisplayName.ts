import { readUiLocale } from "../../i18n";

const builtIns = new Map<string, readonly [string, string]>([
  ["bot-chief", ["Muteki", "Muteki"] as const],
  ["bot-release", ["检查助手", "Review assistant"] as const],
  ["bot-media", ["写作助手", "Writing assistant"] as const],
  ["bot-radar", ["信息助手", "Research assistant"] as const],
  ["bot-exec", ["执行助手", "Execution assistant"] as const],
  ["bot-compute", ["科研计算助手", "Compute assistant"] as const],
  ["bot-design", ["设计助手", "Design assistant"] as const],
]);

export function assistantDisplayName(bot: { id: string; name: string }, locale = readUiLocale()) {
  if (bot.id === "bot-chief" && bot.name === "Muteki 总管家") return "Muteki";
  const original = builtIns.get(bot.id);
  return locale === "en" && original && bot.name === original[0] ? original[1] : bot.name;
}
