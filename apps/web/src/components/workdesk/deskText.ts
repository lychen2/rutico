import { readCustomLocale } from "../../i18n/customLocale";

// Only for built-in labels. Never translate a user-provided title or message.
export function deskText(zh: string, en: string): string {
  return readCustomLocale() === "en" ? en : zh;
}
