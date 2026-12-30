import { useLocale } from "gt-react";
import { uiText } from "../../i18n";
import { isChineseLocale } from "../../i18n/customLocale";
import { assistantDisplayName } from "./assistantDisplayName";

// Make the language an explicit dependency even in compiler-memoized labels.
export function useWorkdeskCopy() {
  const locale = isChineseLocale(useLocale()) ? "zh-CN" : "en";
  return {
    locale,
    text: (source: string, values?: Readonly<Record<string, unknown>>) =>
      uiText(source, values, locale),
    name: (bot: Parameters<typeof assistantDisplayName>[0]) => assistantDisplayName(bot, locale),
    choose: (zh: string, en: string) => (locale === "en" ? en : zh),
  } as const;
}
