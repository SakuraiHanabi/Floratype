import { CanvasFontId } from './fonts';
import { PosterPresetId } from './poster';

export type AppLang = 'zh' | 'en';

export interface AppStrings {
  pageTitle: string;
  wordmark: string;
  modeAria: string;
  modeType: string;
  modePoster: string;
  langAria: string;
  hiddenInputAria: string;
  hintsDesktop: string[];
  hintsTouch: string[];
  fontGroupAria: string;
  paletteGroupAria: string;
  paletteTitlePrefix: string;
  exportPng: string;
  exportSvg: string;
  exportGif: string;
  exportMenuBtn: string;
  exportMenuAria: string;
  settings: {
    aria: string;
    title: string;
    closeAria: string;
    language: string;
    languageDesc: string;
    autoHideUi: string;
    autoHideUiDesc: string;
    autoHideDelay: string;
    delaySeconds: (sec: number) => string;
    idleDemo: string;
    idleDemoDesc: string;
    idlePhrase: string;
    idlePhrasePlaceholder: string;
    soundEnabled: string;
    soundEnabledDesc: string;
    showHints: string;
    showHintsDesc: string;
    shareGarden: string;
    shareGardenDesc: string;
    shareBtn: string;
    shareCopied: string;
    on: string;
    off: string;
    resetDefaults: string;
  };
  fonts: Record<CanvasFontId, { label: string; subtitle: string }>;
  palettes: Record<string, string>;
  poster: {
    controlsAria: string;
    heading: string;
    loopUnitSec: string;
    fpsUnit: string;
    loopTag: string;
    wordsLabel: string;
    wordsPlaceholder: string;
    wordsHint: string;
    regrow: string;
    fontLabel: string;
    fontGroupAria: string;
    motionLabel: string;
    paletteLabel: string;
    exportLabel: string;
    gifResolutionLabel: string;
    gifRes540: string;
    gifRes1080: string;
    exportMp4: string;
    exportWebm: string;
    exportGif: string;
    exportZip: string;
    startingVideo: string;
    startingGif: string;
    preparingZip: string;
    renderingPng: (done: number, total: number) => string;
    recordingVideo: (ext: string, done: number, total: number) => string;
    renderingGif: (done: number, total: number) => string;
    savedVideo: (ext: string, count: number) => string;
    savedGif: (count: number) => string;
    savedZip: (count: number) => string;
    downloaded: (filename: string) => string;
    videoFailed: string;
    videoUnsupported: string;
    gifFailed: string;
    zipFailed: string;
    canvasAria: string;
    presets: Record<PosterPresetId, { title: string; subtitle: (sec: number) => string }>;
  };
}

export const STRINGS: Record<AppLang, AppStrings> = {
  zh: {
    pageTitle: 'Floratype · 字母花田',
    wordmark: '字母花田 · Floratype',
    modeAria: '模式切换',
    modeType: '输入',
    modePoster: '海报',
    langAria: '语言切换',
    hiddenInputAria: '输入文字，让虞美人花从字母间生长',
    hintsDesktop: ['打字生花', '点击放蝴蝶', '双击种花'],
    hintsTouch: ['轻触打字', '轻触放蝴蝶', '双击种花'],
    fontGroupAria: '字体风格',
    paletteGroupAria: '配色方案',
    paletteTitlePrefix: '配色：',
    exportPng: 'PNG',
    exportSvg: 'SVG',
    exportGif: 'GIF',
    exportMenuBtn: '导出',
    exportMenuAria: '导出格式',
    settings: {
      aria: '设置',
      title: '偏好设置',
      closeAria: '关闭设置',
      language: '界面语言',
      languageDesc: '切换中文或英文界面',
      autoHideUi: '待机自动隐藏界面',
      autoHideUiDesc: '静置不操作时渐隐按钮与栏位',
      autoHideDelay: '待机隐藏延迟',
      delaySeconds: (sec) => `${sec}秒`,
      idleDemo: '待机演示动画',
      idleDemoDesc: '空白画布时循环演示打字与退格',
      idlePhrase: '待机短语',
      idlePhrasePlaceholder: 'Red Poppy',
      soundEnabled: '轻音与微风',
      soundEnabledDesc: '输入与互动时播放轻微木琴风声',
      showHints: '显示操作提示',
      showHintsDesc: '在底部显示手势与互动提示',
      shareGarden: '分享花田链接',
      shareGardenDesc: '复制当前文字、字体与配色直达链接',
      shareBtn: '复制链接',
      shareCopied: '已复制 ✓',
      on: '开启',
      off: '关闭',
      resetDefaults: '恢复默认设置',
    },
    fonts: {
      classic: { label: '经典', subtitle: '经典衬线' },
      hibit: { label: 'Hi-Bit', subtitle: '三色精修' },
      retro: { label: '复古', subtitle: '16位点阵' },
    },
    palettes: {
      ember: '余烬',
      night: '夜幕',
      soft: '柔雾',
      field: '原野',
      dusk: '暮色',
      clay: '陶土',
      linen: '亚麻',
      butter: '黄油',
      blush: '浅绯',
      mono: '黑白',
    },
    poster: {
      controlsAria: '海报控制面板',
      heading: '海报',
      loopUnitSec: '秒循环',
      fpsUnit: '30 帧/秒',
      loopTag: '1:1',
      wordsLabel: '文字',
      wordsPlaceholder: '输入文字（回车可换行）…',
      wordsHint: '支持按回车换行',
      regrow: '重新生长',
      fontLabel: '字体',
      fontGroupAria: '海报字体',
      motionLabel: '动效',
      paletteLabel: '配色',
      exportLabel: '导出 · 1:1 循环',
      gifResolutionLabel: 'GIF 尺寸',
      gifRes540: '540px 轻量',
      gifRes1080: '1080px 高清',
      exportMp4: '导出 MP4 循环',
      exportWebm: '导出 WebM 循环',
      exportGif: '导出 GIF 动图',
      exportZip: 'PNG 序列帧 (.zip)',
      startingVideo: '正在准备视频录制...',
      startingGif: '正在准备 GIF 动图...',
      preparingZip: '正在准备 PNG 序列帧...',
      renderingPng: (done, total) => `正在渲染 PNG ${done}/${total}...`,
      recordingVideo: (ext, done, total) => `正在录制 ${ext.toUpperCase()} ${done}/${total}...`,
      renderingGif: (done, total) => `正在生成 GIF ${done}/${total}...`,
      savedVideo: (ext, count) => `已保存 ${ext.toUpperCase()} · ${count} 帧`,
      savedGif: (count) => `已保存 GIF · ${count} 帧`,
      savedZip: (count) => `已保存 ZIP · ${count} 帧 PNG`,
      downloaded: (filename) => `已下载 ${filename}`,
      videoFailed: '视频导出失败',
      videoUnsupported: '当前浏览器不支持视频录制',
      gifFailed: 'GIF 导出失败',
      zipFailed: 'ZIP 导出失败',
      canvasAria: '海报预览画布',
      presets: {
        breathe: { title: '呼吸', subtitle: (s) => `轻柔摇曳 · ${s}秒` },
        grow: { title: '生长与凋零', subtitle: (s) => `盛放后回落 · ${s}秒` },
        typed: { title: '逐字键入', subtitle: (s) => `打字剪枝循环 · ${s}秒` },
        gust: { title: '微风掠过', subtitle: (s) => `风吹摇曳 · ${s}秒` },
        reach: { title: '趋光生长', subtitle: (s) => `枝叶追随光点 · ${s}秒` },
        scatter: { title: '错落绽放', subtitle: (s) => `随机盛开消逝 · ${s}秒` },
        visitor: { title: '白蝶来访', subtitle: (s) => `蝴蝶飞舞驻足 · ${s}秒` },
      },
    },
  },
  en: {
    pageTitle: 'Floratype',
    wordmark: 'Floratype',
    modeAria: 'Mode',
    modeType: 'Type',
    modePoster: 'Poster',
    langAria: 'Language',
    hiddenInputAria: 'Type to grow a garden',
    hintsDesktop: [
      'type to bloom',
      'click for butterfly',
      'double-click to plant',
    ],
    hintsTouch: [
      'tap to bloom',
      'tap for butterfly',
      'double-tap to plant',
    ],
    fontGroupAria: 'Font style',
    paletteGroupAria: 'Color palettes',
    paletteTitlePrefix: '',
    exportPng: 'PNG',
    exportSvg: 'SVG',
    exportGif: 'GIF',
    exportMenuBtn: 'Export',
    exportMenuAria: 'Export format',
    settings: {
      aria: 'Settings',
      title: 'Preferences',
      closeAria: 'Close settings',
      language: 'Language',
      languageDesc: 'Switch interface language',
      autoHideUi: 'Auto-hide UI when idle',
      autoHideUiDesc: 'Fade chrome out after inactivity in Type mode',
      autoHideDelay: 'Idle hide delay',
      delaySeconds: (sec) => `${sec}s`,
      idleDemo: 'Idle typing demo',
      idleDemoDesc: 'Loop typing demo on empty canvas',
      idlePhrase: 'Idle phrase',
      idlePhrasePlaceholder: 'Red Poppy',
      soundEnabled: 'Sound & breeze',
      soundEnabledDesc: 'Gentle marimba tones & air chimes',
      showHints: 'Show key hints',
      showHintsDesc: 'Display subtle interaction hints below',
      shareGarden: 'Share garden',
      shareGardenDesc: 'Copy direct link with current garden',
      shareBtn: 'Copy link',
      shareCopied: 'Copied ✓',
      on: 'On',
      off: 'Off',
      resetDefaults: 'Reset defaults',
    },
    fonts: {
      classic: { label: 'Playfair', subtitle: 'Classic serif' },
      hibit: { label: 'Hi-Bit', subtitle: 'Shaded serif' },
      retro: { label: 'Retro', subtitle: '16-bit bitmap' },
    },
    palettes: {
      ember: 'Ember',
      night: 'Night',
      soft: 'Soft',
      field: 'Field',
      dusk: 'Dusk',
      clay: 'Clay',
      linen: 'Linen',
      butter: 'Butter',
      blush: 'Blush',
      mono: 'Mono',
    },
    poster: {
      controlsAria: 'Poster controls',
      heading: 'Poster',
      loopUnitSec: 's loop',
      fpsUnit: '30 fps',
      loopTag: '1:1',
      wordsLabel: 'WORDS',
      wordsPlaceholder: 'Red Poppy (Enter for new line)',
      wordsHint: 'Enter adds a line break',
      regrow: 'Regrow garden',
      fontLabel: 'FONT',
      fontGroupAria: 'Poster font style',
      motionLabel: 'MOTION',
      paletteLabel: 'PALETTE',
      exportLabel: 'EXPORT · 1:1 LOOP',
      gifResolutionLabel: 'GIF SIZE',
      gifRes540: '540px Light',
      gifRes1080: '1080px HD',
      exportMp4: 'Export MP4 loop',
      exportWebm: 'Export WebM loop',
      exportGif: 'Export GIF loop',
      exportZip: 'PNG frames (.zip)',
      startingVideo: 'Starting video capture...',
      startingGif: 'Preparing GIF loop...',
      preparingZip: 'Preparing PNG frames...',
      renderingPng: (done, total) => `Rendering PNG ${done}/${total}...`,
      recordingVideo: (ext, done, total) => `Recording ${ext.toUpperCase()} ${done}/${total}...`,
      renderingGif: (done, total) => `Encoding GIF ${done}/${total}...`,
      savedVideo: (ext, count) => `Saved ${ext.toUpperCase()} · ${count} frames`,
      savedGif: (count) => `Saved GIF · ${count} frames`,
      savedZip: (count) => `Saved ZIP · ${count} PNG frames`,
      downloaded: (filename) => `Downloaded ${filename}`,
      videoFailed: 'Video export failed.',
      videoUnsupported: 'Video recording is not supported in this browser.',
      gifFailed: 'GIF export failed.',
      zipFailed: 'ZIP export failed.',
      canvasAria: 'Poster preview canvas',
      presets: {
        breathe: { title: 'Breathe', subtitle: (s) => `Slow sway · ${s}s` },
        grow: { title: 'Grow & wither', subtitle: (s) => `Bloom, then back · ${s}s` },
        typed: { title: 'Typed', subtitle: (s) => `Type, cut, repeat · ${s}s` },
        gust: { title: 'Gust', subtitle: (s) => `Wind sweeps through · ${s}s` },
        reach: { title: 'Reach', subtitle: (s) => `Stems follow a light · ${s}s` },
        scatter: { title: 'Scatter', subtitle: (s) => `Random bloom, fade · ${s}s` },
        visitor: { title: 'Visitor', subtitle: (s) => `Butterfly drops by · ${s}s` },
      },
    },
  },
};
