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

export function createTheme(spec: ThemeSpec): AppTheme {
  const { base, surface, text, mode } = spec;
  const light = mode === 'light';
  const toward = light ? '#000000' : '#FFFFFF';

  const status = (color: string) => ({
    soft: mix(color, toward, light ? 0.28 : 0.42),
    dim: mix(color, base, 0.55),
    deep: mix(color, base, 0.86),
  });

  const accent = status(spec.accent);
  const mint = status(spec.mint);
  const coral = status(spec.coral);
  const sand = status(spec.sand);
  const azure = status(spec.azure);

  const colors: ThemeColors = {
    ink950: base,
    ink900: surface,
    ink850: mix(surface, text, 0.02),
    ink800: mix(surface, text, 0.045),
    ink750: mix(surface, text, 0.075),
    ink700: mix(surface, text, 0.105),
    ink650: mix(surface, text, 0.14),
    line: mix(surface, text, 0.12),
    lineStrong: mix(surface, text, 0.18),
    lineFaint: mix(surface, text, 0.055),
    mistBright: text,
    mist: mix(text, surface, 0.24),
    mistDim: mix(text, surface, 0.45),
    mistFaint: mix(text, surface, 0.62),
    mistGhost: mix(text, surface, 0.76),
    accent: spec.accent,
    accentSoft: accent.soft,
    accentDim: accent.dim,
    accentDeep: accent.deep,
    mint: spec.mint,
    mintSoft: mint.soft,
    mintDim: mint.dim,
    mintDeep: mint.deep,
    coral: spec.coral,
    coralSoft: coral.soft,
    coralDim: coral.dim,
    coralDeep: coral.deep,
    sand: spec.sand,
    sandSoft: sand.soft,
    sandDim: sand.dim,
    sandDeep: sand.deep,
    azure: spec.azure,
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
    lineNumber: colors.mistGhost,
    lineNumberActive: colors.mistDim,
    selection: mix(editorBackground, spec.accent, 0.16),
    inactiveSelection: mix(editorBackground, spec.accent, 0.09),
    widgetBackground: light ? base : colors.ink800,
    widgetBorder: colors.line,
    cursor: spec.accent,
    syntax: {
      comment: colors.mistFaint,
      keyword: spec.azure,
      string: spec.mint,
      number: spec.sand,
      type: mix(spec.azure, text, 0.35),
      functionName: mix(spec.accent, text, 0.25),
      variable: mix(text, surface, 0.1),
      operator: colors.mistDim,
      tag: spec.azure,
      attribute: spec.sand,
      invalid: spec.coral,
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
    cursor: spec.accent,
    selection: mix(base, spec.accent, 0.2),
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
