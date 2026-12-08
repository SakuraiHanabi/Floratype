import { allocId } from './garden';
import { clamp, lerp } from './math';
import { ButterflyRenderState } from './renderer';

export interface OpenPoppyTarget {
  id: number;
  x: number;
  y: number;
  radiusPx: number;
  openMs: number;
}

export interface LiveButterfly {
  id: number;
  seed: number;
  state: 'flying' | 'perched' | 'wandering' | 'leaving';
  x: number;
  y: number;
  vx: number;
  vy: number;
  tilt: number;
  open: number;
  spawnedAt: number;
  clickX: number;
  clickY: number;
  targetPoppyId: number | null;
  leaveSide: -1 | 1;
}

export function spawnButterfly(
  list: LiveButterfly[],
  clickX: number,
  clickY: number,
  width: number,
  height: number,
  nowMs: number,
  openPoppies: OpenPoppyTarget[]
): void {
  // Max 6; oldest leaves when 7th comes
  const active = list.filter((b) => b.state !== 'leaving');
  if (active.length >= 6) {
    const oldest = active[0];
    oldest.state = 'leaving';
    oldest.targetPoppyId = null;
    oldest.leaveSide = oldest.x < width / 2 ? -1 : 1;
  }

  const fromLeft = clickX < width / 2;
  const startX = fromLeft ? 4 : width - 4;
  const startY = height * (0.12 + Math.random() * 0.65);

  const takenIds = new Set(
    list
      .filter((b) => b.state !== 'leaving' && b.targetPoppyId !== null)
      .map((b) => b.targetPoppyId!)
  );

  // Nearest free poppy open > 700ms
  let bestPoppy: OpenPoppyTarget | null = null;
  let bestDist = Infinity;
  for (const p of openPoppies) {
    if (p.openMs <= 700 || takenIds.has(p.id)) continue;
    const d = Math.hypot(p.x - clickX, p.y - clickY);
    if (d < bestDist) {
      bestDist = d;
      bestPoppy = p;
    }
  }

  const aimX = bestPoppy ? bestPoppy.x : clickX;
  const aimY = bestPoppy ? bestPoppy.y - 0.55 * bestPoppy.radiusPx : clickY;
  const aimDist = Math.max(1, Math.hypot(aimX - startX, aimY - startY));
  const initSpeed = 0.24;

  list.push({
    id: allocId(),
    seed: Math.random() * Math.PI * 2,
    state: bestPoppy ? 'flying' : 'wandering',
    x: startX,
    y: startY,
    vx: ((aimX - startX) / aimDist) * initSpeed,
    vy: ((aimY - startY) / aimDist) * initSpeed,
    tilt: 0,
    open: 0.5,
    spawnedAt: nowMs,
    clickX,
    clickY,
    targetPoppyId: bestPoppy ? bestPoppy.id : null,
    leaveSide: fromLeft ? -1 : 1,
  });
}

export function updateButterflies(
  list: LiveButterfly[],
  dtMs: number,
  nowMs: number,
  width: number,
  height: number,
  S: number,
  openPoppies: OpenPoppyTarget[],
  reducedMotion: boolean
): ButterflyRenderState[] {
  const poppyMap = new Map<number, OpenPoppyTarget>();
  for (const p of openPoppies) poppyMap.set(p.id, p);

  const sizePx = Math.max(14, 0.15 * S);
  const easeK = 1 - Math.pow(1 - 0.06, clamp(dtMs, 1, 64) / 16);
  const tSec = nowMs / 1000;

  for (let i = list.length - 1; i >= 0; i--) {
    const b = list[i];
    const ageSec = (nowMs - b.spawnedAt) / 1000;

    if (b.state === 'flying') {
      const target =
        b.targetPoppyId !== null ? poppyMap.get(b.targetPoppyId) : undefined;
      if (!target) {
        // Poppy disappeared
        b.state = 'leaving';
        b.targetPoppyId = null;
      } else {
        const tx = target.x;
        const ty = target.y - 0.55 * target.radiusPx;
        const dx = tx - b.x;
        const dy = ty - b.y;
        const dist = Math.hypot(dx, dy);

        if (dist < 6 || reducedMotion) {
          b.state = 'perched';
          b.x = tx;
          b.y = ty;
          b.vx = 0;
          b.vy = 0;
          b.tilt = 0;
        } else {
          const speed = Math.min(0.34, 0.06 + 0.0016 * dist);
          const wobbleX = Math.sin(7 * tSec + b.seed) * 0.12;
          const wobbleY = Math.cos(4.3 * tSec + b.seed) * 0.1;
          const desiredVx = (dx / dist) * speed + wobbleX * speed;
          const desiredVy = (dy / dist) * speed + wobbleY * speed;

          b.vx = lerp(b.vx, desiredVx, easeK);
          b.vy = lerp(b.vy, desiredVy, easeK);
          b.x += b.vx * dtMs;
          b.y += b.vy * dtMs + Math.sin(13 * tSec + b.seed) * 0.6 * (dtMs / 16);
          b.tilt = lerp(b.tilt, clamp(b.vx * 2.2, -0.5, 0.5), 0.15);
          b.open = reducedMotion ? 0.8 : Math.abs(Math.cos(17 * tSec + b.seed));
        }
      }
    } else if (b.state === 'perched') {
      const target =
        b.targetPoppyId !== null ? poppyMap.get(b.targetPoppyId) : undefined;
      if (!target) {
        b.state = 'leaving';
        b.targetPoppyId = null;
      } else {
        b.x = target.x;
        b.y = target.y - 0.55 * target.radiusPx;
        b.tilt = lerp(b.tilt, 0, 0.15);
        if (reducedMotion) {
          b.open = 0.5;
        } else if (Math.sin(0.9 * tSec + b.seed) > 0.75) {
          b.open = Math.abs(Math.cos(17 * tSec + b.seed));
        } else {
          b.open = 0.25 + 0.15 * Math.sin(3 * tSec + b.seed);
        }
      }
    } else if (b.state === 'wandering') {
      if (ageSec > 3.5) {
        b.state = 'leaving';
      } else {
        // Also opportunistically pick up a poppy if one opened!
        const taken = new Set(
          list
            .filter((o) => o !== b && o.targetPoppyId !== null)
            .map((o) => o.targetPoppyId!)
        );
        const free = openPoppies.find(
          (p) => p.openMs > 700 && !taken.has(p.id)
        );
        if (free) {
          b.targetPoppyId = free.id;
          b.state = 'flying';
        } else {
          const tx = b.clickX + Math.sin(1.7 * tSec + b.seed) * 65;
          const ty = b.clickY + Math.cos(2.3 * tSec + b.seed) * 45;
          const dx = tx - b.x;
          const dy = ty - b.y;
          const dist = Math.max(1, Math.hypot(dx, dy));
          const speed = Math.min(0.28, 0.06 + 0.0014 * dist);
          b.vx = lerp(b.vx, (dx / dist) * speed, easeK);
          b.vy = lerp(b.vy, (dy / dist) * speed, easeK);
          b.x += b.vx * dtMs;
          b.y += b.vy * dtMs + Math.sin(13 * tSec + b.seed) * 0.6 * (dtMs / 16);
          b.tilt = lerp(b.tilt, clamp(b.vx * 2.2, -0.5, 0.5), 0.15);
          b.open = reducedMotion ? 0.7 : Math.abs(Math.cos(17 * tSec + b.seed));
        }
      }
    } else if (b.state === 'leaving') {
      const desiredVx = b.leaveSide * 0.28;
      const desiredVy = -0.22;
      b.vx = lerp(b.vx, desiredVx, easeK);
      b.vy = lerp(b.vy, desiredVy, easeK);
      b.x += b.vx * dtMs;
      b.y += b.vy * dtMs;
      b.tilt = lerp(b.tilt, clamp(b.vx * 2.2, -0.5, 0.5), 0.15);
      b.open = reducedMotion ? 0.7 : Math.abs(Math.cos(17 * tSec + b.seed));

      if (b.y < -80 || b.x < -80 || b.x > width + 80 || b.y > height + 80) {
        list.splice(i, 1);
        continue;
      }
    }
  }

  return list.map((b) => ({
    id: b.id,
    x: b.x,
    y: b.y,
    tilt: b.tilt,
    open: b.open,
    sizePx,
  }));
}
