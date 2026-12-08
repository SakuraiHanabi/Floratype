export const IDLE_DEMO_PHRASE = 'Red Poppy';
export const IDLE_INITIAL_DELAY_MS = 450;
export const IDLE_RESUME_DELAY_MS = 5000;

export type IdleDemoAction =
  | { atMs: number; kind: 'type'; char: string }
  | { atMs: number; kind: 'backspace' };

export interface IdleDemoCycle {
  phrase: string;
  steps: IdleDemoAction[];
  cycleDurationMs: number;
}

export interface IdleDemoRunner {
  active: boolean;
  startedAt: number;
  stepIndex: number;
}

export interface IdleStartCheck {
  mode: 'type' | 'poster';
  reducedMotion: boolean;
  demoActive: boolean;
  liveLetterCount: number;
  plantedPoppyCount: number;
  nowMs: number;
  lastUserActivityAt: number;
  hasUserInteracted: boolean;
}

const CHAR_DELAY_PATTERN_MS = [170, 155, 195, 165, 185, 150, 205];

export function buildIdleDemoCycle(phrase: string = IDLE_DEMO_PHRASE): IdleDemoCycle {
  const chars = Array.from(phrase);
  const steps: IdleDemoAction[] = [];
  let cursorMs = 120;

  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    if (ch === ' ') {
      cursorMs += 240;
      steps.push({ atMs: cursorMs, kind: 'type', char: ch });
      cursorMs += 340;
    } else {
      cursorMs += CHAR_DELAY_PATTERN_MS[i % CHAR_DELAY_PATTERN_MS.length];
      steps.push({ atMs: cursorMs, kind: 'type', char: ch });
    }
  }

  // Hold full phrase so blooms finish opening and sway gently
  cursorMs += 2800;

  // Rhythmically backspace from end back to empty
  for (let i = 0; i < chars.length; i++) {
    cursorMs += i === 0 ? 0 : 85;
    steps.push({ atMs: cursorMs, kind: 'backspace' });
  }

  // Rest empty briefly before next loop
  cursorMs += 1100;

  return {
    phrase,
    steps,
    cycleDurationMs: cursorMs,
  };
}

export function createIdleDemoRunner(): IdleDemoRunner {
  return {
    active: false,
    startedAt: 0,
    stepIndex: 0,
  };
}

export function shouldStartIdleDemo(check: IdleStartCheck): boolean {
  if (check.mode !== 'type') return false;
  if (check.reducedMotion) return false;
  if (check.demoActive) return false;
  if (check.liveLetterCount > 0) return false;
  if (check.plantedPoppyCount > 0) return false;

  const delayMs = check.hasUserInteracted
    ? IDLE_RESUME_DELAY_MS
    : IDLE_INITIAL_DELAY_MS;
  return check.nowMs - check.lastUserActivityAt >= delayMs;
}

export function startIdleDemoRunner(runner: IdleDemoRunner, nowMs: number): void {
  runner.active = true;
  runner.startedAt = nowMs;
  runner.stepIndex = 0;
}

export function stopIdleDemoRunner(runner: IdleDemoRunner): void {
  runner.active = false;
  runner.startedAt = 0;
  runner.stepIndex = 0;
}

export function advanceIdleDemoRunner(
  runner: IdleDemoRunner,
  nowMs: number,
  cycle: IdleDemoCycle
): { dueActions: IdleDemoAction[]; cycleCompleted: boolean } {
  if (!runner.active) {
    return { dueActions: [], cycleCompleted: false };
  }

  const elapsed = nowMs - runner.startedAt;
  if (elapsed < 0) {
    return { dueActions: [], cycleCompleted: false };
  }

  // If browser tab slept across multiple cycles, reset cleanly to start of a new cycle
  if (elapsed > cycle.cycleDurationMs + 1500) {
    runner.startedAt = nowMs;
    runner.stepIndex = 0;
    return { dueActions: [], cycleCompleted: true };
  }

  const dueActions: IdleDemoAction[] = [];
  while (
    runner.stepIndex < cycle.steps.length &&
    elapsed >= cycle.steps[runner.stepIndex].atMs
  ) {
    dueActions.push(cycle.steps[runner.stepIndex]);
    runner.stepIndex++;
  }

  let cycleCompleted = false;
  if (
    runner.stepIndex >= cycle.steps.length &&
    elapsed >= cycle.cycleDurationMs
  ) {
    runner.startedAt += cycle.cycleDurationMs;
    runner.stepIndex = 0;
    cycleCompleted = true;
  }

  return { dueActions, cycleCompleted };
}
