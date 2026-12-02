import type { Action } from './Input';

export type Quality = 'low' | 'medium' | 'high';
export type ColorMode = 'default' | 'high-contrast' | 'deuteranopia' | 'protanopia' | 'tritanopia';

export interface Settings {
  quality: Quality;
  dayLengthMinutes: number;
  cameraMode: 'third' | 'first';
  subtitles: boolean;
  subtitleSize: 'small' | 'medium' | 'large';
  colorMode: ColorMode;
  uiScale: number;
  muted: boolean;
  masterVolume: number;
  musicVolume: number;
  sfxVolume: number;
  ambienceVolume: number;
  invertY: boolean;
  sensitivity: number;
  reduceMotion: boolean;
  enhancedHud: boolean;
  minimapRotates: boolean;
  touchControls: 'auto' | 'on' | 'off';
  bindings: Partial<Record<Action, string[]>>;
  storyMode: boolean;
  autosaveMinutes: number;
}

export function defaultSettings(touch = false): Settings {
  return {
    quality: touch ? 'low' : 'medium', dayLengthMinutes: 24, cameraMode: 'third', subtitles: true, subtitleSize: 'medium', colorMode: 'default', uiScale: 1,
    muted: false, masterVolume: 0.8, musicVolume: 0.5, sfxVolume: 0.9, ambienceVolume: 0.8, invertY: false, sensitivity: 1, reduceMotion: false,
    enhancedHud: true, minimapRotates: true, touchControls: 'auto', bindings: {}, storyMode: false, autosaveMinutes: 2
  };
}

export function sanitizeSettings(value: unknown, touch = false): Settings {
  const d = defaultSettings(touch);
  if (!value || typeof value !== 'object') return d;
  const v = value as Record<string, unknown>;
  const num = (k: keyof Settings, min: number, max: number) => { const n = v[k]; return typeof n === 'number' && Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : d[k] as number; };
  const bool = (k: keyof Settings) => (typeof v[k] === 'boolean' ? (v[k] as boolean) : (d[k] as boolean));
  const oneOf = <T extends string>(k: keyof Settings, list: readonly T[]): T => (list.includes(v[k] as T) ? (v[k] as T) : (d[k] as T));
  const bindings: Partial<Record<Action, string[]>> = {};
  if (v.bindings && typeof v.bindings === 'object') for (const [k, codes] of Object.entries(v.bindings as Record<string, unknown>)) if (Array.isArray(codes) && codes.every((c) => typeof c === 'string')) bindings[k as Action] = codes as string[];
  return {
    quality: oneOf('quality', ['low', 'medium', 'high'] as const), dayLengthMinutes: num('dayLengthMinutes', 4, 120), cameraMode: oneOf('cameraMode', ['third', 'first'] as const),
    subtitles: bool('subtitles'), subtitleSize: oneOf('subtitleSize', ['small', 'medium', 'large'] as const), colorMode: oneOf('colorMode', ['default', 'high-contrast', 'deuteranopia', 'protanopia', 'tritanopia'] as const),
    uiScale: num('uiScale', 0.75, 1.6), muted: bool('muted'), masterVolume: num('masterVolume', 0, 1), musicVolume: num('musicVolume', 0, 1), sfxVolume: num('sfxVolume', 0, 1), ambienceVolume: num('ambienceVolume', 0, 1),
    invertY: bool('invertY'), sensitivity: num('sensitivity', 0.2, 3), reduceMotion: bool('reduceMotion'), enhancedHud: bool('enhancedHud'), minimapRotates: bool('minimapRotates'),
    touchControls: oneOf('touchControls', ['auto', 'on', 'off'] as const), bindings, storyMode: bool('storyMode'), autosaveMinutes: num('autosaveMinutes', 0.5, 30)
  };
}
