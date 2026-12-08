export interface CharLayoutTarget {
  x: number;
  y: number;
  wS: number; // width in S units
  widthPx: number;
  lineIndex: number;
}

export interface TextLayoutResult {
  size: number;
  wasWrapped: boolean;
  lineCount: number;
  targets: CharLayoutTarget[];
  caretTarget: { x: number; y: number };
}

export type GlyphWidthFn = (ch: string) => number; // width in S=1 units

export function createGlyphMeasurer(
  measureAt100: (ch: string) => number
): { getWidth: GlyphWidthFn; clearCache: () => void } {
  const cache = new Map<string, number>();

  function getWidth(ch: string): number {
    if (ch === '\n') return 0;
    const cached = cache.get(ch);
    if (cached !== undefined) return cached;
    const raw = measureAt100(ch) / 100;
    const w = ch === ' ' ? raw * 1.4 : raw;
    cache.set(ch, w);
    return w;
  }

  function clearCache(): void {
    cache.clear();
  }

  return { getWidth, clearCache };
}

interface LineBucket {
  indices: number[];
  trimmedWidthS: number;
}

function greedyWrap(
  chars: string[],
  widthsS: number[],
  maxWS: number
): LineBucket[] {
  const lines: LineBucket[] = [];
  let current: number[] = [];
  let currentWidth = 0;

  let i = 0;
  while (i < chars.length) {
    if (chars[i] === '\n') {
      current.push(i);
      lines.push({
        indices: current,
        trimmedWidthS: computeTrimmedWidth(current, chars, widthsS),
      });
      current = [];
      currentWidth = 0;
      i++;
      continue;
    }

    if (chars[i] === ' ') {
      // Space attaches to current line if non-empty, otherwise starts/stays
      current.push(i);
      currentWidth += widthsS[i];
      i++;
      continue;
    }

    // Read full word [i, end)
    let end = i;
    let wordWidth = 0;
    while (end < chars.length && chars[end] !== ' ' && chars[end] !== '\n') {
      wordWidth += widthsS[end];
      end++;
    }

    // Check if adding this word exceeds maxWS on a non-empty line
    const hasNonSpaceOnLine = current.some((idx) => chars[idx] !== ' ');
    if (hasNonSpaceOnLine && currentWidth + wordWidth > maxWS) {
      // Trim trailing spaces width for the closed line
      lines.push({
        indices: current,
        trimmedWidthS: computeTrimmedWidth(current, chars, widthsS),
      });
      current = [];
      currentWidth = 0;
    }

    for (let k = i; k < end; k++) {
      current.push(k);
      currentWidth += widthsS[k];
    }
    i = end;
  }

  if (current.length > 0 || lines.length === 0 || chars[chars.length - 1] === '\n') {
    lines.push({
      indices: current,
      trimmedWidthS: computeTrimmedWidth(current, chars, widthsS),
    });
  }

  return lines;
}

function computeTrimmedWidth(
  indices: number[],
  chars: string[],
  widthsS: number[]
): number {
  let end = indices.length - 1;
  while (end >= 0 && (chars[indices[end]] === ' ' || chars[indices[end]] === '\n')) {
    end--;
  }
  let sum = 0;
  for (let i = 0; i <= end; i++) {
    sum += widthsS[indices[i]];
  }
  return sum;
}

function countWords(chars: string[]): number {
  let words = 0;
  let inWord = false;
  for (let i = 0; i < chars.length; i++) {
    if (chars[i] === ' ' || chars[i] === '\n') {
      inWord = false;
    } else if (!inWord) {
      inWord = true;
      words++;
    }
  }
  return words;
}

export function layoutText(
  chars: string[],
  W: number,
  H: number,
  getWidth: GlyphWidthFn,
  previouslyWrapped = false,
  cursorIndex = chars.length
): TextLayoutResult {
  const maxW = W < 600 ? W * 0.68 : W * 0.8;
  const S0 = H * 0.28;

  if (chars.length === 0) {
    return {
      size: S0,
      wasWrapped: false,
      lineCount: 1,
      targets: [],
      caretTarget: { x: W / 2, y: H / 2 },
    };
  }

  const widthsS = chars.map((ch) => getWidth(ch));
  const totalWidthS = widthsS.reduce((acc, v) => acc + v, 0);
  const trimmedTotalWidthS = computeTrimmedWidth(
    chars.map((_, i) => i),
    chars,
    widthsS
  );
  const measureWidthS = Math.max(0.001, trimmedTotalWidthS || totalWidthS);

  let S = Math.min(S0, maxW / measureWidthS);
  const wordCount = countWords(chars);
  const hasExplicitNewline = chars.includes('\n');
  const wrapThreshold = previouslyWrapped ? H * 0.14 : H * 0.1;

  let lines: LineBucket[];
  let wasWrapped = false;

  if (hasExplicitNewline || (wordCount >= 2 && S < wrapThreshold)) {
    wasWrapped = true;
    let lo = H * 0.03;
    let hi = hasExplicitNewline ? S0 : H * 0.15;
    let bestS = lo;
    let bestLines = greedyWrap(chars, widthsS, maxW / lo);

    for (let iter = 0; iter < 22; iter++) {
      const mid = (lo + hi) * 0.5;
      const candidateLines = greedyWrap(chars, widthsS, maxW / mid);
      const maxLineW = candidateLines.reduce(
        (m, line) => Math.max(m, line.trimmedWidthS * mid),
        0
      );
      const totalH = candidateLines.length * 2.1 * mid;
      if (maxLineW <= maxW && totalH <= H * 0.82) {
        bestS = mid;
        bestLines = candidateLines;
        lo = mid;
      } else {
        hi = mid;
      }
    }

    S = bestS;
    lines = bestLines;
  } else {
    lines = [
      {
        indices: chars.map((_, i) => i),
        trimmedWidthS: trimmedTotalWidthS,
      },
    ];
  }

  const lineHeight = 2.1 * S;
  const n = lines.length;
  const targets: CharLayoutTarget[] = new Array(chars.length);

  for (let k = 0; k < n; k++) {
    const line = lines[k];
    const baselineY = H / 2 + (k - (n - 1) / 2) * lineHeight + 0.33 * S;
    const lineWidthPx = line.trimmedWidthS * S;
    let cursorX = W / 2 - lineWidthPx / 2;

    for (let m = 0; m < line.indices.length; m++) {
      const idx = line.indices[m];
      const wPx = widthsS[idx] * S;
      targets[idx] = {
        x: cursorX + wPx * 0.5,
        y: baselineY,
        wS: widthsS[idx],
        widthPx: wPx,
        lineIndex: k,
      };
      cursorX += wPx;
    }
  }

  const clampedCursor = Math.max(0, Math.min(chars.length, cursorIndex));
  let caretTarget: { x: number; y: number };

  if (clampedCursor === 0) {
    const firstTarget = targets[0];
    caretTarget = firstTarget
      ? {
          x: firstTarget.x - firstTarget.widthPx * 0.5 - 0.07 * S,
          y: firstTarget.y - 0.33 * S,
        }
      : { x: W / 2, y: H / 2 };
  } else if (clampedCursor === chars.length) {
    const lastTarget = targets[chars.length - 1];
    caretTarget = lastTarget
      ? {
          x: lastTarget.x + lastTarget.widthPx * 0.5 + 0.07 * S,
          y: lastTarget.y - 0.33 * S,
        }
      : { x: W / 2, y: H / 2 };
  } else {
    const prevTarget = targets[clampedCursor - 1];
    const nextTarget = targets[clampedCursor];
    if (prevTarget && nextTarget && prevTarget.lineIndex === nextTarget.lineIndex) {
      caretTarget = {
        x: (prevTarget.x + prevTarget.widthPx * 0.5 + nextTarget.x - nextTarget.widthPx * 0.5) * 0.5,
        y: prevTarget.y - 0.33 * S,
      };
    } else if (nextTarget) {
      caretTarget = {
        x: nextTarget.x - nextTarget.widthPx * 0.5 - 0.05 * S,
        y: nextTarget.y - 0.33 * S,
      };
    } else if (prevTarget) {
      caretTarget = {
        x: prevTarget.x + prevTarget.widthPx * 0.5 + 0.07 * S,
        y: prevTarget.y - 0.33 * S,
      };
    } else {
      caretTarget = { x: W / 2, y: H / 2 };
    }
  }

  return {
    size: S,
    wasWrapped,
    lineCount: n,
    targets,
    caretTarget,
  };
}
