import { deskText } from "./deskText";
import { readLocalApi } from "../../localApi";

export const URL_PATTERN = /https?:\/\/[^\s)）」，。]+/g;

/** Splits evidence text into words and links, so each link opens on its own. */
export function EvidenceText({ text }: { readonly text: string }) {
  const parts: Array<{ readonly text: string; readonly url: string | null }> = [];
  let last = 0;
  for (const match of text.matchAll(URL_PATTERN)) {
    const start = match.index ?? 0;
    if (start > last) parts.push({ text: text.slice(last, start), url: null });
    parts.push({ text: match[0], url: match[0] });
    last = start + match[0].length;
  }
  if (last < text.length) parts.push({ text: text.slice(last), url: null });
  return (
    <>
      {parts.map((part, index) =>
        part.url ? (
          <button
            // oxlint-disable-next-line react/no-array-index-key -- parts of one fixed string
            key={index}
            type="button"
            data-workdesk-evidence-link=""
            onClick={() =>
              void readLocalApi()
                ?.shell.openExternal(part.url!)
                .catch(() => {})
            }
            className="cursor-pointer font-medium text-muted-foreground hover:text-foreground hover:underline"
          >
            {deskText("打开 ›", "Open ›")}
          </button>
        ) : (
          // oxlint-disable-next-line react/no-array-index-key -- parts of one fixed string
          <span key={index}>{part.text}</span>
        ),
      )}
    </>
  );
}
