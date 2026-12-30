// A failed transport is a hint for future, unpinned routing only. Never replay
// a run after an ambiguous failure or write account preferences from this cache.
const retryAt = new Map<string, number>();
export function noteStartupTimeout(instanceId: string, now: number) {
  for (const [id, until] of retryAt) if (until <= now) retryAt.delete(id);
  retryAt.set(instanceId, now + 120_000);
}
export function startupCoolingDown(instanceId: string, now: number) {
  return (retryAt.get(instanceId) ?? 0) > now;
}
