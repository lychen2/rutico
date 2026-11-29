const cachedByBridge = new WeakMap<object, boolean>();

/**
 * Local environment enablement is fixed for the lifetime of an Electron renderer (changing it
 * restarts the app). Caching per bridge reference avoids a synchronous IPC roundtrip on every
 * route navigation while staying transparent to tests that swap `window.desktopBridge`.
 */
export function isLocalEnvironmentDisabled(): boolean {
  if (typeof window === "undefined") return false;
  const bridge = window.desktopBridge;
  if (!bridge) return false;
  const cached = cachedByBridge.get(bridge);
  if (cached !== undefined) return cached;
  const disabled = bridge.getLocalEnvironmentEnabled() === false;
  cachedByBridge.set(bridge, disabled);
  return disabled;
}
