import { DEFAULT_HOSTED_APP_URL } from "@t3tools/shared/connectAuth";
import { afterEach, expect, it, vi } from "vite-plus/test";

// Keep config parsing independent of local env files and build credentials.
vi.mock("../../scripts/lib/public-config.ts", () => ({
  loadRepoEnv: () => ({ APP_VARIANT: process.env.APP_VARIANT }),
}));

afterEach(() => {
  vi.unstubAllEnvs();
});

async function loadConfig(variant: string | undefined) {
  vi.resetModules();
  vi.stubEnv("APP_VARIANT", variant);
  return (await import("./app.config.ts")).default;
}

it.each(["prod"])("rejects APP_VARIANT=%j before selecting production IDs", async (value) => {
  await expect(loadConfig(value)).rejects.toThrow(
    "APP_VARIANT must be development, preview, or production.",
  );
});

it.each([undefined, "production"])(
  "keeps the release identifiers for APP_VARIANT=%j",
  async (value) => {
    const config = await loadConfig(value);
    expect(config.slug).toBe("muteki");
    expect(config.version).toBe("2.6.1");
    expect(config.ios?.supportsTablet).toBe(true);
    expect(config.ios?.bundleIdentifier).toBe("io.github.lychen2.muteki");
    expect(config.android?.package).toBe("com.t3tools.t3code");
    expect(config.android?.versionCode).toBeGreaterThan(15);
    const host = new URL(DEFAULT_HOSTED_APP_URL).host;
    expect(config.ios?.associatedDomains).toContain(`applinks:${host}`);
    expect(config.android?.intentFilters?.[0]?.data).toEqual([
      { scheme: "https", host, pathPrefix: "/threads/" },
    ]);
  },
);
