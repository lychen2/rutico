#!/usr/bin/env node
// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-console -- One-shot brand icon generator uses synchronous Node filesystem APIs.

import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import sharp from "sharp";

import { BRAND_ASSET_PATHS } from "./lib/brand-assets.ts";
import { encodePngIco, WINDOWS_ICON_SIZES, type PngIconImage } from "./lib/icon-export.ts";

type Variant = "prod" | "dev" | "nightly";

// C2-a ("三段平云" / Muteki) geometry on a 128×128 canvas:
// Twin-peak M above three twilight cloud-mist pills and a subtle slanted 「夕」 reflection.
const M_PEAKS_PATH =
  "M31 61.5V28.8C31 25.8 33.5 23.3 36.5 23.3H38.5C40.5 23.3 42.3 24.3 43.4 25.9L64 48.2L84.6 25.9C85.7 24.3 87.5 23.3 89.5 23.3H91.5C94.5 23.3 97 25.8 97 28.8V61.5C97 63.2 95.7 64.5 94 64.5H86.5C84.8 64.5 83.5 63.2 83.5 61.5V42.8L68 59.3C65.8 61.6 62.2 61.6 60 59.3L44.5 42.8V61.5C44.5 63.2 43.2 64.5 41.5 64.5H34C32.3 64.5 31 63.2 31 61.5Z";
const WAVE_PATH =
  "M40 86.2 H84.5 C87.4 86.2 89.1 89.3 87.6 91.8 L83.8 98.2 C82.5 100.4 80.1 101.7 77.6 101.7 H54 C51.9 101.7 50.5 99.6 51.4 97.7 C52 96.5 53.2 95.8 54.6 95.8 H77.2 L79.8 91.6 H40 C38.5 91.6 37.3 90.4 37.3 88.9 C37.3 87.4 38.5 86.2 40 86.2 Z";

const PALETTES: Record<
  Variant,
  {
    readonly bgStart: string;
    readonly bgMid: string;
    readonly bgEnd: string;
    readonly glowPrimary: string;
    readonly glowSecondary: string;
    readonly peaksStart: string;
    readonly peaksMid: string;
    readonly peaksEnd: string;
    readonly cloudStart: string;
    readonly cloudMid: string;
    readonly cloudEnd: string;
    readonly waveStart: string;
    readonly waveMid: string;
    readonly waveEnd: string;
    readonly borderStroke: string;
  }
> = {
  prod: {
    bgStart: "#FDFBFF",
    bgMid: "#F5F0FF",
    bgEnd: "#EAE2FF",
    glowPrimary: "#B7A3F5",
    glowSecondary: "#EE93B2",
    peaksStart: "#6F57C9",
    peaksMid: "#8A70DF",
    peaksEnd: "#D873A0",
    cloudStart: "#7D64D6",
    cloudMid: "#9B80EC",
    cloudEnd: "#E09768",
    waveStart: "#7259CC",
    waveMid: "#B668AC",
    waveEnd: "#D99463",
    borderStroke: "rgba(125, 114, 242, 0.36)",
  },
  dev: {
    bgStart: "#FDFBFF",
    bgMid: "#F5F0FF",
    bgEnd: "#EAE2FF",
    glowPrimary: "#B7A3F5",
    glowSecondary: "#EE93B2",
    peaksStart: "#6F57C9",
    peaksMid: "#8A70DF",
    peaksEnd: "#D873A0",
    cloudStart: "#7D64D6",
    cloudMid: "#9B80EC",
    cloudEnd: "#E09768",
    waveStart: "#7259CC",
    waveMid: "#B668AC",
    waveEnd: "#D99463",
    borderStroke: "rgba(125, 114, 242, 0.58)",
  },
  nightly: {
    bgStart: "#FFFBFD",
    bgMid: "#F9EFFB",
    bgEnd: "#F0E3FA",
    glowPrimary: "#D3A4FA",
    glowSecondary: "#F59DC0",
    peaksStart: "#7E4ED4",
    peaksMid: "#A85CE2",
    peaksEnd: "#E2679E",
    cloudStart: "#8F5BDD",
    cloudMid: "#B872EE",
    cloudEnd: "#E89368",
    waveStart: "#824FD6",
    waveMid: "#C95FA8",
    waveEnd: "#E28E62",
    borderStroke: "rgba(196, 110, 232, 0.56)",
  },
};

function buildBrandSvg(
  variant: Variant,
  options: { readonly rounded: boolean; readonly markOnly?: boolean },
): string {
  const palette = PALETTES[variant];
  const id = `muteki-${variant}-${options.rounded ? "sq" : "fb"}`;
  const markDefs = `
    <linearGradient id="${id}-peaks" x1="28" y1="22" x2="100" y2="64" gradientUnits="userSpaceOnUse">
      <stop stop-color="${palette.peaksStart}"/>
      <stop offset="0.5" stop-color="${palette.peaksMid}"/>
      <stop offset="1" stop-color="${palette.peaksEnd}"/>
    </linearGradient>
    <linearGradient id="${id}-cloud" x1="24" y1="74" x2="104" y2="74" gradientUnits="userSpaceOnUse">
      <stop stop-color="${palette.cloudStart}" stop-opacity="0.86"/>
      <stop offset="0.5" stop-color="${palette.cloudMid}" stop-opacity="0.98"/>
      <stop offset="1" stop-color="${palette.cloudEnd}" stop-opacity="0.92"/>
    </linearGradient>
    <linearGradient id="${id}-wave" x1="34" y1="86" x2="94" y2="104" gradientUnits="userSpaceOnUse">
      <stop stop-color="${palette.waveStart}" stop-opacity="0.88"/>
      <stop offset="0.55" stop-color="${palette.waveMid}" stop-opacity="0.92"/>
      <stop offset="1" stop-color="${palette.waveEnd}" stop-opacity="0.86"/>
    </linearGradient>`;
  const markShapes = `
    <path d="${M_PEAKS_PATH}" fill="url(#${id}-peaks)"/>
    <rect x="25" y="72.5" width="22" height="5.8" rx="2.9" fill="url(#${id}-cloud)" fill-opacity="0.82"/>
    <rect x="52" y="71.2" width="24" height="6.4" rx="3.2" fill="url(#${id}-cloud)"/>
    <rect x="81" y="72.5" width="22" height="5.8" rx="2.9" fill="url(#${id}-cloud)" fill-opacity="0.82"/>
    <path d="${WAVE_PATH}" fill="url(#${id}-wave)"/>
    <rect x="38" y="96" width="9" height="5.2" rx="2.6" fill="url(#${id}-wave)" fill-opacity="0.55"/>`;

  if (options.markOnly) {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="20 20 88 88" fill="none">
  <defs>${markDefs}
  </defs>${markShapes}
</svg>\n`;
  }

  const clipDef = options.rounded
    ? `<clipPath id="${id}-clip"><rect x="8" y="8" width="112" height="112" rx="26"/></clipPath>`
    : `<clipPath id="${id}-clip"><rect x="0" y="0" width="128" height="128"/></clipPath>`;
  const bgRect = options.rounded
    ? `<rect x="8" y="8" width="112" height="112" rx="26" fill="url(#${id}-bg)"/>`
    : `<rect x="0" y="0" width="128" height="128" fill="url(#${id}-bg)"/>`;
  const glowRect1 = options.rounded
    ? `<rect x="8" y="8" width="112" height="112" rx="26" fill="url(#${id}-g1)"/>`
    : `<rect x="0" y="0" width="128" height="128" fill="url(#${id}-g1)"/>`;
  const glowRect2 = options.rounded
    ? `<rect x="8" y="8" width="112" height="112" rx="26" fill="url(#${id}-g2)"/>`
    : `<rect x="0" y="0" width="128" height="128" fill="url(#${id}-g2)"/>`;
  const borderRect = options.rounded
    ? `<rect x="8.75" y="8.75" width="110.5" height="110.5" rx="25.25" stroke="${palette.borderStroke}" stroke-width="1.5"/>`
    : "";

  return `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 128 128" fill="none">
  <defs>
    <linearGradient id="${id}-bg" x1="12" y1="8" x2="116" y2="120" gradientUnits="userSpaceOnUse">
      <stop stop-color="${palette.bgStart}"/>
      <stop offset="0.55" stop-color="${palette.bgMid}"/>
      <stop offset="1" stop-color="${palette.bgEnd}"/>
    </linearGradient>
    <radialGradient id="${id}-g1" cx="0.22" cy="0.16" r="0.68">
      <stop stop-color="${palette.glowPrimary}" stop-opacity="0.26"/>
      <stop offset="1" stop-color="${palette.glowPrimary}" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="${id}-g2" cx="0.84" cy="0.86" r="0.62">
      <stop stop-color="${palette.glowSecondary}" stop-opacity="0.20"/>
      <stop offset="1" stop-color="${palette.glowSecondary}" stop-opacity="0"/>
    </radialGradient>${markDefs}
    ${clipDef}
  </defs>
  <g clip-path="url(#${id}-clip)">
    ${bgRect}
    ${glowRect1}
    ${glowRect2}${markShapes}
  </g>
  ${borderRect}
</svg>\n`;
}

async function renderPng(svg: string, size: number): Promise<Buffer> {
  return sharp(Buffer.from(svg), { density: 320 }).resize(size, size).png().toBuffer();
}

async function renderIco(squircleSvg: string, sizes: ReadonlyArray<number>): Promise<Buffer> {
  const images: PngIconImage[] = [];
  for (const size of sizes) {
    images.push({ size, contents: await renderPng(squircleSvg, size) });
  }
  return encodePngIco(images);
}

function writeAsset(root: string, relativePath: string, data: Buffer | string): void {
  const fullPath = NodePath.resolve(root, relativePath);
  NodeFS.mkdirSync(NodePath.dirname(fullPath), { recursive: true });
  NodeFS.writeFileSync(fullPath, data);
  console.log(`wrote ${relativePath}`);
}

async function main(): Promise<void> {
  const root = NodePath.resolve(import.meta.dirname, "..");

  const variantTargets: ReadonlyArray<{
    readonly variant: Variant;
    readonly ios: string;
    readonly macos: string;
    readonly universal: string;
    readonly winIco: string;
    readonly webIco: string;
    readonly web16: string;
    readonly web32: string;
    readonly web180: string;
    readonly web192: string;
    readonly web512: string;
  }> = [
    {
      variant: "prod",
      ios: BRAND_ASSET_PATHS.productionIosIconPng,
      macos: BRAND_ASSET_PATHS.productionMacIconPng,
      universal: BRAND_ASSET_PATHS.productionLinuxIconPng,
      winIco: BRAND_ASSET_PATHS.productionWindowsIconIco,
      webIco: BRAND_ASSET_PATHS.productionWebFaviconIco,
      web16: BRAND_ASSET_PATHS.productionWebFavicon16Png,
      web32: BRAND_ASSET_PATHS.productionWebFavicon32Png,
      web180: BRAND_ASSET_PATHS.productionWebAppleTouchIconPng,
      web192: BRAND_ASSET_PATHS.productionWebIcon192Png,
      web512: BRAND_ASSET_PATHS.productionWebIcon512Png,
    },
    {
      variant: "dev",
      ios: BRAND_ASSET_PATHS.developmentIosIconPng,
      macos: BRAND_ASSET_PATHS.developmentDesktopIconPng,
      universal: BRAND_ASSET_PATHS.developmentUniversalIconPng,
      winIco: BRAND_ASSET_PATHS.developmentWindowsIconIco,
      webIco: BRAND_ASSET_PATHS.developmentWebFaviconIco,
      web16: BRAND_ASSET_PATHS.developmentWebFavicon16Png,
      web32: BRAND_ASSET_PATHS.developmentWebFavicon32Png,
      web180: BRAND_ASSET_PATHS.developmentWebAppleTouchIconPng,
      web192: BRAND_ASSET_PATHS.developmentWebIcon192Png,
      web512: BRAND_ASSET_PATHS.developmentWebIcon512Png,
    },
    {
      variant: "nightly",
      ios: BRAND_ASSET_PATHS.nightlyIosIconPng,
      macos: BRAND_ASSET_PATHS.nightlyMacIconPng,
      universal: BRAND_ASSET_PATHS.nightlyLinuxIconPng,
      winIco: BRAND_ASSET_PATHS.nightlyWindowsIconIco,
      webIco: BRAND_ASSET_PATHS.nightlyWebFaviconIco,
      web16: BRAND_ASSET_PATHS.nightlyWebFavicon16Png,
      web32: BRAND_ASSET_PATHS.nightlyWebFavicon32Png,
      web180: BRAND_ASSET_PATHS.nightlyWebAppleTouchIconPng,
      web192: BRAND_ASSET_PATHS.nightlyWebIcon192Png,
      web512: BRAND_ASSET_PATHS.nightlyWebIcon512Png,
    },
  ];

  for (const target of variantTargets) {
    const fullBleedSvg = buildBrandSvg(target.variant, { rounded: false });
    const squircleSvg = buildBrandSvg(target.variant, { rounded: true });

    const [iosPng, macPng, univPng, winIco, webIco, png16, png32, png180, png192, png512] =
      await Promise.all([
        renderPng(fullBleedSvg, 1024),
        renderPng(squircleSvg, 1024),
        renderPng(squircleSvg, 1024),
        renderIco(squircleSvg, WINDOWS_ICON_SIZES),
        renderIco(squircleSvg, [16, 32, 48]),
        renderPng(squircleSvg, 16),
        renderPng(squircleSvg, 32),
        renderPng(fullBleedSvg, 180),
        renderPng(squircleSvg, 192),
        renderPng(squircleSvg, 512),
      ]);

    writeAsset(root, target.ios, iosPng);
    writeAsset(root, target.macos, macPng);
    writeAsset(root, target.universal, univPng);
    writeAsset(root, target.winIco, winIco);
    writeAsset(root, target.webIco, webIco);
    writeAsset(root, target.web16, png16);
    writeAsset(root, target.web32, png32);
    writeAsset(root, target.web180, png180);
    writeAsset(root, target.web192, png192);
    writeAsset(root, target.web512, png512);

    if (target.variant === "prod") {
      writeAsset(
        root,
        "assets/prod/logo.svg",
        buildBrandSvg("prod", { rounded: false, markOnly: true }),
      );
      writeAsset(root, "apps/web/public/favicon.ico", webIco);
      writeAsset(root, "apps/web/public/favicon-16x16.png", png16);
      writeAsset(root, "apps/web/public/favicon-32x32.png", png32);
      writeAsset(root, "apps/web/public/apple-touch-icon.png", png180);
      writeAsset(root, "apps/web/public/icon-192x192.png", png192);
      writeAsset(root, "apps/web/public/icon-512x512.png", png512);
    }
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
