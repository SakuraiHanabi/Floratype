import { Point2D } from './garden';
import { clamp, lerp } from './math';
import { Palette, isLightPalette } from './palettes';

export interface RGB {
  r: number;
  g: number;
  b: number;
}

export interface PixelShades {
  bg: string;
  flower: string;
  flowerHighlight: string;
  flowerShadow: string;
  flowerSelOut: string;
  stem: string;
  stemHighlight: string;
  stemShadow: string;
  stemSelOut: string;
  line: string;
  type: string;
  typeHighlight: string;
  typeInnerShadow: string;
  typeShadow: string;
  butterflyWing: string;
  butterflyShadow: string;
  core: string;
  glow: string;
  isLight: boolean;
}

export function hexToRgb(hex: string): RGB {
  const clean = hex.replace('#', '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean;
  const n = parseInt(full, 16);
  return {
    r: (n >> 16) & 255,
    g: (n >> 8) & 255,
    b: n & 255,
  };
}

export function rgbToHex(r: number, g: number, b: number): string {
  const toH = (v: number) =>
    clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0');
  return `#${toH(r)}${toH(g)}${toH(b)}`;
}

export function mixHex(hexA: string, hexB: string, t: number): string {
  const a = hexToRgb(hexA);
  const b = hexToRgb(hexB);
  return rgbToHex(lerp(a.r, b.r, t), lerp(a.g, b.g, t), lerp(a.b, b.b, t));
}

// Hue-shifted shadow/highlight derivation for Hi-Bit pixel art
export function derivePixelShades(palette: Palette): PixelShades {
  const light = isLightPalette(palette.bg);
  // Shift shadows slightly cooler/deeper (mix toward bg + cool tint), highlights warmer toward line
  const flowerHighlight = mixHex(palette.flower, palette.line, 0.42);
  const flowerShadow = light
    ? mixHex(palette.flower, '#2B1424', 0.34)
    : mixHex(palette.flower, mixHex(palette.bg, '#19142B', 0.45), 0.44);
  const flowerSelOut = light
    ? mixHex(palette.flower, '#1E121A', 0.56)
    : mixHex(palette.flower, palette.core, 0.62);

  const stemHighlight = light
    ? mixHex(palette.stem, '#FFFCE8', 0.36)
    : mixHex(palette.stem, palette.type, 0.34);
  const stemShadow = light
    ? mixHex(palette.stem, '#1B2822', 0.38)
    : mixHex(palette.stem, palette.bg, 0.45);
  const stemSelOut = light
    ? mixHex(palette.stem, '#141D18', 0.58)
    : mixHex(palette.stem, palette.core, 0.65);

  const typeRgb = hexToRgb(palette.type);
  const typeIsBrightWhite = typeRgb.r > 235 && typeRgb.g > 235 && typeRgb.b > 235;
  const typeHighlight = light
    ? mixHex(palette.type, palette.stem, 0.4)
    : typeIsBrightWhite
      ? '#FFFFFF'
      : mixHex(palette.type, '#FFFFFF', 0.65);
  const typeInnerShadow = light
    ? mixHex(palette.type, '#000000', 0.45)
    : mixHex(palette.type, mixHex(palette.bg, palette.stem, 0.45), 0.28);
  const typeShadow = light
    ? mixHex(palette.type, palette.bg, 0.6)
    : mixHex(palette.type, palette.bg, 0.68);

  const butterflyWing = light ? '#FFFDF8' : palette.type;
  const butterflyShadow = light ? stemSelOut : typeShadow;

  const glow = mixHex(palette.flower, palette.line, 0.55);

  return {
    bg: palette.bg,
    flower: palette.flower,
    flowerHighlight,
    flowerShadow,
    flowerSelOut,
    stem: palette.stem,
    stemHighlight,
    stemShadow,
    stemSelOut,
    line: palette.line,
    type: palette.type,
    typeHighlight,
    typeInnerShadow,
    typeShadow,
    butterflyWing,
    butterflyShadow,
    core: palette.core,
    glow,
    isLight: light,
  };
}

function packRgba(r: number, g: number, b: number, a = 255): number {
  return ((a & 255) << 24) | ((b & 255) << 16) | ((g & 255) << 8) | (r & 255);
}

function hexToPacked(hex: string): number {
  const { r, g, b } = hexToRgb(hex);
  return packRgba(r, g, b, 255);
}

export class PixelBuffer {
  readonly w: number;
  readonly h: number;
  readonly data: Uint32Array;
  readonly imageData: ImageData | null;
  private colorCache = new Map<string, number>();

  constructor(w: number, h: number, useImageData = true) {
    this.w = Math.max(1, Math.floor(w));
    this.h = Math.max(1, Math.floor(h));
    if (useImageData && typeof ImageData !== 'undefined') {
      this.imageData = new ImageData(this.w, this.h);
      this.data = new Uint32Array(this.imageData.data.buffer);
    } else {
      this.imageData = null;
      this.data = new Uint32Array(this.w * this.h);
    }
  }

  private pack(hex: string): number {
    let p = this.colorCache.get(hex);
    if (p === undefined) {
      p = hexToPacked(hex);
      this.colorCache.set(hex, p);
    }
    return p;
  }

  clear(hex: string): void {
    this.data.fill(this.pack(hex));
  }

  setPixel(x: number, y: number, packedColor: number, opacity = 1): void {
    const ix = x | 0;
    const iy = y | 0;
    if (ix < 0 || ix >= this.w || iy < 0 || iy >= this.h) return;
    const idx = iy * this.w + ix;
    if (opacity >= 0.995) {
      this.data[idx] = packedColor;
      return;
    }
    if (opacity <= 0.005) return;
    const dst = this.data[idx];
    const dr = dst & 255;
    const dg = (dst >> 8) & 255;
    const db = (dst >> 16) & 255;
    const sr = packedColor & 255;
    const sg = (packedColor >> 8) & 255;
    const sb = (packedColor >> 16) & 255;
    const inv = 1 - opacity;
    this.data[idx] = packRgba(
      (dr * inv + sr * opacity) | 0,
      (dg * inv + sg * opacity) | 0,
      (db * inv + sb * opacity) | 0,
      255
    );
  }

  fillRect(x: number, y: number, w: number, h: number, hex: string, opacity = 1): void {
    const c = this.pack(hex);
    const x0 = Math.max(0, Math.floor(x));
    const y0 = Math.max(0, Math.floor(y));
    const x1 = Math.min(this.w, Math.ceil(x + w));
    const y1 = Math.min(this.h, Math.ceil(y + h));
    for (let yy = y0; yy < y1; yy++) {
      for (let xx = x0; xx < x1; xx++) {
        this.setPixel(xx, yy, c, opacity);
      }
    }
  }

  fillCircle(cx: number, cy: number, r: number, hex: string, opacity = 1): void {
    if (r <= 0.25 || opacity <= 0.005) return;
    const c = this.pack(hex);
    const rr = r * r;
    const x0 = Math.max(0, Math.floor(cx - r));
    const x1 = Math.min(this.w - 1, Math.ceil(cx + r));
    const y0 = Math.max(0, Math.floor(cy - r));
    const y1 = Math.min(this.h - 1, Math.ceil(cy + r));
    for (let y = y0; y <= y1; y++) {
      const dy = y + 0.5 - cy;
      for (let x = x0; x <= x1; x++) {
        const dx = x + 0.5 - cx;
        if (dx * dx + dy * dy <= rr) {
          this.setPixel(x, y, c, opacity);
        }
      }
    }
  }

  fillEllipse(
    cx: number,
    cy: number,
    rx: number,
    ry: number,
    rot: number,
    hex: string,
    opacity = 1
  ): void {
    if (rx <= 0.25 || ry <= 0.25 || opacity <= 0.005) return;
    const c = this.pack(hex);
    const maxR = Math.max(rx, ry) + 1;
    const x0 = Math.max(0, Math.floor(cx - maxR));
    const x1 = Math.min(this.w - 1, Math.ceil(cx + maxR));
    const y0 = Math.max(0, Math.floor(cy - maxR));
    const y1 = Math.min(this.h - 1, Math.ceil(cy + maxR));
    const cos = Math.cos(-rot);
    const sin = Math.sin(-rot);
    const invRx2 = 1 / (rx * rx);
    const invRy2 = 1 / (ry * ry);

    for (let y = y0; y <= y1; y++) {
      const dy = y + 0.5 - cy;
      for (let x = x0; x <= x1; x++) {
        const dx = x + 0.5 - cx;
        const lx = dx * cos - dy * sin;
        const ly = dx * sin + dy * cos;
        if (lx * lx * invRx2 + ly * ly * invRy2 <= 1) {
          this.setPixel(x, y, c, opacity);
        }
      }
    }
  }

  // Bresenham pixel line with crisp circular brush for thickness > 1
  drawLine(
    x0f: number,
    y0f: number,
    x1f: number,
    y1f: number,
    thickness: number,
    hex: string,
    opacity = 1
  ): void {
    if (opacity <= 0.005 || thickness <= 0.05) return;
    const c = this.pack(hex);
    let x0 = Math.round(x0f);
    let y0 = Math.round(y0f);
    const x1 = Math.round(x1f);
    const y1 = Math.round(y1f);

    const dx = Math.abs(x1 - x0);
    const dy = -Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1;
    const sy = y0 < y1 ? 1 : -1;
    let err = dx + dy;

    const r = Math.max(0, (thickness - 1) * 0.5);
    const useBrush = thickness > 1.35;

    while (true) {
      if (useBrush) {
        this.fillCircle(x0 + 0.5, y0 + 0.5, r + 0.45, hex, opacity);
      } else {
        this.setPixel(x0, y0, c, opacity);
      }
      if (x0 === x1 && y0 === y1) break;
      const e2 = 2 * err;
      if (e2 >= dy) {
        err += dy;
        x0 += sx;
      }
      if (e2 <= dx) {
        err += dx;
        y0 += sy;
      }
    }
  }

  // Scanline rasterizer for arbitrary polygons (zero anti-aliasing!)
  fillPolygon(points: Point2D[], hex: string, opacity = 1): void {
    const n = points.length;
    if (n < 3 || opacity <= 0.005) return;
    const c = this.pack(hex);

    let minY = Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < n; i++) {
      if (points[i].y < minY) minY = points[i].y;
      if (points[i].y > maxY) maxY = points[i].y;
    }

    const yStart = Math.max(0, Math.floor(minY));
    const yEnd = Math.min(this.h - 1, Math.ceil(maxY));
    const nodes: number[] = [];

    for (let y = yStart; y <= yEnd; y++) {
      const sy = y + 0.5;
      nodes.length = 0;
      let j = n - 1;
      for (let i = 0; i < n; i++) {
        const yi = points[i].y;
        const yj = points[j].y;
        if ((yi < sy && yj >= sy) || (yj < sy && yi >= sy)) {
          const x =
            points[i].x + ((sy - yi) / (yj - yi)) * (points[j].x - points[i].x);
          nodes.push(x);
        }
        j = i;
      }
      if (nodes.length < 2) continue;
      nodes.sort((a, b) => a - b);

      for (let i = 0; i < nodes.length - 1; i += 2) {
        const x0 = Math.max(0, Math.round(nodes[i]));
        const x1 = Math.min(this.w - 1, Math.round(nodes[i + 1]) - 1);
        for (let x = x0; x <= x1; x++) {
          this.setPixel(x, y, c, opacity);
        }
      }
    }
  }

  // Export merged horizontal pixel runs to SVG for crisp vector pixel art
  toSvgString(displayW: number, displayH: number, bgHex: string): string {
    const sx = displayW / this.w;
    const sy = displayH / this.h;
    const bgPacked = this.pack(bgHex);
    const rects: string[] = [
      `<rect x="0" y="0" width="${displayW}" height="${displayH}" fill="${bgHex}"/>`,
    ];

    const packedToHex = (p: number) => {
      const r = p & 255;
      const g = (p >> 8) & 255;
      const b = (p >> 16) & 255;
      return rgbToHex(r, g, b);
    };

    for (let y = 0; y < this.h; y++) {
      const rowOffset = y * this.w;
      let x = 0;
      while (x < this.w) {
        const color = this.data[rowOffset + x];
        if (color === bgPacked) {
          x++;
          continue;
        }
        let runEnd = x + 1;
        while (runEnd < this.w && this.data[rowOffset + runEnd] === color) {
          runEnd++;
        }
        const rx = Math.round(x * sx * 100) / 100;
        const ry = Math.round(y * sy * 100) / 100;
        const rw = Math.round((runEnd - x) * sx * 100) / 100;
        const rh = Math.round(sy * 100) / 100;
        rects.push(
          `<rect x="${rx}" y="${ry}" width="${rw}" height="${rh}" fill="${packedToHex(color)}"/>`
        );
        x = runEnd;
      }
    }

    return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" shape-rendering="crispEdges" viewBox="0 0 ${displayW} ${displayH}" width="${displayW}" height="${displayH}">\n${rects.join('\n')}\n</svg>`;
  }
}

// Rasterize smooth quadratic-midpoint closed curve into sampled polygon points for PixelBuffer
export function sampleSmoothClosedPolygon(points: Point2D[], subdivisions = 2): Point2D[] {
  const n = points.length;
  if (n < 3) return points;
  const out: Point2D[] = [];
  for (let i = 0; i < n; i++) {
    const prev = points[(i - 1 + n) % n];
    const curr = points[i];
    const next = points[(i + 1) % n];
    const p0x = (prev.x + curr.x) * 0.5;
    const p0y = (prev.y + curr.y) * 0.5;
    const p2x = (curr.x + next.x) * 0.5;
    const p2y = (curr.y + next.y) * 0.5;
    for (let s = 0; s < subdivisions; s++) {
      const t = s / subdivisions;
      const omt = 1 - t;
      out.push({
        x: omt * omt * p0x + 2 * omt * t * curr.x + t * t * p2x,
        y: omt * omt * p0y + 2 * omt * t * curr.y + t * t * p2y,
      });
    }
  }
  return out;
}

