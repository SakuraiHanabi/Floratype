import {
  LetterEntity,
  PlantedPoppy,
  Point2D,
  PoppySpec,
  StemSpec,
  sampleBridgePoints,
} from './garden';
import {
  clamp,
  easeOutCubic,
  hashFloat,
  lerp,
  springLeaf,
  springPetal,
} from './math';
import { Palette } from './palettes';
import { CanvasFontId, getStyledPixelGlyph } from './fonts';
import {
  PixelBuffer,
  PixelShades,
  derivePixelShades,
  sampleSmoothClosedPolygon,
} from './pixel';

export interface ButterflyRenderState {
  id: number;
  x: number;
  y: number;
  tilt: number;
  open: number; // 0..1
  sizePx: number;
  facingRight?: boolean;
}

export interface RenderMotionOverrides {
  mode?: 'live' | 'breathe' | 'grow' | 'typed' | 'gust' | 'reach' | 'scatter' | 'visitor';
  loopTimeMs?: number;
  loopDurationMs?: number;
  gustProgress?: number;
  reachLight?: { x: number; y: number } | null;
  letterTimeOverrides?: Map<number, { showAt: number; deadAt: number | null; cutAt: number | null }>;
}

export interface RenderSceneInput {
  width: number;
  height: number;
  palette: Palette;
  fontStyle?: CanvasFontId;
  S: number;
  nowMs: number;
  reducedMotion: boolean;
  letters: LetterEntity[];
  plantedPoppies: PlantedPoppy[];
  butterflies: ButterflyRenderState[];
  caret?: {
    visible: boolean;
    x: number;
    y: number;
    heightScale: number;
    opacity: number;
  };
  motion?: RenderMotionOverrides;
  onOpenPoppyReport?: (
    poppies: Array<{ id: number; x: number; y: number; radiusPx: number; openMs: number }>
  ) => void;
}

export function getPixelScale(width: number, height: number): number {
  if (width < 600 || height < 500) return 2;
  if (width < 960) return 3;
  return 4;
}

function getBoil(
  id: number,
  boilFrame: number,
  S: number,
  reducedMotion: boolean
): { bx: number; by: number; brot: number } {
  if (reducedMotion) return { bx: 0, by: 0, brot: 0 };
  const amp = Math.max(0.8, 0.01 * S);
  const bx = (hashFloat(id, boilFrame, 1) * 2 - 1) * amp;
  const by = (hashFloat(id, boilFrame, 2) * 2 - 1) * amp;
  const brot = (hashFloat(id, boilFrame, 3) * 2 - 1) * 0.035;
  return { bx, by, brot };
}

interface TransformCtx {
  letter: LetterEntity;
  letterIdx: number;
  S: number;
  birthElapsedSec: number;
  witherScale: number;
  reducedMotion: boolean;
  motion?: RenderMotionOverrides;
  width: number;
}

function transformPoint(ptS: Point2D, tctx: TransformCtx): Point2D {
  const { letter, letterIdx, S, birthElapsedSec, witherScale, reducedMotion, motion, width } =
    tctx;
  const pxLocalX = ptS.x * witherScale;
  const pxLocalY = ptS.y * witherScale;

  let dx = 0;
  let dy = 0;

  if (!reducedMotion) {
    const hUnclamped = -pxLocalY;
    const h = clamp(hUnclamped, 0, 2.5);

    if (
      birthElapsedSec >= 0 &&
      birthElapsedSec < 2.5 &&
      (!motion ||
        motion.mode === 'live' ||
        motion.mode === 'grow' ||
        motion.mode === 'typed' ||
        motion.mode === 'scatter')
    ) {
      const sign = letterIdx % 2 === 0 ? 1 : -1;
      const env = Math.exp(-3.2 * birthElapsedSec);
      dx += sign * 0.07 * S * hUnclamped * env * Math.sin(11 * birthElapsedSec);
      dy +=
        sign *
        0.035 *
        S *
        hUnclamped *
        env *
        Math.sin(11 * birthElapsedSec + 1.2);
    }

    const leanFactor = 0.5 * h * h + 0.5 * h;
    dx += letter.leanX * 0.1 * S * leanFactor;
    dy += letter.leanY * 0.05 * S * leanFactor;

    if (motion && motion.loopDurationMs && motion.loopTimeMs !== undefined) {
      const phi = (2 * Math.PI * motion.loopTimeMs) / motion.loopDurationMs;
      if (motion.mode === 'breathe') {
        dx += Math.sin(phi + 0.004 * letter.x + 1.1 * h) * 0.03 * S * h;
        dy += Math.cos(phi + 0.003 * letter.x) * 0.008 * S * h;
      } else if (motion.mode === 'visitor') {
        dx += Math.sin(phi + 0.004 * letter.x + 1.1 * h) * 0.018 * S * h;
        dy += Math.cos(phi + 0.003 * letter.x) * 0.005 * S * h;
      } else if (motion.mode === 'gust' && motion.gustProgress !== undefined) {
        const frontX = motion.gustProgress * width;
        const worldX = letter.x + pxLocalX * S;
        const d = (worldX - frontX) / width;
        let gustSway = 0.012 * Math.sin(phi + 0.005 * letter.x);
        if (d < 0) {
          gustSway += 0.22 * Math.exp(2.2 * d) * Math.cos(9 * d);
        } else {
          gustSway += 0.015 * Math.exp(-6 * d);
        }
        dx += gustSway * S * h;
      }
    }
  }

  return {
    x: letter.x + pxLocalX * S + dx,
    y: letter.y + pxLocalY * S + dy,
  };
}

function strokeGridPolyline(
  pb: PixelBuffer,
  pts: Point2D[],
  thickness: number,
  color: string,
  opacity = 1
): void {
  if (pts.length < 2 || opacity <= 0.01) return;
  for (let i = 0; i < pts.length - 1; i++) {
    pb.drawLine(pts[i].x, pts[i].y, pts[i + 1].x, pts[i + 1].y, thickness, color, opacity);
  }
}

function drawFeatheryLeafPixel(
  pb: PixelBuffer,
  anchorGrid: Point2D,
  angle: number,
  lengthGrid: number,
  bend: number,
  tSec: number,
  id: number,
  boilFrame: number,
  S: number,
  pxScale: number,
  reducedMotion: boolean,
  shades: PixelShades,
  extraRot = 0
): void {
  if (tSec <= 0 || lengthGrid <= 0.5) return;
  const sp = reducedMotion ? 1 : springLeaf(tSec);
  if (sp <= 0.02) return;

  const L = lengthGrid * sp;
  const { bx, by, brot } = getBoil(id, boilFrame, S, reducedMotion);
  const bxG = bx / pxScale;
  const byG = by / pxScale;
  const rot = angle + brot + extraRot;
  const cos = Math.cos(rot);
  const sin = Math.sin(rot);
  const bendAmt = bend * 0.15 * L;

  const toGrid = (lx: number, ly: number): Point2D => ({
    x: anchorGrid.x + bxG + lx * cos - ly * sin,
    y: anchorGrid.y + byG + lx * sin + ly * cos,
  });

  const N = 26;
  const rightPts: Point2D[] = [];
  const leftPts: Point2D[] = [];
  const spinePts: Point2D[] = [];

  for (let i = 0; i < N; i++) {
    const u = i / (N - 1);
    const spineX = u * L;
    const spineY = bendAmt * Math.sin(Math.PI * u);
    const env = Math.sin(Math.PI * Math.pow(u, 0.8));

    const toothRPhase = (u * 5.5) % 1;
    const toothR =
      toothRPhase < 0.7 ? toothRPhase / 0.7 : (1 - toothRPhase) / 0.3;
    const hwR = 0.3 * L * env * (0.28 + 0.72 * toothR);

    const toothLPhase = (u * 5.5 + 0.09) % 1;
    const toothL =
      toothLPhase < 0.7 ? toothLPhase / 0.7 : (1 - toothLPhase) / 0.3;
    const hwL = 0.3 * L * env * (0.28 + 0.72 * toothL);

    spinePts.push(toGrid(spineX, spineY));
    rightPts.push(toGrid(spineX, spineY + hwR));
    leftPts.push(toGrid(spineX, spineY - hwL));
  }

  const fullPoly = sampleSmoothClosedPolygon(
    [...rightPts, ...leftPts.slice().reverse()],
    1
  );

  // 1. Subtle 1px sel-out drop edge
  const selOutPoly = fullPoly.map((p) => ({ x: p.x + 0.4, y: p.y + 0.8 }));
  pb.fillPolygon(selOutPoly, shades.stemSelOut, 0.78);

  // 2. Main stem-color leaf cluster
  pb.fillPolygon(fullPoly, shades.stem, 1);

  // 3. Hi-Bit shaded lower half (pixel cluster depth)
  const shadedHalf = [...rightPts, ...spinePts.slice().reverse()];
  pb.fillPolygon(shadedHalf, shades.stemShadow, 0.72);

  // 4. Hi-Bit lit upper-edge highlights
  for (let i = 2; i < leftPts.length - 3; i += 2) {
    pb.drawLine(
      leftPts[i].x,
      leftPts[i].y,
      leftPts[i + 1].x,
      leftPts[i + 1].y,
      1,
      shades.stemHighlight,
      0.8
    );
  }

  // 5. Centre vein from 5% to 85% in background colour
  const vStart = Math.max(1, Math.floor(N * 0.08));
  const vEnd = Math.min(N - 2, Math.floor(N * 0.85));
  strokeGridPolyline(pb, spinePts.slice(vStart, vEnd + 1), 1, shades.bg, 1);
}

function drawSeedPodPixel(
  pb: PixelBuffer,
  anchorGrid: Point2D,
  angle: number,
  podSizeGrid: number,
  tSec: number,
  id: number,
  boilFrame: number,
  S: number,
  pxScale: number,
  reducedMotion: boolean,
  shades: PixelShades
): void {
  if (tSec <= 0 || podSizeGrid <= 0.5) return;
  const sp = reducedMotion ? 1 : springLeaf(tSec);
  if (sp <= 0.02) return;

  const L = podSizeGrid * sp;
  const { bx, by, brot } = getBoil(id, boilFrame, S, reducedMotion);
  const bxG = bx / pxScale;
  const byG = by / pxScale;
  const rot = angle + brot;
  const cos = Math.cos(rot);
  const sin = Math.sin(rot);

  const toGrid = (lx: number, ly: number): Point2D => ({
    x: anchorGrid.x + bxG + lx * cos - ly * sin,
    y: anchorGrid.y + byG + lx * sin + ly * cos,
  });

  // Sel-out shadow contour
  const capC = toGrid(0.55 * L, 0);
  pb.fillEllipse(
    capC.x + 0.5,
    capC.y + 0.8,
    0.58 * L,
    0.47 * L,
    rot,
    shades.stemSelOut,
    0.8
  );

  // Main oval capsule
  pb.fillEllipse(capC.x, capC.y, 0.55 * L, 0.44 * L, rot, shades.stem, 1);

  // Shaded lower rim & lit upper-left cluster
  const shadeC = toGrid(0.58 * L, 0.14 * L);
  pb.fillEllipse(shadeC.x, shadeC.y, 0.42 * L, 0.25 * L, rot, shades.stemShadow, 0.7);
  const hiC = toGrid(0.45 * L, -0.17 * L);
  pb.fillEllipse(hiC.x, hiC.y, 0.3 * L, 0.14 * L, rot, shades.stemHighlight, 0.85);

  // Flat crown disc at 1.12L
  const crownC = toGrid(1.12 * L, 0);
  pb.fillEllipse(crownC.x, crownC.y, Math.max(0.7, 0.1 * L), 0.36 * L, rot, shades.stem, 1);

  // Five short crown rays
  for (let i = 0; i < 5; i++) {
    const frac = (i - 2) / 2;
    const p0 = toGrid(1.06 * L, frac * 0.18 * L);
    const p1 = toGrid(1.24 * L, frac * 0.34 * L);
    pb.drawLine(p0.x, p0.y, p1.x, p1.y, 1, shades.stem, 1);
  }

  // Three thin rib lines in background colour
  for (const rOff of [-0.22, 0, 0.22]) {
    const r0 = toGrid(0.2 * L, rOff * 0.55 * L);
    const rMid = toGrid(0.55 * L, rOff * 1.1 * L);
    const r1 = toGrid(0.92 * L, rOff * 0.55 * L);
    pb.drawLine(r0.x, r0.y, rMid.x, rMid.y, 1, shades.bg, 1);
    pb.drawLine(rMid.x, rMid.y, r1.x, r1.y, 1, shades.bg, 1);
  }
}

function drawPoppyGlowHaloPixel(
  pb: PixelBuffer,
  centerGrid: Point2D,
  radiusGrid: number,
  poppyId: number,
  elapsedMs: number,
  boilFrame: number,
  S: number,
  pxScale: number,
  reducedMotion: boolean,
  shades: PixelShades,
  opacity = 1
): void {
  if (radiusGrid < 4 || elapsedMs <= 220 || opacity <= 0.01) return;
  const { bx, by } = getBoil(poppyId, boilFrame, S, reducedMotion);
  const gx = centerGrid.x + bx / pxScale;
  const gy = centerGrid.y + by / pxScale;
  const glowScale = clamp((elapsedMs - 220) / 450, 0, 1);

  if (!shades.isLight) {
    pb.fillCircle(gx, gy, radiusGrid * 1.42 * glowScale, shades.glow, 0.06 * opacity);
    pb.fillCircle(gx, gy, radiusGrid * 1.16 * glowScale, shades.glow, 0.1 * opacity);
  } else {
    pb.fillCircle(
      gx,
      gy,
      radiusGrid * 1.24 * glowScale,
      shades.flowerHighlight,
      0.09 * opacity
    );
  }
}

export function drawPoppyFlowerPixel(
  pb: PixelBuffer,
  centerGrid: Point2D,
  radiusGrid: number,
  poppy: Pick<
    PoppySpec,
    'id' | 'rotation' | 'phase1' | 'phase2' | 'petalAngles'
  >,
  elapsedMs: number,
  faceX: number,
  faceY: number,
  boilFrame: number,
  S: number,
  pxScale: number,
  reducedMotion: boolean,
  shades: PixelShades,
  extraRot = 0,
  opacity = 1
): void {
  if (elapsedMs <= 0 || radiusGrid <= 0.5 || opacity <= 0.01) return;
  const R = radiusGrid;
  const { bx, by, brot } = getBoil(poppy.id, boilFrame, S, reducedMotion);
  const bxG = bx / pxScale;
  const byG = by / pxScale;

  const faceMag = Math.hypot(faceX, faceY);
  const faceAngle = faceMag > 0.001 ? Math.atan2(faceY, faceX) : 0;
  const squashFactor = 1 - 0.28 * clamp(faceMag, 0, 1);

  const totalRot = poppy.rotation + brot + 0.22 * faceX + extraRot;
  const cosR = Math.cos(totalRot);
  const sinR = Math.sin(totalRot);

  const cosF = Math.cos(faceAngle);
  const sinF = Math.sin(faceAngle);

  const projectPoint = (lx: number, ly: number, depth: number): Point2D => {
    let x = lx * cosR - ly * sinR;
    let y = lx * sinR + ly * cosR;
    if (faceMag > 0.001) {
      const along = x * cosF + y * sinF;
      const perp = -x * sinF + y * cosF;
      const sAlong = along * squashFactor;
      x = sAlong * cosF - perp * sinF;
      y = sAlong * sinF + perp * cosF;
    }
    const lift = depth * R * 0.5;
    x += faceX * lift;
    y += faceY * lift;
    return {
      x: centerGrid.x + bxG + x,
      y: centerGrid.y + byG + y,
    };
  };

  const petalSpecs = [
    { cx: -0.42, cy: -0.24, rx: 0.6, ry: 0.56, angle: -0.4, depth: 0, side: -1, isFront: false },
    { cx: 0.44, cy: -0.22, rx: 0.6, ry: 0.56, angle: 0.4, depth: 0, side: 1, isFront: false },
    { cx: -0.38, cy: 0.24, rx: 0.6, ry: 0.5, angle: 0.3, depth: 0.12, side: -1, isFront: true },
    { cx: 0.4, cy: 0.26, rx: 0.6, ry: 0.5, angle: -0.3, depth: 0.12, side: 1, isFront: true },
  ];

  const baseAnchorX = 0;
  const baseAnchorY = 0.45 * R;

  for (let p = 0; p < 4; p++) {
    const spec = petalSpecs[p];
    const pElapsedSec = (elapsedMs - p * 85) / 1000;
    const s = reducedMotion ? 1 : springPetal(pElapsedSec);
    if (s <= 0.02) continue;

    const openTilt = spec.side * 0.5 * (1 - clamp(s, 0, 1.1));
    const pCos = Math.cos(spec.angle);
    const pSin = Math.sin(spec.angle);
    const tCos = Math.cos(openTilt);
    const tSin = Math.sin(openTilt);

    const pts: Point2D[] = [];
    const innerShadowPts: Point2D[] = [];
    const N = 26;

    for (let i = 0; i < N; i++) {
      const theta = (i / N) * Math.PI * 2;
      const crinkle =
        1 +
        0.045 * Math.sin(5 * theta + poppy.phase1 + i) +
        0.03 * Math.sin(9 * theta + poppy.phase2) +
        0.012 * Math.sin(15 * theta + 2 * i);
      const ex = spec.rx * R * crinkle * Math.cos(theta);
      const ey = spec.ry * R * crinkle * Math.sin(theta);

      const px = spec.cx * R + ex * pCos - ey * pSin;
      const py = spec.cy * R + ex * pSin + ey * pCos;

      const dx = (px - baseAnchorX) * s;
      const dy = (py - baseAnchorY) * s;
      const fx = baseAnchorX + dx * tCos - dy * tSin;
      const fy = baseAnchorY + dx * tSin + dy * tCos;

      pts.push(projectPoint(fx, fy, spec.depth));
      // Shaded cluster pulled inward toward poppy cup center & slightly down
      innerShadowPts.push(
        projectPoint(fx * 0.62 + 0.04 * R, fy * 0.62 + 0.08 * R, spec.depth)
      );
    }

    const poly = sampleSmoothClosedPolygon(pts, 1);

    // 1. Sel-out edge (separates overlapping petals cleanly without black border)
    const selPoly = poly.map((pt) => ({
      x: pt.x + (spec.isFront ? 0.5 : 0.4),
      y: pt.y + 0.85,
    }));
    pb.fillPolygon(selPoly, shades.flowerSelOut, 0.82 * opacity);

    // 2. Main petal fill
    pb.fillPolygon(poly, shades.flower, opacity);

    // 3. Hi-Bit shadow cluster inside the flower bowl (Ref 1 depth)
    if (R >= 4.5) {
      pb.fillPolygon(
        sampleSmoothClosedPolygon(innerShadowPts, 1),
        shades.flowerShadow,
        0.58 * opacity
      );
    }

    // 4. Hi-Bit directional highlight rim along upper-left petal arc
    if (R >= 5) {
      const hiStart = Math.floor(N * 0.42);
      const hiEnd = Math.floor(N * 0.72);
      for (let i = hiStart; i < hiEnd; i++) {
        const a = pts[i];
        const b = pts[(i + 1) % N];
        pb.drawLine(a.x, a.y, b.x, b.y, 1, shades.flowerHighlight, 0.72 * opacity);
      }
    }

    // 5. Petal lines (when R_px >= 10 -> R >= 2.5 grid cells)
    if (R * pxScale >= 10 && s > 0.4) {
      const lineProg = reducedMotion ? 1 : clamp((s - 0.4) / 0.5, 0, 1);
      if (lineProg > 0.02) {
        const pcx = spec.cx * R;
        const pcy = spec.cy * R;
        const centerDist = Math.hypot(pcx, pcy);
        const baseDir = Math.atan2(pcy, pcx);
        const offsets = [-0.32, 0.05, 0.36];
        const reachMults = [0.55, 0.65, 0.58];
        const bows = poppy.petalAngles[p] ?? [0, 0, 0];

        for (let lIdx = 0; lIdx < 3; lIdx++) {
          const ang = baseDir + offsets[lIdx];
          const reach = centerDist + reachMults[lIdx] * spec.rx * R;
          const rStart = 0.32 * reach;
          const rEnd = lerp(rStart, reach, lineProg);
          const rMid = (rStart + rEnd) * 0.5;
          const bowAmt = bows[lIdx] * R;

          const p0 = projectPoint(
            Math.cos(ang) * rStart,
            Math.sin(ang) * rStart,
            spec.depth
          );
          const pMid = projectPoint(
            Math.cos(ang) * rMid - Math.sin(ang) * bowAmt,
            Math.sin(ang) * rMid + Math.cos(ang) * bowAmt,
            spec.depth
          );
          const p1 = projectPoint(
            Math.cos(ang) * rEnd,
            Math.sin(ang) * rEnd,
            spec.depth
          );

          pb.drawLine(p0.x, p0.y, pMid.x, pMid.y, 1, shades.line, opacity);
          pb.drawLine(pMid.x, pMid.y, p1.x, p1.y, 1, shades.line, opacity);
        }
      }
    }
  }

  // Centre: 80 ms after last petal starts (335 ms) over 520 ms
  const centerProgress = reducedMotion
    ? 1
    : easeOutCubic((elapsedMs - 335) / 520);

  if (centerProgress > 0.02) {
    const coreC = projectPoint(0, -0.02 * R, 0.3);
    const coreR = 0.24 * R * centerProgress;
    pb.fillEllipse(
      coreC.x,
      coreC.y,
      Math.max(0.8, coreR),
      Math.max(0.7, coreR * 0.86),
      totalRot,
      shades.core,
      opacity
    );

    if (R * pxScale >= 9) {
      const ringR = 0.33 * R;
      const stamenR = Math.max(0.55, 0.045 * R);
      for (let k = 0; k < 11; k++) {
        const threshold = k / 11;
        if (centerProgress <= threshold) continue;
        const dotScale = clamp((centerProgress - threshold) * 4, 0, 1);
        const th = (k / 11) * Math.PI * 2 + poppy.phase2 * 0.2;
        const pt = projectPoint(
          Math.cos(th) * ringR,
          -0.02 * R + Math.sin(th) * ringR * 0.9,
          0.32
        );
        pb.fillCircle(pt.x, pt.y, stamenR * dotScale, shades.core, opacity);
      }
    }

    const capC = projectPoint(0, -0.02 * R, 0.36);
    const capRx = Math.max(0.65, 0.085 * R * centerProgress);
    const capRy = Math.max(0.55, 0.075 * R * centerProgress);
    pb.fillEllipse(capC.x, capC.y, capRx, capRy, totalRot, shades.stem, opacity);
    if (R >= 6) {
      pb.fillCircle(
        capC.x - capRx * 0.3,
        capC.y - capRy * 0.3,
        0.55,
        shades.stemHighlight,
        0.9 * opacity
      );
    }
  }
}

export function drawButterflyPixel(
  pb: PixelBuffer,
  b: ButterflyRenderState,
  boilFrame: number,
  S: number,
  pxScale: number,
  reducedMotion: boolean,
  shades: PixelShades
): void {
  const s = b.sizePx / pxScale;
  const { bx, by, brot } = getBoil(b.id, boilFrame, S, reducedMotion);
  const cxG = (b.x + bx) / pxScale;
  const cyG = (b.y + by) / pxScale;
  const rot = b.tilt + brot;
  const cos = Math.cos(rot);
  const sin = Math.sin(rot);
  const xCompress = 0.12 + 0.88 * clamp(b.open, 0, 1);

  const toGrid = (lx: number, ly: number): Point2D => ({
    x: cxG + lx * s * cos - ly * s * sin,
    y: cyG + lx * s * sin + ly * s * cos,
  });

  const drawWavyWing = (
    cx: number,
    cy: number,
    rx: number,
    ry: number,
    wRot: number,
    side: 1 | -1,
    color: string
  ) => {
    const pts: Point2D[] = [];
    const wc = Math.cos(wRot);
    const ws = Math.sin(wRot);
    const N = 14;
    for (let i = 0; i < N; i++) {
      const th = (i / N) * Math.PI * 2;
      const wav = 1 + 0.04 * Math.sin(4 * th + side);
      const ex = rx * wav * Math.cos(th);
      const ey = ry * wav * Math.sin(th);
      const lx = (cx + ex * wc - ey * ws) * side * xCompress;
      const ly = cy + ex * ws + ey * wc;
      pts.push(toGrid(lx, ly));
    }
    const poly = sampleSmoothClosedPolygon(pts, 1);
    pb.fillPolygon(
      poly.map((p) => ({ x: p.x + 0.45, y: p.y + 0.7 })),
      shades.butterflyShadow,
      0.78
    );
    pb.fillPolygon(poly, color, 1);
  };

  // Lower wings
  drawWavyWing(0.46, 0.28, 0.36, 0.3, 0.5, -1, shades.butterflyWing);
  drawWavyWing(0.46, 0.28, 0.36, 0.3, 0.5, 1, shades.butterflyWing);

  // Upper wings
  drawWavyWing(0.55, -0.32, 0.55, 0.36, -0.55, -1, shades.butterflyWing);
  drawWavyWing(0.55, -0.32, 0.55, 0.36, -0.55, 1, shades.butterflyWing);

  if (b.open > 0.3) {
    for (const side of [-1, 1] as const) {
      const spotP = toGrid(side * 0.78 * xCompress, -0.52);
      pb.fillCircle(
        spotP.x,
        spotP.y,
        Math.max(0.7, 0.1 * s * xCompress),
        shades.flower,
        1
      );
      const v0 = toGrid(side * 0.14 * xCompress, -0.1);
      const v1 = toGrid(side * 0.62 * xCompress, -0.36);
      const v2 = toGrid(side * 0.68 * xCompress, -0.2);
      const veinColor = shades.isLight ? shades.stemSelOut : shades.bg;
      pb.drawLine(v0.x, v0.y, v1.x, v1.y, 1, veinColor, 1);
      pb.drawLine(v0.x, v0.y, v2.x, v2.y, 1, veinColor, 1);
    }
  }

  // Body & antennae
  const bodyC = toGrid(0, 0);
  pb.fillEllipse(
    bodyC.x,
    bodyC.y,
    Math.max(0.6, 0.07 * s),
    Math.max(1.2, 0.46 * s),
    rot,
    shades.stem,
    1
  );

  for (const side of [-1, 1] as const) {
    const a0 = toGrid(side * 0.03, -0.4);
    const aMid = toGrid(side * 0.14, -0.66);
    const a1 = toGrid(side * 0.28, -0.78);
    pb.drawLine(a0.x, a0.y, aMid.x, aMid.y, 1, shades.stem, 1);
    pb.drawLine(aMid.x, aMid.y, a1.x, a1.y, 1, shades.stem, 1);
  }
}

function drawPixelLetter(
  pb: PixelBuffer,
  char: string,
  xGrid: number,
  yGrid: number,
  sizeGrid: number,
  fontStyle: CanvasFontId,
  shades: PixelShades,
  opacity = 1
): void {
  if (opacity <= 0.01) return;
  const glyph = getStyledPixelGlyph(char, sizeGrid, fontStyle);
  if (!glyph || glyph.w === 0 || glyph.h === 0) return;

  const baseX = Math.round(xGrid - glyph.ox);
  const baseY = Math.round(yGrid - glyph.oy);

  // 1px bottom-right sel-out/extrude shadow for crisp pixel relief
  const shadowColor = shades.typeShadow;
  for (let py = 0; py < glyph.h; py++) {
    const gy = baseY + py + 1;
    if (gy < 0 || gy >= pb.h) continue;
    for (let px = 0; px < glyph.w; px++) {
      if (glyph.mask[py * glyph.w + px]) {
        pb.fillRect(baseX + px + 1, gy, 1, 1, shadowColor, 0.88 * opacity);
      }
    }
  }

  // Main hard-edged glyph pixels with 3-tone Hi-Bit shading
  for (let py = 0; py < glyph.h; py++) {
    const gy = baseY + py;
    if (gy < 0 || gy >= pb.h) continue;
    for (let px = 0; px < glyph.w; px++) {
      const tone = glyph.mask[py * glyph.w + px];
      if (!tone) continue;
      const col =
        tone === 2
          ? shades.typeHighlight
          : tone === 3
            ? shades.typeInnerShadow
            : shades.type;
      pb.fillRect(baseX + px, gy, 1, 1, col, opacity);
    }
  }
}

export function renderGardenPixelBuffer(
  input: RenderSceneInput,
  reuseBuffer?: PixelBuffer | null
): { buffer: PixelBuffer; pxScale: number } {
  const {
    width,
    height,
    palette,
    fontStyle = 'hibit',
    S,
    nowMs,
    reducedMotion,
    letters,
    plantedPoppies,
    butterflies,
    caret,
    motion,
    onOpenPoppyReport,
  } = input;

  const pxScale = getPixelScale(width, height);
  const pw = Math.max(1, Math.floor(width / pxScale));
  const ph = Math.max(1, Math.floor(height / pxScale));

  const pb =
    reuseBuffer && reuseBuffer.w === pw && reuseBuffer.h === ph
      ? reuseBuffer
      : new PixelBuffer(pw, ph, typeof ImageData !== 'undefined');

  const shades = derivePixelShades(palette);
  pb.clear(shades.bg);

  const boilFrame = reducedMotion ? 0 : Math.floor(nowMs / 120);
  const letterMap = new Map<number, LetterEntity>();
  for (const l of letters) letterMap.set(l.id, l);

  const glowQueue: Array<() => void> = [];
  const layer0Queue: Array<() => void> = [];
  const layer1Queue: Array<() => void> = [];
  const openPoppies: Array<{
    id: number;
    x: number;
    y: number;
    radiusPx: number;
    openMs: number;
  }> = [];

  const getMotionRot = (id: number): number => {
    if (
      reducedMotion ||
      !motion ||
      !motion.loopDurationMs ||
      motion.loopTimeMs === undefined
    ) {
      return 0;
    }
    if (motion.mode === 'breathe' || motion.mode === 'visitor') {
      const phi = (2 * Math.PI * motion.loopTimeMs) / motion.loopDurationMs;
      return Math.sin(phi + 0.7 * id) * 0.12;
    }
    return 0;
  };

  const toGridPt = (p: Point2D): Point2D => ({
    x: p.x / pxScale,
    y: p.y / pxScale,
  });

  const scheduleStem = (
    stem: StemSpec,
    letter: LetterEntity,
    letterIdx: number,
    letterElapsedMs: number,
    witherScale: number,
    tctx: TransformCtx,
    extraScale = 1
  ) => {
    const stemElapsed = letterElapsedMs - stem.delayMs;
    if (stemElapsed <= 0) return;

    const rawProg = reducedMotion
      ? 1
      : clamp(stemElapsed / stem.durationMs, 0, 1);
    const drawProg = easeOutCubic(rawProg) * extraScale;
    if (drawProg <= 0.005) return;

    let ptsS = stem.points;
    if (stem.isBridge && stem.bridgeData) {
      const prevL = letterMap.get(stem.bridgeData.prevLetterId);
      if (prevL && S > 0) {
        const dxS = (prevL.x - letter.x) / S;
        const dyS = (prevL.y - letter.y) / S;
        const p3 = {
          x: dxS + stem.bridgeData.p3LocalInPrev.x,
          y: dyS + stem.bridgeData.p3LocalInPrev.y,
        };
        const sampled = sampleBridgePoints(
          stem.bridgeData.p0,
          p3,
          stem.bridgeData.bulge,
          stem.bridgeData.cutRatio
        );
        ptsS = sampled.points;
      }
    }

    const totalPts = ptsS.length;
    const worldPts = ptsS.map((pt) => transformPoint(pt, tctx));

    for (let sIdx = 0; sIdx < stem.segments.length; sIdx++) {
      const seg = stem.segments[sIdx];
      const segStart = seg.startU;
      const segEnd = Math.min(seg.endU, drawProg);
      if (segEnd <= segStart + 0.005) continue;

      const i0 = Math.floor(segStart * (totalPts - 1));
      const i1 = Math.ceil(segEnd * (totalPts - 1));
      const slice = worldPts.slice(i0, Math.min(totalPts, i1 + 1));
      if (slice.length >= 2) {
        const segId = stem.id * 31 + sIdx;
        const { bx, by } = getBoil(segId, boilFrame, S, reducedMotion);
        const boiledGrid = slice.map((p) => ({
          x: (p.x + bx) / pxScale,
          y: (p.y + by) / pxScale,
        }));
        const thickGrid = Math.max(
          1,
          (stem.widthS * S * witherScale) / pxScale
        );
        const targetQueue = seg.layer === 0 ? layer0Queue : layer1Queue;
        targetQueue.push(() => {
          // 1px sel-out depth shadow under stem
          const shadowPts = boiledGrid.map((p) => ({ x: p.x + 0.5, y: p.y + 0.7 }));
          strokeGridPolyline(pb, shadowPts, thickGrid, shades.stemSelOut, 0.72);
          strokeGridPolyline(pb, boiledGrid, thickGrid, shades.stem, 1);
        });
      }
    }

    for (const hair of stem.hairs) {
      if (drawProg < hair.u) continue;
      const idx = Math.min(totalPts - 2, Math.floor(hair.u * (totalPts - 1)));
      const pA = worldPts[idx];
      const pB = worldPts[idx + 1];
      const tangent = Math.atan2(pB.y - pA.y, pB.x - pA.x);
      const hAng = tangent + hair.side * hair.angleOffset;
      const hLenG = (0.035 * S * witherScale) / pxScale;
      const pAG = toGridPt(pA);
      const targetQueue = hair.layer === 0 ? layer0Queue : layer1Queue;
      targetQueue.push(() => {
        pb.drawLine(
          pAG.x,
          pAG.y,
          pAG.x + Math.cos(hAng) * hLenG,
          pAG.y + Math.sin(hAng) * hLenG,
          1,
          shades.stem,
          1
        );
      });
    }

    for (const leaf of stem.leaves) {
      if (drawProg < leaf.triggerProgress) continue;
      const leafDelay =
        stem.delayMs + stem.durationMs * leaf.triggerProgress * 0.7;
      const leafSec = (letterElapsedMs - leafDelay) / 1000;
      if (leafSec <= 0 && !reducedMotion) continue;

      const idx = Math.min(totalPts - 2, Math.floor(leaf.u * (totalPts - 1)));
      const pA = worldPts[idx];
      const pB = worldPts[idx + 1];
      const tangent = Math.atan2(pB.y - pA.y, pB.x - pA.x);
      const lAng = tangent + leaf.side * leaf.angleOffset;
      const lLenG = (leaf.lengthS * S * witherScale) / pxScale;
      const targetQueue = leaf.layer === 0 ? layer0Queue : layer1Queue;
      const rotExtra = getMotionRot(leaf.id);
      const pAG = toGridPt(pA);
      targetQueue.push(() => {
        drawFeatheryLeafPixel(
          pb,
          pAG,
          lAng,
          lLenG,
          leaf.bend,
          reducedMotion ? 10 : leafSec,
          leaf.id,
          boilFrame,
          S,
          pxScale,
          reducedMotion,
          shades,
          rotExtra
        );
      });
    }

    const tipElapsedMs = letterElapsedMs - stem.tipTriggerMs;
    if (tipElapsedMs > 0 || reducedMotion) {
      const prevPt = worldPts[Math.max(0, totalPts - 2)];
      const endPt = worldPts[totalPts - 1];
      const worldEndAngle = Math.atan2(
        endPt.y - prevPt.y,
        endPt.x - prevPt.x
      );

      if (stem.tip.kind === 'curl' && stem.tip.curlPoints) {
        const curlProgress = stem.isTendril
          ? clamp((drawProg - 0.7) / 0.3, 0, 1)
          : reducedMotion
            ? 1
            : clamp(tipElapsedMs / 240, 0, 1);
        if (curlProgress > 0.02) {
          const curlGrid = stem.tip.curlPoints.map((p) =>
            toGridPt(transformPoint(p, tctx))
          );
          const count = Math.max(
            2,
            Math.round(curlProgress * curlGrid.length)
          );
          const sliced = curlGrid.slice(0, count);
          const targetQueue = stem.tip.layer === 0 ? layer0Queue : layer1Queue;
          const thickG = Math.max(1, (stem.widthS * S * witherScale) / pxScale);
          targetQueue.push(() => {
            strokeGridPolyline(pb, sliced, thickG, shades.stem, 1);
          });
        }
      } else if (stem.tip.kind === 'leaf') {
        const tipSec = reducedMotion ? 10 : tipElapsedMs / 1000;
        const targetQueue = stem.tip.layer === 0 ? layer0Queue : layer1Queue;
        const lLenG = (stem.tip.lengthS * S * witherScale) / pxScale;
        const rotExtra = getMotionRot(stem.id + 500);
        const endG = toGridPt(endPt);
        targetQueue.push(() => {
          drawFeatheryLeafPixel(
            pb,
            endG,
            worldEndAngle,
            lLenG,
            stem.tip.bend,
            tipSec,
            stem.id + 500,
            boilFrame,
            S,
            pxScale,
            reducedMotion,
            shades,
            rotExtra
          );
        });
      } else if (stem.tip.kind === 'pod') {
        const tipSec = reducedMotion ? 10 : tipElapsedMs / 1000;
        const targetQueue = stem.tip.layer === 0 ? layer0Queue : layer1Queue;
        const pLenG = (stem.tip.lengthS * S * witherScale) / pxScale;
        const endG = toGridPt(endPt);
        targetQueue.push(() => {
          drawSeedPodPixel(
            pb,
            endG,
            worldEndAngle,
            pLenG,
            tipSec,
            stem.id + 700,
            boilFrame,
            S,
            pxScale,
            reducedMotion,
            shades
          );
        });
      } else if (stem.tip.kind === 'poppy' && stem.tip.poppy) {
        const mainPoppy = stem.tip.poppy;
        const pElapsed = reducedMotion ? 5000 : tipElapsedMs;
        if (pElapsed > 0) {
          const rPx = mainPoppy.radiusS * S * witherScale;
          const rGrid = rPx / pxScale;
          const tQueue = mainPoppy.layer === 0 ? layer0Queue : layer1Queue;
          const rotExtra = getMotionRot(mainPoppy.id);
          if (letter.deadAt === null && pElapsed > 700) {
            openPoppies.push({
              id: mainPoppy.id,
              x: endPt.x,
              y: endPt.y,
              radiusPx: rPx,
              openMs: pElapsed,
            });
          }
          const endG = toGridPt(endPt);
          glowQueue.push(() => {
            drawPoppyGlowHaloPixel(
              pb,
              endG,
              rGrid,
              mainPoppy.id,
              pElapsed,
              boilFrame,
              S,
              pxScale,
              reducedMotion,
              shades
            );
          });
          tQueue.push(() => {
            drawPoppyFlowerPixel(
              pb,
              endG,
              rGrid,
              mainPoppy,
              pElapsed,
              letter.faceX,
              letter.faceY,
              boilFrame,
              S,
              pxScale,
              reducedMotion,
              shades,
              rotExtra
            );
          });
        }

        if (stem.tip.twinPoppy) {
          const twin = stem.tip.twinPoppy;
          const tElapsed = reducedMotion
            ? 5000
            : tipElapsedMs - twin.extraDelayMs;
          if (tElapsed > 0) {
            const twinCenter = transformPoint(
              {
                x: ptsS[totalPts - 1].x + twin.offsetX,
                y: ptsS[totalPts - 1].y + twin.offsetY,
              },
              tctx
            );
            const rGrid = (twin.radiusS * S * witherScale) / pxScale;
            const tQueue = twin.layer === 0 ? layer0Queue : layer1Queue;
            const rotExtra = getMotionRot(twin.id);
            const twinG = toGridPt(twinCenter);
            glowQueue.push(() => {
              drawPoppyGlowHaloPixel(
                pb,
                twinG,
                rGrid,
                twin.id,
                tElapsed,
                boilFrame,
                S,
                pxScale,
                reducedMotion,
                shades
              );
            });
            tQueue.push(() => {
              drawPoppyFlowerPixel(
                pb,
                twinG,
                rGrid,
                twin,
                tElapsed,
                letter.faceX,
                letter.faceY,
                boilFrame,
                S,
                pxScale,
                reducedMotion,
                shades,
                rotExtra
              );
            });
          }
        }
      }
    }

    if (stem.branch) {
      scheduleStem(
        stem.branch,
        letter,
        letterIdx,
        letterElapsedMs,
        witherScale,
        tctx,
        extraScale
      );
    }
  };

  const visibleLetters: Array<{
    letter: LetterEntity;
    opacity: number;
    witherScale: number;
  }> = [];

  for (let i = 0; i < letters.length; i++) {
    const letter = letters[i];
    const override = motion?.letterTimeOverrides?.get(letter.id);
    const createdAt = override ? override.showAt : letter.createdAt;
    const deadAt = override ? override.deadAt : letter.deadAt;
    const cutAt = override ? override.cutAt : letter.cutAt;

    if (nowMs < createdAt) continue;

    let witherScale = 1;
    let letterOpacity = 1;
    if (deadAt !== null) {
      const deadElapsed = nowMs - deadAt;
      if (reducedMotion) continue;
      if (deadElapsed >= 300) continue;
      const wProg = easeOutCubic(deadElapsed / 260);
      witherScale = Math.max(0, 1 - wProg);
      letterOpacity = Math.max(0, 1 - clamp(deadElapsed / 260, 0, 1));
    }

    if (letter.isSpace) continue;

    visibleLetters.push({ letter, opacity: letterOpacity, witherScale });

    const letterElapsedMs = reducedMotion ? 10000 : nowMs - createdAt;
    const birthElapsedSec = reducedMotion ? 10 : (nowMs - createdAt) / 1000;

    const tctx: TransformCtx = {
      letter,
      letterIdx: i,
      S,
      birthElapsedSec,
      witherScale,
      reducedMotion,
      motion,
      width,
    };

    for (const stem of letter.stems) {
      scheduleStem(stem, letter, i, letterElapsedMs, witherScale, tctx);
    }

    if (letter.tendril) {
      if (letter.isLastInWord && cutAt === null) {
        const tendrilElapsed = reducedMotion
          ? 10000
          : nowMs - letter.tendrilShownAt;
        scheduleStem(
          letter.tendril,
          letter,
          i,
          tendrilElapsed,
          witherScale,
          tctx
        );
      } else if (letter.isLastInWord && cutAt !== null) {
        const recoilElapsed = nowMs - cutAt;
        if (!reducedMotion && recoilElapsed < 150) {
          const shrinkBy = Math.min(0.85, 20 / Math.max(1, 0.6 * S));
          const recoilScale = lerp(1, 1 - shrinkBy, recoilElapsed / 150);
          scheduleStem(
            letter.tendril,
            letter,
            i,
            10000,
            witherScale,
            tctx,
            recoilScale
          );
        }
      }
    }

    if (cutAt !== null) {
      const cutElapsed = reducedMotion ? 10000 : nowMs - cutAt;
      if (cutElapsed >= 0) {
        for (const cStem of letter.cutStems) {
          scheduleStem(cStem, letter, i, cutElapsed, witherScale, tctx);
        }
      }
    }
  }

  // 0. Stepped pixel background glow halos (strictly behind stems, letters, and petals)
  for (const fn of glowQueue) fn();
  for (const pp of plantedPoppies) {
    const age = reducedMotion ? 5000 : nowMs - pp.createdAt;
    if (age < 0 || age > 60000) continue;
    const fade =
      !reducedMotion && age > 57800
        ? 1 - clamp((age - 57800) / 2200, 0, 1)
        : 1;
    const yOff = !reducedMotion && age > 57800 ? (1 - fade) * 14 : 0;
    drawPoppyGlowHaloPixel(
      pb,
      { x: pp.x / pxScale, y: (pp.y + yOff) / pxScale },
      pp.radiusPx / pxScale,
      pp.id,
      age,
      boilFrame,
      S,
      pxScale,
      reducedMotion,
      shades,
      fade
    );
  }
  if (!shades.isLight) {
    for (const b of butterflies) {
      const s = b.sizePx / pxScale;
      const { bx, by } = getBoil(b.id, boilFrame, S, reducedMotion);
      pb.fillCircle(
        (b.x + bx) / pxScale,
        (b.y + by) / pxScale,
        s * 1.18,
        shades.butterflyWing,
        0.06
      );
    }
  }

  // 1. Layer 0 (behind letters)
  for (const fn of layer0Queue) fn();

  // 2. Letters (pixel font engine: classic / hi-bit / retro)
  for (const item of visibleLetters) {
    const sizeGrid = (S * (0.4 + 0.6 * item.witherScale)) / pxScale;
    drawPixelLetter(
      pb,
      item.letter.char,
      item.letter.x / pxScale,
      item.letter.y / pxScale,
      sizeGrid,
      fontStyle,
      shades,
      item.opacity
    );
  }

  // 3. Layer 1 (over letters)
  for (const fn of layer1Queue) fn();

  // Optional Reach light disc in Poster Reach mode (stepped pixel halo + bright core)
  if (motion?.mode === 'reach' && motion.reachLight) {
    const lx = motion.reachLight.x / pxScale;
    const ly = motion.reachLight.y / pxScale;
    const lr = Math.max(1.5, (0.09 * S) / pxScale);
    pb.fillCircle(lx, ly, lr * 2.3, shades.line, 0.14);
    pb.fillCircle(lx, ly, lr * 1.5, shades.line, 0.28);
    pb.fillCircle(lx, ly, lr, shades.line, 0.95);
  }

  // 4. Butterflies
  for (const b of butterflies) {
    drawButterflyPixel(
      pb,
      b,
      boilFrame,
      S,
      pxScale,
      reducedMotion,
      shades
    );
  }

  // 5. Planted poppies
  for (const pp of plantedPoppies) {
    const age = reducedMotion ? 5000 : nowMs - pp.createdAt;
    if (age < 0 || age > 60000) continue;
    let opacity = 1;
    let yOff = 0;
    if (!reducedMotion && age > 57800) {
      const fade = clamp((age - 57800) / 2200, 0, 1);
      opacity = 1 - fade;
      yOff = fade * 14;
    }
    drawPoppyFlowerPixel(
      pb,
      { x: pp.x / pxScale, y: (pp.y + yOff) / pxScale },
      pp.radiusPx / pxScale,
      {
        id: pp.id,
        rotation: pp.rotation,
        phase1: pp.phase1,
        phase2: pp.phase2,
        petalAngles: pp.petalBows,
      },
      age,
      0,
      0,
      boilFrame,
      S,
      pxScale,
      reducedMotion,
      shades,
      0,
      opacity
    );
  }

  // 6. Crisp pixel caret with 1px sel-out drop shadow
  if (caret && caret.visible && caret.opacity > 0.01) {
    const cw = Math.max(
      1,
      Math.min(2, Math.round(Math.max(2, 0.022 * S) / pxScale))
    );
    const ch = Math.max(2, Math.round((0.8 * S * caret.heightScale) / pxScale));
    const cx = Math.round(caret.x / pxScale - cw * 0.5);
    const cy = Math.round(caret.y / pxScale - ch * 0.5);
    pb.fillRect(cx + 1, cy + 1, cw, ch, shades.typeShadow, 0.85 * caret.opacity);
    pb.fillRect(cx, cy, cw, ch, shades.type, caret.opacity);
  }

  if (onOpenPoppyReport) {
    onOpenPoppyReport(openPoppies);
  }

  return { buffer: pb, pxScale };
}

// Reusable scratch canvas for nearest-neighbor upscaling without anti-aliasing
let blitCanvas: HTMLCanvasElement | null = null;
let blitCtx: CanvasRenderingContext2D | null = null;
let cachedBuffer: PixelBuffer | null = null;

export function renderGardenSceneToCanvas(
  ctx: CanvasRenderingContext2D,
  input: RenderSceneInput
): void {
  const { buffer } = renderGardenPixelBuffer(input, cachedBuffer);
  cachedBuffer = buffer;

  if (!buffer.imageData) return;

  if (!blitCanvas) {
    blitCanvas = document.createElement('canvas');
    blitCtx = blitCanvas.getContext('2d');
  }
  if (!blitCanvas || !blitCtx) return;

  if (blitCanvas.width !== buffer.w || blitCanvas.height !== buffer.h) {
    blitCanvas.width = buffer.w;
    blitCanvas.height = buffer.h;
  }

  blitCtx.putImageData(buffer.imageData, 0, 0);

  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(blitCanvas, 0, 0, input.width, input.height);
  ctx.restore();
}

export function renderGardenSceneToSvg(input: RenderSceneInput): string {
  const { buffer } = renderGardenPixelBuffer(input, null);
  return buffer.toSvgString(input.width, input.height, input.palette.bg);
}
