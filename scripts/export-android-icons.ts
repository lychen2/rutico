#!/usr/bin/env node
// @effect-diagnostics nodeBuiltinImport:off - One-shot icon asset generator renders Android Muteki assets cleanly.

// Android masks a 72dp safe area inside 108dp; full-bleed backgrounds and a separate mark avoid double silhouettes/cropping.

import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import sharp from "sharp";

type IconVariant = "dev" | "nightly" | "prod";

const ADAPTIVE_CANVAS = 432;
const LEGACY_CANVAS = 1024;
const SPLASH_CANVAS = 1152;
const SVG_DENSITY = 320;
const OUTPUT_DIRECTORY = "apps/mobile/assets";

// C2-a ("三段平云" / Muteki) geometry on a 128×128 canvas (centered at 64, 62.5 across 25..103 × 23.3..101.7 -> 78×78.4).
const M_PEAKS_PATH =
  "M31 61.5V28.8C31 25.8 33.5 23.3 36.5 23.3H38.5C40.5 23.3 42.3 24.3 43.4 25.9L64 48.2L84.6 25.9C85.7 24.3 87.5 23.3 89.5 23.3H91.5C94.5 23.3 97 25.8 97 28.8V61.5C97 63.2 95.7 64.5 94 64.5H86.5C84.8 64.5 83.5 63.2 83.5 61.5V42.8L68 59.3C65.8 61.6 62.2 61.6 60 59.3L44.5 42.8V61.5C44.5 63.2 43.2 64.5 41.5 64.5H34C32.3 64.5 31 63.2 31 61.5Z";
const WAVE_PATH =
  "M40 86.2 H84.5 C87.4 86.2 89.1 89.3 87.6 91.8 L83.8 98.2 C82.5 100.4 80.1 101.7 77.6 101.7 H54 C51.9 101.7 50.5 99.6 51.4 97.7 C52 96.5 53.2 95.8 54.6 95.8 H77.2 L79.8 91.6 H40 C38.5 91.6 37.3 90.4 37.3 88.9 C37.3 87.4 38.5 86.2 40 86.2 Z";

const PALETTES: Record<
  IconVariant,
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
  }
> = {
  prod: {
    bgStart: "#28223C",
    bgMid: "#171326",
    bgEnd: "#0D0A16",
    glowPrimary: "#9E85F5",
    glowSecondary: "#EC96B8",
    peaksStart: "#FAF7FF",
    peaksMid: "#C6B6FB",
    peaksEnd: "#EAA3C7",
    cloudStart: "#9B84F2",
    cloudMid: "#F1E7FF",
    cloudEnd: "#FAD49B",
    waveStart: "#9A82EE",
    waveMid: "#DF9FD0",
    waveEnd: "#F8D29D",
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
  },
  nightly: {
    bgStart: "#36214D",
    bgMid: "#221336",
    bgEnd: "#130B20",
    glowPrimary: "#C77DFF",
    glowSecondary: "#FF75A0",
    peaksStart: "#FFF2FF",
    peaksMid: "#D89EFF",
    peaksEnd: "#FF9EC4",
    cloudStart: "#B97AFF",
    cloudMid: "#F8E8FF",
    cloudEnd: "#FFE099",
    waveStart: "#B46EFF",
    waveMid: "#F58CC4",
    waveEnd: "#FFD58A",
  },
};

export class AndroidIconRenderError extends Schema.TaggedError<AndroidIconRenderError>()(
  "AndroidIconRenderError",
  { layer: Schema.String, cause: Schema.Defect() },
) {}

const canvasSvg = (size: number, inner: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" fill="none">${inner}</svg>`;

const rasterize = (layer: string, svg: string, width: number, height = width) =>
  Effect.tryPromise({
    try: () =>
      sharp(Buffer.from(svg), { density: SVG_DENSITY }).resize(width, height).png().toBuffer(),
    catch: (cause) => new AndroidIconRenderError({ layer, cause }),
  });

const composite = (
  layer: string,
  base: Buffer,
  overlays: ReadonlyArray<{ input: Buffer; left?: number; top?: number }>,
) =>
  Effect.tryPromise({
    try: () =>
      sharp(base)
        .composite([...overlays])
        .png()
        .toBuffer(),
    catch: (cause) => new AndroidIconRenderError({ layer, cause }),
  });

function markTransform(size: number, fraction: number): string {
  const scale = (size * fraction) / 78.4;
  const tx = size / 2 - 64 * scale;
  const ty = size / 2 - 62.5 * scale;
  return `translate(${tx.toFixed(3)} ${ty.toFixed(3)}) scale(${scale.toFixed(4)})`;
}

function renderColorForeground(size: number, variant: IconVariant = "prod", fraction = 0.5) {
  const p = PALETTES[variant];
  const id = `muteki-android-${variant}`;
  const transform = markTransform(size, fraction);
  const svg = canvasSvg(
    size,
    `<defs>
      <linearGradient id="${id}-peaks" x1="28" y1="22" x2="100" y2="64" gradientUnits="userSpaceOnUse">
        <stop stop-color="${p.peaksStart}"/>
        <stop offset="0.5" stop-color="${p.peaksMid}"/>
        <stop offset="1" stop-color="${p.peaksEnd}"/>
      </linearGradient>
      <linearGradient id="${id}-cloud" x1="24" y1="74" x2="104" y2="74" gradientUnits="userSpaceOnUse">
        <stop stop-color="${p.cloudStart}" stop-opacity="0.86"/>
        <stop offset="0.5" stop-color="${p.cloudMid}" stop-opacity="0.98"/>
        <stop offset="1" stop-color="${p.cloudEnd}" stop-opacity="0.92"/>
      </linearGradient>
      <linearGradient id="${id}-wave" x1="34" y1="86" x2="94" y2="104" gradientUnits="userSpaceOnUse">
        <stop stop-color="${p.waveStart}" stop-opacity="0.88"/>
        <stop offset="0.55" stop-color="${p.waveMid}" stop-opacity="0.92"/>
        <stop offset="1" stop-color="${p.waveEnd}" stop-opacity="0.86"/>
      </linearGradient>
    </defs>
    <g transform="${transform}">
      <path d="${M_PEAKS_PATH}" fill="url(#${id}-peaks)"/>
      <rect x="25" y="72.5" width="22" height="5.8" rx="2.9" fill="url(#${id}-cloud)" fill-opacity="0.82"/>
      <rect x="52" y="71.2" width="24" height="6.4" rx="3.2" fill="url(#${id}-cloud)"/>
      <rect x="81" y="72.5" width="22" height="5.8" rx="2.9" fill="url(#${id}-cloud)" fill-opacity="0.82"/>
      <path d="${WAVE_PATH}" fill="url(#${id}-wave)"/>
      <rect x="38" y="96" width="9" height="5.2" rx="2.6" fill="url(#${id}-wave)" fill-opacity="0.55"/>
    </g>`,
  );
  return rasterize(`${variant}-foreground`, svg, size);
}

function renderMonochromeMark(layer: string, size: number, fraction: number) {
  const svg = canvasSvg(
    size,
    `<g transform="${markTransform(size, fraction)}">
      <path d="${M_PEAKS_PATH}" fill="#ffffff"/>
      <rect x="25" y="72.5" width="22" height="5.8" rx="2.9" fill="#ffffff" fill-opacity="0.65"/>
      <rect x="52" y="71.2" width="24" height="6.4" rx="3.2" fill="#ffffff" fill-opacity="0.88"/>
      <rect x="81" y="72.5" width="22" height="5.8" rx="2.9" fill="#ffffff" fill-opacity="0.65"/>
      <path d="${WAVE_PATH}" fill="#ffffff" fill-opacity="0.82"/>
      <rect x="38" y="96" width="9" height="5.2" rx="2.6" fill="#ffffff" fill-opacity="0.5"/>
    </g>`,
  );
  return rasterize(layer, svg, size);
}

function renderBackground(variant: IconVariant, size: number) {
  const p = PALETTES[variant];
  return rasterize(
    `${variant}-background`,
    canvasSvg(
      size,
      `<defs>
        <linearGradient id="bg-${variant}" x1="0" y1="0" x2="${size}" y2="${size}" gradientUnits="userSpaceOnUse">
          <stop stop-color="${p.bgStart}"/>
          <stop offset="0.55" stop-color="${p.bgMid}"/>
          <stop offset="1" stop-color="${p.bgEnd}"/>
        </linearGradient>
        <radialGradient id="g1-${variant}" cx="0.22" cy="0.16" r="0.68">
          <stop stop-color="${p.glowPrimary}" stop-opacity="0.26"/>
          <stop offset="1" stop-color="${p.glowPrimary}" stop-opacity="0"/>
        </radialGradient>
        <radialGradient id="g2-${variant}" cx="0.84" cy="0.86" r="0.62">
          <stop stop-color="${p.glowSecondary}" stop-opacity="0.20"/>
          <stop offset="1" stop-color="${p.glowSecondary}" stop-opacity="0"/>
        </radialGradient>
      </defs>
      <rect width="${size}" height="${size}" fill="url(#bg-${variant})"/>
      <rect width="${size}" height="${size}" fill="url(#g1-${variant})"/>
      <rect width="${size}" height="${size}" fill="url(#g2-${variant})"/>`,
    ),
    size,
  );
}

const renderSplashIcon = Effect.fn("androidIcons.renderSplashIcon")(function* (
  variant: IconVariant,
) {
  const background = yield* renderBackground(variant, SPLASH_CANVAS);
  const foreground = yield* renderColorForeground(SPLASH_CANVAS, variant, 0.56);
  const medallion = yield* composite(`${variant}-splash-medallion`, background, [
    { input: foreground },
  ]);
  const center = SPLASH_CANVAS / 2;
  const radius = 330;
  const circleMask = canvasSvg(
    SPLASH_CANVAS,
    `<circle cx="${center}" cy="${center}" r="${radius}" fill="#ffffff"/>`,
  );
  return yield* Effect.tryPromise({
    try: () =>
      sharp(medallion)
        .composite([{ input: Buffer.from(circleMask), blend: "dest-in" }])
        .png()
        .toBuffer(),
    catch: (cause) => new AndroidIconRenderError({ layer: `${variant}-splash-mask`, cause }),
  });
});

const exportAndroidIcons = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const repositoryRoot = path.resolve(import.meta.dirname, "..");

  const prodBackground = yield* renderBackground("prod", LEGACY_CANVAS);
  const prodLegacyForeground = yield* renderColorForeground(LEGACY_CANVAS, "prod", 0.64);
  const legacyIcon = yield* composite("android-legacy-icon", prodBackground, [
    { input: prodLegacyForeground },
  ]);

  const outputs = [
    ["android-icon-foreground.png", yield* renderColorForeground(ADAPTIVE_CANVAS, "prod", 0.5)],
    ["android-legacy-icon.png", legacyIcon],
    ["android-icon-background-prod.png", yield* renderBackground("prod", ADAPTIVE_CANVAS)],
    ["android-icon-background-dev.png", yield* renderBackground("dev", ADAPTIVE_CANVAS)],
    ["android-icon-background-nightly.png", yield* renderBackground("nightly", ADAPTIVE_CANVAS)],
    [
      "android-icon-mark.png",
      yield* renderMonochromeMark("android-icon-mark", ADAPTIVE_CANVAS, 0.48),
    ],
    [
      "android-notification-icon.png",
      yield* renderMonochromeMark("android-notification-icon", 96, 0.72),
    ],
    ["android-splash-icon-dev.png", yield* renderSplashIcon("dev")],
    ["android-splash-icon-nightly.png", yield* renderSplashIcon("nightly")],
    ["android-splash-icon-prod.png", yield* renderSplashIcon("prod")],
  ] as const;
  for (const [name, contents] of outputs) {
    yield* fs.writeFile(path.join(repositoryRoot, OUTPUT_DIRECTORY, name), contents);
    yield* Console.log(`wrote ${OUTPUT_DIRECTORY}/${name}`);
  }
});

if (import.meta.main) {
  exportAndroidIcons.pipe(Effect.provide(NodeServices.layer), NodeRuntime.runMain);
}
