import { readUiLocale } from "../../i18n";

const builtIns = new Map<string, readonly [string, string]>([
  ["bot-chief", ["Muteki 总管家", "Muteki chief"] as const],
  ["bot-release", ["检查助手", "Review assistant"] as const],
  ["bot-media", ["写作助手", "Writing assistant"] as const],
  ["bot-radar", ["信息助手", "Research assistant"] as const],
]);

export function assistantDisplayName(bot: { id: string; name: string }, locale = readUiLocale()) {
  const original = builtIns.get(bot.id);
  return locale === "en" && original && bot.name === original[0] ? original[1] : bot.name;
}
