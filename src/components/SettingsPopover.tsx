import React, { useEffect, useRef, useState } from 'react';
import { AppLang, STRINGS } from '../core/i18n';
import {
  AppSettings,
  AutoHideDelayMs,
  DEFAULT_APP_SETTINGS,
  normalizeIdlePhrase,
} from '../core/settings';

interface SettingsPopoverProps {
  open: boolean;
  mode: 'type' | 'poster';
  lang: AppLang;
  settings: AppSettings;
  anchorRef: React.RefObject<HTMLButtonElement | null>;
  onSelectLang: (lang: AppLang) => void;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onResetSettings: () => void;
  onCopyShareLink: () => Promise<boolean> | boolean;
  onClose: () => void;
}

const DELAY_OPTIONS: AutoHideDelayMs[] = [4000, 8000, 15000];

export const SettingsPopover: React.FC<SettingsPopoverProps> = ({
  open,
  mode,
  lang,
  settings,
  anchorRef,
  onSelectLang,
  onUpdateSettings,
  onResetSettings,
  onCopyShareLink,
  onClose,
}) => {
  const panelRef = useRef<HTMLDivElement | null>(null);
  const [copied, setCopied] = useState(false);
  const t = STRINGS[lang].settings;

  useEffect(() => {
    if (!open) {
      setCopied(false);
      return;
    }

    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (panelRef.current?.contains(target)) return;
      if (anchorRef.current?.contains(target)) return;
      onClose();
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        anchorRef.current?.focus();
      }
    };

    window.addEventListener('pointerdown', handlePointerDown, true);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown, true);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, anchorRef, onClose]);

  if (!open) return null;

  const isDefault =
    settings.autoHideUi === DEFAULT_APP_SETTINGS.autoHideUi &&
    settings.autoHideDelayMs === DEFAULT_APP_SETTINGS.autoHideDelayMs &&
    settings.idleDemoEnabled === DEFAULT_APP_SETTINGS.idleDemoEnabled &&
    settings.idlePhrase === DEFAULT_APP_SETTINGS.idlePhrase &&
    settings.showHints === DEFAULT_APP_SETTINGS.showHints &&
    settings.soundEnabled === DEFAULT_APP_SETTINGS.soundEnabled;

  const handleShareClick = async () => {
    const ok = await onCopyShareLink();
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    }
  };

  return (
    <div
      ref={panelRef}
      role="dialog"
      aria-label={t.title}
      data-testid="settings-popover"
      className={`lb-settings-popover ${
        mode === 'poster' ? 'lb-settings-popover--poster' : ''
      }`}
    >
      <div className="lb-settings-head">
        <span className="lb-settings-title">{t.title}</span>
        <button
          type="button"
          onClick={onClose}
          aria-label={t.closeAria}
          className="lb-settings-close"
        >
          ×
        </button>
      </div>

      <div className="lb-settings-list">
        <div className="lb-settings-item">
          <div className="lb-settings-row">
            <div className="lb-settings-copy">
              <div className="lb-settings-label">{t.language}</div>
              <div className="lb-settings-desc">{t.languageDesc}</div>
            </div>
            <div
              className="lb-settings-seg notranslate"
              role="group"
              aria-label={STRINGS[lang].langAria}
              translate="no"
            >
              <button
                type="button"
                aria-pressed={lang === 'zh'}
                translate="no"
                onClick={() => onSelectLang('zh')}
                className={`lb-settings-seg-btn notranslate ${
                  lang === 'zh' ? 'lb-settings-seg-btn--active' : ''
                }`}
              >
                中文
              </button>
              <button
                type="button"
                aria-pressed={lang === 'en'}
                translate="no"
                onClick={() => onSelectLang('en')}
                className={`lb-settings-seg-btn notranslate ${
                  lang === 'en' ? 'lb-settings-seg-btn--active' : ''
                }`}
              >
                EN
              </button>
            </div>
          </div>
        </div>

        <div className="lb-settings-item">
          <div className="lb-settings-row">
            <div className="lb-settings-copy">
              <div className="lb-settings-label">{t.autoHideUi}</div>
              <div className="lb-settings-desc">{t.autoHideUiDesc}</div>
            </div>
            <div className="lb-settings-seg" role="group" aria-label={t.autoHideUi}>
              <button
                type="button"
                aria-pressed={settings.autoHideUi}
                onClick={() => onUpdateSettings({ autoHideUi: true })}
                className={`lb-settings-seg-btn ${
                  settings.autoHideUi ? 'lb-settings-seg-btn--active' : ''
                }`}
              >
                {t.on}
              </button>
              <button
                type="button"
                aria-pressed={!settings.autoHideUi}
                onClick={() => onUpdateSettings({ autoHideUi: false })}
                className={`lb-settings-seg-btn ${
                  !settings.autoHideUi ? 'lb-settings-seg-btn--active' : ''
                }`}
              >
                {t.off}
              </button>
            </div>
          </div>

          {settings.autoHideUi && (
            <div className="lb-settings-subrow">
              <span className="lb-settings-sublabel">{t.autoHideDelay}</span>
              <div className="lb-settings-seg" role="group" aria-label={t.autoHideDelay}>
                {DELAY_OPTIONS.map((ms) => {
                  const active = settings.autoHideDelayMs === ms;
                  return (
                    <button
                      key={ms}
                      type="button"
                      aria-pressed={active}
                      onClick={() => onUpdateSettings({ autoHideDelayMs: ms })}
                      className={`lb-settings-seg-btn ${
                        active ? 'lb-settings-seg-btn--active' : ''
                      }`}
                    >
                      {t.delaySeconds(ms / 1000)}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <div className="lb-settings-item">
          <div className="lb-settings-row">
            <div className="lb-settings-copy">
              <div className="lb-settings-label">{t.idleDemo}</div>
              <div className="lb-settings-desc">{t.idleDemoDesc}</div>
            </div>
            <div className="lb-settings-seg" role="group" aria-label={t.idleDemo}>
              <button
                type="button"
                aria-pressed={settings.idleDemoEnabled}
                onClick={() => onUpdateSettings({ idleDemoEnabled: true })}
                className={`lb-settings-seg-btn ${
                  settings.idleDemoEnabled ? 'lb-settings-seg-btn--active' : ''
                }`}
              >
                {t.on}
              </button>
              <button
                type="button"
                aria-pressed={!settings.idleDemoEnabled}
                onClick={() => onUpdateSettings({ idleDemoEnabled: false })}
                className={`lb-settings-seg-btn ${
                  !settings.idleDemoEnabled ? 'lb-settings-seg-btn--active' : ''
                }`}
              >
                {t.off}
              </button>
            </div>
          </div>

          {settings.idleDemoEnabled && (
            <div className="lb-settings-subrow">
              <label htmlFor="lb-idle-phrase-input" className="lb-settings-sublabel">
                {t.idlePhrase}
              </label>
              <input
                id="lb-idle-phrase-input"
                type="text"
                maxLength={28}
                value={settings.idlePhrase}
                placeholder={t.idlePhrasePlaceholder}
                data-testid="idle-phrase-input"
                onChange={(e) =>
                  onUpdateSettings({ idlePhrase: normalizeIdlePhrase(e.target.value) })
                }
                onBlur={() => {
                  if (settings.idlePhrase.trim().length === 0) {
                    onUpdateSettings({ idlePhrase: DEFAULT_APP_SETTINGS.idlePhrase });
                  }
                }}
                className="lb-settings-input"
              />
            </div>
          )}
        </div>

        <div className="lb-settings-item">
          <div className="lb-settings-row">
            <div className="lb-settings-copy">
              <div className="lb-settings-label">{t.soundEnabled}</div>
              <div className="lb-settings-desc">{t.soundEnabledDesc}</div>
            </div>
            <div className="lb-settings-seg" role="group" aria-label={t.soundEnabled}>
              <button
                type="button"
                aria-pressed={settings.soundEnabled}
                onClick={() => onUpdateSettings({ soundEnabled: true })}
                className={`lb-settings-seg-btn ${
                  settings.soundEnabled ? 'lb-settings-seg-btn--active' : ''
                }`}
              >
                {t.on}
              </button>
              <button
                type="button"
                aria-pressed={!settings.soundEnabled}
                onClick={() => onUpdateSettings({ soundEnabled: false })}
                className={`lb-settings-seg-btn ${
                  !settings.soundEnabled ? 'lb-settings-seg-btn--active' : ''
                }`}
              >
                {t.off}
              </button>
            </div>
          </div>
        </div>

        <div className="lb-settings-item">
          <div className="lb-settings-row">
            <div className="lb-settings-copy">
              <div className="lb-settings-label">{t.showHints}</div>
              <div className="lb-settings-desc">{t.showHintsDesc}</div>
            </div>
            <div className="lb-settings-seg" role="group" aria-label={t.showHints}>
              <button
                type="button"
                aria-pressed={settings.showHints}
                onClick={() => onUpdateSettings({ showHints: true })}
                className={`lb-settings-seg-btn ${
                  settings.showHints ? 'lb-settings-seg-btn--active' : ''
                }`}
              >
                {t.on}
              </button>
              <button
                type="button"
                aria-pressed={!settings.showHints}
                onClick={() => onUpdateSettings({ showHints: false })}
                className={`lb-settings-seg-btn ${
                  !settings.showHints ? 'lb-settings-seg-btn--active' : ''
                }`}
              >
                {t.off}
              </button>
            </div>
          </div>
        </div>

        <div className="lb-settings-item">
          <div className="lb-settings-row">
            <div className="lb-settings-copy">
              <div className="lb-settings-label">{t.shareGarden}</div>
              <div className="lb-settings-desc">{t.shareGardenDesc}</div>
            </div>
            <button
              type="button"
              data-testid="share-link-btn"
              onClick={handleShareClick}
              className={`lb-settings-action ${copied ? 'lb-settings-action--done' : ''}`}
            >
              {copied ? t.shareCopied : t.shareBtn}
            </button>
          </div>
        </div>
      </div>

      <div className="lb-settings-foot">
        <button
          type="button"
          disabled={isDefault}
          onClick={onResetSettings}
          className="lb-settings-reset"
        >
          {t.resetDefaults}
        </button>
      </div>
    </div>
  );
};
