import type { AppTheme, EditorPalette, ThemeColors, ThemeId, ThemeMode, TerminalPalette } from './themes';

/**
 * A theme is described by a handful of anchor colours; everything else in the
 * 44-token contract is derived from them so a new theme cannot drift out of
 * step with the rest. Any token can still be pinned explicitly.
 */
export interface ThemeSpec {
  id: ThemeId;
  name: string;
  blurb: string;
  mode: ThemeMode;
  tag?: string;
  /** Deepest background (ink950). */
  base: string;
  /** Main app surface (ink900). */
  surface: string;
  /** Brightest text colour (mistBright). */
  text: string;
  accent: string;
  mint: string;
  coral: string;
  sand: string;
  azure: string;
  colors?: Partial<ThemeColors>;
  editor?: Partial<Omit<EditorPalette, 'syntax'>> & { syntax?: Partial<EditorPalette['syntax']> };
  terminal?: Partial<TerminalPalette>;
  atmosphere?: { accent: number; secondary: number };
}

function channels(hex: string): [number, number, number] {
  const value = hex.replace('#', '');
  const full = value.length === 3 ? value.replace(/./g, '$&$&') : value;
  return [
    Number.parseInt(full.slice(0, 2), 16),
    Number.parseInt(full.slice(2, 4), 16),
    Number.parseInt(full.slice(4, 6), 16),
  ];
}

function toHex(rgb: [number, number, number]): string {
  return `#${rgb
    .map((value) => Math.max(0, Math.min(255, Math.round(value))).toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase()}`;
}

/** Linear blend from `from` towards `to`. */
export function mix(from: string, to: string, amount: number): string {
  const a = channels(from);
  const b = channels(to);
  return toHex([
    a[0] + (b[0] - a[0]) * amount,
    a[1] + (b[1] - a[1]) * amount,
    a[2] + (b[2] - a[2]) * amount,
  ]);
}

function luminance(hex: string): number {
  const [r, g, b] = channels(hex).map((value) => {
    const raw = value / 255;
    return raw <= 0.03928 ? raw / 12.92 : ((raw + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** Smallest blend amount in [0, max] whose result satisfies `test`. */
function firstPassing(from: string, to: string, max: number, test: (color: string) => boolean): number {
  if (test(from)) return 0;
  if (!test(mix(from, to, max))) return max;
  let lo = 0;
  let hi = max;
  for (let step = 0; step < 24; step += 1) {
    const mid = (lo + hi) / 2;
    if (test(mix(from, to, mid))) hi = mid;
    else lo = mid;
  }
  return hi;
}

/** Largest blend amount in [0, max] whose result still satisfies `test`. */
function lastPassing(from: string, to: string, max: number, test: (color: string) => boolean): number {
  if (!test(from)) return 0;
  if (test(mix(from, to, max))) return max;
  let lo = 0;
  let hi = max;
  for (let step = 0; step < 24; step += 1) {
    const mid = (lo + hi) / 2;
    if (test(mix(from, to, mid))) lo = mid;
    else hi = mid;
  }
  return lo;
}

export function createTheme(spec: ThemeSpec): AppTheme {
  const { base, surface, text, mode } = spec;
  const light = mode === 'light';
  const toward = light ? '#000000' : '#FFFFFF';
  const ink850 = mix(surface, text, 0.02);
  const ink800 = mix(surface, text, 0.045);

  // A fixed blend towards the surface loses far more contrast on a light
  // background than on a dark one, so every step is capped at the blend that
  // still clears its contrast floor on the raised surface.
  const mistStep = (amount: number, floor: number) =>
    mix(text, surface, lastPassing(text, surface, amount, (value) => contrast(value, ink800) >= floor));

  // Status colours are read as text on panels and as fills behind ink950 text,
  // so they are nudged until they clear 4.5:1 on the raised surface without
  // dropping the fill below the same bar.
  const fit = (color: string) => {
    const need = firstPassing(color, toward, 0.6, (value) => contrast(value, ink800) >= 4.5);
    const fillFloor = Math.min(4.5, contrast(base, color));
    const keep = lastPassing(color, toward, need, (value) => contrast(base, value) >= fillFloor);
    return mix(color, toward, keep);
  };

  const status = (raw: string) => {
    const color = fit(raw);
    const deep = contrast(color, mix(color, base, 0.86)) >= 4.5
      ? 0.86
      : firstPassing(color, base, 0.86, (chip) => contrast(color, chip) >= 4.5);
    return {
      color,
      soft: mix(color, toward, light ? 0.28 : 0.42),
      dim: mix(color, base, 0.55),
      deep: mix(color, base, deep),
    };
  };

  const accent = status(spec.accent);
  const mint = status(spec.mint);
  const coral = status(spec.coral);
  const sand = status(spec.sand);
  const azure = status(spec.azure);

  const colors: ThemeColors = {
    ink950: base,
    ink900: surface,
    ink850,
    ink800,
    ink750: mix(surface, text, 0.075),
    ink700: mix(surface, text, 0.105),
    ink650: mix(surface, text, 0.14),
    line: mix(surface, text, 0.12),
    lineStrong: mix(surface, text, 0.18),
    lineFaint: mix(surface, text, 0.055),
    mistBright: text,
    mist: mistStep(0.24, 6),
    mistDim: mistStep(0.45, 4.5),
    mistFaint: mistStep(0.62, 3),
    mistGhost: mistStep(0.76, 2),
    accent: accent.color,
    accentSoft: accent.soft,
    accentDim: accent.dim,
    accentDeep: accent.deep,
    mint: mint.color,
    mintSoft: mint.soft,
    mintDim: mint.dim,
    mintDeep: mint.deep,
    coral: coral.color,
    coralSoft: coral.soft,
    coralDim: coral.dim,
    coralDeep: coral.deep,
    sand: sand.color,
    sandSoft: sand.soft,
    sandDim: sand.dim,
    sandDeep: sand.deep,
    azure: azure.color,
    azureSoft: azure.soft,
    azureDim: azure.dim,
    azureDeep: azure.deep,
    ...spec.colors,
  };

  const editorBackground = light ? base : surface;
  const editor: EditorPalette = {
    background: editorBackground,
    foreground: mix(text, surface, 0.12),
    lineHighlight: mix(editorBackground, text, 0.035),
    lineNumber: light ? colors.mistFaint : colors.mistGhost,
    lineNumberActive: colors.mistDim,
    selection: mix(editorBackground, colors.accent, 0.16),
    inactiveSelection: mix(editorBackground, colors.accent, 0.09),
    widgetBackground: light ? base : colors.ink800,
    widgetBorder: colors.line,
    cursor: colors.accent,
    syntax: {
      comment: light ? colors.mistDim : colors.mistFaint,
      keyword: colors.azure,
      string: colors.mint,
      number: colors.sand,
      type: mix(colors.azure, text, 0.35),
      functionName: mix(colors.accent, text, 0.25),
      variable: mix(text, surface, 0.1),
      operator: colors.mistDim,
      tag: colors.azure,
      attribute: colors.sand,
      invalid: colors.coral,
      ...spec.editor?.syntax,
    },
  };
  if (spec.editor) {
    const { syntax: _syntax, ...editorOverrides } = spec.editor;
    Object.assign(editor, editorOverrides);
  }

  const terminal: TerminalPalette = {
    background: base,
    foreground: mix(text, base, 0.1),
    cursor: colors.accent,
    selection: mix(base, colors.accent, 0.2),
    ...spec.terminal,
  };

  return {
    id: spec.id,
    name: spec.name,
    blurb: spec.blurb,
    mode,
    tag: spec.tag,
    colors,
    editor,
    terminal,
    atmosphere: spec.atmosphere ?? (light ? { accent: 0.018, secondary: 0.008 } : { accent: 0.035, secondary: 0.012 }),
    scrollbar: {
      thumb: mix(surface, text, 0.14),
      hover: mix(surface, text, 0.2),
    },
  };
}
