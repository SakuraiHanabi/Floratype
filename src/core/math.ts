export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashInt(id: number, frame: number): number {
  let x = (id * 374761393 + frame * 668265263) | 0;
  x = Math.imul(x ^ (x >>> 13), 1274126177);
  return (x ^ (x >>> 16)) >>> 0;
}

export function hashFloat(id: number, frame: number, channel: number): number {
  const h = hashInt(id + channel * 104729, frame);
  return h / 4294967296;
}

export function clamp(val: number, min: number, max: number): number {
  return val < min ? min : val > max ? max : val;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function easeOutCubic(t: number): number {
  const u = clamp(t, 0, 1);
  return 1 - Math.pow(1 - u, 3);
}

export function smoothstep(x: number): number {
  const t = clamp(x, 0, 1);
  return t * t * (3 - 2 * t);
}

export function springLeaf(tSec: number): number {
  if (tSec <= 0) return 0;
  return 1 - Math.exp(-7 * tSec) * Math.cos(15 * tSec);
}

export function springPetal(tSec: number): number {
  if (tSec <= 0) return 0;
  return 1 - Math.exp(-8 * tSec) * Math.cos(14 * tSec);
}

export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
