import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";

import { workThreadKey } from "./workdeskLogic";

/** The sidebar moves at most this often, whatever finishes in between moves together. */
export const BEAT_MS = 5_000;

/**
 * Tells which threads took a new step since the last call. Only an environment that was already
 * live then counts, so a first load or the catch-up after a reconnect moves nothing.
 */
export function createProgressReader() {
  const counts = new Map<string, number>();
  let wasLive: ReadonlySet<string> = new Set();
  return (
    threads: readonly Pick<EnvironmentThreadShell, "environmentId" | "id" | "itemCount">[],
    live: ReadonlySet<string>,
  ): ReadonlySet<string> => {
    const progressed = new Set<string>();
    for (const thread of threads) {
      const key = workThreadKey(thread);
      const before = counts.get(key);
      counts.set(key, thread.itemCount);
      if (before === undefined || thread.itemCount <= before) continue;
      if (live.has(thread.environmentId) && wasLive.has(thread.environmentId)) progressed.add(key);
    }
    wasLive = live;
    return progressed;
  };
}

/** One clock for every row. A timer exists only while progress waits for its beat. */
export function createBeat(play: (targets: ReadonlySet<string>) => void) {
  const waiting = new Set<string>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let last = Number.NEGATIVE_INFINITY;
  const fire = () => {
    timer = undefined;
    last = Date.now();
    const targets = new Set(waiting);
    waiting.clear();
    play(targets);
  };
  return {
    add(targets: Iterable<string>) {
      for (const target of targets) waiting.add(target);
      if (waiting.size > 0 && timer === undefined) {
        timer = setTimeout(fire, Math.max(0, last + BEAT_MS - Date.now()));
      }
    },
    dispose() {
      clearTimeout(timer);
      timer = undefined;
      waiting.clear();
    },
  };
}
