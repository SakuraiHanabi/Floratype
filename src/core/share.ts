import { CANVAS_FONTS, CanvasFontId } from './fonts';
import { AppLang } from './i18n';
import { PALETTES, Palette } from './palettes';

export interface ShareableGardenState {
  words: string;
  mode: 'type' | 'poster';
  paletteId: string;
  fontStyle: CanvasFontId;
  lang: AppLang;
}

export interface ParsedShareState {
  words?: string;
  mode?: 'type' | 'poster';
  paletteId?: string;
  fontStyle?: CanvasFontId;
  lang?: AppLang;
}

export function encodeGardenShareUrl(
  baseHref: string,
  state: ShareableGardenState
): string {
  const url = new URL(baseHref);
  url.search = '';

  const cleanWords = state.words.slice(0, 60);
  if (cleanWords.trim().length > 0) {
    url.searchParams.set('w', cleanWords);
  }
  if (state.mode !== 'type') {
    url.searchParams.set('m', state.mode);
  }
  if (state.paletteId !== PALETTES[0].id) {
    url.searchParams.set('p', state.paletteId);
  }
  if (state.fontStyle !== 'hibit') {
    url.searchParams.set('f', state.fontStyle);
  }
  if (state.lang !== 'zh') {
    url.searchParams.set('l', state.lang);
  }

  return url.toString();
}

export function parseGardenShareParams(
  search: string,
  palettes: ReadonlyArray<Palette> = PALETTES
): ParsedShareState {
  const params = new URLSearchParams(search);
  const parsed: ParsedShareState = {};

  const w = params.get('w');
  if (w !== null && w.trim().length > 0) {
    parsed.words = w.slice(0, 60);
  }

  const m = params.get('m');
  if (m === 'type' || m === 'poster') {
    parsed.mode = m;
  }

  const p = params.get('p');
  if (p && palettes.some((pal) => pal.id === p)) {
    parsed.paletteId = p;
  }

  const f = params.get('f');
  if (f && CANVAS_FONTS.some((font) => font.id === f)) {
    parsed.fontStyle = f as CanvasFontId;
  }

  const l = params.get('l');
  if (l === 'zh' || l === 'en') {
    parsed.lang = l;
  }

  return parsed;
}
