import * as Electron from "electron";

/**
 * The macOS window material behind the page ("lite glass"). The page decides when to ask; this
 * refuses whenever a see-through window could not be read, and leaves other windows alone.
 */
const glassWindows = new WeakSet<Electron.BrowserWindow>();

export function solidWindowColor(shouldUseDarkColors: boolean): string {
  return shouldUseDarkColors ? "#121019" : "#faf7fd";
}

export function windowGlassAllowed(platform: NodeJS.Platform): boolean {
  if (
    Electron.nativeTheme.prefersReducedTransparency ||
    Electron.nativeTheme.shouldUseHighContrastColors
  ) {
    return false;
  }
  return platform === "darwin" || platform === "win32";
}

function applyWindowMaterial(
  window: Electron.BrowserWindow,
  platform: NodeJS.Platform,
  enabled: boolean,
): void {
  if (platform === "darwin" && typeof window.setVibrancy === "function") {
    try {
      window.setVibrancy(enabled ? "under-window" : null);
    } catch {}
  } else if (platform === "win32" && typeof window.setBackgroundMaterial === "function") {
    try {
      window.setBackgroundMaterial(enabled ? "mica" : "none");
    } catch {}
  }
}

/** Returns what the window shows afterwards. */
export function setWindowGlass(
  window: Electron.BrowserWindow,
  enabled: boolean,
  options: { readonly platform: NodeJS.Platform; readonly solidColor: string },
): boolean {
  if (enabled && windowGlassAllowed(options.platform)) {
    // Appearance sync can repeat without a material change. Recheck accessibility first.
    if (glassWindows.has(window)) return true;
    // Material first, then see-through: there is never a clear window with nothing behind it.
    applyWindowMaterial(window, options.platform, true);
    window.setBackgroundColor("#00000000");
    glassWindows.add(window);
    return true;
  }
  if (glassWindows.delete(window)) {
    window.setBackgroundColor(options.solidColor);
    applyWindowMaterial(window, options.platform, false);
  }
  return false;
}

/** For theme and accessibility changes: true when the window stays see-through. */
export function keepWindowGlass(
  window: Electron.BrowserWindow,
  platform: NodeJS.Platform,
  solidColor: string,
): boolean {
  return glassWindows.has(window) && setWindowGlass(window, true, { platform, solidColor });
}
