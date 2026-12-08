import test from 'node:test';
import assert from 'node:assert/strict';
import { PALETTES, getBarLineColor, isLightPalette } from './palettes';
import { createGlyphMeasurer, layoutText } from './layout';
import {
  createWordParams,
  generateLetterGarden,
  generateSpaceCutBlooms,
  reconcileGardenTopology,
  LetterEntity,
} from './garden';
import { buildStoredZip, crc32 } from './zip';
import { buildPosterGarden, POSTER_PRESETS } from './poster';
import { PixelBuffer, derivePixelShades } from './pixel';
import { getPixelScale } from './renderer';
import {
  CANVAS_FONTS,
  getStyledPixelGlyph,
  measureStyledGlyphAt100,
} from './fonts';
import { AppLang, STRINGS } from './i18n';
import {
  IDLE_DEMO_PHRASE,
  IDLE_INITIAL_DELAY_MS,
  IDLE_RESUME_DELAY_MS,
  advanceIdleDemoRunner,
  buildIdleDemoCycle,
  createIdleDemoRunner,
  shouldStartIdleDemo,
  startIdleDemoRunner,
  stopIdleDemoRunner,
} from './idleDemo';
import { encodeFramesToGif, encodeGifFromFrameRendererAsync } from './gif';
import {
  DEFAULT_APP_SETTINGS,
  loadAppSettings,
  normalizeAppSettings,
  saveAppSettings,
  shouldAutoHideUi,
} from './settings';
import { encodeGardenShareUrl, parseGardenShareParams } from './share';

test('palettes match specification', () => {
  assert.equal(PALETTES.length, 10);
  assert.equal(PALETTES[0].name, 'Ember');
  assert.equal(PALETTES[0].bg, '#1C1C1B');
  assert.equal(isLightPalette(PALETTES[0].bg), false);
  assert.equal(isLightPalette('#F1EBE0'), true); // Linen R=241 > 140
  assert.equal(getBarLineColor('#1C1C1B'), 'rgba(255,255,255,.22)');
  assert.equal(getBarLineColor('#F1EBE0'), 'rgba(0,0,0,.22)');
});

test('layoutText handles empty, desktop single-line, and mobile wrapping', () => {
  const { getWidth } = createGlyphMeasurer((ch) => (ch === ' ' ? 26 : 56));

  // Empty
  const empty = layoutText([], 1440, 900, getWidth);
  assert.equal(empty.size, 900 * 0.28);
  assert.equal(empty.caretTarget.x, 720);
  assert.equal(empty.caretTarget.y, 450);

  // Desktop "red poppy"
  const desktop = layoutText(Array.from('red poppy'), 1440, 900, getWidth);
  assert.equal(desktop.wasWrapped, false);
  assert.equal(desktop.lineCount, 1);
  assert.ok(desktop.size > 0 && desktop.size <= 900 * 0.28);
  // Total width fits inside 80% of 1440
  const first = desktop.targets[0];
  const last = desktop.targets[desktop.targets.length - 1];
  const span = last.x + last.widthPx * 0.5 - (first.x - first.widthPx * 0.5);
  assert.ok(span <= 1440 * 0.8 + 1);

  // Mobile 390x844 "red poppy" wraps onto two lines
  const mobile = layoutText(Array.from('red poppy'), 390, 844, getWidth);
  assert.equal(mobile.wasWrapped, true);
  assert.equal(mobile.lineCount, 2);
  assert.ok(mobile.lineCount * 2.1 * mobile.size <= 844 * 0.82 + 1);
});

test('garden generation creates seeded word params, first-letter poppy, and cut blooms', () => {
  const wp = createWordParams(42);
  assert.ok(wp.poppyChance >= 0.24 && wp.poppyChance <= 0.46);
  assert.ok(wp.bridgeChance >= 0.45 && wp.bridgeChance <= 0.95);

  const g0 = generateLetterGarden({
    id: 1,
    char: 'r',
    wordId: 1,
    wordSeed: 42,
    indexInWord: 0,
    wordParams: wp,
    wS: 0.55,
    prevLetter: null,
    createdAt: 0,
  });

  // First letter's first upward stem always ends in a poppy
  assert.equal(g0.stems[0].tip.kind, 'poppy');
  assert.ok(g0.tendril !== null);

  const entity: LetterEntity = {
    id: 1,
    char: 'r',
    isSpace: false,
    wordId: 1,
    wordSeed: 42,
    indexInWord: 0,
    wordParams: wp,
    wS: 0.55,
    createdAt: 0,
    deadAt: null,
    cutAt: null,
    tendrilShownAt: 0,
    tendrilRecoilAt: null,
    isLastInWord: true,
    x: 500,
    y: 450,
    targetX: 500,
    targetY: 450,
    leanX: 0,
    leanY: 0,
    faceX: 0,
    faceY: 0,
    stems: g0.stems,
    tendril: g0.tendril,
    cutStems: [],
    prevLetterId: null,
  };

  const cuts = generateSpaceCutBlooms(entity, 1000);
  assert.ok(cuts.length >= 1 && cuts.length <= 3);
  assert.equal(cuts[0].tip.kind, 'poppy');
  assert.equal(entity.cutAt, 1000);
});

test('poster garden builder constructs scaled garden and 7 presets exist', () => {
  assert.equal(POSTER_PRESETS.length, 7);
  const { getWidth } = createGlyphMeasurer((ch) => (ch === ' ' ? 26 : 56));
  const pg = buildPosterGarden('red poppy', 7, getWidth);
  assert.equal(pg.words, 'red poppy');
  assert.ok(pg.letters.length === 9);
  assert.ok(pg.poppyAnchors.length >= 2);
});

test('stored ZIP builder produces valid PKZIP structure and CRC32', () => {
  const payload = new TextEncoder().encode('hello letterbloom');
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926);

  const zip = buildStoredZip([
    { name: 'frame-0001.png', data: payload },
    { name: 'frame-0002.png', data: payload },
  ]);

  // Local file header magic PK\x03\x04
  assert.equal(zip[0], 0x50);
  assert.equal(zip[1], 0x4b);
  assert.equal(zip[2], 0x03);
  assert.equal(zip[3], 0x04);

  // End of central directory magic PK\x05\x06 at end
  const eocdOffset = zip.length - 22;
  assert.equal(zip[eocdOffset], 0x50);
  assert.equal(zip[eocdOffset + 1], 0x4b);
  assert.equal(zip[eocdOffset + 2], 0x05);
  assert.equal(zip[eocdOffset + 3], 0x06);
});

test('pixel shading, scale breakpoints, and PixelBuffer rasterization + SVG RLE', () => {
  assert.equal(getPixelScale(1440, 900), 4);
  assert.equal(getPixelScale(800, 600), 3);
  assert.equal(getPixelScale(390, 844), 2);

  const emberShades = derivePixelShades(PALETTES[0]);
  assert.equal(emberShades.isLight, false);
  assert.notEqual(emberShades.flowerHighlight, emberShades.flower);
  assert.notEqual(emberShades.flowerSelOut, emberShades.flower);

  const nightShades = derivePixelShades(PALETTES[1]);
  assert.notEqual(nightShades.typeInnerShadow, nightShades.type);

  const linenShades = derivePixelShades(PALETTES[6]);
  assert.equal(linenShades.isLight, true);
  assert.notEqual(linenShades.stemSelOut, linenShades.stem);
  assert.notEqual(linenShades.typeHighlight, linenShades.type);

  const pb = new PixelBuffer(16, 16, false);
  pb.clear('#1C1C1B');
  pb.drawLine(2, 2, 6, 2, 1, '#A8A08A', 1);
  pb.fillPolygon(
    [
      { x: 8, y: 8 },
      { x: 13, y: 8 },
      { x: 13, y: 12 },
      { x: 8, y: 12 },
    ],
    '#D9603A',
    1
  );
  const svg = pb.toSvgString(64, 64, '#1C1C1B');
  assert.ok(svg.includes('shape-rendering="crispEdges"'));
  assert.ok(svg.includes('fill="#d9603a"'));
  assert.ok(svg.includes('fill="#a8a08a"'));
});

test('multi-font pixel engine provides classic, hibit, and retro styles with 3-tone shading', () => {
  assert.equal(CANVAS_FONTS.length, 3);
  const stubMeasure = (ch: string) => (ch === ' ' ? 26 : 56);
  const wClassic = measureStyledGlyphAt100('p', 'classic', stubMeasure);
  const wHibit = measureStyledGlyphAt100('p', 'hibit', stubMeasure);
  const wRetro = measureStyledGlyphAt100('p', 'retro', stubMeasure);
  assert.ok(wClassic > 0 && wHibit > wClassic && wRetro > 0);

  for (const ch of ['r', 'e', 'd', 'p', 'o', 'y', 'A', 'Z', '0', '9', '!']) {
    const g = getStyledPixelGlyph(ch, 50, 'retro');
    assert.ok(g && g.w > 0 && g.h > 0, `retro glyph ${ch} missing`);
    const tones = new Set(g.mask);
    assert.ok(tones.has(1) || tones.has(2), `retro glyph ${ch} has no foreground tones`);
  }
});

test('i18n dictionaries cover every palette, canvas font, and poster preset in zh and en', () => {
  const langs: AppLang[] = ['zh', 'en'];
  for (const lang of langs) {
    const s = STRINGS[lang];
    assert.ok(s.pageTitle.trim().length > 0);
    assert.equal(s.hintsDesktop.length, 3);
    assert.equal(s.hintsTouch.length, 3);

    for (const p of PALETTES) {
      assert.ok(s.palettes[p.id]?.trim().length > 0, `${lang} missing palette ${p.id}`);
    }
    for (const f of CANVAS_FONTS) {
      assert.ok(s.fonts[f.id]?.label.trim().length > 0, `${lang} missing font label ${f.id}`);
      assert.ok(s.fonts[f.id]?.subtitle.trim().length > 0, `${lang} missing font subtitle ${f.id}`);
    }
    for (const preset of POSTER_PRESETS) {
      const pInfo = s.poster.presets[preset.id];
      assert.ok(pInfo?.title.trim().length > 0, `${lang} missing preset title ${preset.id}`);
      assert.ok(
        pInfo.subtitle(preset.durationSec).includes(String(preset.durationSec)),
        `${lang} preset subtitle ${preset.id} missing duration`
      );
    }
    assert.ok(s.wordmark.trim().length > 0, `${lang} missing wordmark`);
    assert.equal(s.exportGif, 'GIF');
    assert.ok(s.exportMenuBtn.trim().length > 0, `${lang} missing exportMenuBtn`);
    assert.ok(s.poster.exportGif.trim().length > 0, `${lang} missing poster.exportGif`);
    assert.ok(s.poster.startingGif.trim().length > 0, `${lang} missing poster.startingGif`);
    assert.ok(s.poster.savedGif(20).includes('20'), `${lang} missing poster.savedGif count`);
    assert.ok(s.poster.renderingGif(3, 20).includes('3/20'), `${lang} missing poster.renderingGif`);
    assert.ok(s.poster.gifFailed.trim().length > 0, `${lang} missing poster.gifFailed`);
    assert.ok(s.settings.title.trim().length > 0, `${lang} missing settings.title`);
    assert.ok(s.settings.language.trim().length > 0, `${lang} missing settings.language`);
    assert.ok(s.settings.autoHideUi.trim().length > 0, `${lang} missing settings.autoHideUi`);
    assert.ok(s.settings.delaySeconds(4).includes('4'), `${lang} missing settings.delaySeconds`);
    assert.ok(s.poster.fpsUnit.includes('30'), `${lang} poster fpsUnit missing 30`);
    assert.ok(s.poster.videoUnsupported.trim().length > 0, `${lang} missing videoUnsupported`);
    assert.ok(s.poster.recordingVideo('mp4', 1, 10).includes('1/10'));
    assert.ok(s.poster.renderingPng(2, 10).includes('2/10'));
  }
});

test('layoutText positions caret accurately at start, middle, line-wrap, and end', () => {
  const { getWidth } = createGlyphMeasurer((ch) => (ch === ' ' ? 26 : 56));
  const chars = Array.from('red poppy');

  const atStart = layoutText(chars, 1440, 900, getWidth, false, 0);
  const atMid = layoutText(chars, 1440, 900, getWidth, false, 2);
  const atEnd = layoutText(chars, 1440, 900, getWidth, false, chars.length);

  assert.ok(atStart.caretTarget.x < atStart.targets[0].x);
  assert.ok(atMid.caretTarget.x > atMid.targets[1].x && atMid.caretTarget.x < atMid.targets[2].x);
  assert.ok(atEnd.caretTarget.x > atEnd.targets[chars.length - 1].x);

  // Mobile wrapped boundary: cursor at index 4 (start of "poppy" on line 2) sits near line 2 start
  const mobileWrap = layoutText(chars, 390, 844, getWidth, true, 4);
  assert.equal(mobileWrap.wasWrapped, true);
  assert.ok(mobileWrap.caretTarget.y > mobileWrap.targets[0].y);
  assert.ok(mobileWrap.caretTarget.x < mobileWrap.targets[4].x);
});

test('reconcileGardenTopology updates bridges, tendrils, and space-cut blooms on mid-text edits', () => {
  const wp = createWordParams(7);
  const mkChar = (id: number, ch: string, prev: LetterEntity | null, idx: number): LetterEntity => {
    const g = generateLetterGarden({
      id,
      char: ch,
      wordId: 1,
      wordSeed: 7,
      indexInWord: idx,
      wordParams: wp,
      wS: 0.5,
      prevLetter: prev,
      createdAt: 0,
    });
    return {
      id,
      char: ch,
      isSpace: ch === ' ',
      wordId: 1,
      wordSeed: 7,
      indexInWord: idx,
      wordParams: wp,
      wS: 0.5,
      createdAt: 0,
      deadAt: null,
      cutAt: null,
      tendrilShownAt: 0,
      tendrilRecoilAt: null,
      isLastInWord: true,
      x: 100 + idx * 40,
      y: 200,
      targetX: 100 + idx * 40,
      targetY: 200,
      leanX: 0,
      leanY: 0,
      faceX: 0,
      faceY: 0,
      stems: g.stems,
      tendril: g.tendril,
      cutStems: [],
      prevLetterId: g.prevLetterId,
    };
  };

  const r = mkChar(1, 'r', null, 0);
  const e = mkChar(2, 'e', r, 1);
  const d = mkChar(3, 'd', e, 2);
  reconcileGardenTopology([r, e, d], 100);
  assert.equal(r.isLastInWord, false);
  assert.equal(e.isLastInWord, false);
  assert.equal(d.isLastInWord, true);
  assert.equal(d.prevLetterId, e.id);

  // Insert space between 'r' and 'e'
  const sp = mkChar(4, ' ', null, 0);
  reconcileGardenTopology([r, sp, e, d], 250);
  assert.equal(r.isLastInWord, true);
  assert.equal(r.cutAt, 250);
  assert.ok(r.cutStems.length >= 1);
  assert.equal(e.prevLetterId, null);
  assert.equal(e.stems.some((st) => st.isBridge), false);
});

test('idle demo cycle types "Red Poppy", pauses, backspaces completely, and loops cleanly', () => {
  const cycle = buildIdleDemoCycle(IDLE_DEMO_PHRASE);
  const typeSteps = cycle.steps.filter((s) => s.kind === 'type');
  const backspaceSteps = cycle.steps.filter((s) => s.kind === 'backspace');

  assert.equal(typeSteps.map((s) => s.char).join(''), 'Red Poppy');
  assert.equal(backspaceSteps.length, 'Red Poppy'.length);
  assert.ok(backspaceSteps[0].atMs - typeSteps[typeSteps.length - 1].atMs >= 2500);
  assert.ok(cycle.cycleDurationMs > backspaceSteps[backspaceSteps.length - 1].atMs);

  const runner = createIdleDemoRunner();
  startIdleDemoRunner(runner, 1000);

  let text = '';
  const apply = (actions: ReturnType<typeof advanceIdleDemoRunner>['dueActions']) => {
    for (const act of actions) {
      if (act.kind === 'type') {
        text += act.char;
      } else {
        text = text.slice(0, -1);
      }
    }
  };

  // Mid-typing before space
  const mid = advanceIdleDemoRunner(runner, 1000 + typeSteps[2].atMs + 1, cycle);
  apply(mid.dueActions);
  assert.equal(text, 'Red');

  // Full phrase hold
  const full = advanceIdleDemoRunner(runner, 1000 + typeSteps[typeSteps.length - 1].atMs + 100, cycle);
  apply(full.dueActions);
  assert.equal(text, 'Red Poppy');

  // End of cycle resets back to empty and loops
  const end = advanceIdleDemoRunner(runner, 1000 + cycle.cycleDurationMs + 5, cycle);
  apply(end.dueActions);
  assert.equal(text, '');
  assert.equal(end.cycleCompleted, true);
  assert.equal(runner.stepIndex, 0);

  // Sleep guard resets instead of dumping stale cycles
  const slept = advanceIdleDemoRunner(runner, 1000 + cycle.cycleDurationMs * 4, cycle);
  assert.equal(slept.dueActions.length, 0);
  assert.equal(slept.cycleCompleted, true);

  stopIdleDemoRunner(runner);
  assert.equal(runner.active, false);
});

test('shouldStartIdleDemo respects mode, reducedMotion, planted poppies, and initial vs resume delays', () => {
  assert.equal(
    shouldStartIdleDemo({
      mode: 'type',
      reducedMotion: false,
      demoActive: false,
      liveLetterCount: 0,
      plantedPoppyCount: 0,
      nowMs: IDLE_INITIAL_DELAY_MS,
      lastUserActivityAt: 0,
      hasUserInteracted: false,
    }),
    true
  );

  // After user interaction, requires IDLE_RESUME_DELAY_MS
  assert.equal(
    shouldStartIdleDemo({
      mode: 'type',
      reducedMotion: false,
      demoActive: false,
      liveLetterCount: 0,
      plantedPoppyCount: 0,
      nowMs: 2000,
      lastUserActivityAt: 0,
      hasUserInteracted: true,
    }),
    false
  );
  assert.equal(
    shouldStartIdleDemo({
      mode: 'type',
      reducedMotion: false,
      demoActive: false,
      liveLetterCount: 0,
      plantedPoppyCount: 0,
      nowMs: IDLE_RESUME_DELAY_MS,
      lastUserActivityAt: 0,
      hasUserInteracted: true,
    }),
    true
  );

  // Blocked by reducedMotion, poster mode, live text, or user-planted poppies
  assert.equal(
    shouldStartIdleDemo({
      mode: 'type',
      reducedMotion: true,
      demoActive: false,
      liveLetterCount: 0,
      plantedPoppyCount: 0,
      nowMs: 99999,
      lastUserActivityAt: 0,
      hasUserInteracted: false,
    }),
    false
  );
  assert.equal(
    shouldStartIdleDemo({
      mode: 'type',
      reducedMotion: false,
      demoActive: false,
      liveLetterCount: 0,
      plantedPoppyCount: 1,
      nowMs: 99999,
      lastUserActivityAt: 0,
      hasUserInteracted: false,
    }),
    false
  );
});

test('encodeFramesToGif produces valid looping GIF89a for exact pixel-art and >256 color inputs', () => {
  const mkFrame = (w: number, h: number, fill: (x: number, y: number) => [number, number, number]) => {
    const buf = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const [r, g, b] = fill(x, y);
        const i = (y * w + x) * 4;
        buf[i] = r;
        buf[i + 1] = g;
        buf[i + 2] = b;
        buf[i + 3] = 255;
      }
    }
    return buf;
  };

  // Exact pixel-art palette (< 256 colors)
  const f1 = mkFrame(8, 8, (x, y) => (x < 4 && y < 4 ? [217, 96, 58] : [28, 28, 27]));
  const f2 = mkFrame(8, 8, (x, y) => (x >= 4 && y >= 4 ? [168, 160, 138] : [28, 28, 27]));
  const gif = encodeFramesToGif([f1, f2], { width: 8, height: 8, delayMs: 50 });

  assert.equal(String.fromCharCode(...gif.slice(0, 6)), 'GIF89a');
  assert.equal(gif[gif.length - 1], 0x3b);
  assert.ok(Buffer.from(gif).includes(Buffer.from('NETSCAPE2.0')));

  // > 256 unique colors triggers quantized palette cleanly
  const fGrad = mkFrame(20, 20, (x, y) => [x * 12, y * 12, (x + y) * 6]);
  const gifGrad = encodeFramesToGif([fGrad], { width: 20, height: 20, delayMs: 50 });
  assert.equal(String.fromCharCode(...gifGrad.slice(0, 6)), 'GIF89a');
  assert.equal(gifGrad[gifGrad.length - 1], 0x3b);
});

test('encodeGifFromFrameRendererAsync streams valid looping GIF89a with progress', async () => {
  const progressCalls: Array<[number, number]> = [];
  const gif = await encodeGifFromFrameRendererAsync({
    width: 10,
    height: 10,
    delayMs: 50,
    repeat: 0,
    totalFrames: 6,
    renderFrameRgba: (idx) => {
      const buf = new Uint8ClampedArray(10 * 10 * 4);
      for (let i = 0; i < buf.length; i += 4) {
        buf[i] = idx % 2 === 0 ? 217 : 168;
        buf[i + 1] = idx % 2 === 0 ? 96 : 160;
        buf[i + 2] = idx % 2 === 0 ? 58 : 138;
        buf[i + 3] = 255;
      }
      return buf;
    },
    onProgress: (done, total) => progressCalls.push([done, total]),
  });

  assert.equal(String.fromCharCode(...gif.slice(0, 6)), 'GIF89a');
  assert.equal(gif[gif.length - 1], 0x3b);
  assert.ok(Buffer.from(gif).includes(Buffer.from('NETSCAPE2.0')));
  assert.ok(progressCalls.length >= 2);
  assert.deepEqual(progressCalls[progressCalls.length - 1], [6, 6]);
});

test('settings normalization, storage roundtrip, and shouldAutoHideUi guard rails work properly', () => {
  assert.deepEqual(normalizeAppSettings(null), DEFAULT_APP_SETTINGS);
  assert.deepEqual(
    normalizeAppSettings({
      autoHideUi: false,
      autoHideDelayMs: 9999,
      idleDemoEnabled: false,
      idlePhrase: 'hello\nworld',
      showHints: false,
      soundEnabled: true,
    }),
    {
      autoHideUi: false,
      autoHideDelayMs: 4000,
      idleDemoEnabled: false,
      idlePhrase: 'hello world',
      showHints: false,
      soundEnabled: true,
    }
  );

  const mem = new Map<string, string>();
  const mockStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => {
      mem.set(k, v);
    },
  };
  saveAppSettings(
    {
      autoHideUi: true,
      autoHideDelayMs: 8000,
      idleDemoEnabled: false,
      idlePhrase: 'sakura bloom',
      showHints: true,
      soundEnabled: true,
    },
    mockStorage
  );
  assert.deepEqual(loadAppSettings(mockStorage), {
    autoHideUi: true,
    autoHideDelayMs: 8000,
    idleDemoEnabled: false,
    idlePhrase: 'sakura bloom',
    showHints: true,
    soundEnabled: true,
  });

  // Legacy v2/v1 defaults upgrade seamlessly to 'Red Poppy' while keeping flags
  const legacyMap = new Map<string, string>([
    [
      'letterbloom.settings.v2',
      JSON.stringify({
        autoHideUi: false,
        idlePhrase: 'Red poppy',
        soundEnabled: true,
      }),
    ],
  ]);
  assert.deepEqual(
    loadAppSettings({ getItem: (k: string) => legacyMap.get(k) ?? null }),
    {
      ...DEFAULT_APP_SETTINGS,
      autoHideUi: false,
      idlePhrase: 'Red Poppy',
      soundEnabled: true,
    }
  );

  // Hides when idle past delay in Type mode
  assert.equal(
    shouldAutoHideUi({
      mode: 'type',
      autoHideUi: true,
      autoHideDelayMs: 4000,
      settingsOpen: false,
      isExportingGif: false,
      pointerInsideChrome: false,
      nowMs: 5000,
      lastUiActivityAt: 1000,
    }),
    true
  );

  // Blocked before delay, in poster mode, while settings open, exporting, or hovering chrome
  assert.equal(
    shouldAutoHideUi({
      mode: 'type',
      autoHideUi: true,
      autoHideDelayMs: 4000,
      settingsOpen: false,
      isExportingGif: false,
      pointerInsideChrome: false,
      nowMs: 4999,
      lastUiActivityAt: 1000,
    }),
    false
  );
  assert.equal(
    shouldAutoHideUi({
      mode: 'poster',
      autoHideUi: true,
      autoHideDelayMs: 4000,
      settingsOpen: false,
      isExportingGif: false,
      pointerInsideChrome: false,
      nowMs: 9000,
      lastUiActivityAt: 1000,
    }),
    false
  );
  assert.equal(
    shouldAutoHideUi({
      mode: 'type',
      autoHideUi: true,
      autoHideDelayMs: 4000,
      settingsOpen: true,
      isExportingGif: false,
      pointerInsideChrome: false,
      nowMs: 9000,
      lastUiActivityAt: 1000,
    }),
    false
  );
  assert.equal(
    shouldAutoHideUi({
      mode: 'type',
      autoHideUi: true,
      autoHideDelayMs: 4000,
      settingsOpen: false,
      isExportingGif: true,
      pointerInsideChrome: false,
      nowMs: 9000,
      lastUiActivityAt: 1000,
    }),
    false
  );
  assert.equal(
    shouldAutoHideUi({
      mode: 'type',
      autoHideUi: true,
      autoHideDelayMs: 4000,
      settingsOpen: false,
      isExportingGif: false,
      pointerInsideChrome: true,
      nowMs: 9000,
      lastUiActivityAt: 1000,
    }),
    false
  );
});

test('explicit newline breaks lines in layoutText and buildPosterGarden', () => {
  const { getWidth } = createGlyphMeasurer((ch) => (ch === ' ' ? 26 : 56));
  const chars = Array.from('red\npoppy');
  const res = layoutText(chars, 1080, 1080, getWidth, false);
  assert.equal(res.wasWrapped, true);
  assert.equal(res.lineCount, 2);
  assert.equal(res.targets.length, chars.length);
  assert.equal(res.targets[0].lineIndex, 0);
  assert.equal(res.targets[4].lineIndex, 1);
  assert.ok(res.targets[4].y > res.targets[0].y);

  const pg = buildPosterGarden('red\npoppy', 7, getWidth);
  assert.equal(pg.letters[3].isSpace, true);
  assert.equal(pg.letters[3].char, '\n');
  assert.equal(pg.letters[4].indexInWord, 0);
});

test('share URL encoder and parser roundtrip words, mode, palette, font, and lang cleanly', () => {
  const url = encodeGardenShareUrl('https://sakuraihanabi.github.io/Letterbloom/', {
    words: 'red\npoppy',
    mode: 'poster',
    paletteId: 'night',
    fontStyle: 'retro',
    lang: 'en',
  });
  const parsed = parseGardenShareParams(new URL(url).search, PALETTES);
  assert.deepEqual(parsed, {
    words: 'red\npoppy',
    mode: 'poster',
    paletteId: 'night',
    fontStyle: 'retro',
    lang: 'en',
  });

  // Invalid values are ignored gracefully
  const bad = parseGardenShareParams('?p=nonexistent&f=comic&m=3d&l=fr', PALETTES);
  assert.deepEqual(bad, {});
});





