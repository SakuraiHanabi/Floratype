import { clamp, lerp, mulberry32 } from './math';

export type TipKind = 'poppy' | 'pod' | 'leaf' | 'curl';

export interface WordParams {
  wordSeed: number;
  poppyChance: number; // 0.24 - 0.46
  leafiness: number; // 0.6 - 1.4
  lean: number; // -0.3 .. 0.3
  bloomScale: number; // 0.85 - 1.3
  curviness: number; // 0.8 - 1.4
  bridgeChance: number; // 0.45 - 0.8 (capped 0.95)
}

export interface Point2D {
  x: number;
  y: number;
}

export interface StemSegment {
  startU: number;
  endU: number;
  layer: 0 | 1;
}

export interface StemHair {
  id: number;
  u: number;
  side: 1 | -1;
  angleOffset: number;
  layer: 0 | 1;
}

export interface StemLeaf {
  id: number;
  u: number;
  side: 1 | -1;
  angleOffset: number;
  lengthS: number;
  bend: number;
  layer: 0 | 1;
  triggerProgress: number; // fraction of stem draw time
}

export interface PoppySpec {
  id: number;
  offsetX: number; // relative to tip anchor, in S units (0 for main, offset for twin)
  offsetY: number;
  radiusS: number;
  rotation: number;
  phase1: number;
  phase2: number;
  layer: 0 | 1;
  extraDelayMs: number;
  petalAngles: number[][]; // 4 petals x 3 line bow values
}

export interface StemTip {
  kind: TipKind;
  layer: 0 | 1;
  lengthS: number; // for pod or leaf
  bend: number;
  poppy?: PoppySpec;
  twinPoppy?: PoppySpec;
  curlPoints?: Point2D[];
}

export interface StemSpec {
  id: number;
  isBranch: boolean;
  isCutBloom?: boolean;
  isTendril?: boolean;
  isBridge?: boolean;
  bridgeData?: {
    p0: Point2D;
    p3LocalInPrev: Point2D;
    bulge: number;
    cutRatio: number;
    prevLetterId: number;
    vineAmp: number;
    vineWaves: number;
    vinePhase: number;
  };
  points: Point2D[]; // 41 points in S units relative to letter baseline center
  endAngle: number;
  lengthS: number;
  widthS: number; // 0.017 or 0.017 * 0.82
  delayMs: number;
  durationMs: number;
  tipTriggerMs: number;
  segments: StemSegment[];
  hairs: StemHair[];
  leaves: StemLeaf[];
  tip: StemTip;
  branch?: StemSpec;
}

export interface LetterEntity {
  id: number;
  char: string;
  isSpace: boolean;
  wordId: number;
  wordSeed: number;
  indexInWord: number;
  wordParams: WordParams;
  wS: number;
  createdAt: number;
  deadAt: number | null;
  cutAt: number | null;
  tendrilShownAt: number;
  tendrilRecoilAt: number | null;
  isLastInWord: boolean;
  // Animated layout state in px
  x: number;
  y: number;
  targetX: number;
  targetY: number;
  // Pointer lean state
  leanX: number;
  leanY: number;
  faceX: number;
  faceY: number;
  // Botanical elements
  stems: StemSpec[];
  tendril: StemSpec | null;
  cutStems: StemSpec[];
  prevLetterId: number | null;
}

export interface PlantedPoppy {
  id: number;
  x: number;
  y: number;
  radiusPx: number;
  rotation: number;
  phase1: number;
  phase2: number;
  createdAt: number;
  petalBows: number[][];
}

export function createWordParams(wordSeed: number): WordParams {
  const rng = mulberry32(wordSeed);
  return {
    wordSeed,
    poppyChance: 0.24 + rng() * 0.22,
    leafiness: 0.6 + rng() * 0.8,
    lean: -0.3 + rng() * 0.6,
    bloomScale: 0.85 + rng() * 0.45,
    curviness: 0.8 + rng() * 0.6,
    bridgeChance: Math.min(0.95, 0.45 + rng() * 0.35),
  };
}

let nextElementId = 1;
export function allocId(): number {
  return nextElementId++;
}

export function resetElementIdCounter(val = 1): void {
  nextElementId = val;
}

function buildVinePoints(
  baseX: number,
  baseY: number,
  dir: number,
  lengthS: number,
  curviness: number,
  rng: () => number
): { points: Point2D[]; endAngle: number } {
  const steps = 40;
  const ds = lengthS / steps;
  const amp = (0.35 + rng() * 0.45) * curviness;
  const waves = 1 + rng() * 1.6;
  const bend = -0.6 + rng() * 1.2;
  const phase = rng() * Math.PI * 2;

  const points: Point2D[] = [{ x: baseX, y: baseY }];
  let x = baseX;
  let y = baseY;
  let lastHeading = dir;

  for (let i = 0; i < steps; i++) {
    const u = i / steps;
    const heading =
      dir + bend * u + amp * Math.sin(u * Math.PI * waves + phase) * Math.min(1, 3 * u);
    x += Math.cos(heading) * ds;
    y += Math.sin(heading) * ds;
    points.push({ x, y });
    lastHeading = heading;
  }

  return { points, endAngle: lastHeading };
}

function buildCurlSpiral(
  tip: Point2D,
  endAngle: number,
  rng: () => number
): Point2D[] {
  const side = rng() < 0.5 ? 1 : -1;
  const r0 = 0.05 + rng() * 0.05;
  const turns = 1.6;
  const count = 14;
  const normalAngle = endAngle + side * (Math.PI / 2);
  const cx = tip.x + Math.cos(normalAngle) * r0;
  const cy = tip.y + Math.sin(normalAngle) * r0;
  const startTheta = normalAngle + Math.PI;

  const pts: Point2D[] = [{ x: tip.x, y: tip.y }];
  for (let i = 1; i <= count; i++) {
    const t = i / count;
    const r = lerp(r0, r0 * 0.5, t);
    const theta = startTheta + side * t * turns * Math.PI * 2;
    pts.push({
      x: cx + Math.cos(theta) * r,
      y: cy + Math.sin(theta) * r,
    });
  }
  return pts;
}

function buildWeaveSegments(
  rng: () => number,
  forcedFirstLayer?: 0 | 1
): StemSegment[] {
  const cutCount = 1 + Math.floor(rng() * 3); // 1-3 cuts
  const cuts: number[] = [];
  for (let i = 0; i < cutCount; i++) {
    cuts.push(0.15 + rng() * 0.7);
  }
  cuts.sort((a, b) => a - b);

  // Deduplicate cuts that are too close
  const filtered: number[] = [];
  for (const c of cuts) {
    if (filtered.length === 0 || c - filtered[filtered.length - 1] > 0.08) {
      filtered.push(c);
    }
  }

  const segments: StemSegment[] = [];
  let layer: 0 | 1 =
    forcedFirstLayer !== undefined ? forcedFirstLayer : rng() < 0.5 ? 0 : 1;
  let prevU = 0;

  for (const cut of filtered) {
    const hasGap = rng() < 0.3;
    const gap = hasGap ? 0.02 + rng() * 0.03 : 0;
    const endU = Math.max(prevU + 0.02, cut - gap * 0.5);
    segments.push({ startU: prevU, endU, layer });
    prevU = Math.min(0.98, cut + gap * 0.5);
    layer = layer === 0 ? 1 : 0;
  }

  segments.push({ startU: prevU, endU: 1, layer });
  return segments;
}

function layerAtU(segments: StemSegment[], u: number): 0 | 1 {
  for (const seg of segments) {
    if (u >= seg.startU && u <= seg.endU) return seg.layer;
  }
  return segments[segments.length - 1]?.layer ?? 0;
}

function createPoppySpec(
  tipPt: Point2D,
  wS: number,
  wordParams: WordParams,
  isBranch: boolean,
  rng: () => number,
  extraDelayMs = 0,
  offsetX = 0,
  offsetY = 0,
  radiusScale = 1
): PoppySpec {
  const baseR = (0.17 + rng() * 0.16) * wordParams.bloomScale;
  const radiusS = baseR * (isBranch ? 0.75 : 1) * radiusScale;
  const cx = tipPt.x + offsetX;
  const cy = tipPt.y + offsetY;
  const overLetter =
    cy >= -0.78 && cy <= 0.05 && Math.abs(cx) <= 0.5 * wS;
  const layer: 0 | 1 = overLetter
    ? rng() < 0.78
      ? 0
      : 1
    : rng() < 0.6
      ? 1
      : 0;

  const petalAngles: number[][] = [];
  for (let p = 0; p < 4; p++) {
    petalAngles.push([
      (rng() - 0.5) * 0.09,
      (rng() - 0.5) * 0.09,
      (rng() - 0.5) * 0.09,
    ]);
  }

  return {
    id: allocId(),
    offsetX,
    offsetY,
    radiusS,
    rotation: -0.5 + rng() * 1.0,
    phase1: rng() * Math.PI * 2,
    phase2: rng() * Math.PI * 2,
    layer,
    extraDelayMs,
    petalAngles,
  };
}

function createStem(options: {
  points: Point2D[];
  endAngle: number;
  lengthS: number;
  delayMs: number;
  durationMs?: number;
  isBranch: boolean;
  isCutBloom?: boolean;
  isTendril?: boolean;
  isBridge?: boolean;
  bridgeData?: StemSpec['bridgeData'];
  wS: number;
  wordParams: WordParams;
  rng: () => number;
  forcedTip?: TipKind;
  forcedFirstLayer?: 0 | 1;
  allowFork?: boolean;
}): StemSpec {
  const {
    points,
    endAngle,
    lengthS,
    delayMs,
    isBranch,
    isCutBloom,
    isTendril,
    isBridge,
    bridgeData,
    wS,
    wordParams,
    rng,
    forcedTip,
    forcedFirstLayer,
    allowFork = true,
  } = options;

  const durationMs =
    options.durationMs ?? Math.max(320, lengthS * 620);
  const segments = buildWeaveSegments(rng, forcedFirstLayer);
  const tipLayer = segments[segments.length - 1].layer;

  // Fine hairs (0-2)
  const hairCount = isTendril ? 0 : Math.floor(rng() * 3);
  const hairs: StemHair[] = [];
  for (let i = 0; i < hairCount; i++) {
    const u = 0.2 + rng() * 0.65;
    hairs.push({
      id: allocId(),
      u,
      side: rng() < 0.5 ? 1 : -1,
      angleOffset: 2.3 + rng() * 0.4, // ~2.5 rad off stem
      layer: layerAtU(segments, u),
    });
  }

  // Leaves (0-3)
  const rawLeafCount = isTendril ? 0 : Math.floor(rng() * 2.8 * wordParams.leafiness);
  const leafCount = clamp(rawLeafCount, 0, 3);
  const leafUs: number[] = [];
  for (let i = 0; i < leafCount; i++) {
    leafUs.push(0.25 + rng() * 0.6);
  }
  leafUs.sort((a, b) => a - b);

  let side: 1 | -1 = rng() < 0.5 ? 1 : -1;
  const leaves: StemLeaf[] = leafUs.map((u) => {
    side = side === 1 ? -1 : 1;
    return {
      id: allocId(),
      u,
      side,
      angleOffset: 0.55 + rng() * 0.5,
      lengthS: (0.14 + rng() * 0.2) * (isBranch ? 0.8 : 1),
      bend: (rng() - 0.5) * 1.2,
      layer: layerAtU(segments, u),
      triggerProgress: u,
    };
  });

  // Tip selection
  let tipKind: TipKind;
  if (forcedTip) {
    tipKind = forcedTip;
  } else if (rng() < wordParams.poppyChance) {
    tipKind = 'poppy';
  } else {
    const r = rng();
    if (r < 0.45) tipKind = 'pod';
    else if (r < 0.6) tipKind = 'leaf';
    else tipKind = 'curl';
  }

  const tipPt = points[points.length - 1];
  const tip: StemTip = {
    kind: tipKind,
    layer: tipLayer,
    lengthS:
      tipKind === 'pod'
        ? 0.11 + rng() * 0.05
        : tipKind === 'leaf'
          ? 0.16 + rng() * 0.16
          : 0,
    bend: (rng() - 0.5) * 0.8,
  };

  if (tipKind === 'poppy') {
    const poppy = createPoppySpec(tipPt, wS, wordParams, isBranch, rng, 0);
    tip.poppy = poppy;
    tip.layer = poppy.layer;
    // 10% chance of smaller twin beside it, 120 ms later
    if (rng() < 0.1) {
      const twinAngle = endAngle + (rng() < 0.5 ? 1 : -1) * (0.7 + rng() * 0.6);
      const twinDist = poppy.radiusS * (1.2 + rng() * 0.5);
      const twinScale = 0.6 + rng() * 0.3;
      tip.twinPoppy = createPoppySpec(
        tipPt,
        wS,
        wordParams,
        isBranch,
        rng,
        120,
        Math.cos(twinAngle) * twinDist,
        Math.sin(twinAngle) * twinDist,
        twinScale
      );
    }
  } else if (tipKind === 'curl') {
    tip.curlPoints = buildCurlSpiral(tipPt, endAngle, rng);
  }

  // Fork 30% of top-level stems into a side branch
  let branch: StemSpec | undefined;
  if (!isBranch && !isTendril && !isCutBloom && allowFork && rng() < 0.3) {
    const forkU = 0.35 + rng() * 0.35;
    const idx = Math.min(points.length - 2, Math.floor(forkU * (points.length - 1)));
    const pA = points[idx];
    const pB = points[idx + 1];
    const parentTangent = Math.atan2(pB.y - pA.y, pB.x - pA.x);
    const branchDir =
      parentTangent + (rng() < 0.5 ? 1 : -1) * (0.45 + rng() * 0.45);
    const branchLen = lengthS * (0.35 + rng() * 0.2);
    const branchVine = buildVinePoints(
      pA.x,
      pA.y,
      branchDir,
      branchLen,
      wordParams.curviness,
      rng
    );
    const parentLayerAtFork = layerAtU(segments, forkU);
    branch = createStem({
      points: branchVine.points,
      endAngle: branchVine.endAngle,
      lengthS: branchLen,
      delayMs: delayMs + durationMs * forkU,
      isBranch: true,
      wS,
      wordParams,
      rng,
      forcedFirstLayer: parentLayerAtFork,
      allowFork: false,
    });
  }

  return {
    id: allocId(),
    isBranch,
    isCutBloom,
    isTendril,
    isBridge,
    bridgeData,
    points,
    endAngle,
    lengthS,
    widthS: isBranch ? 0.017 * 0.82 : 0.017,
    delayMs,
    durationMs,
    tipTriggerMs: delayMs + durationMs * 0.8,
    segments,
    hairs,
    leaves,
    tip,
    branch,
  };
}

export function sampleBridgePoints(
  p0: Point2D,
  p3: Point2D,
  bulge: number,
  cutRatio: number
): { points: Point2D[]; endAngle: number; lengthS: number } {
  const c1: Point2D = {
    x: lerp(p0.x, p3.x, 0.33),
    y: lerp(p0.y, p3.y, 0.33) + bulge,
  };
  const c2: Point2D = {
    x: lerp(p0.x, p3.x, 0.66),
    y: lerp(p0.y, p3.y, 0.66) + bulge,
  };

  const steps = 40;
  const points: Point2D[] = [];
  let lengthS = 0;

  for (let i = 0; i <= steps; i++) {
    const t = (i / steps) * cutRatio;
    const omt = 1 - t;
    const x =
      omt * omt * omt * p0.x +
      3 * omt * omt * t * c1.x +
      3 * omt * t * t * c2.x +
      t * t * t * p3.x;
    const y =
      omt * omt * omt * p0.y +
      3 * omt * omt * t * c1.y +
      3 * omt * t * t * c2.y +
      t * t * t * p3.y;
    if (i > 0) {
      const prev = points[i - 1];
      lengthS += Math.hypot(x - prev.x, y - prev.y);
    }
    points.push({ x, y });
  }

  const a = points[points.length - 2];
  const b = points[points.length - 1];
  const endAngle = Math.atan2(b.y - a.y, b.x - a.x);

  return { points, endAngle, lengthS };
}

export function generateLetterGarden(params: {
  id: number;
  char: string;
  wordId: number;
  wordSeed: number;
  indexInWord: number;
  wordParams: WordParams;
  wS: number;
  prevLetter: LetterEntity | null;
  createdAt: number;
}): Pick<LetterEntity, 'stems' | 'tendril' | 'prevLetterId'> {
  const {
    char,
    wordSeed,
    indexInWord,
    wordParams,
    wS,
    prevLetter,
    createdAt,
  } = params;

  if (char === ' ') {
    return { stems: [], tendril: null, prevLetterId: null };
  }

  const rng = mulberry32((wordSeed + indexInWord * 2654435761) >>> 0);
  const stems: StemSpec[] = [];

  // 1 upward stem (always; first letter of word always ends in a poppy)
  {
    const baseX = (rng() * 0.7 - 0.35) * wS;
    const baseY = -rng() * 0.3;
    const dir = -Math.PI / 2 + wordParams.lean / 2 + (rng() * 0.7 - 0.35);
    const lengthS = 0.6 + rng() * 0.5;
    const vine = buildVinePoints(
      baseX,
      baseY,
      dir,
      lengthS,
      wordParams.curviness,
      rng
    );
    stems.push(
      createStem({
        points: vine.points,
        endAngle: vine.endAngle,
        lengthS,
        delayMs: 40,
        isBranch: false,
        wS,
        wordParams,
        rng,
        forcedTip: indexInWord === 0 ? 'poppy' : undefined,
      })
    );
  }

  // Second upward stem with probability 0.45
  if (rng() < 0.45) {
    const baseX = (rng() * 0.7 - 0.35) * wS;
    const baseY = -rng() * 0.3;
    const dir = -Math.PI / 2 + wordParams.lean / 2 + (rng() * 0.7 - 0.35);
    const lengthS = 0.6 + rng() * 0.5;
    const vine = buildVinePoints(
      baseX,
      baseY,
      dir,
      lengthS,
      wordParams.curviness,
      rng
    );
    stems.push(
      createStem({
        points: vine.points,
        endAngle: vine.endAngle,
        lengthS,
        delayMs: 170,
        isBranch: false,
        wS,
        wordParams,
        rng,
      })
    );
  }

  // 40% chance of a downward stem
  if (rng() < 0.4) {
    const baseX = (rng() * 0.7 - 0.35) * wS;
    const baseY = -0.1 - rng() * 0.35;
    const dir = Math.PI / 2 + (rng() * 0.8 - 0.4);
    const lengthS = 0.35 + rng() * 0.35;
    const vine = buildVinePoints(
      baseX,
      baseY,
      dir,
      lengthS,
      wordParams.curviness,
      rng
    );
    stems.push(
      createStem({
        points: vine.points,
        endAngle: vine.endAngle,
        lengthS,
        delayMs: 160,
        isBranch: false,
        wS,
        wordParams,
        rng,
      })
    );
  }

  // Bridge to previous letter in the same word
  let prevLetterId: number | null = null;
  if (
    indexInWord > 0 &&
    prevLetter &&
    !prevLetter.isSpace &&
    rng() < wordParams.bridgeChance
  ) {
    prevLetterId = prevLetter.id;
    const p0: Point2D = {
      x: (rng() * 0.6 - 0.3) * wS,
      y: -0.05 - rng() * 0.55,
    };
    const p3LocalInPrev: Point2D = {
      x: (rng() * 0.6 - 0.3) * prevLetter.wS,
      y: -0.05 - rng() * 0.55,
    };
    const bulge = (rng() < 0.5 ? -1 : 1) * (0.4 + rng() * 0.4);
    const cutRatio = rng() < 0.45 ? 0.7 + rng() * 0.2 : 1.0;

    // Initial nominal offset before layout settles
    const approxDx = -(wS * 0.5 + prevLetter.wS * 0.5);
    const p3: Point2D = {
      x: approxDx + p3LocalInPrev.x,
      y: p3LocalInPrev.y,
    };
    const sampled = sampleBridgePoints(p0, p3, bulge, cutRatio);

    const tipRoll = rng();
    const bridgeTip: TipKind =
      tipRoll < 0.5 ? 'curl' : tipRoll < 0.75 ? 'leaf' : 'poppy';

    stems.push(
      createStem({
        points: sampled.points,
        endAngle: sampled.endAngle,
        lengthS: Math.max(0.4, sampled.lengthS),
        delayMs: 90,
        isBranch: false,
        isBridge: true,
        bridgeData: {
          p0,
          p3LocalInPrev,
          bulge,
          cutRatio,
          prevLetterId: prevLetter.id,
          vineAmp: 0,
          vineWaves: 0,
          vinePhase: 0,
        },
        wS,
        wordParams,
        rng,
        forcedTip: bridgeTip,
      })
    );
  }

  // First letter of a word also grows a side curl pointing left
  if (indexInWord === 0) {
    const baseX = -0.3 * wS;
    const baseY = -0.15 - rng() * 0.3;
    const dir = Math.PI + (rng() * 0.5 - 0.25);
    const lengthS = 0.45 + rng() * 0.3;
    const vine = buildVinePoints(
      baseX,
      baseY,
      dir,
      lengthS,
      wordParams.curviness,
      rng
    );
    stems.push(
      createStem({
        points: vine.points,
        endAngle: vine.endAngle,
        lengthS,
        delayMs: 120,
        isBranch: false,
        wS,
        wordParams,
        rng,
        forcedTip: 'curl',
      })
    );
  }

  // Hidden tendril curl on right side (shown only while last letter in word)
  const tendrilBaseX = 0.25 * wS;
  const tendrilBaseY = -0.15 - rng() * 0.3;
  const tendrilDir = rng() * 1.4 - 0.7;
  const tendrilLength = 0.45 + rng() * 0.25;
  const tendrilVine = buildVinePoints(
    tendrilBaseX,
    tendrilBaseY,
    tendrilDir,
    tendrilLength,
    wordParams.curviness,
    rng
  );
  const tendril = createStem({
    points: tendrilVine.points,
    endAngle: tendrilVine.endAngle,
    lengthS: tendrilLength,
    delayMs: 150,
    durationMs: 450,
    isBranch: false,
    isTendril: true,
    wS,
    wordParams,
    rng,
    forcedTip: 'curl',
    allowFork: false,
  });

  void createdAt;
  return { stems, tendril, prevLetterId };
}

export function generateSpaceCutBlooms(
  letter: LetterEntity,
  now: number
): StemSpec[] {
  const rng = mulberry32(
    (letter.wordSeed + letter.indexInWord * 997 + 1337) >>> 0
  );
  const count = 1 + Math.floor(rng() * 3); // 1-3 extra side stems
  const cutStems: StemSpec[] = [];

  for (let i = 0; i < count; i++) {
    const baseX = (0.1 + rng() * 0.25) * letter.wS;
    const baseY = -0.15 - rng() * 0.35;
    // Fanned around up-and-right (-PI/2 to 0)
    const t = count === 1 ? 0.5 : i / (count - 1);
    const dir = lerp(-1.15, -0.15, t) + (rng() - 0.5) * 0.2;
    const lengthS = 0.4 + rng() * 0.45;
    const vine = buildVinePoints(
      baseX,
      baseY,
      dir,
      lengthS,
      letter.wordParams.curviness,
      rng
    );
    const tipKind: TipKind =
      i === 0 ? 'poppy' : rng() < 0.5 ? 'poppy' : 'pod';

    cutStems.push(
      createStem({
        points: vine.points,
        endAngle: vine.endAngle,
        lengthS,
        delayMs: i * 60,
        isBranch: false,
        isCutBloom: true,
        wS: letter.wS,
        wordParams: letter.wordParams,
        rng,
        forcedTip: tipKind,
        allowFork: false,
      })
    );
  }

  letter.cutAt = now;
  letter.tendrilRecoilAt = now;
  letter.cutStems = cutStems;
  return cutStems;
}

export function reconcileGardenTopology(
  liveLetters: LetterEntity[],
  now: number
): void {
  let prevInWord: LetterEntity | null = null;
  let indexInWord = 0;

  for (let i = 0; i < liveLetters.length; i++) {
    const l = liveLetters[i];
    if (l.isSpace) {
      prevInWord = null;
      indexInWord = 0;
      continue;
    }

    const next = i + 1 < liveLetters.length ? liveLetters[i + 1] : null;
    const followedBySpace = next !== null && next.isSpace;
    const nextInSameWord = next !== null && !next.isSpace;
    const isLastInWord = !nextInSameWord;

    const becameLastOpen = isLastInWord && !followedBySpace && (!l.isLastInWord || l.cutAt !== null);

    l.indexInWord = indexInWord;
    l.isLastInWord = isLastInWord;

    // Reconcile bridge stems with current left neighbor in the same word
    if (prevInWord === null) {
      if (l.prevLetterId !== null) {
        l.stems = l.stems.filter((st) => !st.isBridge);
        l.prevLetterId = null;
      }
    } else {
      l.prevLetterId = prevInWord.id;
      for (const st of l.stems) {
        if (st.isBridge && st.bridgeData) {
          st.bridgeData.prevLetterId = prevInWord.id;
        }
      }
    }

    // Reconcile space-cut blooms vs trailing tendril
    if (followedBySpace) {
      if (l.cutAt === null) {
        generateSpaceCutBlooms(l, now);
      }
    } else {
      l.cutAt = null;
      l.cutStems = [];
      l.tendrilRecoilAt = null;
      if (becameLastOpen) {
        l.tendrilShownAt = now;
      }
    }

    prevInWord = l;
    indexInWord++;
  }
}
