import * as gifencNs from 'gifenc';
import type { PaletteColor } from 'gifenc';

const gifencMod = (
  'GIFEncoder' in gifencNs && typeof gifencNs.GIFEncoder === 'function'
    ? gifencNs
    : (gifencNs as unknown as { default: typeof gifencNs }).default
);
const { GIFEncoder, applyPalette, quantize } = gifencMod;

export interface GifEncodeOptions {
  width: number;
  height: number;
  delayMs: number;
  repeat?: number;
}

function collectExactPaletteIfSmall(
  frames: ReadonlyArray<Uint8ClampedArray>
): { palette: PaletteColor[]; colorToIndex: Map<number, number> } | null {
  const colorToIndex = new Map<number, number>();
  const palette: PaletteColor[] = [];

  for (let f = 0; f < frames.length; f++) {
    const rgba = frames[f];
    for (let i = 0; i < rgba.length; i += 4) {
      const key = (rgba[i] << 16) | (rgba[i + 1] << 8) | rgba[i + 2];
      if (!colorToIndex.has(key)) {
        if (palette.length >= 256) {
          return null;
        }
        colorToIndex.set(key, palette.length);
        palette.push([rgba[i], rgba[i + 1], rgba[i + 2]]);
      }
    }
  }

  if (palette.length === 0) {
    palette.push([0, 0, 0], [0, 0, 0]);
  } else if (palette.length === 1) {
    palette.push([palette[0][0], palette[0][1], palette[0][2]]);
  }

  return { palette, colorToIndex };
}

function buildQuantizedGlobalPalette(
  frames: ReadonlyArray<Uint8ClampedArray>
): PaletteColor[] {
  const sampleCount = Math.min(6, frames.length);
  const frameLen = frames[0]?.length ?? 0;
  const maxSampleBytes = 640 * 640 * 4;
  const stridePixels = Math.max(
    1,
    Math.ceil((frameLen * sampleCount) / maxSampleBytes)
  );

  const chunks: number[] = [];
  for (let s = 0; s < sampleCount; s++) {
    const fIdx =
      sampleCount === 1
        ? 0
        : Math.round((s * (frames.length - 1)) / (sampleCount - 1));
    const rgba = frames[fIdx];
    for (let i = 0; i < rgba.length; i += 4 * stridePixels) {
      chunks.push(rgba[i], rgba[i + 1], rgba[i + 2], 255);
    }
  }

  const sampleRgba = new Uint8Array(chunks);
  const palette = quantize(sampleRgba, 256, { format: 'rgb565' });
  while (palette.length < 2) {
    palette.push([0, 0, 0]);
  }
  return palette;
}

function mapFrameIndices(
  rgba: Uint8ClampedArray,
  exact: { palette: PaletteColor[]; colorToIndex: Map<number, number> } | null,
  globalPalette: PaletteColor[]
): Uint8Array {
  if (exact) {
    const { colorToIndex, palette } = exact;
    const out = new Uint8Array(rgba.length >> 2);
    for (let i = 0, p = 0; i < rgba.length; i += 4, p++) {
      const r = rgba[i];
      const g = rgba[i + 1];
      const b = rgba[i + 2];
      const key = (r << 16) | (g << 8) | b;
      let idx = colorToIndex.get(key);
      if (idx === undefined) {
        let bestIdx = 0;
        let bestDist = Infinity;
        for (let k = 0; k < palette.length; k++) {
          const pr = palette[k][0] - r;
          const pg = palette[k][1] - g;
          const pb = palette[k][2] - b;
          const dist = pr * pr + pg * pg + pb * pb;
          if (dist < bestDist) {
            bestDist = dist;
            bestIdx = k;
          }
        }
        colorToIndex.set(key, bestIdx);
        idx = bestIdx;
      }
      out[p] = idx;
    }
    return out;
  }
  return applyPalette(rgba, globalPalette, 'rgb565');
}

export function encodeFramesToGif(
  frames: ReadonlyArray<Uint8ClampedArray>,
  opts: GifEncodeOptions
): Uint8Array {
  if (frames.length === 0) {
    throw new Error('Cannot encode GIF with 0 frames');
  }

  const exact = collectExactPaletteIfSmall(frames);
  const palette = exact ? exact.palette : buildQuantizedGlobalPalette(frames);
  const encoder = GIFEncoder();

  for (let i = 0; i < frames.length; i++) {
    const indices = mapFrameIndices(frames[i], exact, palette);
    encoder.writeFrame(indices, opts.width, opts.height, {
      palette: i === 0 ? palette : undefined,
      delay: opts.delayMs,
      repeat: i === 0 ? (opts.repeat ?? 0) : undefined,
    });
  }

  encoder.finish();
  return encoder.bytes();
}

export async function encodeFramesToGifAsync(
  frames: ReadonlyArray<Uint8ClampedArray>,
  opts: GifEncodeOptions,
  onProgress?: (done: number, total: number) => void
): Promise<Uint8Array> {
  if (frames.length === 0) {
    throw new Error('Cannot encode GIF with 0 frames');
  }

  const exact = collectExactPaletteIfSmall(frames);
  const palette = exact ? exact.palette : buildQuantizedGlobalPalette(frames);
  const encoder = GIFEncoder();

  for (let i = 0; i < frames.length; i++) {
    const indices = mapFrameIndices(frames[i], exact, palette);
    encoder.writeFrame(indices, opts.width, opts.height, {
      palette: i === 0 ? palette : undefined,
      delay: opts.delayMs,
      repeat: i === 0 ? (opts.repeat ?? 0) : undefined,
    });
    if (i % 6 === 0 || i === frames.length - 1) {
      onProgress?.(i + 1, frames.length);
      await new Promise((r) => setTimeout(r, 0));
    }
  }

  encoder.finish();
  return encoder.bytes();
}

export interface StreamingGifOptions extends GifEncodeOptions {
  totalFrames: number;
  renderFrameRgba: (frameIndex: number) => Uint8ClampedArray;
  onProgress?: (done: number, total: number) => void;
}

export async function encodeGifFromFrameRendererAsync(
  opts: StreamingGifOptions
): Promise<Uint8Array> {
  const { totalFrames, width, height, delayMs, repeat, renderFrameRgba, onProgress } = opts;
  if (totalFrames <= 0) {
    throw new Error('Cannot encode GIF with 0 frames');
  }

  // Pass 1: sample evenly spaced keyframes into a compact RGB buffer (keeps memory < 4 MB)
  const sampleCount = Math.min(12, totalFrames);
  const exactMap = new Map<number, number>();
  const exactPalette: PaletteColor[] = [];
  let exceededExact = false;

  const totalPixelsPerFrame = width * height;
  const maxSamplePixels = 400_000;
  const stridePixels = Math.max(
    1,
    Math.ceil((totalPixelsPerFrame * sampleCount) / maxSamplePixels)
  );
  const sampleChunks: number[] = [];

  for (let s = 0; s < sampleCount; s++) {
    const fIdx =
      sampleCount === 1
        ? 0
        : Math.round((s * (totalFrames - 1)) / (sampleCount - 1));
    const rgba = renderFrameRgba(fIdx);

    if (!exceededExact) {
      for (let i = 0; i < rgba.length; i += 4) {
        const key = (rgba[i] << 16) | (rgba[i + 1] << 8) | rgba[i + 2];
        if (!exactMap.has(key)) {
          if (exactPalette.length >= 256) {
            exceededExact = true;
            break;
          }
          exactMap.set(key, exactPalette.length);
          exactPalette.push([rgba[i], rgba[i + 1], rgba[i + 2]]);
        }
      }
    }

    for (let i = 0; i < rgba.length; i += 4 * stridePixels) {
      sampleChunks.push(rgba[i], rgba[i + 1], rgba[i + 2], 255);
    }

    if (s % 4 === 0) {
      await new Promise((r) => setTimeout(r, 0));
    }
  }

  let exact: { palette: PaletteColor[]; colorToIndex: Map<number, number> } | null = null;
  let globalPalette: PaletteColor[];

  if (!exceededExact) {
    if (exactPalette.length === 0) {
      exactPalette.push([0, 0, 0], [0, 0, 0]);
    } else if (exactPalette.length === 1) {
      exactPalette.push([exactPalette[0][0], exactPalette[0][1], exactPalette[0][2]]);
    }
    exact = { palette: exactPalette, colorToIndex: exactMap };
    globalPalette = exactPalette;
  } else {
    const sampleRgba = new Uint8Array(sampleChunks);
    globalPalette = quantize(sampleRgba, 256, { format: 'rgb565' });
    while (globalPalette.length < 2) {
      globalPalette.push([0, 0, 0]);
    }
  }

  // Pass 2: stream frames one at a time directly into GIFEncoder
  const encoder = GIFEncoder();
  for (let i = 0; i < totalFrames; i++) {
    const rgba = renderFrameRgba(i);
    const indices = mapFrameIndices(rgba, exact, globalPalette);
    encoder.writeFrame(indices, width, height, {
      palette: i === 0 ? globalPalette : undefined,
      delay: delayMs,
      repeat: i === 0 ? (repeat ?? 0) : undefined,
    });
    if (i % 4 === 0 || i === totalFrames - 1) {
      onProgress?.(i + 1, totalFrames);
      await new Promise((r) => setTimeout(r, 0));
    }
  }

  encoder.finish();
  return encoder.bytes();
}
