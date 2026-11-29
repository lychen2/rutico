import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { isLocalEnvironmentDisabled } from "./localEnvironment";

describe("isLocalEnvironmentDisabled", () => {
  const originalWindow = globalThis.window;

  afterEach(() => {
    if (originalWindow === undefined) {
      Reflect.deleteProperty(globalThis, "window");
    } else {
      Object.defineProperty(globalThis, "window", {
        value: originalWindow,
        configurable: true,
        writable: true,
      });
    }
  });

  it("caches per desktopBridge instance and refreshes when the bridge swaps", () => {
    const firstBridge = { getLocalEnvironmentEnabled: vi.fn(() => false) };
    Object.defineProperty(globalThis, "window", {
      value: { desktopBridge: firstBridge },
      configurable: true,
      writable: true,
    });

    expect(isLocalEnvironmentDisabled()).toBe(true);
    expect(isLocalEnvironmentDisabled()).toBe(true);
    expect(firstBridge.getLocalEnvironmentEnabled).toHaveBeenCalledTimes(1);

    const secondBridge = { getLocalEnvironmentEnabled: vi.fn(() => true) };
    Object.defineProperty(globalThis, "window", {
      value: { desktopBridge: secondBridge },
      configurable: true,
      writable: true,
    });

    expect(isLocalEnvironmentDisabled()).toBe(false);
    expect(isLocalEnvironmentDisabled()).toBe(false);
    expect(secondBridge.getLocalEnvironmentEnabled).toHaveBeenCalledTimes(1);
  });
});
