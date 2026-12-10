// Muteki S3 Optical Twilight Prism Canvas 2D renderer — pure optical glass refraction,
// velocity-driven spectral dispersion, Fresnel rim highlights, and velvety focus blooms.

const OPTICAL_STORY_BEATS = [
  "Still twilight · quiet mist",
  "Lavender haze · soft clarity",
  "Dusk rose · balanced focus",
  "Amber horizon · deep lucidity",
  "Lucid zenith · full brilliance",
] as const;

export type OpticalStoryBeat = (typeof OPTICAL_STORY_BEATS)[number];

export const OPTICAL_STORY_ZH: Readonly<Record<OpticalStoryBeat, string>> = {
  "Still twilight · quiet mist": "静夜初眠 · 微光沉息",
  "Lavender haze · soft clarity": "轻雾流岚 · 从容思绪",
  "Dusk rose · balanced focus": "暮樱映水 · 柔光平衡",
  "Amber horizon · deep lucidity": "晓梦流金 · 深度推演",
  "Lucid zenith · full brilliance": "澄明入梦 · 倾尽推演",
};

export interface OpticalFocusPulse {
  readonly idx: number;
  readonly born: number;
  readonly rgb: readonly [number, number, number];
}

const ACCENTS: ReadonlyArray<readonly [number, number, number]> = [
  [138, 124, 206],
  [174, 154, 246],
  [224, 162, 208],
  [242, 198, 148],
  [250, 232, 194],
];

const clamp01 = (value: number) => (value < 0 ? 0 : value > 1 ? 1 : value);

export function sampleOpticalRgb(ratio: number): readonly [number, number, number] {
  const scaled = clamp01(ratio) * (ACCENTS.length - 1);
  const idx = Math.min(ACCENTS.length - 2, Math.floor(scaled));
  const f = scaled - idx;
  const a = ACCENTS[idx]!;
  const b = ACCENTS[idx + 1]!;
  return [
    Math.round(a[0] + (b[0] - a[0]) * f),
    Math.round(a[1] + (b[1] - a[1]) * f),
    Math.round(a[2] + (b[2] - a[2]) * f),
  ];
}

export function opticalRgbCss(rgb: readonly [number, number, number], alpha = 1): string {
  return alpha >= 1
    ? `rgb(${rgb[0]},${rgb[1]},${rgb[2]})`
    : `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${alpha})`;
}

export function sampleOpticalAccent(ratio: number): string {
  return opticalRgbCss(sampleOpticalRgb(ratio));
}

export function opticalStoryAtRatio(ratio: number): OpticalStoryBeat {
  const index = Math.min(
    OPTICAL_STORY_BEATS.length - 1,
    Math.max(0, Math.round(clamp01(ratio) * (OPTICAL_STORY_BEATS.length - 1))),
  );
  return OPTICAL_STORY_BEATS[index]!;
}

export function drawMutekiOpticalScene(
  ctx: CanvasRenderingContext2D,
  input: {
    readonly width: number;
    readonly height: number;
    readonly dpr: number;
    readonly ratio: number;
    readonly nx: number;
    readonly velocity: number;
    readonly dispersion: number;
    readonly dragging: boolean;
    readonly hoverX: number | null;
    readonly stopXs: readonly number[];
    readonly focusPulses: readonly OpticalFocusPulse[];
    readonly elapsed: number;
    readonly isLight: boolean;
  },
): void {
  const {
    width: w,
    height: h,
    dpr,
    ratio: r,
    nx,
    velocity,
    dispersion,
    dragging,
    hoverX,
    stopXs,
    focusPulses,
    elapsed,
    isLight,
  } = input;

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);

  const accent = sampleOpticalRgb(r);
  const cy = h * 0.5;

  // 1. Calm nocturnal-to-dawn optical glass substrate
  const sky = ctx.createLinearGradient(0, 0, w, 0);
  if (isLight) {
    sky.addColorStop(0, "#ede9f7");
    sky.addColorStop(0.4, "#f1ebf8");
    sky.addColorStop(0.75, "#f7edf4");
    sky.addColorStop(1, "#fbf2e7");
  } else {
    sky.addColorStop(0, "#141024");
    sky.addColorStop(0.36, "#211938");
    sky.addColorStop(0.72, "#34213e");
    sky.addColorStop(1, "#442e3d");
  }
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);

  // 2. Smooth transmitted optical light field up to the crystal prism
  const fillGrad = ctx.createLinearGradient(0, 0, Math.max(24, nx + 20), 0);
  fillGrad.addColorStop(0, opticalRgbCss(ACCENTS[0]!, isLight ? 0.14 : 0.2));
  fillGrad.addColorStop(0.55, opticalRgbCss(sampleOpticalRgb(r * 0.65), isLight ? 0.26 : 0.36));
  fillGrad.addColorStop(1, opticalRgbCss(accent, isLight ? 0.42 : 0.52));
  ctx.fillStyle = fillGrad;
  ctx.fillRect(0, 0, nx + 2, h);

  // 3. Pure optical glass refraction sheen + spectral dispersion + Fresnel rim highlights
  ctx.save();
  ctx.globalCompositeOperation = isLight ? "source-over" : "screen";

  // Curved optical refraction lobe trailing subtly behind the prism
  const lobeX = nx - 18 - velocity * 22;
  const lobeGrad = ctx.createRadialGradient(lobeX, cy - 3, 2, lobeX, cy, 56);
  lobeGrad.addColorStop(0, opticalRgbCss(accent, isLight ? 0.18 : 0.22));
  lobeGrad.addColorStop(
    0.5,
    opticalRgbCss(sampleOpticalRgb(Math.max(0, r - 0.18)), isLight ? 0.08 : 0.1),
  );
  lobeGrad.addColorStop(1, opticalRgbCss(accent, 0));
  ctx.fillStyle = lobeGrad;
  ctx.fillRect(0, 0, w, h);

  // Angled beveled glass sheen plane gliding smoothly with the prism
  const beamSpan = 36 + dispersion * 18;
  ctx.save();
  ctx.translate(nx - 10, cy);
  ctx.transform(1, 0, -0.45, 1, 0, 0);
  const sheenGrad = ctx.createLinearGradient(-beamSpan, 0, beamSpan, 0);
  sheenGrad.addColorStop(0, "rgba(255,255,255,0)");
  sheenGrad.addColorStop(0.35, opticalRgbCss([178, 162, 250], isLight ? 0.1 : 0.11));
  sheenGrad.addColorStop(0.55, isLight ? "rgba(255,255,255,0.22)" : "rgba(255,250,244,0.14)");
  sheenGrad.addColorStop(0.75, opticalRgbCss([252, 214, 158], isLight ? 0.1 : 0.11));
  sheenGrad.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = sheenGrad;
  ctx.fillRect(-beamSpan, -h, beamSpan * 2, h * 2);
  ctx.restore();

  // Chromatic dispersion fringes (violet left, champagne-amber right) widening with glide velocity
  const disp = 3 + dispersion * 11;
  const dispAlpha = (0.22 + dispersion * 0.34) * (isLight ? 0.68 : 1);

  const violetFringe = ctx.createRadialGradient(nx - disp, cy, 0, nx - disp, cy, 22 + disp);
  violetFringe.addColorStop(0, `rgba(146, 134, 255, ${dispAlpha.toFixed(3)})`);
  violetFringe.addColorStop(1, "rgba(146, 134, 255, 0)");
  ctx.fillStyle = violetFringe;
  ctx.fillRect(nx - 48, 0, 96, h);

  const amberFringe = ctx.createRadialGradient(nx + disp, cy, 0, nx + disp, cy, 22 + disp);
  amberFringe.addColorStop(0, `rgba(255, 212, 154, ${dispAlpha.toFixed(3)})`);
  amberFringe.addColorStop(1, "rgba(255, 212, 154, 0)");
  ctx.fillStyle = amberFringe;
  ctx.fillRect(nx - 48, 0, 96, h);

  // Calm optical horizon hairline + anamorphic horizontal lens flare
  ctx.strokeStyle = isLight ? "rgba(76, 60, 128, 0.11)" : "rgba(255, 246, 236, 0.11)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, cy);
  ctx.lineTo(w, cy);
  ctx.stroke();

  const flareW = (dragging ? 84 : 58) + dispersion * 48;
  const flareGrad = ctx.createLinearGradient(nx - flareW, cy, nx + flareW, cy);
  flareGrad.addColorStop(0, opticalRgbCss(accent, 0));
  flareGrad.addColorStop(0.28, opticalRgbCss([164, 150, 248], isLight ? 0.22 : 0.28));
  flareGrad.addColorStop(0.5, isLight ? "rgba(255, 252, 248, 0.88)" : "rgba(255, 250, 244, 0.90)");
  flareGrad.addColorStop(0.72, opticalRgbCss([252, 214, 160], isLight ? 0.24 : 0.3));
  flareGrad.addColorStop(1, opticalRgbCss(accent, 0));
  ctx.strokeStyle = flareGrad;
  ctx.lineWidth = dragging ? 1.7 : 1.3;
  ctx.beginPath();
  ctx.moveTo(nx - flareW, cy);
  ctx.lineTo(nx + flareW, cy);
  ctx.stroke();

  // Velvety optical bokeh focus blooms on stop crossing/arrival
  for (const fp of focusPulses) {
    const tNorm = (elapsed - fp.born) / 0.65;
    if (tNorm < 0 || tNorm >= 1) continue;
    const ease = 1 - Math.pow(1 - tNorm, 3);
    const fx = stopXs[fp.idx] ?? nx;
    const rad = 10 + ease * 26;
    const alpha = (1 - tNorm) * (isLight ? 0.34 : 0.42);
    const fg = ctx.createRadialGradient(fx, cy, 0, fx, cy, rad);
    fg.addColorStop(0, `rgba(255, 250, 244, ${(alpha * 0.95).toFixed(3)})`);
    fg.addColorStop(0.42, opticalRgbCss(fp.rgb, alpha * 0.65));
    fg.addColorStop(1, opticalRgbCss(fp.rgb, 0));
    ctx.fillStyle = fg;
    ctx.fillRect(fx - rad, 0, rad * 2, h);
  }

  // Moving Fresnel top & bottom curved glass edge highlights
  const rimCenter = hoverX !== null && !dragging ? nx * 0.65 + hoverX * 0.35 : nx;
  const topRim = ctx.createLinearGradient(rimCenter - 72, 0, rimCenter + 72, 0);
  topRim.addColorStop(0, "rgba(255, 255, 255, 0)");
  topRim.addColorStop(0.5, isLight ? "rgba(255, 255, 255, 0.80)" : "rgba(255, 252, 246, 0.50)");
  topRim.addColorStop(1, "rgba(255, 255, 255, 0)");
  ctx.fillStyle = topRim;
  ctx.fillRect(rimCenter - 72, 0, 144, 1.5);

  const botRim = ctx.createLinearGradient(nx - 48, 0, nx + 48, 0);
  botRim.addColorStop(0, opticalRgbCss(accent, 0));
  botRim.addColorStop(0.5, opticalRgbCss(accent, isLight ? 0.32 : 0.38));
  botRim.addColorStop(1, opticalRgbCss(accent, 0));
  ctx.fillStyle = botRim;
  ctx.fillRect(nx - 48, h - 1.5, 96, 1.5);

  ctx.restore();

  // 4. Stop dots aligned 1:1 with the centers of the radio buttons underneath
  const stopCount = stopXs.length;
  const activeIdx = stopCount > 1 ? Math.round(r * (stopCount - 1)) : 0;
  for (let i = 0; i < stopCount; i++) {
    const dx = stopXs[i]!;
    const dist = Math.abs(dx - nx);
    const prox = Math.max(0, 1 - dist / 44);
    const lit = i <= activeIdx;
    const dotAlpha = Math.min(0.95, (lit ? 0.5 : 0.22) + prox * 0.44);
    ctx.fillStyle = isLight
      ? `rgba(60, 44, 112, ${dotAlpha.toFixed(2)})`
      : `rgba(255, 248, 238, ${dotAlpha.toFixed(2)})`;
    ctx.beginPath();
    ctx.arc(dx, cy, 1.3 + prox * 0.75, 0, Math.PI * 2);
    ctx.fill();
  }
}
