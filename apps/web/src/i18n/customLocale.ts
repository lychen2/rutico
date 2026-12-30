// Bridge Stardust's leaf locale helper onto Muteki's existing i18n/index.ts state so
// deskText, uiText, and assistantDisplayName stay in sync in both app and unit tests.
export { readUiLocale as readCustomLocale, syncCustomLocale } from "./index";

export function isChineseLocale(locale: string): boolean {
  return /^zh(?:[-_]|$)/i.test(locale.trim());
}
