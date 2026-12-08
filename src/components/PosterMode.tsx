import React, { useEffect, useMemo, useRef, useState } from 'react';
import { GlyphWidthFn } from '../core/layout';
import { PALETTES, Palette } from '../core/palettes';
import { CANVAS_FONTS, CanvasFontId } from '../core/fonts';
import { AppLang, STRINGS } from '../core/i18n';
import {
  POSTER_PRESETS,
  PosterGifSize,
  PosterPresetId,
  buildPosterGarden,
  detectSupportedVideoFormat,
  exportPosterGif,
  exportPosterVideo,
  renderPosterFrame,
} from '../core/poster';

interface PosterModeProps {
  initialWords: string;
  lang: AppLang;
  palette: Palette;
  onSelectPalette: (palette: Palette) => void;
  fontStyle: CanvasFontId;
  onSelectFontStyle: (font: CanvasFontId) => void;
  onWordsChange?: (words: string) => void;
  getWidth: GlyphWidthFn;
  fontVersion: number;
  reducedMotion: boolean;
}

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const PosterMode: React.FC<PosterModeProps> = ({
  initialWords,
  lang,
  palette,
  onSelectPalette,
  fontStyle,
  onSelectFontStyle,
  onWordsChange,
  getWidth,
  fontVersion,
  reducedMotion,
}) => {
  const t = STRINGS[lang].poster;
  const fontsI18n = STRINGS[lang].fonts;
  const palettesI18n = STRINGS[lang].palettes;

  const defaultVideoLabel = useMemo(() => {
    const fmt = detectSupportedVideoFormat();
    return fmt?.ext === 'webm' ? t.exportWebm : t.exportMp4;
  }, [t.exportMp4, t.exportWebm]);

  const [words, setWords] = useState<string>(() => {
    const trimmed = initialWords.trim();
    return (trimmed.length > 0 ? initialWords : 'Red Poppy').slice(0, 60);
  });
  const [seed, setSeed] = useState<number>(7);
  const [presetId, setPresetId] = useState<PosterPresetId>('breathe');
  const [gifSize, setGifSize] = useState<PosterGifSize>(540);
  const [exportStatus, setExportStatus] = useState<string>('');
  const [liveVideoProgress, setLiveVideoProgress] = useState<string | null>(null);
  const [savedVideoInfo, setSavedVideoInfo] = useState<{ ext: string; count: number } | null>(null);
  const [liveGifProgress, setLiveGifProgress] = useState<string | null>(null);
  const [savedGifCount, setSavedGifCount] = useState<number | null>(null);
  const [isExporting, setIsExporting] = useState<boolean>(false);

  useEffect(() => {
    onWordsChange?.(words);
  }, [words, onWordsChange]);

  const videoLabel =
    liveVideoProgress ??
    (savedVideoInfo ? t.savedVideo(savedVideoInfo.ext, savedVideoInfo.count) : defaultVideoLabel);
  const gifLabel =
    liveGifProgress ??
    (savedGifCount !== null ? t.savedGif(savedGifCount) : t.exportGif);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const activePreset = useMemo(
    () => POSTER_PRESETS.find((p) => p.id === presetId) ?? POSTER_PRESETS[0],
    [presetId]
  );

  const garden = useMemo(() => {
    void fontVersion;
    void fontStyle;
    return buildPosterGarden(words || ' ', seed, getWidth);
  }, [words, seed, getWidth, fontVersion, fontStyle]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    const start = performance.now();
    let lastDraw = -1000;

    const loop = (now: number) => {
      if (now - lastDraw >= 32) {
        lastDraw = now;
        const elapsed = reducedMotion ? 1200 : now - start;
        renderPosterFrame(
          ctx,
          garden,
          presetId,
          palette,
          elapsed,
          reducedMotion,
          fontStyle
        );
      }
      if (!reducedMotion) {
        rafId = requestAnimationFrame(loop);
      }
    };

    rafId = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(rafId);
    };
  }, [garden, presetId, palette, fontStyle, reducedMotion]);

  const handleRegrow = () => {
    setSeed((prev) => (prev * 1664525 + 1013904223) >>> 0 || 13);
  };

  const handleExportVideo = async () => {
    if (isExporting) return;
    setIsExporting(true);
    setSavedVideoInfo(null);
    setLiveVideoProgress(null);
    setExportStatus(t.startingVideo);
    try {
      const result = await exportPosterVideo(
        garden,
        activePreset,
        palette,
        reducedMotion,
        (msg) => {
          setLiveVideoProgress(msg);
          setExportStatus(msg);
        },
        fontStyle,
        t.recordingVideo,
        t.videoUnsupported
      );
      triggerDownload(result.blob, result.filename);
      setLiveVideoProgress(null);
      setSavedVideoInfo({ ext: result.ext, count: result.frameCount });
      setExportStatus(t.downloaded(result.filename));
    } catch (err) {
      const msg = err instanceof Error ? err.message : t.videoFailed;
      setExportStatus(msg);
      setLiveVideoProgress(null);
      setSavedVideoInfo(null);
    } finally {
      setIsExporting(false);
    }
  };

  const handleExportGif = async () => {
    if (isExporting) return;
    setIsExporting(true);
    setSavedGifCount(null);
    setLiveGifProgress(null);
    setExportStatus(t.startingGif);
    try {
      const result = await exportPosterGif(
        garden,
        activePreset,
        palette,
        reducedMotion,
        (msg) => {
          setLiveGifProgress(msg);
          setExportStatus(msg);
        },
        fontStyle,
        t.renderingGif,
        gifSize
      );
      triggerDownload(result.blob, result.filename);
      setLiveGifProgress(null);
      setSavedGifCount(result.frameCount);
      setExportStatus(t.downloaded(result.filename));
    } catch (err) {
      const msg = err instanceof Error ? err.message : t.gifFailed;
      setExportStatus(msg);
      setLiveGifProgress(null);
      setSavedGifCount(null);
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div className="lb-poster-screen" data-testid="poster-screen">
      <div className="lb-poster-top-fade" aria-hidden="true" />

      <aside className="lb-poster-panel" aria-label={t.controlsAria}>
        <div>
          <h1 className="lb-poster-heading">{t.heading}</h1>
          <div className="lb-poster-sub">
            {t.loopTag} · {activePreset.durationSec}
            {t.loopUnitSec} · {t.fpsUnit}
          </div>
        </div>

        <div>
          <label htmlFor="poster-words-input" className="lb-poster-section-label" style={{ display: 'block' }}>
            {t.wordsLabel}
          </label>
          <textarea
            id="poster-words-input"
            rows={2}
            maxLength={60}
            value={words}
            onChange={(e) => setWords(e.target.value.replace(/\r/g, '').slice(0, 60))}
            className="lb-poster-words-input lb-poster-words-textarea"
            placeholder={t.wordsPlaceholder}
          />
          <div className="lb-poster-words-hint">{t.wordsHint}</div>
          <div style={{ marginTop: 10 }}>
            <button
              type="button"
              onClick={handleRegrow}
              className="lb-poster-outline-pill"
            >
              {t.regrow}
            </button>
          </div>
        </div>

        <div>
          <div className="lb-poster-section-label">{t.fontLabel}</div>
          <div className="lb-poster-grid-3" role="group" aria-label={t.fontGroupAria}>
            {CANVAS_FONTS.map((f) => {
              const active = f.id === fontStyle;
              const meta = fontsI18n[f.id];
              return (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => onSelectFontStyle(f.id)}
                  aria-pressed={active}
                  className={`lb-font-card ${active ? 'lb-font-card--active' : ''}`}
                >
                  <span
                    className={`lb-motion-title ${f.id === 'hibit' ? 'notranslate' : ''}`}
                    translate={f.id === 'hibit' ? 'no' : undefined}
                  >
                    {meta.label}
                  </span>
                  <span className="lb-motion-sub">{meta.subtitle}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <div className="lb-poster-section-label">{t.motionLabel}</div>
          <div className="lb-poster-grid-2">
            {POSTER_PRESETS.map((preset) => {
              const active = preset.id === presetId;
              const pInfo = t.presets[preset.id];
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => {
                    setPresetId(preset.id);
                    setSavedVideoInfo(null);
                    setLiveVideoProgress(null);
                    setSavedGifCount(null);
                    setLiveGifProgress(null);
                    setExportStatus('');
                  }}
                  aria-pressed={active}
                  className={`lb-motion-card ${active ? 'lb-motion-card--active' : ''}`}
                >
                  <span className="lb-motion-title">{pInfo.title}</span>
                  <span className="lb-motion-sub">
                    {pInfo.subtitle(preset.durationSec)}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <div className="lb-poster-section-label">{t.paletteLabel}</div>
          <div className="lb-poster-grid-2">
            {PALETTES.map((p) => {
              const active = p.id === palette.id;
              const pName = palettesI18n[p.id] ?? p.name;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => onSelectPalette(p)}
                  aria-pressed={active}
                  aria-label={lang === 'zh' ? `${pName}配色` : `Palette ${p.name}`}
                  className={`lb-palette-card ${active ? 'lb-palette-card--active' : ''}`}
                >
                  <div
                    className="lb-palette-strip"
                    style={{ backgroundColor: p.bg }}
                  >
                    <div className="lb-palette-dots">
                      <span
                        style={{
                          width: 18,
                          height: 18,
                          borderRadius: 0,
                          backgroundColor: p.flower,
                          display: 'inline-block',
                        }}
                      />
                      <span
                        style={{
                          width: 12,
                          height: 12,
                          borderRadius: 0,
                          backgroundColor: p.stem,
                          marginLeft: -4,
                          display: 'inline-block',
                        }}
                      />
                    </div>
                    <span
                      className="lb-palette-aa notranslate"
                      translate="no"
                      style={{ color: p.type }}
                    >
                      Aa
                    </span>
                  </div>
                  <span style={{ fontSize: 12, paddingLeft: 4 }}>{pName}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="lb-poster-export-box">
          <div className="lb-poster-section-label" style={{ marginBottom: 2 }}>
            {t.exportLabel}
          </div>
          <button
            type="button"
            disabled={isExporting}
            onClick={handleExportVideo}
            className="lb-poster-primary-pill"
          >
            {videoLabel}
          </button>
          <div className="lb-poster-gif-group">
            <div className="lb-poster-gif-res-row">
              <span className="lb-poster-gif-res-label">{t.gifResolutionLabel}</span>
              <div className="lb-poster-res-seg" role="group" aria-label={t.gifResolutionLabel}>
                <button
                  type="button"
                  disabled={isExporting}
                  aria-pressed={gifSize === 540}
                  onClick={() => {
                    setGifSize(540);
                    setSavedGifCount(null);
                  }}
                  className={`lb-poster-res-btn ${gifSize === 540 ? 'lb-poster-res-btn--active' : ''}`}
                >
                  {t.gifRes540}
                </button>
                <button
                  type="button"
                  disabled={isExporting}
                  aria-pressed={gifSize === 1080}
                  onClick={() => {
                    setGifSize(1080);
                    setSavedGifCount(null);
                  }}
                  className={`lb-poster-res-btn ${gifSize === 1080 ? 'lb-poster-res-btn--active' : ''}`}
                >
                  {t.gifRes1080}
                </button>
              </div>
            </div>
            <button
              type="button"
              disabled={isExporting}
              onClick={handleExportGif}
              className="lb-poster-outline-pill"
              style={{ width: '100%' }}
            >
              {gifLabel}
            </button>
          </div>
          {exportStatus && (
            <div
              role="status"
              aria-live="polite"
              style={{ fontSize: 11, color: '#8C8C88', minHeight: 16 }}
            >
              {exportStatus}
            </div>
          )}
        </div>
      </aside>

      <main className="lb-poster-stage">
        <div className="lb-poster-canvas-wrap">
          <canvas
            ref={canvasRef}
            width={1080}
            height={1080}
            className="lb-poster-canvas"
            data-testid="poster-canvas"
            aria-label={t.canvasAria}
          />
        </div>
      </main>
    </div>
  );
};

