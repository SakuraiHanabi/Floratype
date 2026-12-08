import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  LiveButterfly,
  OpenPoppyTarget,
  spawnButterfly,
  updateButterflies,
} from './core/butterfly';
import {
  LetterEntity,
  PlantedPoppy,
  WordParams,
  allocId,
  createWordParams,
  generateLetterGarden,
  reconcileGardenTopology,
} from './core/garden';
import { createGlyphMeasurer, layoutText } from './core/layout';
import { clamp, easeOutCubic, lerp, smoothstep } from './core/math';
import { PALETTES, Palette, getBarLineColor } from './core/palettes';
import {
  CANVAS_FONTS,
  CanvasFontId,
  clearPixelGlyphCache,
  measureStyledGlyphAt100,
} from './core/fonts';
import { AppLang, STRINGS } from './core/i18n';
import {
  renderGardenSceneToCanvas,
  renderGardenSceneToSvg,
} from './core/renderer';
import { PosterMode } from './components/PosterMode';
import {
  IDLE_DEMO_PHRASE,
  advanceIdleDemoRunner,
  buildIdleDemoCycle,
  createIdleDemoRunner,
  shouldStartIdleDemo,
  startIdleDemoRunner,
  stopIdleDemoRunner,
  IdleDemoRunner,
} from './core/idleDemo';
import { encodeGifFromFrameRendererAsync } from './core/gif';
import {
  AppSettings,
  DEFAULT_APP_SETTINGS,
  loadAppSettings,
  saveAppSettings,
  shouldAutoHideUi,
} from './core/settings';
import { SettingsPopover } from './components/SettingsPopover';
import { BloomAudioEngine } from './core/audio';
import { encodeGardenShareUrl, parseGardenShareParams } from './core/share';

const SENTINEL = '\u200B';

export default function App() {
  const initialShare = useMemo(
    () =>
      typeof window !== 'undefined'
        ? parseGardenShareParams(window.location.search)
        : {},
    []
  );

  const [mode, setMode] = useState<'type' | 'poster'>(
    initialShare.mode ?? 'type'
  );
  const [lang, setLang] = useState<AppLang>(initialShare.lang ?? 'zh');
  const [palette, setPalette] = useState<Palette>(
    () =>
      (initialShare.paletteId &&
        PALETTES.find((p) => p.id === initialShare.paletteId)) ||
      PALETTES[0]
  );
  const [fontStyle, setFontStyle] = useState<CanvasFontId>(
    initialShare.fontStyle ?? 'hibit'
  );
  const [isCoarsePointer, setIsCoarsePointer] = useState<boolean>(false);
  const [reducedMotion, setReducedMotion] = useState<boolean>(false);
  const [fontVersion, setFontVersion] = useState<number>(0);
  const [typedPreview, setTypedPreview] = useState<string>('');
  const [cursorPreview, setCursorPreview] = useState<number>(0);
  const [isCompactHeight, setIsCompactHeight] = useState<boolean>(false);
  const [isDemoActive, setIsDemoActive] = useState<boolean>(false);
  const [gifExportPct, setGifExportPct] = useState<number | null>(null);
  const [settings, setSettings] = useState<AppSettings>(() => loadAppSettings());
  const [settingsOpen, setSettingsOpen] = useState<boolean>(false);
  const [ambientWind, setAmbientWind] = useState<boolean>(false);
  const [exportMenuOpen, setExportMenuOpen] = useState<boolean>(false);
  const [isUiHidden, setIsUiHidden] = useState<boolean>(false);

  const audioEngine = useMemo(() => new BloomAudioEngine(), []);
  const [idlePhraseIndex, setIdlePhraseIndex] = useState(0);
  const idleCycle = useMemo(() => {
    const custom = settings.idlePhrase.trim();
    const usePool = !custom || custom === IDLE_DEMO_PHRASE;
    const phrase = usePool
      ? [
          IDLE_DEMO_PHRASE,
          'Spring Key',
          'Petal Wind',
          'Wild Bloom',
          'Soft Dew',
          'Paper Flower',
        ][idlePhraseIndex % 6]
      : custom;
    return buildIdleDemoCycle(phrase);
  }, [settings.idlePhrase, idlePhraseIndex]);

  const t = STRINGS[lang];

  const appRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const settingsBtnRef = useRef<HTMLButtonElement | null>(null);
  const exportWrapRef = useRef<HTMLDivElement | null>(null);
  const posterWordsRef = useRef<string>(
    initialShare.mode === 'poster' ? (initialShare.words ?? '') : ''
  );

  // Offscreen canvas for font measurement
  const measureCtxRef = useRef<CanvasRenderingContext2D | null>(null);
  const glyphMeasurer = useMemo(() => {
    return createGlyphMeasurer((ch) => {
      const measurePlayfair = (c: string) => {
        if (!measureCtxRef.current && typeof document !== 'undefined') {
          const canvas = document.createElement('canvas');
          measureCtxRef.current = canvas.getContext('2d');
        }
        const ctx = measureCtxRef.current;
        if (!ctx) return c === ' ' ? 26 : 56;
        ctx.font = '600 100px "Playfair Display", "Noto Serif SC", "Songti SC", Georgia, serif';
        return ctx.measureText(c).width;
      };
      return measureStyledGlyphAt100(ch, fontStyle, measurePlayfair);
    });
  }, [fontStyle]);

  // Live garden simulation state stored in refs for 60fps zero-re-render loop
  const stateRef = useRef<{
    letters: LetterEntity[];
    plantedPoppies: PlantedPoppy[];
    butterflies: LiveButterfly[];
    petals: Array<{
      x: number;
      y: number;
      vx: number;
      vy: number;
      rot: number;
      vrot: number;
      size: number;
      color: string;
      bornAt: number;
      lifeMs: number;
    }>;
    openPoppies: OpenPoppyTarget[];
    currentWordId: number;
    currentWordSeed: number;
    currentWordParams: WordParams;
    drawnS: number;
    targetSize: number;
    caretX: number;
    caretY: number;
    targetCaretX: number;
    targetCaretY: number;
    wasWrapped: boolean;
    needsSnap: boolean;
    width: number;
    height: number;
    dpr: number;
    loadTime: number;
    lastKeystrokeAt: number;
    lastPlantAt: number;
    lastTapAt: number;
    lastTapX: number;
    lastTapY: number;
    pointer: { x: number; y: number; active: boolean; isTouch: boolean };
    composing: boolean;
    prevFieldValue: string;
    keyHandledThisTick: boolean;
    cursorIndex: number;
    idleRunner: IdleDemoRunner;
    hasUserInteracted: boolean;
    lastUserActivityAt: number;
    settings: AppSettings;
    settingsOpen: boolean;
    exportMenuOpen: boolean;
    isExportingGif: boolean;
    pointerInsideChrome: boolean;
    uiHidden: boolean;
    lastUiActivityAt: number;
    lastWakePointerX: number;
    lastWakePointerY: number;
  }>({
    letters: [],
    plantedPoppies: [],
    butterflies: [],
    petals: [],
    openPoppies: [],
    currentWordId: 1,
    currentWordSeed: ((Math.random() * 0xffffffff) >>> 0) || 17,
    currentWordParams: createWordParams(17),
    drawnS: 252,
    targetSize: 252,
    caretX: 720,
    caretY: 450,
    targetCaretX: 720,
    targetCaretY: 450,
    wasWrapped: false,
    needsSnap: true,
    width: typeof window !== 'undefined' ? window.innerWidth : 1440,
    height: typeof window !== 'undefined' ? window.innerHeight : 900,
    dpr: typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1,
    loadTime: typeof performance !== 'undefined' ? performance.now() : 0,
    lastKeystrokeAt: typeof performance !== 'undefined' ? performance.now() : 0,
    lastPlantAt: -10000,
    lastTapAt: -10000,
    lastTapX: 0,
    lastTapY: 0,
    pointer: { x: 0, y: 0, active: false, isTouch: false },
    composing: false,
    prevFieldValue: SENTINEL,
    keyHandledThisTick: false,
    cursorIndex: 0,
    idleRunner: createIdleDemoRunner(),
    hasUserInteracted: Boolean(initialShare.words && initialShare.mode !== 'poster'),
    lastUserActivityAt: typeof performance !== 'undefined' ? performance.now() : 0,
    settings: loadAppSettings(),
    settingsOpen: false,
    exportMenuOpen: false,
    isExportingGif: false,
    pointerInsideChrome: false,
    uiHidden: false,
    lastUiActivityAt: typeof performance !== 'undefined' ? performance.now() : 0,
    lastWakePointerX: -1,
    lastWakePointerY: -1,
  });

  // Sync wordSeed on initial mount cleanly
  useEffect(() => {
    const s = stateRef.current;
    s.currentWordParams = createWordParams(s.currentWordSeed);
  }, []);

  // Sync document language and title when lang changes
  useEffect(() => {
    document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en';
    document.title = STRINGS[lang].pageTitle;
  }, [lang]);

  // Update theme-color & CSS variables when palette or mode changes
  useEffect(() => {
    const activeBg = mode === 'poster' ? '#111110' : palette.bg;
    const activeType = palette.type;
    const barBorder = getBarLineColor(palette.bg);

    const root = document.documentElement;
    root.style.setProperty('--lb-bg', palette.bg);
    root.style.setProperty('--lb-type', activeType);
    root.style.setProperty('--lb-bar-border', barBorder);
    document.body.style.backgroundColor = activeBg;

    const meta = document.getElementById('theme-color-meta');
    if (meta) {
      meta.setAttribute('content', activeBg);
    }
  }, [palette, mode]);

  // Coarse pointer & reduced motion detection
  useEffect(() => {
    const coarseMq = window.matchMedia('(pointer: coarse)');
    const motionMq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => {
      setIsCoarsePointer(coarseMq.matches);
      setReducedMotion(motionMq.matches);
    };
    sync();
    coarseMq.addEventListener('change', sync);
    motionMq.addEventListener('change', sync);
    return () => {
      coarseMq.removeEventListener('change', sync);
      motionMq.removeEventListener('change', sync);
    };
  }, []);

  // Recompute layout targets
  const recomputeLayout = useCallback(
    (snap = false) => {
      const s = stateRef.current;
      const liveLetters = s.letters.filter((l) => l.deadAt === null);
      s.cursorIndex = clamp(s.cursorIndex, 0, liveLetters.length);
      const chars = liveLetters.map((l) => l.char);
      const res = layoutText(
        chars,
        s.width,
        s.height,
        glyphMeasurer.getWidth,
        s.wasWrapped,
        s.cursorIndex
      );
      s.wasWrapped = res.wasWrapped;
      s.targetSize = res.size;
      s.targetCaretX = res.caretTarget.x;
      s.targetCaretY = res.caretTarget.y;

      for (let i = 0; i < liveLetters.length; i++) {
        const l = liveLetters[i];
        const t = res.targets[i];
        if (!t) continue;
        l.targetX = t.x;
        l.targetY = t.y;
        l.wS = t.wS;
        if (snap || l.x === 0) {
          l.x = t.x;
          l.y = t.y;
        }
      }

      if (snap) {
        s.drawnS = res.size;
        s.caretX = res.caretTarget.x;
        s.caretY = res.caretTarget.y;
      }

      return res;
    },
    [glyphMeasurer]
  );

  // Reflow smoothly whenever fontStyle changes
  useEffect(() => {
    recomputeLayout(false);
  }, [fontStyle, recomputeLayout]);

  // Font loading check for "600 100px Playfair Display"
  useEffect(() => {
    let cancelled = false;
    if (document.fonts) {
      document.fonts
        .load('600 100px "Playfair Display"')
        .then(() => {
          if (cancelled) return;
          glyphMeasurer.clearCache();
          clearPixelGlyphCache();
          recomputeLayout(true);
          setFontVersion((v) => v + 1);
        })
        .catch(() => {});

      document.fonts.ready.then(() => {
        if (cancelled) return;
        glyphMeasurer.clearCache();
        clearPixelGlyphCache();
        recomputeLayout(true);
        setFontVersion((v) => v + 1);
      });
    }
    return () => {
      cancelled = true;
    };
  }, [glyphMeasurer, recomputeLayout]);

  // visualViewport tracking for mobile keyboards
  useEffect(() => {
    const updateViewport = () => {
      const vv = window.visualViewport;
      const root = document.documentElement;
      const visibleH = vv ? vv.height : window.innerHeight;
      setIsCompactHeight(visibleH < 520);
      if (vv) {
        root.style.setProperty('--vh-top', `${vv.offsetTop}px`);
        root.style.setProperty('--vh-height', `${vv.height}px`);
        // If keyboard closed while hidden input still has focus, blur it so next tap reopens
        if (
          vv.height >= window.innerHeight * 0.92 &&
          document.activeElement === inputRef.current &&
          window.matchMedia('(pointer: coarse)').matches
        ) {
          inputRef.current?.blur();
        }
      } else {
        root.style.setProperty('--vh-top', '0px');
        root.style.setProperty('--vh-height', `${window.innerHeight}px`);
      }
    };

    updateViewport();
    const vv = window.visualViewport;
    vv?.addEventListener('resize', updateViewport);
    vv?.addEventListener('scroll', updateViewport);
    window.addEventListener('resize', updateViewport);
    return () => {
      vv?.removeEventListener('resize', updateViewport);
      vv?.removeEventListener('scroll', updateViewport);
      window.removeEventListener('resize', updateViewport);
    };
  }, []);

  // Mutation actions: addChar, witherAtCursor, moveCursor, clearAll
  const syncPreviewText = useCallback(() => {
    const s = stateRef.current;
    const live = s.letters.filter((l) => l.deadAt === null);
    s.cursorIndex = clamp(s.cursorIndex, 0, live.length);
    setTypedPreview(live.map((l) => l.char).join(''));
    setCursorPreview(s.cursorIndex);
  }, []);

  const insertLetterEntity = useCallback(
    (entity: LetterEntity, liveLetters: LetterEntity[], insertPos: number) => {
      const s = stateRef.current;
      if (insertPos >= liveLetters.length) {
        s.letters.push(entity);
      } else {
        const anchor = liveLetters[insertPos];
        const rawIdx = s.letters.indexOf(anchor);
        if (rawIdx >= 0) {
          s.letters.splice(rawIdx, 0, entity);
        } else {
          s.letters.push(entity);
        }
      }
    },
    []
  );

  const interruptDemoIfActive = useCallback(
    (clearLetters: boolean) => {
      const s = stateRef.current;
      const now = performance.now();
      s.hasUserInteracted = true;
      s.lastUserActivityAt = now;
      if (!s.idleRunner.active) return false;
      stopIdleDemoRunner(s.idleRunner);
      setIsDemoActive(false);
      if (clearLetters) {
        s.letters = [];
        s.cursorIndex = 0;
        s.wasWrapped = false;
        s.currentWordId++;
        s.currentWordSeed = ((Math.random() * 0xffffffff) >>> 0) || s.currentWordId;
        s.currentWordParams = createWordParams(s.currentWordSeed);
        recomputeLayout(true);
        syncPreviewText();
      }
      return true;
    },
    [recomputeLayout, syncPreviewText]
  );

  const addCharacter = useCallback(
    (ch: string, fromDemo = false) => {
      const s = stateRef.current;
      const now = performance.now();
      s.lastKeystrokeAt = now;
      if (!fromDemo) {
        s.hasUserInteracted = true;
        s.lastUserActivityAt = now;
      }

      const liveLetters = s.letters.filter((l) => l.deadAt === null);
      if (!fromDemo && liveLetters.length >= 16) {
        return;
      }
      const insertPos = clamp(s.cursorIndex, 0, liveLetters.length);
      const leftLive = insertPos > 0 ? liveLetters[insertPos - 1] : null;
      const rightLive = insertPos < liveLetters.length ? liveLetters[insertPos] : null;

      if (ch === ' ' || ch === '\n') {
        const sp: LetterEntity = {
          id: allocId(),
          char: ch,
          isSpace: true,
          wordId: s.currentWordId,
          wordSeed: s.currentWordSeed,
          indexInWord: 0,
          wordParams: s.currentWordParams,
          wS: ch === '\n' ? 0 : glyphMeasurer.getWidth(' '),
          createdAt: now,
          deadAt: null,
          cutAt: null,
          tendrilShownAt: now,
          tendrilRecoilAt: null,
          isLastInWord: false,
          x: s.caretX,
          y: s.caretY + 0.33 * s.drawnS,
          targetX: s.caretX,
          targetY: s.caretY + 0.33 * s.drawnS,
          leanX: 0,
          leanY: 0,
          faceX: 0,
          faceY: 0,
          stems: [],
          tendril: null,
          cutStems: [],
          prevLetterId: null,
        };
        insertLetterEntity(sp, liveLetters, insertPos);
        s.cursorIndex = insertPos + 1;

        if (insertPos === liveLetters.length) {
          s.currentWordId++;
          s.currentWordSeed = ((Math.random() * 0xffffffff) >>> 0) || s.currentWordId;
          s.currentWordParams = createWordParams(s.currentWordSeed);
        }

        reconcileGardenTopology(
          s.letters.filter((l) => l.deadAt === null),
          now
        );
        if (!fromDemo) {
          if (leftLive && !leftLive.isSpace) {
            audioEngine.playCut();
          } else {
            audioEngine.playKey(ch);
          }
        }
        recomputeLayout(false);
        syncPreviewText();
        return;
      }

      // Non-space character: inherit adjacent word parameters when inserting inside/adjacent to a word
      let wordId = s.currentWordId;
      let wordSeed = s.currentWordSeed;
      let wordParams = s.currentWordParams;
      let prevInWord: LetterEntity | null = null;
      let indexInWord = 0;

      if (leftLive && !leftLive.isSpace) {
        wordId = leftLive.wordId;
        wordSeed = leftLive.wordSeed;
        wordParams = leftLive.wordParams;
        prevInWord = leftLive;
        indexInWord = leftLive.indexInWord + 1;
      } else if (rightLive && !rightLive.isSpace) {
        wordId = rightLive.wordId;
        wordSeed = rightLive.wordSeed;
        wordParams = rightLive.wordParams;
        prevInWord = null;
        indexInWord = 0;
      } else if (insertPos < liveLetters.length) {
        s.currentWordId++;
        s.currentWordSeed = ((Math.random() * 0xffffffff) >>> 0) || s.currentWordId;
        s.currentWordParams = createWordParams(s.currentWordSeed);
        wordId = s.currentWordId;
        wordSeed = s.currentWordSeed;
        wordParams = s.currentWordParams;
      }

      const wS = glyphMeasurer.getWidth(ch);
      const id = allocId();
      const garden = generateLetterGarden({
        id,
        char: ch,
        wordId,
        wordSeed,
        indexInWord,
        wordParams,
        wS,
        prevLetter: prevInWord,
        createdAt: now,
      });

      const spawnX =
        leftLive && rightLive
          ? (leftLive.targetX +
              leftLive.wS * s.drawnS * 0.5 +
              rightLive.targetX -
              rightLive.wS * s.drawnS * 0.5) *
            0.5
          : leftLive
            ? leftLive.targetX + leftLive.wS * s.drawnS * 0.5 + wS * s.drawnS * 0.5
            : rightLive
              ? rightLive.targetX - rightLive.wS * s.drawnS * 0.5 - wS * s.drawnS * 0.5
              : s.width * 0.5;
      const spawnY = leftLive
        ? leftLive.targetY
        : rightLive
          ? rightLive.targetY
          : s.height * 0.5 + 0.33 * s.drawnS;

      const entity: LetterEntity = {
        id,
        char: ch,
        isSpace: false,
        wordId,
        wordSeed,
        indexInWord,
        wordParams,
        wS,
        createdAt: now,
        deadAt: null,
        cutAt: null,
        tendrilShownAt: now,
        tendrilRecoilAt: null,
        isLastInWord: !rightLive || rightLive.isSpace,
        x: spawnX,
        y: spawnY,
        targetX: spawnX,
        targetY: spawnY,
        leanX: 0,
        leanY: 0,
        faceX: 0,
        faceY: 0,
        stems: garden.stems,
        tendril: garden.tendril,
        cutStems: [],
        prevLetterId: garden.prevLetterId,
      };

      insertLetterEntity(entity, liveLetters, insertPos);
      s.cursorIndex = insertPos + 1;

      reconcileGardenTopology(
        s.letters.filter((l) => l.deadAt === null),
        now
      );
      if (!fromDemo) {
        audioEngine.playKey(ch);
      }
      recomputeLayout(false);
      syncPreviewText();
    },
    [audioEngine, glyphMeasurer, insertLetterEntity, recomputeLayout, syncPreviewText]
  );

  const witherAtCursor = useCallback(
    (offset: -1 | 0, fromDemo = false) => {
      const s = stateRef.current;
      const now = performance.now();
      s.lastKeystrokeAt = now;
      if (!fromDemo) {
        s.hasUserInteracted = true;
        s.lastUserActivityAt = now;
      }

      const liveLetters = s.letters.filter((l) => l.deadAt === null);
      if (liveLetters.length === 0) return;

      const idx = clamp(s.cursorIndex, 0, liveLetters.length);
      const targetIdx = offset === -1 ? idx - 1 : idx;
      if (targetIdx < 0 || targetIdx >= liveLetters.length) return;

      const target = liveLetters[targetIdx];
      if (reducedMotion) {
        s.letters = s.letters.filter((l) => l.id !== target.id);
      } else {
        target.deadAt = now;
        if (!target.isSpace) {
          const petalColors = ['#e65143', '#f07167', '#d93829', '#f4a261'];
          for (let i = 0; i < 4; i++) {
            s.petals.push({
              x: target.x + (Math.random() - 0.5) * s.drawnS * 0.35,
              y: target.y - s.drawnS * (0.4 + Math.random() * 0.4),
              vx: (Math.random() - 0.5) * 35,
              vy: -15 - Math.random() * 25,
              rot: Math.random() * Math.PI * 2,
              vrot: (Math.random() - 0.5) * 4,
              size: 4 + Math.random() * 4,
              color: petalColors[i % petalColors.length],
              bornAt: now,
              lifeMs: 1800 + Math.random() * 1000,
            });
          }
        }
      }

      if (offset === -1) {
        s.cursorIndex = Math.max(0, idx - 1);
      } else {
        s.cursorIndex = idx;
      }

      const remaining = s.letters.filter((l) => l.deadAt === null);
      const prev = remaining[remaining.length - 1];

      if (prev && !prev.isSpace) {
        s.currentWordId = prev.wordId;
        s.currentWordSeed = prev.wordSeed;
        s.currentWordParams = prev.wordParams;
      } else if (remaining.length === 0) {
        s.currentWordId++;
        s.currentWordSeed = ((Math.random() * 0xffffffff) >>> 0) || s.currentWordId;
        s.currentWordParams = createWordParams(s.currentWordSeed);
      }

      reconcileGardenTopology(remaining, now);
      if (!fromDemo) {
        audioEngine.playWither();
      }
      recomputeLayout(false);
      syncPreviewText();
    },
    [audioEngine, reducedMotion, recomputeLayout, syncPreviewText]
  );

  const moveCursor = useCallback(
    (targetOrDelta: number, isAbsolute = false) => {
      const s = stateRef.current;
      const now = performance.now();
      s.lastKeystrokeAt = now;
      s.hasUserInteracted = true;
      s.lastUserActivityAt = now;
      const liveCount = s.letters.filter((l) => l.deadAt === null).length;
      const next = isAbsolute ? targetOrDelta : s.cursorIndex + targetOrDelta;
      s.cursorIndex = clamp(next, 0, liveCount);
      recomputeLayout(false);
      syncPreviewText();
    },
    [recomputeLayout, syncPreviewText]
  );

  const clearAll = useCallback(() => {
    const s = stateRef.current;
    const now = performance.now();
    s.lastKeystrokeAt = now;
    s.hasUserInteracted = true;
    s.lastUserActivityAt = now;
    if (s.idleRunner.active) {
      stopIdleDemoRunner(s.idleRunner);
      setIsDemoActive(false);
    }
    if (s.letters.some((l) => l.deadAt === null)) {
      audioEngine.playClear();
    }
    s.letters = [];
    s.cursorIndex = 0;
    s.wasWrapped = false;
    s.currentWordId++;
    s.currentWordSeed = ((Math.random() * 0xffffffff) >>> 0) || s.currentWordId;
    s.currentWordParams = createWordParams(s.currentWordSeed);
    recomputeLayout(true);
    syncPreviewText();
  }, [audioEngine, recomputeLayout, syncPreviewText]);

  const addCharacterRef = useRef(addCharacter);
  const witherAtCursorRef = useRef(witherAtCursor);
  useEffect(() => {
    addCharacterRef.current = addCharacter;
    witherAtCursorRef.current = witherAtCursor;
  }, [addCharacter, witherAtCursor]);

  const wakeUi = useCallback(() => {
    const s = stateRef.current;
    s.lastUiActivityAt = performance.now();
    if (s.uiHidden) {
      s.uiHidden = false;
      setIsUiHidden(false);
    }
  }, []);

  const updateSettings = useCallback(
    (patch: Partial<AppSettings>) => {
      wakeUi();
      if (patch.soundEnabled !== undefined) {
        audioEngine.setEnabled(patch.soundEnabled);
        audioEngine.setAmbientEnabled(patch.soundEnabled);
        setAmbientWind(patch.soundEnabled);
      }
      setSettings((prev) => {
        const next = { ...prev, ...patch };
        saveAppSettings(next);
        stateRef.current.settings = next;
        if (prev.idleDemoEnabled && !next.idleDemoEnabled && stateRef.current.idleRunner.active) {
          stopIdleDemoRunner(stateRef.current.idleRunner);
          setIsDemoActive(false);
          stateRef.current.letters = [];
          stateRef.current.cursorIndex = 0;
          stateRef.current.wasWrapped = false;
          recomputeLayout(true);
          syncPreviewText();
        } else if (
          patch.idlePhrase !== undefined &&
          patch.idlePhrase !== prev.idlePhrase &&
          stateRef.current.idleRunner.active
        ) {
          stateRef.current.letters = [];
          stateRef.current.cursorIndex = 0;
          stateRef.current.wasWrapped = false;
          startIdleDemoRunner(stateRef.current.idleRunner, performance.now());
          recomputeLayout(true);
          syncPreviewText();
        }
        return next;
      });
    },
    [audioEngine, wakeUi, recomputeLayout, syncPreviewText]
  );

  const resetSettings = useCallback(() => {
    wakeUi();
    const next = { ...DEFAULT_APP_SETTINGS };
    saveAppSettings(next);
    stateRef.current.settings = next;
    audioEngine.setEnabled(next.soundEnabled);
    audioEngine.setAmbientEnabled(next.soundEnabled);
    setAmbientWind(next.soundEnabled);
    setSettings(next);
  }, [audioEngine, wakeUi]);

  const handleCopyShareLink = useCallback(async (): Promise<boolean> => {
    const s = stateRef.current;
    const liveWords = s.letters
      .filter((l) => l.deadAt === null)
      .map((l) => l.char)
      .join('');
    const currentWords =
      mode === 'poster'
        ? posterWordsRef.current
        : s.idleRunner.active
          ? ''
          : liveWords;

    const shareUrl = encodeGardenShareUrl(window.location.href, {
      words: currentWords,
      mode,
      paletteId: palette.id,
      fontStyle,
      lang,
    });

    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareUrl);
        return true;
      }
    } catch {
      // Fallback to hidden textarea copy below
    }

    try {
      const ta = document.createElement('textarea');
      ta.value = shareUrl;
      ta.setAttribute('readonly', 'true');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const copied = document.execCommand('copy');
      document.body.removeChild(ta);
      return copied;
    } catch {
      return false;
    }
  }, [mode, palette.id, fontStyle, lang]);

  useEffect(() => {
    stateRef.current.settings = settings;
    audioEngine.setEnabled(settings.soundEnabled);
    if (!settings.autoHideUi && stateRef.current.uiHidden) {
      stateRef.current.uiHidden = false;
      setIsUiHidden(false);
    }
  }, [audioEngine, settings]);

  useEffect(() => {
    stateRef.current.settingsOpen = settingsOpen;
    if (settingsOpen) {
      setExportMenuOpen(false);
      wakeUi();
    }
  }, [settingsOpen, wakeUi]);

  useEffect(() => {
    stateRef.current.exportMenuOpen = exportMenuOpen;
    if (!exportMenuOpen) return;
    wakeUi();

    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (!target || exportWrapRef.current?.contains(target)) return;
      setExportMenuOpen(false);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setExportMenuOpen(false);
      }
    };

    window.addEventListener('pointerdown', handlePointerDown, true);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown, true);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [exportMenuOpen, wakeUi]);

  useEffect(() => {
    stateRef.current.isExportingGif = gifExportPct !== null;
    if (gifExportPct !== null) {
      wakeUi();
    }
  }, [gifExportPct, wakeUi]);

  useEffect(() => {
    if (reducedMotion && stateRef.current.idleRunner.active) {
      interruptDemoIfActive(true);
    }
  }, [reducedMotion, interruptDemoIfActive]);

  // Export PNG / SVG in Type mode
  const handleExportPng = useCallback(() => {
    const s = stateRef.current;
    const offscreen = document.createElement('canvas');
    offscreen.width = Math.round(s.width * s.dpr);
    offscreen.height = Math.round(s.height * s.dpr);
    const ctx = offscreen.getContext('2d');
    if (!ctx) return;
    ctx.scale(s.dpr, s.dpr);

    const now = performance.now();
    const sizePx = Math.max(14, 0.15 * s.drawnS);
    const bfs = s.butterflies.map((b) => ({
      id: b.id,
      x: b.x,
      y: b.y,
      tilt: b.tilt,
      open: b.open,
      sizePx,
    }));

    renderGardenSceneToCanvas(ctx, {
      width: s.width,
      height: s.height,
      palette,
      fontStyle,
      S: s.drawnS,
      nowMs: now,
      reducedMotion,
      letters: s.letters,
      plantedPoppies: s.plantedPoppies,
      butterflies: bfs,
      caret: undefined, // PNG export excludes caret
    });

    offscreen.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'letterbloom.png';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }, 'image/png');
  }, [palette, fontStyle, reducedMotion]);

  const handleExportSvg = useCallback(() => {
    const s = stateRef.current;
    const now = performance.now();
    const sizePx = Math.max(14, 0.15 * s.drawnS);
    const bfs = s.butterflies.map((b) => ({
      id: b.id,
      x: b.x,
      y: b.y,
      tilt: b.tilt,
      open: b.open,
      sizePx,
    }));

    const svgStr = renderGardenSceneToSvg({
      width: s.width,
      height: s.height,
      palette,
      fontStyle,
      S: s.drawnS,
      nowMs: now,
      reducedMotion,
      letters: s.letters,
      plantedPoppies: s.plantedPoppies,
      butterflies: bfs,
      caret: undefined,
    });
    const blob = new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'letterbloom.svg';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, [palette, fontStyle, reducedMotion]);

  const handleExportGif = useCallback(async () => {
    if (gifExportPct !== null) return;
    setGifExportPct(0);

    try {
      const s = stateRef.current;
      const snapshotNow = performance.now();
      const width = Math.max(2, Math.round(s.width));
      const height = Math.max(2, Math.round(s.height));
      const S = s.drawnS;

      const gifScale = Math.min(1, 640 / Math.max(width, height));
      const gifWidth = Math.max(2, Math.round(width * gifScale));
      const gifHeight = Math.max(2, Math.round(height * gifScale));

      // Clone live entities so capturing a 3s loop never disturbs live playback
      const liveLetters = s.letters
        .filter((l) => l.deadAt === null)
        .map((l) => ({ ...l }));
      const planted = s.plantedPoppies.map((p) => ({ ...p }));
      const cloneButterflies = () => s.butterflies.map((b) => ({ ...b }));
      let butterfliesClone = cloneButterflies();
      const openPoppies = s.openPoppies.map((op) => ({ ...op }));

      const srcCanvas = document.createElement('canvas');
      srcCanvas.width = width;
      srcCanvas.height = height;
      const srcCtx = srcCanvas.getContext('2d');
      if (!srcCtx) return;

      const gifCanvas = document.createElement('canvas');
      gifCanvas.width = gifWidth;
      gifCanvas.height = gifHeight;
      const gifCtx = gifCanvas.getContext('2d', { willReadFrequently: true });
      if (!gifCtx) return;
      gifCtx.imageSmoothingEnabled = false;

      const fps = 20;
      const delayMs = 1000 / fps;
      const totalFrames = 60; // 3.0s loop
      let lastRenderedIdx = -1;

      const gifBytes = await encodeGifFromFrameRendererAsync({
        width: gifWidth,
        height: gifHeight,
        delayMs,
        repeat: 0,
        totalFrames,
        renderFrameRgba: (frameIdx) => {
          const frameNow = snapshotNow + frameIdx * delayMs;
          if (frameIdx === 0 || frameIdx < lastRenderedIdx) {
            butterfliesClone = cloneButterflies();
            lastRenderedIdx = 0;
          }
          if (frameIdx > lastRenderedIdx && lastRenderedIdx >= 0) {
            const steps = frameIdx - lastRenderedIdx;
            for (let k = 0; k < steps; k++) {
              updateButterflies(
                butterfliesClone,
                delayMs,
                snapshotNow + (lastRenderedIdx + k + 1) * delayMs,
                width,
                height,
                S,
                openPoppies,
                reducedMotion
              );
            }
          }
          lastRenderedIdx = frameIdx;

          const sizePx = Math.max(14, 0.15 * S);
          const bfs = butterfliesClone.map((b) => ({
            id: b.id,
            x: b.x,
            y: b.y,
            tilt: b.tilt,
            open: b.open,
            sizePx,
          }));

          renderGardenSceneToCanvas(srcCtx, {
            width,
            height,
            palette,
            fontStyle,
            S,
            nowMs: frameNow,
            reducedMotion,
            letters: liveLetters,
            plantedPoppies: planted,
            butterflies: bfs,
            caret: undefined,
          });

          gifCtx.clearRect(0, 0, gifWidth, gifHeight);
          gifCtx.drawImage(srcCanvas, 0, 0, gifWidth, gifHeight);
          return gifCtx.getImageData(0, 0, gifWidth, gifHeight).data;
        },
        onProgress: (done, total) => {
          setGifExportPct(Math.round((done / total) * 100));
        },
      });

      const blob = new Blob([gifBytes.buffer as ArrayBuffer], { type: 'image/gif' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'letterbloom.gif';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } finally {
      setGifExportPct(null);
    }
  }, [gifExportPct, palette, fontStyle, reducedMotion]);

  // Focus hidden input 50ms after load on desktop & when returning to Type mode
  const focusHiddenInput = useCallback(() => {
    if (mode !== 'type' || stateRef.current.settingsOpen) return;
    const el = inputRef.current;
    if (!el) return;
    el.value = SENTINEL;
    el.focus({ preventScroll: true });
    try {
      el.setSelectionRange(1, 1);
    } catch {
      // Ignore selection range errors on unsupported inputs
    }
  }, [mode]);

  useEffect(() => {
    if (mode !== 'type') return;
    const isTouch = window.matchMedia('(pointer: coarse)').matches;
    if (isTouch) return;
    const timer = window.setTimeout(focusHiddenInput, 50);
    return () => window.clearTimeout(timer);
  }, [mode, focusHiddenInput]);

  // Global keydown listener in Type mode
  useEffect(() => {
    if (mode !== 'type') return;

    const onKeyDown = (e: KeyboardEvent) => {
      wakeUi();

      if (stateRef.current.settingsOpen) {
        return;
      }

      // Shortcuts: Ctrl/Cmd+S => PNG, Ctrl/Cmd+Shift+S => SVG
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (e.shiftKey) {
          handleExportSvg();
        } else {
          handleExportPng();
        }
        return;
      }

      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.isComposing || e.keyCode === 229) return;

      const activeTag = document.activeElement?.tagName;
      if (
        (e.key === 'Enter' || e.key === ' ') &&
        activeTag === 'BUTTON'
      ) {
        return;
      }

      const s = stateRef.current;
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        s.keyHandledThisTick = true;
        setTimeout(() => (s.keyHandledThisTick = false), 0);
        if (interruptDemoIfActive(true)) return;
        moveCursor(-1);
        return;
      }

      if (e.key === 'ArrowRight') {
        e.preventDefault();
        s.keyHandledThisTick = true;
        setTimeout(() => (s.keyHandledThisTick = false), 0);
        if (interruptDemoIfActive(true)) return;
        moveCursor(1);
        return;
      }

      if (e.key === 'Home') {
        e.preventDefault();
        s.keyHandledThisTick = true;
        setTimeout(() => (s.keyHandledThisTick = false), 0);
        if (interruptDemoIfActive(true)) return;
        moveCursor(0, true);
        return;
      }

      if (e.key === 'End') {
        e.preventDefault();
        s.keyHandledThisTick = true;
        setTimeout(() => (s.keyHandledThisTick = false), 0);
        if (interruptDemoIfActive(true)) return;
        const liveCount = s.letters.filter((l) => l.deadAt === null).length;
        moveCursor(liveCount, true);
        return;
      }

      if (e.key === 'Backspace') {
        e.preventDefault();
        s.keyHandledThisTick = true;
        setTimeout(() => (s.keyHandledThisTick = false), 0);
        if (interruptDemoIfActive(true)) return;
        witherAtCursor(-1);
        return;
      }

      if (e.key === 'Delete') {
        e.preventDefault();
        s.keyHandledThisTick = true;
        setTimeout(() => (s.keyHandledThisTick = false), 0);
        if (interruptDemoIfActive(true)) return;
        witherAtCursor(0);
        return;
      }

      if (e.key === 'Enter') {
        e.preventDefault();
        s.keyHandledThisTick = true;
        setTimeout(() => (s.keyHandledThisTick = false), 0);
        clearAll();
        return;
      }

      if (e.key === ' ') {
        e.preventDefault();
        s.keyHandledThisTick = true;
        setTimeout(() => (s.keyHandledThisTick = false), 0);
        interruptDemoIfActive(true);
        addCharacter(' ');
        return;
      }

      if (e.key.length === 1) {
        e.preventDefault();
        s.keyHandledThisTick = true;
        setTimeout(() => (s.keyHandledThisTick = false), 0);
        interruptDemoIfActive(true);
        addCharacter(e.key);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    mode,
    addCharacter,
    witherAtCursor,
    moveCursor,
    clearAll,
    interruptDemoIfActive,
    handleExportPng,
    handleExportSvg,
    wakeUi,
  ]);

  // Mobile hidden input mirroring
  const processFieldDiff = useCallback(
    (rawVal: string) => {
      const s = stateRef.current;
      const cleanNew = rawVal.replace(/\u200B/g, '');
      const cleanPrev = s.prevFieldValue.replace(/\u200B/g, '');
      const hadActiveDemo = interruptDemoIfActive(true);

      // Compare common prefix
      let prefix = 0;
      while (
        prefix < cleanPrev.length &&
        prefix < cleanNew.length &&
        cleanPrev[prefix] === cleanNew[prefix]
      ) {
        prefix++;
      }

      const removed = cleanPrev.length - prefix;
      if (!hadActiveDemo) {
        for (let i = 0; i < removed; i++) {
          witherAtCursor(-1);
        }
        if (rawVal.length === 0 && cleanPrev.length === 0) {
          // Backspace pressed when field only held sentinel
          witherAtCursor(-1);
        }
      }

      const added = cleanNew.slice(prefix);
      for (const ch of Array.from(added)) {
        if (ch === '\n' || ch === '\r') {
          clearAll();
        } else {
          addCharacter(ch);
        }
      }

      if (inputRef.current) {
        inputRef.current.value = SENTINEL;
        try {
          inputRef.current.setSelectionRange(1, 1);
        } catch {
          // ignore
        }
      }
      s.prevFieldValue = SENTINEL;
    },
    [addCharacter, witherAtCursor, clearAll, interruptDemoIfActive]
  );

  // Canvas resize + main animation loop in Type mode
  useEffect(() => {
    if (mode !== 'type') return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const measureCanvas = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      const w = Math.max(1, rect.width || window.innerWidth);
      const h = Math.max(1, rect.height || window.innerHeight);

      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);

      const s = stateRef.current;
      s.width = w;
      s.height = h;
      s.dpr = dpr;
      recomputeLayout(true);
    };

    measureCanvas();
    window.addEventListener('resize', measureCanvas);
    window.visualViewport?.addEventListener('resize', measureCanvas);

    let rafId = 0;
    let lastNow = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(64, Math.max(1, now - lastNow));
      lastNow = now;
      const s = stateRef.current;

      // Purge finished dead letters (> 300ms) and expired planted poppies (> 60s)
      let purged = false;
      for (let i = s.letters.length - 1; i >= 0; i--) {
        const l = s.letters[i];
        if (l.deadAt !== null && now - l.deadAt >= 300) {
          s.letters.splice(i, 1);
          purged = true;
        }
      }
      if (purged) {
        recomputeLayout(false);
      }

      for (let i = s.plantedPoppies.length - 1; i >= 0; i--) {
        if (now - s.plantedPoppies[i].createdAt > 60000) {
          s.plantedPoppies.splice(i, 1);
        }
      }

      // Idle attract-loop playback ("red poppy" type -> hold -> backspace -> loop)
      if (!s.settings.idleDemoEnabled) {
        if (s.idleRunner.active) {
          stopIdleDemoRunner(s.idleRunner);
          setIsDemoActive(false);
        }
      } else if (s.idleRunner.active) {
        const { dueActions, cycleCompleted } = advanceIdleDemoRunner(s.idleRunner, now, idleCycle);
        if (cycleCompleted) {
          const custom = s.settings.idlePhrase.trim();
          if (!custom || custom === IDLE_DEMO_PHRASE) {
            setIdlePhraseIndex((idx) => (idx + 1) % 6);
          }
          if (s.letters.length > 0) {
          s.letters = [];
          s.cursorIndex = 0;
          s.wasWrapped = false;
          s.currentWordId++;
          s.currentWordSeed = ((Math.random() * 0xffffffff) >>> 0) || s.currentWordId;
          s.currentWordParams = createWordParams(s.currentWordSeed);
          recomputeLayout(true);
            syncPreviewText();
          }
        }
        for (const act of dueActions) {
          if (act.kind === 'type') {
            addCharacterRef.current(act.char, true);
          } else {
            witherAtCursorRef.current(-1, true);
          }
        }
      } else if (
        s.letters.length === 0 &&
        shouldStartIdleDemo({
          mode: 'type',
          reducedMotion,
          demoActive: false,
          liveLetterCount: 0,
          plantedPoppyCount: s.plantedPoppies.length,
          nowMs: now,
          lastUserActivityAt: s.lastUserActivityAt,
          hasUserInteracted: s.hasUserInteracted,
        })
      ) {
        startIdleDemoRunner(s.idleRunner, now);
        setIsDemoActive(true);
      }

      // Idle UI auto-hide in Type mode
      const nextHidden = shouldAutoHideUi({
        mode: 'type',
        autoHideUi: s.settings.autoHideUi,
        autoHideDelayMs: s.settings.autoHideDelayMs,
        settingsOpen: s.settingsOpen || s.exportMenuOpen,
        isExportingGif: s.isExportingGif,
        pointerInsideChrome: s.pointerInsideChrome,
        nowMs: now,
        lastUiActivityAt: s.lastUiActivityAt,
      });
      if (nextHidden !== s.uiHidden) {
        s.uiHidden = nextHidden;
        if (nextHidden) {
          s.pointerInsideChrome = false;
        }
        setIsUiHidden(nextHidden);
      }

      // Ease drawnS, letter positions, and caret toward targets with k = 1 - exp(-dt/80)
      const k = reducedMotion ? 1 : 1 - Math.exp(-dt / 80);
      const easeSnap = (cur: number, tgt: number) =>
        Math.abs(cur - tgt) < 0.05 ? tgt : lerp(cur, tgt, k);

      s.drawnS = easeSnap(s.drawnS, s.targetSize);
      s.caretX = easeSnap(s.caretX, s.targetCaretX);
      s.caretY = easeSnap(s.caretY, s.targetCaretY);

      const leanK = reducedMotion ? 1 : 1 - Math.pow(1 - 0.07, dt / 16);
      const faceK = reducedMotion ? 1 : 1 - Math.pow(1 - 0.09, dt / 16);
      const reach = Math.max(260, 3.2 * s.drawnS);

      for (const l of s.letters) {
        l.x = easeSnap(l.x, l.targetX);
        l.y = easeSnap(l.y, l.targetY);

        let targetLeanX = 0;
        let targetLeanY = 0;
        let targetFaceX = 0;
        let targetFaceY = 0;

        if (s.pointer.active && !l.isSpace && !reducedMotion) {
          const ax = l.x;
          const ay = l.y - 0.6 * s.drawnS;
          const dx = s.pointer.x - ax;
          const dy = s.pointer.y - ay;
          const d = Math.hypot(dx, dy);
          if (d > 0.001) {
            const ux = dx / d;
            const uy = dy / d;
            if (d < reach) {
              const str = smoothstep(1 - d / reach);
              targetLeanX = ux * str;
              targetLeanY = uy * str;
            }
            if (d < 300) {
              const fStr = smoothstep(1 - d / 300) * Math.min(1, d / 40);
              targetFaceX = ux * fStr;
              targetFaceY = uy * fStr;
            }
          }
        }

        l.leanX = Math.abs(l.leanX - targetLeanX) < 1e-4 ? targetLeanX : lerp(l.leanX, targetLeanX, leanK);
        l.leanY = Math.abs(l.leanY - targetLeanY) < 1e-4 ? targetLeanY : lerp(l.leanY, targetLeanY, leanK);
        l.faceX = Math.abs(l.faceX - targetFaceX) < 1e-4 ? targetFaceX : lerp(l.faceX, targetFaceX, faceK);
        l.faceY = Math.abs(l.faceY - targetFaceY) < 1e-4 ? targetFaceY : lerp(l.faceY, targetFaceY, faceK);
      }

      // Update butterflies
      const butterflyStates = updateButterflies(
        s.butterflies,
        dt,
        now,
        s.width,
        s.height,
        s.drawnS,
        s.openPoppies,
        reducedMotion
      );

      // Caret animation
      const loadElapsed = now - s.loadTime;
      const caretGrow = reducedMotion
        ? 1
        : easeOutCubic(loadElapsed / 600);
      const sinceKey = now - s.lastKeystrokeAt;
      const blinkVisible =
        reducedMotion ||
        sinceKey < 500 ||
        Math.floor((sinceKey - 500) / 530) % 2 === 0;

      ctx.save();
      ctx.setTransform(s.dpr, 0, 0, s.dpr, 0, 0);

      const reportedPoppies: OpenPoppyTarget[] = [];
      renderGardenSceneToCanvas(ctx, {
        width: s.width,
        height: s.height,
        palette,
        fontStyle,
        S: s.drawnS,
        nowMs: now,
        reducedMotion,
        letters: s.letters,
        plantedPoppies: s.plantedPoppies,
        butterflies: butterflyStates,
        caret: {
          visible: true,
          x: s.caretX,
          y: s.caretY,
          heightScale: caretGrow,
          opacity: blinkVisible ? 1 : 0,
        },
        onOpenPoppyReport: (poppies) => {
          reportedPoppies.push(...poppies);
        },
      });
      s.openPoppies = reportedPoppies;

      // Update & draw falling petal particles
      if (s.petals.length > 0 && !reducedMotion) {
        for (let i = s.petals.length - 1; i >= 0; i--) {
          const p = s.petals[i];
          const age = now - p.bornAt;
          if (age >= p.lifeMs) {
            s.petals.splice(i, 1);
            continue;
          }
          p.vy += 42 * dt; // gentle gravity
          p.vx += Math.sin(now * 0.004 + p.bornAt) * 18 * dt; // wind sway
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          p.rot += p.vrot * dt;

          const alpha = Math.max(0, 1 - age / p.lifeMs);
          ctx.save();
          ctx.globalAlpha = alpha * 0.9;
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.fillStyle = p.color;
          ctx.fillRect(-p.size * 0.5, -p.size * 0.35, p.size, p.size * 0.7);
          ctx.restore();
        }
      }

      ctx.restore();
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', measureCanvas);
      window.visualViewport?.removeEventListener('resize', measureCanvas);
    };
    },
    [mode, palette, fontStyle, reducedMotion, recomputeLayout, idleCycle]
  );

  // Hydrate shared Type-mode garden URL once after canvas dimensions are measured
  const seededShareRef = useRef(false);
  useEffect(() => {
    if (seededShareRef.current) return;
    seededShareRef.current = true;
    if (!initialShare.words || initialShare.mode === 'poster') return;

    const s = stateRef.current;
    s.hasUserInteracted = true;
    s.lastUserActivityAt = performance.now();
    for (const ch of Array.from(initialShare.words)) {
      if (ch === '\r') continue;
      addCharacter(ch, true);
    }
    recomputeLayout(true);
    syncPreviewText();
  }, [initialShare, addCharacter, recomputeLayout, syncPreviewText]);

  // Plant a poppy helper (max 14, 1.8s cooldown)
  const tryPlantPoppy = useCallback((x: number, y: number) => {
    const s = stateRef.current;
    const now = performance.now();
    s.hasUserInteracted = true;
    s.lastUserActivityAt = now;
    if (now - s.lastPlantAt < 1800) return;
    s.lastPlantAt = now;
    if (s.plantedPoppies.length >= 14) {
      s.plantedPoppies.shift();
    }
    const petalBows: number[][] = [];
    for (let p = 0; p < 4; p++) {
      petalBows.push([
        (Math.random() - 0.5) * 0.09,
        (Math.random() - 0.5) * 0.09,
        (Math.random() - 0.5) * 0.09,
      ]);
    }
    s.plantedPoppies.push({
      id: allocId(),
      x,
      y,
      radiusPx: 0.24 * s.drawnS,
      rotation: -0.5 + Math.random() * 1.0,
      phase1: Math.random() * Math.PI * 2,
      phase2: Math.random() * Math.PI * 2,
      createdAt: now,
      petalBows,
    });
    audioEngine.playPlant();
  }, [audioEngine]);

  const handleAppPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (mode !== 'type') return;
    wakeUi();
    const target = e.target as HTMLElement;
    if (
      target.closest('button') ||
      target.closest('[data-testid="settings-popover"]') ||
      target.closest('[data-testid="type-export-wrap"]')
    ) {
      return;
    }

    // Focus hidden input on every pointerdown in the app
    focusHiddenInput();

    const s = stateRef.current;
    s.pointer = {
      x: e.clientX,
      y: e.clientY,
      active: true,
      isTouch: e.pointerType === 'touch',
    };
  };

  const handleCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (mode !== 'type') return;
    const s = stateRef.current;
    const now = performance.now();

    // Double-tap detection for touch / rapid clicks (340ms, 40px)
    const dist = Math.hypot(e.clientX - s.lastTapX, e.clientY - s.lastTapY);
    if (now - s.lastTapAt <= 340 && dist <= 40) {
      tryPlantPoppy(e.clientX, e.clientY);
      s.lastTapAt = -10000;
      return;
    }

    s.lastTapAt = now;
    s.lastTapX = e.clientX;
    s.lastTapY = e.clientY;

    spawnButterfly(
      s.butterflies,
      e.clientX,
      e.clientY,
      s.width,
      s.height,
      now,
      s.openPoppies
    );
    audioEngine.playButterfly();
  };

  const handleCanvasDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (mode !== 'type') return;
    tryPlantPoppy(e.clientX, e.clientY);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (mode !== 'type') return;
    const s = stateRef.current;
    if (
      s.lastWakePointerX < 0 ||
      Math.hypot(e.clientX - s.lastWakePointerX, e.clientY - s.lastWakePointerY) >= 2
    ) {
      s.lastWakePointerX = e.clientX;
      s.lastWakePointerY = e.clientY;
      wakeUi();
    }
    s.pointer = {
      x: e.clientX,
      y: e.clientY,
      active: true,
      isTouch: e.pointerType === 'touch',
    };
  };

  const handlePointerUpOrCancel = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'touch') {
      stateRef.current.pointer.active = false;
    }
  };

  const handlePointerLeave = () => {
    stateRef.current.pointer.active = false;
  };

  const handleSwitchMode = (nextMode: 'type' | 'poster') => {
    const s = stateRef.current;
    s.pointerInsideChrome = false;
    setSettingsOpen(false);
    setExportMenuOpen(false);
    wakeUi();
    if (nextMode === 'poster' && s.idleRunner.active) {
      stopIdleDemoRunner(s.idleRunner);
      setIsDemoActive(false);
      s.letters = [];
      s.cursorIndex = 0;
      s.wasWrapped = false;
      recomputeLayout(true);
      syncPreviewText();
    } else if (nextMode === 'type') {
      s.lastUserActivityAt = performance.now();
    }
    setMode(nextMode);
    if (nextMode === 'type') {
      window.setTimeout(() => {
        focusHiddenInput();
      }, 30);
    }
  };

  const hints = isCoarsePointer ? t.hintsTouch : t.hintsDesktop;

  const effectiveUiHidden =
    mode === 'type' && isUiHidden && !settingsOpen && !exportMenuOpen;

  return (
    <div
      ref={appRef}
      className={`lb-app ${mode === 'type' ? 'lb-app--type' : 'lb-app--poster'} ${
        isCompactHeight ? 'lb-app--compact-h' : ''
      } ${effectiveUiHidden ? 'lb-app--ui-hidden' : ''}`}
      data-mode={mode}
      data-lang={lang}
      data-palette={palette.id}
      data-font={fontStyle}
      data-text={typedPreview}
      data-cursor={cursorPreview}
      data-demo={isDemoActive ? 'true' : 'false'}
      data-ui-hidden={effectiveUiHidden ? 'true' : 'false'}
      onPointerDown={handleAppPointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUpOrCancel}
      onPointerCancel={handlePointerUpOrCancel}
      onPointerLeave={handlePointerLeave}
    >
      {/* Top-right Mode & Settings Controls */}
      <div
        className="lb-top-right"
        onPointerEnter={() => {
          stateRef.current.pointerInsideChrome = true;
          wakeUi();
        }}
        onPointerLeave={() => {
          stateRef.current.pointerInsideChrome = false;
        }}
      >

        <div
          className={`lb-mode-toggle ${mode === 'poster' ? 'lb-mode-toggle--poster' : ''}`}
          role="group"
          aria-label={t.modeAria}
        >
          <button
            type="button"
            onClick={() => handleSwitchMode('type')}
            aria-pressed={mode === 'type'}
            className={`lb-mode-btn ${mode === 'type' ? 'lb-mode-btn--active' : ''}`}
          >
            {t.modeType}
          </button>
          <button
            type="button"
            onClick={() => handleSwitchMode('poster')}
            aria-pressed={mode === 'poster'}
            className={`lb-mode-btn ${mode === 'poster' ? 'lb-mode-btn--active' : ''}`}
          >
            {t.modePoster}
          </button>
        </div>

        <button
          type="button"
          aria-label="环境微风白噪音"
          aria-pressed={ambientWind}
          title={ambientWind ? '关闭微风白噪音' : '开启微风白噪音'}
          onClick={() => {
            wakeUi();
            setAmbientWind((prev) => {
              const next = !prev;
              audioEngine.setAmbientEnabled(next);
              return next;
            });
          }}
          className={`lb-settings-btn ${
            mode === 'poster' ? 'lb-settings-btn--poster' : ''
          } ${ambientWind ? 'lb-settings-btn--active' : ''}`}
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 16 16"
            fill="currentColor"
            shapeRendering="crispEdges"
            aria-hidden="true"
          >
            <rect x="2" y="4" width="9" height="2" />
            <rect x="10" y="2" width="2" height="2" />
            <rect x="2" y="8" width="12" height="2" />
            <rect x="12" y="10" width="2" height="2" />
            <rect x="3" y="12" width="6" height="2" />
          </svg>
        </button>

        <button
          ref={settingsBtnRef}
          type="button"
          aria-label={t.settings.aria}
          aria-expanded={settingsOpen}
          aria-haspopup="dialog"
          title={t.settings.aria}
          data-testid="settings-btn"
          onClick={() => {
            wakeUi();
            setSettingsOpen((prev) => !prev);
          }}
          className={`lb-settings-btn ${
            mode === 'poster' ? 'lb-settings-btn--poster' : ''
          } ${settingsOpen ? 'lb-settings-btn--active' : ''}`}
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 16 16"
            fill="currentColor"
            shapeRendering="crispEdges"
            aria-hidden="true"
          >
            <rect x="7" y="1" width="2" height="3" />
            <rect x="7" y="12" width="2" height="3" />
            <rect x="1" y="7" width="3" height="2" />
            <rect x="12" y="7" width="3" height="2" />
            <rect x="3" y="3" width="2" height="2" />
            <rect x="11" y="3" width="2" height="2" />
            <rect x="3" y="11" width="2" height="2" />
            <rect x="11" y="11" width="2" height="2" />
            <path d="M4 4H12V12H4ZM6 6V10H10V6Z" fillRule="evenodd" />
          </svg>
        </button>
      </div>

      <SettingsPopover
        open={settingsOpen}
        mode={mode}
        lang={lang}
        settings={settings}
        anchorRef={settingsBtnRef}
        onSelectLang={(nextLang) => {
          wakeUi();
          setLang(nextLang);
        }}
        onUpdateSettings={updateSettings}
        onResetSettings={resetSettings}
        onCopyShareLink={handleCopyShareLink}
        onClose={() => setSettingsOpen(false)}
      />

      {mode === 'type' ? (
        <>
          <canvas
            ref={canvasRef}
            data-testid="garden-canvas"
            onClick={handleCanvasClick}
            onDoubleClick={handleCanvasDoubleClick}
            style={{
              position: 'absolute',
              inset: 0,
              width: '100%',
              height: '100%',
              display: 'block',
            }}
          />

          <input
            ref={inputRef}
            type="text"
            className="lb-hidden-input"
            aria-label={t.hiddenInputAria}
            autoCapitalize="off"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            defaultValue={SENTINEL}
            onCompositionStart={() => {
              if (stateRef.current.settingsOpen) return;
              stateRef.current.composing = true;
              interruptDemoIfActive(true);
            }}
            onCompositionEnd={(e) => {
              if (stateRef.current.settingsOpen) return;
              stateRef.current.composing = false;
              processFieldDiff(e.currentTarget.value);
            }}
            onInput={(e) => {
              const s = stateRef.current;
              if (s.settingsOpen || s.keyHandledThisTick || s.composing) return;
              processFieldDiff(e.currentTarget.value);
            }}
          />

          <div className="lb-wordmark notranslate" aria-hidden="true" translate="no">
            {t.wordmark}
          </div>

          <div
            className={`lb-bottom-bar ${!settings.showHints ? 'lb-bottom-bar--no-hints' : ''}`}
            onPointerEnter={() => {
              stateRef.current.pointerInsideChrome = true;
              wakeUi();
            }}
            onPointerLeave={() => {
              stateRef.current.pointerInsideChrome = false;
            }}
          >
            {settings.showHints && (
              <div className="lb-hints" aria-hidden="true">
                {hints.map((h) => (
                  <span key={h}>{h}</span>
                ))}
              </div>
            )}

            <div className="lb-controls">
              <div
                className="lb-font-pill"
                role="group"
                aria-label={t.fontGroupAria}
              >
                {CANVAS_FONTS.map((f) => {
                  const active = f.id === fontStyle;
                  const meta = t.fonts[f.id];
                  return (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setFontStyle(f.id)}
                      aria-pressed={active}
                      translate={f.id === 'hibit' ? 'no' : undefined}
                      title={`${meta.label} (${meta.subtitle})`}
                      className={`lb-font-btn ${f.id === 'hibit' ? 'notranslate' : ''} ${active ? 'lb-font-btn--active' : ''}`}
                    >
                      {meta.label}
                    </button>
                  );
                })}
              </div>

              <div
                className="lb-swatch-pill"
                role="group"
                aria-label={t.paletteGroupAria}
              >
                {PALETTES.map((p) => {
                  const isActive = p.id === palette.id;
                  const sameBg = p.bg.toLowerCase() === palette.bg.toLowerCase();
                  const pName = t.palettes[p.id] ?? p.name;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setPalette(p)}
                      aria-label={
                        lang === 'zh' ? `${pName}配色` : `${p.name} palette`
                      }
                      aria-pressed={isActive}
                      title={`${t.paletteTitlePrefix}${pName}`}
                      className={`lb-swatch-btn ${
                        isActive
                          ? 'lb-swatch-btn--active'
                          : sameBg
                            ? 'lb-swatch-btn--same-bg'
                            : ''
                      }`}
                      style={{ backgroundColor: p.bg }}
                    >
                      <span
                        className="lb-swatch-dot"
                        style={{ backgroundColor: p.flower }}
                      />
                    </button>
                  );
                })}
              </div>

              <div
                ref={exportWrapRef}
                data-testid="type-export-wrap"
                className="lb-export-wrap"
              >
                {exportMenuOpen && (
                  <div
                    role="menu"
                    aria-label={t.exportMenuAria}
                    data-testid="type-export-menu"
                    className="lb-export-menu"
                  >
                    <button
                      type="button"
                      role="menuitem"
                      translate="no"
                      onClick={() => {
                        setExportMenuOpen(false);
                        handleExportPng();
                      }}
                      className="lb-export-menu-item notranslate"
                    >
                      {t.exportPng}
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      translate="no"
                      onClick={() => {
                        setExportMenuOpen(false);
                        handleExportSvg();
                      }}
                      className="lb-export-menu-item notranslate"
                    >
                      {t.exportSvg}
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      disabled={gifExportPct !== null}
                      translate="no"
                      onClick={() => {
                        setExportMenuOpen(false);
                        void handleExportGif();
                      }}
                      className="lb-export-menu-item notranslate"
                    >
                      {t.exportGif}
                    </button>
                  </div>
                )}
                <button
                  type="button"
                  disabled={gifExportPct !== null}
                  aria-busy={gifExportPct !== null}
                  aria-expanded={exportMenuOpen}
                  aria-haspopup="menu"
                  aria-label={t.exportMenuAria}
                  data-testid="type-export-btn"
                  onClick={() => {
                    wakeUi();
                    setExportMenuOpen((prev) => !prev);
                  }}
                  className={`lb-export-btn ${
                    exportMenuOpen ? 'lb-export-btn--open' : ''
                  }`}
                >
                  {gifExportPct !== null
                    ? `${gifExportPct}%`
                    : `${t.exportMenuBtn} ${exportMenuOpen ? '▴' : '▾'}`}
                </button>
              </div>
            </div>
          </div>
        </>
      ) : (
        <PosterMode
          initialWords={isDemoActive ? '' : typedPreview || posterWordsRef.current}
          lang={lang}
          palette={palette}
          onSelectPalette={setPalette}
          fontStyle={fontStyle}
          onSelectFontStyle={setFontStyle}
          onWordsChange={(nextWords) => {
            posterWordsRef.current = nextWords;
          }}
          getWidth={glyphMeasurer.getWidth}
          fontVersion={fontVersion}
          reducedMotion={reducedMotion}
        />
      )}
    </div>
  );
}
