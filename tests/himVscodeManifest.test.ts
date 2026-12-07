import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..', 'vscode-extension');
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')) as {
  version: string;
  main: string;
  icon: string;
  categories: string[];
  keywords: string[];
  contributes: {
    themes: Array<{ label: string; uiTheme: string; path: string }>;
    commands: Array<{ command: string; title: string; category?: string }>;
    configuration: { properties: Record<string, unknown> };
    keybindings: Array<{ command: string }>;
    menus: Record<string, Array<{ command: string }>>;
    walkthroughs: Array<{ id: string; steps: Array<{ id: string; media: { markdown: string } }> }>;
  };
};

function readSource(relative: string): string {
  return fs.readFileSync(path.join(root, relative), 'utf8').replace(/\r\n/g, '\n');
}

test('the manifest contributes every theme in the theme manifest', () => {
  const onDisk = JSON.parse(
    fs.readFileSync(path.join(root, 'themes', 'manifest.json'), 'utf8'),
  ) as Array<{ label: string; uiTheme: string; path: string }>;
  assert.equal(manifest.contributes.themes.length, onDisk.length);
  assert.deepEqual(
    manifest.contributes.themes.map((theme) => theme.label).sort(),
    onDisk.map((theme) => theme.label).sort(),
  );
});

test('every contributed theme file exists and parses', () => {
  for (const theme of manifest.contributes.themes) {
    const file = path.join(root, theme.path);
    assert.ok(fs.existsSync(file), `missing ${theme.path}`);
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8')) as { name?: string };
    assert.ok(parsed.name, `${theme.path} has no name`);
  }
});

test('the manifest is not still filed under the catch-all category', () => {
  assert.ok(!manifest.categories.includes('Other'));
  assert.ok(manifest.categories.includes('AI'));
});

test('every command is in the HIM+ category and has a title', () => {
  for (const command of manifest.contributes.commands) {
    assert.equal(command.category, 'HIM+');
    assert.ok(command.title.trim().length > 0, `${command.command} has no title`);
  }
});

test('every keybinding and menu entry points at a declared command', () => {
  const declared = new Set(manifest.contributes.commands.map((command) => command.command));
  for (const binding of manifest.contributes.keybindings) {
    assert.ok(declared.has(binding.command), `keybinding for unknown ${binding.command}`);
  }
  for (const [menu, entries] of Object.entries(manifest.contributes.menus)) {
    for (const entry of entries) {
      assert.ok(declared.has(entry.command), `${menu} references unknown ${entry.command}`);
    }
  }
});

test('every command the host registers is declared in the manifest', () => {
  const declared = new Set(manifest.contributes.commands.map((command) => command.command));
  const source = `${readSource('src/extension.ts')}\n${readSource('src/commands.ts')}`;
  const registered = [...source.matchAll(/registerCommand\(\s*'(him\.[A-Za-z]+)'/g)].map(
    (match) => match[1],
  );
  assert.ok(registered.length > 0);
  for (const command of registered) {
    assert.ok(declared.has(command), `${command} is registered but not declared`);
  }
});

test('every walkthrough step points at markdown that exists', () => {
  const steps = manifest.contributes.walkthroughs.flatMap((walkthrough) => walkthrough.steps);
  assert.ok(steps.length > 0);
  for (const step of steps) {
    assert.ok(
      fs.existsSync(path.join(root, step.media.markdown)),
      `missing ${step.media.markdown}`,
    );
  }
});

test('the entry point and icon are files the package can ship', () => {
  assert.ok(fs.existsSync(path.join(root, manifest.main)));
  assert.ok(fs.existsSync(path.join(root, manifest.icon)));
});

test('the standalone provider settings exist so the panel works without the desktop app', () => {
  const properties = manifest.contributes.configuration.properties;
  for (const key of [
    'him.provider.baseUrl',
    'him.provider.apiKey',
    'him.provider.model',
    'him.provider.name',
  ]) {
    assert.ok(properties[key], `missing ${key}`);
  }
});

test('the README documents every contributed setting', () => {
  const readme = readSource('README.md');
  for (const key of Object.keys(manifest.contributes.configuration.properties)) {
    assert.ok(readme.includes(key), `README does not mention ${key}`);
  }
});

test('the README, changelog and licence ship with the extension', () => {
  for (const file of ['README.md', 'CHANGELOG.md', 'LICENSE']) {
    assert.ok(fs.existsSync(path.join(root, file)), `missing ${file}`);
  }
});

test('the changelog has an entry for the manifest version', () => {
  const changelog = readSource('CHANGELOG.md');
  assert.ok(changelog.includes(manifest.version), `no ${manifest.version} entry`);
});

test('no source file carries mojibake from an encoding round-trip', () => {
  const broken = /[\u00c3][\u00a0-\u00bf]|\u00e2\u20ac[\u2122\u0153\u009d]/;
  for (const file of ['README.md', 'CHANGELOG.md', 'package.json', 'src/extension.ts']) {
    assert.ok(!broken.test(readSource(file)), `${file} contains mojibake`);
  }
});
