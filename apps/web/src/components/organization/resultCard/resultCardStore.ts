import type { OrgResultCard, OrgResultCardInput } from "@t3tools/contracts";
import { create } from "zustand";

/**
 * What a card needs to keep while it is off screen: the pictures (so it comes back at the same
 * size, without a blank frame) and the user's unsent words. The verdict kept here is never shown
 * as such: a card shows ticks only after the server answered that very showing of it.
 */

export interface ResultPicture {
  readonly url: string;
  readonly width: number;
  readonly height: number;
}

export interface ResultPreview {
  readonly version: number;
  readonly hash: string;
  readonly title: string;
  readonly layout: NonNullable<OrgResultCard["preview"]>["layout"];
  readonly pictures: ReadonlyMap<string, ResultPicture>;
}

export type ResultAction = Exclude<OrgResultCardInput["action"], "get">;

export interface ResultEntry {
  readonly card: OrgResultCard | null;
  readonly preview: ResultPreview | null;
  readonly busy: ResultAction | null;
  readonly actionError: string | null;
  /** The sentence being typed under 「改一下」; null while closed. */
  readonly draft: string | null;
  readonly openCheck: string | null;
  readonly copied: boolean;
}

const EMPTY: ResultEntry = {
  card: null,
  preview: null,
  busy: null,
  actionError: null,
  draft: null,
  openCheck: null,
  copied: false,
};

/** Cards whose pictures stay decoded; the rest load again when they are opened. */
const KEPT = 8;

export const useResultCardStore = create<{
  readonly entries: ReadonlyMap<string, ResultEntry>;
  /** Set by an entry outside the card (sidebar, desk) that wants it scrolled into view. */
  readonly reveal: string | null;
}>(() => ({ entries: new Map(), reveal: null }));

export const revealResultCard = (itemId: string | null) =>
  useResultCardStore.setState({ reveal: itemId });

export const readResultEntry = (itemId: string): ResultEntry =>
  useResultCardStore.getState().entries.get(itemId) ?? EMPTY;

export const useResultEntry = (itemId: string): ResultEntry =>
  useResultCardStore((state) => state.entries.get(itemId) ?? EMPTY);

function release(preview: ResultPreview | null) {
  for (const picture of preview?.pictures.values() ?? []) URL.revokeObjectURL(picture.url);
}

export function patchResultEntry(itemId: string, patch: Partial<ResultEntry>) {
  useResultCardStore.setState(({ entries }) => {
    const next = new Map(entries);
    const previous = next.get(itemId) ?? EMPTY;
    next.delete(itemId);
    next.set(itemId, { ...previous, ...patch });
    for (const [id, entry] of next) {
      if (next.size <= KEPT) break;
      if (id === itemId || entry.busy || entry.draft !== null) continue;
      release(entry.preview);
      next.delete(id);
    }
    return { entries: next };
  });
}

export function resetResultCards() {
  for (const entry of useResultCardStore.getState().entries.values()) release(entry.preview);
  useResultCardStore.setState({ entries: new Map(), reveal: null });
}

async function picture(pngBase64: string): Promise<ResultPicture> {
  const binary = atob(pngBase64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
  const url = URL.createObjectURL(new Blob([bytes], { type: "image/png" }));
  const image = new Image();
  image.src = url;
  // A broken file still gets a box; the checks are what report it.
  await image.decode().catch(() => undefined);
  return { url, width: image.naturalWidth || 1, height: image.naturalHeight || 1 };
}

/**
 * Takes a reply in. Pictures are decoded first, so the card changes once, with everything on it.
 * A reply older than what the card already holds is dropped.
 */
export async function takeResultCard(card: OrgResultCard): Promise<void> {
  const { itemId } = card;
  const stale = () => (readResultEntry(itemId).card?.sequence ?? -1) > card.sequence;
  if (stale()) return;
  const hash = card.receipt?.hash ?? "";
  const held = readResultEntry(itemId).preview;
  let preview = held;
  if (card.preview && (held?.hash !== hash || held.version !== card.version)) {
    const pictures = new Map(
      await Promise.all(
        card.preview.images.map(
          async (image) => [image.name, await picture(image.pngBase64)] as const,
        ),
      ),
    );
    preview = {
      version: card.version,
      hash,
      title: card.preview.title,
      layout: card.preview.layout,
      pictures,
    };
    const current = readResultEntry(itemId).preview;
    if (stale() || (current !== held && current?.hash === hash)) {
      release(preview);
      if (stale()) return;
      preview = current;
    } else release(current);
  }
  // Without ticks to stand behind them, the base64 copies are not worth holding.
  const { preview: _, ...verdict } = card;
  patchResultEntry(itemId, { card: verdict, preview });
}
