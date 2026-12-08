import {
  LetterEntity,
  allocId,
  createWordParams,
  generateLetterGarden,
  generateSpaceCutBlooms,
  resetElementIdCounter,
} from './garden';
import { GlyphWidthFn, layoutText } from './layout';
import { clamp, lerp, mulberry32, smoothstep } from './math';
import { Palette } from './palettes';
import { CanvasFontId } from './fonts';
import {
  ButterflyRenderState,
  RenderMotionOverrides,
  renderGardenSceneToCanvas,
} from './renderer';
import { buildStoredZip } from './zip';
import { encodeGifFromFrameRendererAsync } from './gif';

export type PosterPresetId =
  | 'breathe'
  | 'grow'
  | 'typed'
  | 'gust'
  | 'reach'
  | 'scatter'
  | 'visitor';

export interface PosterPreset {
  id: PosterPresetId;
  title: string;
  subtitle: string;
  durationSec: number;
}

export const POSTER_PRESETS: PosterPreset[] = [
  { id: 'breathe', title: 'Breathe', subtitle: 'Slow sway · 3s', durationSec: 3 },
  { id: 'grow', title: 'Grow & wither', subtitle: 'Bloom, then back · 6s', durationSec: 6 },
  { id: 'typed', title: 'Typed', subtitle: 'Type, cut, repeat · 5s', durationSec: 5 },
  { id: 'gust', title: 'Gust', subtitle: 'Wind sweeps through · 4s', durationSec: 4 },
  { id: 'reach', title: 'Reach', subtitle: 'Stems follow a light · 6s', durationSec: 6 },
  { id: 'scatter', title: 'Scatter', subtitle: 'Random bloom, fade · 6s', durationSec: 6 },
  { id: 'visitor', title: 'Visitor', subtitle: 'Butterfly drops by · 7s', durationSec: 7 },
];

export interface PosterGarden {
  words: string;
  seed: number;
  S: number;
  letters: LetterEntity[];
  scatterTimes: Map<number, number>;
  poppyAnchors: Array<{ x: number; y: number; radiusPx: number }>;
}

const POSTER_SIZE = 1080;

export function buildPosterGarden(
  words: string,
  seed: number,
  getWidth: GlyphWidthFn
): PosterGarden {
  resetElementIdCounter(10000);
  const cleanWords = words.replace(/\r/g, '').slice(0, 60);
  const chars = Array.from(cleanWords);
  const layout = layoutText(chars, POSTER_SIZE, POSTER_SIZE, getWidth, false);

  const rng = mulberry32(seed);
  let wordId = 1;
  let wordSeed = ((rng() * 0xffffffff) >>> 0) || 1;
  let wordParams = createWordParams(wordSeed);
  let indexInWord = 0;
  let prevLetter: LetterEntity | null = null;

  const letters: LetterEntity[] = [];
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    const target = layout.targets[i];
    if (ch === ' ' || ch === '\n') {
      if (ch === ' ' && prevLetter && !prevLetter.isSpace) {
        generateSpaceCutBlooms(prevLetter, 0);
      }
      const sp: LetterEntity = {
        id: allocId(),
        char: ch,
        isSpace: true,
        wordId,
        wordSeed,
        indexInWord: 0,
        wordParams,
        wS: target.wS,
        createdAt: 0,
        deadAt: null,
        cutAt: null,
        tendrilShownAt: 0,
        tendrilRecoilAt: null,
        isLastInWord: false,
        x: target.x,
        y: target.y,
        targetX: target.x,
        targetY: target.y,
        leanX: 0,
        leanY: 0,
        faceX: 0,
        faceY: 0,
        stems: [],
        tendril: null,
        cutStems: [],
        prevLetterId: null,
      };
      letters.push(sp);
      wordId++;
      wordSeed = ((rng() * 0xffffffff) >>> 0) || wordId;
      wordParams = createWordParams(wordSeed);
      indexInWord = 0;
      prevLetter = null;
      continue;
    }

    if (prevLetter && !prevLetter.isSpace) {
      prevLetter.isLastInWord = false;
    }

    const id = allocId();
    const garden = generateLetterGarden({
      id,
      char: ch,
      wordId,
      wordSeed,
      indexInWord,
      wordParams,
      wS: target.wS,
      prevLetter,
      createdAt: 0,
    });

    const entity: LetterEntity = {
      id,
      char: ch,
      isSpace: false,
      wordId,
      wordSeed,
      indexInWord,
      wordParams,
      wS: target.wS,
      createdAt: 0,
      deadAt: null,
      cutAt: null,
      tendrilShownAt: 0,
      tendrilRecoilAt: null,
      isLastInWord: true,
      x: target.x,
      y: target.y,
      targetX: target.x,
      targetY: target.y,
      leanX: 0,
      leanY: 0,
      faceX: 0,
      faceY: 0,
      stems: garden.stems,
      tendril: garden.tendril,
      cutStems: [],
      prevLetterId: garden.prevLetterId,
    };
    letters.push(entity);
    prevLetter = entity;
    indexInWord++;
  }

  // Compute bounding box of garden + type and scale (up to 1.25x) inside 6% margin (half-size 0.44 * 1080)
  let minX = POSTER_SIZE * 0.5;
  let maxX = POSTER_SIZE * 0.5;
  let minY = POSTER_SIZE * 0.5;
  let maxY = POSTER_SIZE * 0.5;
  let hasBounds = false;
  let S = layout.size;

  const includePt = (px: number, py: number, pad = 0) => {
    if (!hasBounds) {
      minX = px - pad;
      maxX = px + pad;
      minY = py - pad;
      maxY = py + pad;
      hasBounds = true;
    } else {
      minX = Math.min(minX, px - pad);
      maxX = Math.max(maxX, px + pad);
      minY = Math.min(minY, py - pad);
      maxY = Math.max(maxY, py + pad);
    }
  };

  for (const l of letters) {
    if (l.isSpace) continue;
    includePt(l.x - l.wS * S * 0.5, l.y - 0.8 * S);
    includePt(l.x + l.wS * S * 0.5, l.y + 0.18 * S);

    const scanStem = (st: typeof l.stems[0]) => {
      for (const p of st.points) {
        includePt(l.x + p.x * S, l.y + p.y * S);
      }
      if (st.tip.poppy) {
        const end = st.points[st.points.length - 1];
        includePt(
          l.x + end.x * S,
          l.y + end.y * S,
          st.tip.poppy.radiusS * S * 1.15
        );
      }
      if (st.branch) scanStem(st.branch);
    };
    for (const st of l.stems) scanStem(st);
    for (const st of l.cutStems) scanStem(st);
    if (l.isLastInWord && l.tendril) scanStem(l.tendril);
  }

  if (hasBounds) {
    const bw = Math.max(1, maxX - minX);
    const bh = Math.max(1, maxY - minY);
    const maxSpan = POSTER_SIZE * 0.88; // half-size 0.44 * 1080 -> full 0.88 * 1080 (6% margin)
    const fitScale = clamp(Math.min(maxSpan / bw, maxSpan / bh), 0.35, 1.25);

    const cx = (minX + maxX) * 0.5;
    const cy = (minY + maxY) * 0.5;
    const targetCx = POSTER_SIZE * 0.5;
    const targetCy = POSTER_SIZE * 0.5;

    S *= fitScale;
    for (const l of letters) {
      l.x = targetCx + (l.x - cx) * fitScale;
      l.y = targetCy + (l.y - cy) * fitScale;
      l.targetX = l.x;
      l.targetY = l.y;
    }
  }

  // Scatter bloom times (150ms .. 2550ms)
  const scatterTimes = new Map<number, number>();
  const scatterRng = mulberry32(seed + 777);
  for (const l of letters) {
    scatterTimes.set(l.id, 150 + scatterRng() * 2400);
  }

  // Collect poppy anchors sorted left-to-right for Visitor butterfly
  const poppyAnchors: Array<{ x: number; y: number; radiusPx: number }> = [];
  for (const l of letters) {
    if (l.isSpace) continue;
    for (const st of [...l.stems, ...l.cutStems]) {
      if (st.tip.kind === 'poppy' && st.tip.poppy) {
        const end = st.points[st.points.length - 1];
        poppyAnchors.push({
          x: l.x + end.x * S,
          y: l.y + end.y * S,
          radiusPx: st.tip.poppy.radiusS * S,
        });
      }
    }
  }
  poppyAnchors.sort((a, b) => a.x - b.x);

  return {
    words: cleanWords,
    seed,
    S,
    letters,
    scatterTimes,
    poppyAnchors,
  };
}

export function renderPosterFrame(
  ctx: CanvasRenderingContext2D,
  garden: PosterGarden,
  presetId: PosterPresetId,
  palette: Palette,
  loopTimeMs: number,
  reducedMotion: boolean,
  fontStyle: CanvasFontId = 'hibit'
): void {
  const preset = POSTER_PRESETS.find((p) => p.id === presetId) ?? POSTER_PRESETS[0];
  const T = preset.durationSec * 1000;
  const t = ((loopTimeMs % T) + T) % T;
  const S = garden.S;

  const nonSpace = garden.letters.filter((l) => !l.isSpace);
  const n = Math.max(1, nonSpace.length);

  // Reset per-frame lean/face on letters
  for (const l of garden.letters) {
    l.leanX = 0;
    l.leanY = 0;
    l.faceX = 0;
    l.faceY = 0;
  }

  const overrides = new Map<
    number,
    { showAt: number; deadAt: number | null; cutAt: number | null }
  >();
  let sceneNowMs = 10000;
  let reachLight: { x: number; y: number } | null = null;
  let gustProgress: number | undefined;
  let caret:
    | {
        visible: boolean;
        x: number;
        y: number;
        heightScale: number;
        opacity: number;
      }
    | undefined;
  const butterflies: ButterflyRenderState[] = [];

  if (presetId === 'breathe') {
    for (const l of garden.letters) {
      overrides.set(l.id, {
        showAt: -10000,
        deadAt: null,
        cutAt: l.cutStems.length > 0 ? -10000 : null,
      });
    }
  } else if (presetId === 'grow') {
    sceneNowMs = t;
    const step = Math.min(110, 3000 / n);
    const witherStep = Math.min(60, 900 / n);
    let idx = 0;
    let lastWordId = -1;
    let lastWordEndTime = 200;

    // Assign showAt and cutAt
    for (let i = 0; i < garden.letters.length; i++) {
      const l = garden.letters[i];
      if (l.isSpace) {
        // Space cuts previous word
        const prev = garden.letters[i - 1];
        if (prev && !prev.isSpace) {
          const prevOv = overrides.get(prev.id)!;
          prevOv.cutAt = lastWordEndTime + 40;
        }
        overrides.set(l.id, { showAt: lastWordEndTime, deadAt: null, cutAt: null });
        continue;
      }
      const showAt = 200 + idx * step;
      lastWordEndTime = showAt;
      lastWordId = l.wordId;
      overrides.set(l.id, { showAt, deadAt: null, cutAt: null });
      idx++;
    }
    void lastWordId;

    // Wither from 4.2s one by one from end (600ms wither scaled down cleanly)
    let revIdx = 0;
    for (let i = garden.letters.length - 1; i >= 0; i--) {
      const l = garden.letters[i];
      if (l.isSpace) continue;
      const ov = overrides.get(l.id)!;
      ov.deadAt = 4200 + revIdx * witherStep;
      revIdx++;
    }
  } else if (presetId === 'typed') {
    sceneNowMs = t;
    if (t >= 4400) {
      // Blank frame before restart
      ctx.fillStyle = palette.bg;
      ctx.fillRect(0, 0, POSTER_SIZE, POSTER_SIZE);
      return;
    }
    const step = Math.min(85, 3600 / n);
    let idx = 0;
    let caretX = POSTER_SIZE / 2;
    let caretY = POSTER_SIZE / 2;

    for (let i = 0; i < garden.letters.length; i++) {
      const l = garden.letters[i];
      if (l.isSpace) {
        const prev = garden.letters[i - 1];
        const spTime = 300 + idx * step;
        if (prev && !prev.isSpace) {
          overrides.get(prev.id)!.cutAt = spTime;
        }
        overrides.set(l.id, { showAt: spTime, deadAt: null, cutAt: null });
        if (t >= spTime) {
          caretX = l.x + l.wS * S * 0.5 + 0.07 * S;
          caretY = l.y - 0.33 * S;
        }
        idx++;
        continue;
      }
      const showAt = 300 + idx * step;
      overrides.set(l.id, { showAt, deadAt: null, cutAt: null });
      if (t >= showAt) {
        caretX = l.x + l.wS * S * 0.5 + 0.07 * S;
        caretY = l.y - 0.33 * S;
      }
      idx++;
    }

    const blinkOn = Math.floor(t / 400) % 2 === 0;
    caret = {
      visible: true,
      x: caretX,
      y: caretY,
      heightScale: 1,
      opacity: blinkOn ? 1 : 0,
    };
  } else if (presetId === 'gust') {
    gustProgress = lerp(-0.35, 1.55, t / T);
    for (const l of garden.letters) {
      overrides.set(l.id, {
        showAt: -10000,
        deadAt: null,
        cutAt: l.cutStems.length > 0 ? -10000 : null,
      });
    }
  } else if (presetId === 'reach') {
    const phi = (2 * Math.PI * t) / T;
    const lx = 540 + 430 * Math.sin(phi);
    const ly = 540 + 260 * Math.sin(2 * phi);
    reachLight = { x: lx, y: ly };

    for (const l of garden.letters) {
      overrides.set(l.id, {
        showAt: -10000,
        deadAt: null,
        cutAt: l.cutStems.length > 0 ? -10000 : null,
      });
      if (l.isSpace) continue;
      const ax = l.x;
      const ay = l.y - 0.6 * S;
      const dx = lx - ax;
      const dy = ly - ay;
      const d = Math.hypot(dx, dy);
      if (d < 560 && d > 0.001) {
        const s = smoothstep(1 - d / 560);
        l.leanX = (dx / d) * s;
        l.leanY = (dy / d) * s;
        const fs = s * Math.min(1, d / 40);
        l.faceX = (dx / d) * fs;
        l.faceY = (dy / d) * fs;
      }
    }
  } else if (presetId === 'scatter') {
    sceneNowMs = t;
    let revIdx = 0;
    const witherStep = Math.min(60, 900 / n);
    for (let i = garden.letters.length - 1; i >= 0; i--) {
      const l = garden.letters[i];
      if (l.isSpace) {
        overrides.set(l.id, { showAt: 0, deadAt: null, cutAt: null });
        continue;
      }
      const st = garden.scatterTimes.get(l.id) ?? 200;
      overrides.set(l.id, {
        showAt: st,
        deadAt: 4700 + revIdx * witherStep,
        cutAt: l.cutStems.length > 0 ? st + 350 : null,
      });
      revIdx++;
    }
  } else if (presetId === 'visitor') {
    for (const l of garden.letters) {
      overrides.set(l.id, {
        showAt: -10000,
        deadAt: null,
        cutAt: l.cutStems.length > 0 ? -10000 : null,
      });
    }

    const anchors = garden.poppyAnchors;
    const p1 =
      anchors.length > 0
        ? anchors[Math.floor((anchors.length - 1) * 0.25)]
        : { x: 340, y: 420, radiusPx: 0.24 * S };
    const p2 =
      anchors.length > 0
        ? anchors[Math.floor((anchors.length - 1) * 0.75)]
        : { x: 740, y: 420, radiusPx: 0.24 * S };

    const t1x = p1.x;
    const t1y = p1.y - 0.55 * p1.radiusPx;
    const t2x = p2.x;
    const t2y = p2.y - 0.55 * p2.radiusPx;
    const tSec = t / 1000;
    const sizePx = Math.max(14, 0.15 * S);

    let bx = -60;
    let by = 520;
    let tilt = 0;
    let open = 0.5;

    if (tSec < 1.8) {
      // 0..1.8s arc from left
      const u = smoothstep(tSec / 1.8);
      bx = lerp(-50, t1x, u);
      by = lerp(520, t1y, u) - Math.sin(Math.PI * u) * 180;
      tilt = 0.35 * (1 - u);
      open = Math.abs(Math.cos(17 * tSec));
    } else if (tSec < 3.4) {
      // Perch on p1 until 3.4s (flap 2.4..2.8s)
      bx = t1x;
      by = t1y;
      tilt = 0;
      if (tSec >= 2.4 && tSec <= 2.8) {
        open = Math.abs(Math.cos(17 * tSec));
      } else {
        open = 0.25 + 0.15 * Math.sin(3 * tSec);
      }
    } else if (tSec < 4.6) {
      // Hop to p2 (3.4..4.6s)
      const u = smoothstep((tSec - 3.4) / 1.2);
      bx = lerp(t1x, t2x, u);
      by = lerp(t1y, t2y, u) - Math.sin(Math.PI * u) * 120;
      tilt = 0.3 * Math.sin(Math.PI * u);
      open = Math.abs(Math.cos(17 * tSec));
    } else if (tSec < 5.6) {
      // Rest on p2 (flap 5.0..5.3s)
      bx = t2x;
      by = t2y;
      tilt = 0;
      if (tSec >= 5.0 && tSec <= 5.3) {
        open = Math.abs(Math.cos(17 * tSec));
      } else {
        open = 0.25 + 0.15 * Math.sin(3 * tSec);
      }
    } else {
      // Fly out to top right (5.6..7.0s)
      const u = smoothstep((tSec - 5.6) / 1.4);
      bx = lerp(t2x, POSTER_SIZE + 80, u);
      by = lerp(t2y, -80, u) - Math.sin(Math.PI * u) * 80;
      tilt = 0.4;
      open = Math.abs(Math.cos(17 * tSec));
    }

    butterflies.push({
      id: 99001,
      x: bx,
      y: by,
      tilt,
      open,
      sizePx,
    });
  }

  const motion: RenderMotionOverrides = {
    mode: presetId,
    loopTimeMs: t,
    loopDurationMs: T,
    gustProgress,
    reachLight,
    letterTimeOverrides: overrides,
  };

  renderGardenSceneToCanvas(ctx, {
    width: POSTER_SIZE,
    height: POSTER_SIZE,
    palette,
    fontStyle,
    S,
    nowMs: sceneNowMs,
    reducedMotion,
    letters: garden.letters,
    plantedPoppies: [],
    butterflies,
    caret,
    motion,
  });
}

export async function exportPosterFramesZip(
  garden: PosterGarden,
  preset: PosterPreset,
  palette: Palette,
  reducedMotion: boolean,
  onProgress: (text: string) => void,
  fontStyle: CanvasFontId = 'hibit',
  formatProgress?: (done: number, total: number) => string
): Promise<{ blob: Blob; filename: string; frameCount: number }> {
  const fps = 30;
  const totalFrames = Math.round(preset.durationSec * fps);
  const canvas = document.createElement('canvas');
  canvas.width = POSTER_SIZE;
  canvas.height = POSTER_SIZE;
  const ctx = canvas.getContext('2d')!;

  const entries: Array<{ name: string; data: Uint8Array }> = [];
  for (let i = 0; i < totalFrames; i++) {
    const tMs = (i / fps) * 1000;
    renderPosterFrame(ctx, garden, preset.id, palette, tMs, reducedMotion, fontStyle);
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('toBlob failed'))), 'image/png');
    });
    const buf = new Uint8Array(await blob.arrayBuffer());
    const frameNum = String(i + 1).padStart(4, '0');
    entries.push({ name: `frame-${frameNum}.png`, data: buf });
    if (i % 5 === 0 || i === totalFrames - 1) {
      onProgress(
        formatProgress
          ? formatProgress(i + 1, totalFrames)
          : `Rendering PNG ${i + 1}/${totalFrames}...`
      );
    }
  }

  const zipBytes = buildStoredZip(entries);
  const slugWords =
    garden.words
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'garden';
  const filename = `letterbloom-${slugWords}-${preset.id}-frames.zip`;
  return {
    blob: new Blob([zipBytes.buffer as ArrayBuffer], { type: 'application/zip' }),
    filename,
    frameCount: totalFrames,
  };
}

export function detectSupportedVideoFormat(): {
  mimeType: string;
  ext: 'mp4' | 'webm';
} | null {
  if (typeof MediaRecorder === 'undefined') return null;
  const mp4Mimes = [
    'video/mp4;codecs=avc1.42E01E',
    'video/mp4;codecs=avc1',
    'video/mp4',
  ];
  for (const m of mp4Mimes) {
    if (MediaRecorder.isTypeSupported(m)) {
      return { mimeType: m, ext: 'mp4' };
    }
  }
  const webmMimes = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
  for (const m of webmMimes) {
    if (MediaRecorder.isTypeSupported(m)) {
      return { mimeType: m, ext: 'webm' };
    }
  }
  return null;
}

export async function exportPosterVideo(
  garden: PosterGarden,
  preset: PosterPreset,
  palette: Palette,
  reducedMotion: boolean,
  onProgress: (text: string) => void,
  fontStyle: CanvasFontId = 'hibit',
  formatProgress?: (ext: string, done: number, total: number) => string,
  unsupportedMessage = 'Video recording is not supported in this browser.'
): Promise<{ blob: Blob; filename: string; ext: 'mp4' | 'webm'; frameCount: number }> {
  const fps = 30;
  const totalFrames = Math.round(preset.durationSec * fps);
  const canvas = document.createElement('canvas');
  canvas.width = POSTER_SIZE;
  canvas.height = POSTER_SIZE;
  const ctx = canvas.getContext('2d')!;

  const format = detectSupportedVideoFormat();
  if (!format) {
    throw new Error(unsupportedMessage);
  }
  const { mimeType, ext } = format;

  const stream = canvas.captureStream(fps);
  const recorder = new MediaRecorder(stream, {
    mimeType,
    videoBitsPerSecond: 14_000_000,
  });

  const chunks: BlobPart[] = [];
  recorder.ondataavailable = (e) => {
    if (e.data && e.data.size > 0) chunks.push(e.data);
  };

  const stopped = new Promise<Blob>((resolve) => {
    recorder.onstop = () => {
      resolve(new Blob(chunks, { type: mimeType }));
    };
  });

  // Render frame 0 before starting
  renderPosterFrame(ctx, garden, preset.id, palette, 0, reducedMotion, fontStyle);
  recorder.start();

  const frameDelayMs = 1000 / fps;
  for (let i = 0; i < totalFrames; i++) {
    const tMs = (i / fps) * 1000;
    renderPosterFrame(ctx, garden, preset.id, palette, tMs, reducedMotion, fontStyle);
    onProgress(
      formatProgress
        ? formatProgress(ext, i + 1, totalFrames)
        : `Recording ${ext.toUpperCase()} ${i + 1}/${totalFrames}...`
    );
    await new Promise((r) => setTimeout(r, frameDelayMs));
  }

  recorder.stop();
  const blob = await stopped;
  const slugWords =
    garden.words
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'garden';
  return {
    blob,
    filename: `letterbloom-${slugWords}-${preset.id}.${ext}`,
    ext,
    frameCount: totalFrames,
  };
}

export type PosterGifSize = 540 | 1080;

export async function exportPosterGif(
  garden: PosterGarden,
  preset: PosterPreset,
  palette: Palette,
  reducedMotion: boolean,
  onProgress: (text: string) => void,
  fontStyle: CanvasFontId = 'hibit',
  formatProgress?: (done: number, total: number) => string,
  gifSize: PosterGifSize = 540
): Promise<{ blob: Blob; filename: string; frameCount: number }> {
  const fps = 20;
  const delayMs = 1000 / fps; // 50ms -> exact 5 centiseconds
  const totalFrames = Math.max(1, Math.round(preset.durationSec * fps));

  const srcCanvas = document.createElement('canvas');
  srcCanvas.width = POSTER_SIZE;
  srcCanvas.height = POSTER_SIZE;
  const srcCtx = srcCanvas.getContext('2d', {
    willReadFrequently: gifSize === POSTER_SIZE,
  })!;

  const gifCanvas =
    gifSize === POSTER_SIZE ? null : document.createElement('canvas');
  if (gifCanvas) {
    gifCanvas.width = gifSize;
    gifCanvas.height = gifSize;
  }
  const gifCtx = gifCanvas
    ? gifCanvas.getContext('2d', { willReadFrequently: true })!
    : null;
  if (gifCtx) {
    gifCtx.imageSmoothingEnabled = false;
  }

  const gifBytes = await encodeGifFromFrameRendererAsync({
    width: gifSize,
    height: gifSize,
    delayMs,
    repeat: 0,
    totalFrames,
    renderFrameRgba: (frameIdx) => {
      const tMs = (frameIdx / fps) * 1000;
      renderPosterFrame(srcCtx, garden, preset.id, palette, tMs, reducedMotion, fontStyle);
      if (gifCtx) {
        gifCtx.clearRect(0, 0, gifSize, gifSize);
        gifCtx.drawImage(srcCanvas, 0, 0, gifSize, gifSize);
        return gifCtx.getImageData(0, 0, gifSize, gifSize).data;
      }
      return srcCtx.getImageData(0, 0, POSTER_SIZE, POSTER_SIZE).data;
    },
    onProgress: (done, total) => {
      onProgress(
        formatProgress ? formatProgress(done, total) : `Encoding GIF ${done}/${total}...`
      );
    },
  });

  const slugWords =
    garden.words
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'garden';
  const resTag = gifSize === 1080 ? '-1080p' : '';
  return {
    blob: new Blob([gifBytes.buffer as ArrayBuffer], { type: 'image/gif' }),
    filename: `letterbloom-${slugWords}-${preset.id}${resTag}.gif`,
    frameCount: totalFrames,
  };
}
