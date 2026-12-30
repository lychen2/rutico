import type { OrgResultCard } from "@t3tools/contracts";

// Only tokens from parseArticle can reach this renderer. Never splice the input HTML.
export const layoutVersion = "wechat-v1";
const styles: Record<string, string> = {
  article:
    "font-size:16px;line-height:1.75;color:#30343B;letter-spacing:0.03em;word-break:break-word",
  h1: "margin:0 0 22px;font-size:23px;line-height:1.4;font-weight:700;color:#171A20",
  h2: "margin:28px 0 12px;font-size:19px;line-height:1.5;font-weight:700;color:#202832",
  h3: "margin:22px 0 10px;font-size:17px;line-height:1.55;font-weight:600;color:#303B48",
  p: "margin:0 0 16px;font-size:16px;line-height:1.75",
  section: "margin:0;padding:0",
  blockquote: "margin:18px 0;padding:6px 14px;border-left:3px solid #CFD6DD;color:#52606D",
  ul: "margin:12px 0 18px;padding-left:24px",
  ol: "margin:12px 0 18px;padding-left:24px",
  li: "margin:5px 0",
  span: "color:inherit",
  strong: "font-weight:700",
  em: "font-style:italic",
};
const escape = (s: string) =>
  s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
export function renderArticle(layout: NonNullable<OrgResultCard["preview"]>["layout"]) {
  let html = "",
    plainText = "";
  for (const { kind, value } of layout) {
    if (kind === "text") {
      html += escape(value);
      plainText += value;
      continue;
    }
    if (kind === "image") {
      html +=
        '<img src="' +
        escape(value) +
        '" style="display:block;width:100%;max-width:100%;height:auto;margin:18px 0;border-radius:10px;" />';
      plainText += "\n";
      continue;
    }
    if (kind === "break") {
      html += "<br />";
      plainText += "\n";
      continue;
    }
    if (!Object.hasOwn(styles, value)) throw new Error("invalid layout");
    const tag = value === "article" ? "section" : value;
    if (kind === "open") html += "<" + tag + ' style="' + styles[value] + ';">';
    else {
      html += "</" + tag + ">";
      if (!["span", "strong", "em"].includes(tag)) plainText += "\n";
    }
  }
  return { html, plainText: plainText.replace(/\n{3,}/gu, "\n\n").trim(), layoutVersion };
}
