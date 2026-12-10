import { useSyncExternalStore } from "react";

export type BackdropPreset = "muteki" | "classic";

export const DEFAULT_BACKDROP_PRESET: BackdropPreset = "muteki";

const STORAGE_KEY = "muteki:backdrop-preset";
const CHANGE_EVENT = "muteki:backdrop-preset-change";

export function readBackdropPreset(): BackdropPreset {
  if (typeof window === "undefined") return DEFAULT_BACKDROP_PRESET;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return raw === "classic" ? "classic" : DEFAULT_BACKDROP_PRESET;
  } catch {
    return DEFAULT_BACKDROP_PRESET;
  }
}

export function setBackdropPreset(preset: BackdropPreset): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, preset);
  } catch {
    // Ignore storage quota / private mode failures.
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

function subscribe(listener: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === STORAGE_KEY) listener();
  };
  window.addEventListener(CHANGE_EVENT, listener);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(CHANGE_EVENT, listener);
    window.removeEventListener("storage", onStorage);
  };
}

export function useBackdropPreset(): readonly [BackdropPreset, (preset: BackdropPreset) => void] {
  const preset = useSyncExternalStore(subscribe, readBackdropPreset, () => DEFAULT_BACKDROP_PRESET);
  return [preset, setBackdropPreset] as const;
}
