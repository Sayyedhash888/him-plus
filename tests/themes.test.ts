import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_THEME_ID,
  THEMES,
  getTheme,
  normalizeHex,
  normalizeCustomColors,
  readStoredTheme,
  applyThemeCss,
  themePreviewColors,
  xtermTheme,
} from '../src/lib/themes.ts';

const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

const COLOR_KEYS = Object.keys(THEMES[0].colors);
const EDITOR_KEYS = Object.keys(THEMES[0].editor);
const SYNTAX_KEYS = Object.keys(THEMES[0].editor.syntax);
const TERMINAL_KEYS = Object.keys(THEMES[0].terminal);
const XTERM_KEYS = [
  'background',
  'foreground',
  'cursor',
  'cursorAccent',
  'selectionBackground',
  'selectionForeground',
  'black',
  'red',
  'green',
  'yellow',
  'blue',
  'magenta',
  'cyan',
  'white',
  'brightBlack',
  'brightRed',
  'brightGreen',
  'brightYellow',
  'brightBlue',
  'brightMagenta',
  'brightCyan',
  'brightWhite',
];

function channel(hex: string, offset: number): number {
  const value = hex.replace('#', '');
  const full = value.length === 3 ? value.replace(/./g, '$&$&') : value;
  return Number.parseInt(full.slice(offset, offset + 2), 16) / 255;
}

function luminance(hex: string): number {
  const linear = [0, 2, 4].map((offset) => {
    const raw = channel(hex, offset);
    return raw <= 0.03928 ? raw / 12.92 : ((raw + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

function contrast(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

test('ships at least 37 themes', () => {
  assert.ok(THEMES.length >= 37, `expected at least 37 themes, found ${THEMES.length}`);
});

test('theme ids and names are unique', () => {
  const ids = THEMES.map((theme) => theme.id);
  const names = THEMES.map((theme) => theme.name);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(new Set(names).size, names.length);
});

test('every theme defines the full colour contract', () => {
  for (const theme of THEMES) {
    for (const key of COLOR_KEYS) {
      const value = (theme.colors as Record<string, string>)[key];
      assert.ok(HEX.test(value), `${theme.id}.colors.${key} is not a hex colour: ${value}`);
    }
    for (const key of EDITOR_KEYS) {
      if (key === 'syntax') continue;
      const value = (theme.editor as unknown as Record<string, string>)[key];
      assert.ok(HEX.test(value), `${theme.id}.editor.${key} is not a hex colour: ${value}`);
    }
    for (const key of SYNTAX_KEYS) {
      const value = (theme.editor.syntax as Record<string, string>)[key];
      assert.ok(HEX.test(value), `${theme.id}.editor.syntax.${key} is not a hex colour: ${value}`);
    }
    for (const key of TERMINAL_KEYS) {
      const value = (theme.terminal as Record<string, string>)[key];
      assert.ok(HEX.test(value), `${theme.id}.terminal.${key} is not a hex colour: ${value}`);
    }
    assert.ok(HEX.test(theme.scrollbar.thumb), `${theme.id}.scrollbar.thumb`);
    assert.ok(HEX.test(theme.scrollbar.hover), `${theme.id}.scrollbar.hover`);
    assert.ok(theme.blurb.trim().length > 0, `${theme.id} needs a blurb`);
  }
});

test('body text stays readable on every theme background', () => {
  for (const theme of THEMES) {
    const bright = contrast(theme.colors.mistBright, theme.colors.ink900);
    const body = contrast(theme.colors.mist, theme.colors.ink900);
    assert.ok(bright >= 4.5, `${theme.id}: mistBright on ink900 is ${bright.toFixed(2)}:1`);
    assert.ok(body >= 3, `${theme.id}: mist on ink900 is ${body.toFixed(2)}:1`);
  }
});

test('every ink step clears its contrast floor on the raised surface', () => {
  const floors: Array<[keyof typeof THEMES[0]['colors'], number]> = [
    ['mistBright', 4.5],
    ['mist', 4.5],
    ['mistDim', 4.5],
    ['mistFaint', 3],
    ['mistGhost', 2],
  ];
  for (const theme of THEMES) {
    for (const [key, floor] of floors) {
      for (const surface of ['ink900', 'ink800'] as const) {
        const value = contrast(theme.colors[key], theme.colors[surface]);
        assert.ok(
          value >= floor,
          `${theme.id}: ${key} on ${surface} is ${value.toFixed(2)}:1, needs ${floor}:1`,
        );
      }
    }
  }
});

test('status colours stay readable as text and on their own chips', () => {
  const names = ['accent', 'mint', 'coral', 'sand', 'azure'] as const;
  for (const theme of THEMES) {
    for (const name of names) {
      const color = theme.colors[name];
      for (const surface of ['ink900', 'ink850', 'ink800'] as const) {
        const value = contrast(color, theme.colors[surface]);
        assert.ok(
          value >= 4.5,
          `${theme.id}: ${name} on ${surface} is ${value.toFixed(2)}:1, needs 4.5:1`,
        );
      }
      // Chip tints are capped by how visible they stay against the panel, so
      // text on its own chip lands just under the 4.5:1 body bar.
      const onChip = contrast(color, theme.colors[`${name}Deep`]);
      assert.ok(
        onChip >= 4.2,
        `${theme.id}: ${name} on ${name}Deep is ${onChip.toFixed(2)}:1, needs 4.2:1`,
      );
    }
  }
});

test('editor syntax stays readable on the editor background', () => {
  for (const theme of THEMES) {
    for (const [key, value] of Object.entries(theme.editor.syntax)) {
      const ratio = contrast(value, theme.editor.background);
      assert.ok(
        ratio >= 3,
        `${theme.id}: syntax.${key} on editor background is ${ratio.toFixed(2)}:1, needs 3:1`,
      );
    }
  }
});

test('both light and dark themes are well represented', () => {
  const light = THEMES.filter((theme) => theme.mode === 'light').length;
  const dark = THEMES.filter((theme) => theme.mode === 'dark').length;
  assert.ok(light >= 16, `expected at least 16 light themes, found ${light}`);
  assert.ok(dark >= 18, `expected at least 18 dark themes, found ${dark}`);
});

test('every theme id resolves and unknown ids fall back to the default', () => {
  for (const theme of THEMES) {
    assert.equal(getTheme(theme.id).id, theme.id);
  }
  assert.equal(getTheme('does-not-exist').id, DEFAULT_THEME_ID);
  assert.equal(getTheme(null).id, DEFAULT_THEME_ID);
});

test('the xterm palette is complete for every theme', () => {
  for (const theme of THEMES) {
    const palette = xtermTheme(theme);
    for (const key of XTERM_KEYS) {
      assert.ok(HEX.test(palette[key]), `${theme.id} xterm ${key}: ${palette[key]}`);
    }
    assert.equal(themePreviewColors(theme).length, 4);
  }
});
test('new daylight palettes keep syntax and terminal output legible', () => {
  const ids = ['porcelain', 'alpine', 'pistachio', 'rosewater', 'wisteria',
    'honey', 'sea-glass', 'terracotta', 'silver', 'inkstone'];
  for (const id of ids) {
    const theme = getTheme(id);
    assert.equal(theme.mode, 'light', id);
    for (const [token, color] of Object.entries(theme.editor.syntax)) {
      assert.ok(contrast(color, theme.editor.background) >= 4.5, id + ' syntax ' + token);
    }
    const terminal = xtermTheme(theme);
    for (const key of ['foreground', 'red', 'green', 'blue', 'yellow', 'cyan', 'magenta', 'brightMagenta']) {
      assert.ok(contrast(terminal[key], terminal.background) >= 4.5, id + ' terminal ' + key);
    }
    assert.ok(contrast(terminal.selectionForeground, terminal.selectionBackground) >= 4.5, id + ' selection');
    assert.ok(contrast(theme.editor.foreground, theme.editor.selection) >= 4.5, id + ' editor selection');
  }
});

test('custom theme accepts hex shorthand and rejects invalid palettes', () => {
  assert.equal(normalizeHex(' #abc '), '#AABBCC');
  assert.equal(normalizeHex('Ab21ef'), '#AB21EF');
  for (const value of ['##000', 'red', '1234', '#102030ff', '', '#12Z']) {
    assert.equal(normalizeHex(value), null);
  }
  for (const invalid of [[], null, ['fff', 'ddd', 'aaa'], ['123', false, '789', '111']]) {
    assert.equal(normalizeCustomColors(invalid), undefined);
  }
  assert.equal(getTheme('custom').id, DEFAULT_THEME_ID);
});

test('custom colors remain exact across light, dark and low-contrast palettes', () => {
  for (const [base, panel, border, accent, mode] of [
    ['#F8FAFF', '#E8F0FF', '#B4BCCD', '#7351AA', 'light'],
    ['#0A1020', '#1C2333', '#414965', '#68DEC5', 'dark'],
    ['#FFFFFF', '#FFFFFF', '#FFFFFF', '#FFFFFF', 'light'],
  ]) {
    const colors = normalizeCustomColors([base, panel, border, accent])!;
    const theme = getTheme('custom', colors);
    assert.equal(theme.mode, mode);
    assert.deepEqual(themePreviewColors(theme), colors);
    assert.equal(theme.editor.background, base);
    assert.equal(theme.editor.widgetBackground, panel);
    assert.equal(theme.editor.widgetBorder, border);
    assert.equal(xtermTheme(theme).background, base);
    assert.ok(contrast(theme.editor.foreground, base) > 4.5);
    assert.equal(getTheme('custom', [...colors]), theme);
  }
});

test('custom palette survives startup, changes under the same id and safely handles bad cache data', () => {
  const storage = new Map<string, string>();
  const env = globalThis as any;
  env.window = { localStorage: {
    getItem: (key: string) => storage.get(key),
    setItem: (key: string, value: string) => storage.set(key, value),
  } };
  env.document = { documentElement: { style: { setProperty() {} }, dataset: {} } };
  try {
    const first = getTheme('custom', ['000', '222', '444', 'F70']);
    applyThemeCss(first);
    assert.deepEqual(readStoredTheme(), first);
    const second = getTheme('custom', ['fefefe', 'dedede', 'abc', '2211BB']);
    applyThemeCss(second);
    assert.notEqual(first, second);
    assert.deepEqual(readStoredTheme(), second);
    storage.set('him.customTheme', 'broken');
    assert.equal(readStoredTheme().id, DEFAULT_THEME_ID);
  } finally {
    delete env.window;
    delete env.document;
  }
});
