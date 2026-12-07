import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const script = path.join(root, 'scripts', 'install-himcode.mjs');
const manifest = JSON.parse(
  fs.readFileSync(path.join(root, 'vscode-extension', 'package.json'), 'utf8'),
) as { name: string; version: string };
const vsix = path.join(root, 'vscode-extension', `${manifest.name}-${manifest.version}.vsix`);

const GUID = /^\{\{[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}\}$/;

/** A stand-in for an unpacked VSCodium build, with the leftovers the script fixes. */
function makeTarget(): string {
  const target = fs.mkdtempSync(path.join(os.tmpdir(), 'himcode-'));
  fs.mkdirSync(path.join(target, 'resources', 'app'), { recursive: true });
  fs.mkdirSync(path.join(target, 'data', 'extensions', 'himplus.him-plus-0.4.1'), {
    recursive: true,
  });
  fs.writeFileSync(
    path.join(target, 'resources', 'app', 'product.json'),
    JSON.stringify({
      nameShort: 'VSCodium',
      nameLong: 'VSCodium',
      applicationName: 'codium',
      win32AppId: '{{763CBF88-25C6-4B10-952F-326AE657F16B}',
      win32UserAppId: '{{0FD05EB4-651E-4E78-A062-515204B47A3A}',
      win32x64AppId: '{{88DA3577-054F-4CA1-8122-7D820494CFFB}',
      tunnelApplicationName: 'codium-tunnel',
      win32TunnelMutex: 'vscodium-tunnel',
      win32TunnelServiceMutex: 'vscodium-tunnelservice',
      darwinBundleIdentifier: 'com.vscodium',
      linuxDesktopName: 'com.visualstudio.CodeOSS',
      linuxIconName: 'vscodium',
      licenseFileName: 'LICENSE.txt',
      reportIssueUrl: 'https://github.com/VSCodium/vscodium/issues/new',
      updateUrl: 'https://raw.githubusercontent.com/VSCodium/versions/refs/heads/master',
      extensionsGallery: { serviceUrl: 'https://open-vsx.org/vscode/gallery' },
      version: '1.143.17232',
    }),
  );
  // VS Code writes these with a UTF-8 BOM, which JSON.parse rejects.
  fs.writeFileSync(
    path.join(target, 'data', 'extensions', 'extensions.json'),
    `\uFEFF${JSON.stringify([
      {
        identifier: { id: 'ms-python.python' },
        version: '2026.10.0',
        relativeLocation: 'ms-python.python-2026.10.0-win32-x64',
      },
      {
        identifier: { id: 'himplus.him-plus' },
        version: '0.4.1',
        relativeLocation: 'himplus.him-plus-0.4.1',
      },
    ])}`,
  );
  return target;
}

function install(target: string): { ok: boolean; output: string } {
  const result = spawnSync(process.execPath, [script, '--target', target], {
    cwd: root,
    encoding: 'utf8',
  });
  return { ok: result.status === 0, output: `${result.stdout ?? ''}${result.stderr ?? ''}` };
}

function readJson(file: string): unknown {
  return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
}

test('the installer rewrites the VSCodium identity and installs the extension', (t) => {
  if (!fs.existsSync(vsix)) {
    t.skip(`run "npm run package:vsix" first (${path.relative(root, vsix)} is missing)`);
    return;
  }
  const target = makeTarget();
  const first = install(target);
  assert.ok(first.ok, first.output);

  const product = readJson(path.join(target, 'resources', 'app', 'product.json')) as Record<
    string,
    string
  >;
  assert.equal(product.nameShort, 'HIM+ Code');
  assert.equal(product.applicationName, 'himcode');
  assert.equal(product.tunnelApplicationName, 'himcode-tunnel');
  assert.equal(product.darwinBundleIdentifier, 'com.himplus.code');
  assert.equal(product.linuxIconName, 'himcode');
  assert.match(product.win32AppId, GUID);
  assert.match(product.win32UserAppId, GUID);

  // Clearing the channel stops "Check for Updates" resolving against VSCodium.
  assert.equal(product.updateUrl, '');
  assert.ok(!product.reportIssueUrl.includes('VSCodium'));

  // Fields the script does not own must survive untouched.
  assert.equal(product.extensionsGallery.serviceUrl, 'https://open-vsx.org/vscode/gallery');
  assert.equal(product.version, '1.143.17232');
  assert.equal(product.win32x64AppId, '{{88DA3577-054F-4CA1-8122-7D820494CFFB}');

  assert.ok(fs.existsSync(path.join(target, 'LICENSE.txt')), 'the About licence link needs a file');

  const installed = path.join(target, 'data', 'extensions', `himplus.him-plus-${manifest.version}`);
  assert.ok(fs.existsSync(path.join(installed, 'package.json')));
  assert.ok(fs.existsSync(path.join(installed, 'dist', 'extension.js')));
  assert.ok(fs.existsSync(path.join(installed, 'dist', 'webview.js')));
  assert.ok(!fs.existsSync(path.join(target, 'data', 'extensions', 'himplus.him-plus-0.4.1')));

  const index = readJson(path.join(target, 'data', 'extensions', 'extensions.json')) as Array<{
    identifier: { id: string };
    version: string;
    relativeLocation: string;
    location: { fsPath: string; external: string; path: string };
  }>;
  assert.equal(index.length, 2);
  const entry = index.find((item) => item.identifier.id === 'himplus.him-plus');
  assert.equal(entry?.version, manifest.version);
  assert.equal(entry?.relativeLocation, `himplus.him-plus-${manifest.version}`);
  assert.equal(entry?.location.fsPath, installed);
  assert.ok(entry?.location.external.startsWith('file:///'));
  assert.ok(entry?.location.path.startsWith('/'));
  assert.equal(index[0].identifier.id, 'ms-python.python', 'other extensions are left alone');

  const bom = fs.readFileSync(path.join(target, 'data', 'extensions', 'extensions.json'), 'utf8');
  assert.ok(bom.startsWith('\uFEFF'), 'the BOM other tools may rely on is preserved');

  // Running again must not change anything or fail.
  const second = install(target);
  assert.ok(second.ok, second.output);
  assert.match(second.output, /branding: already applied/);
  const after = readJson(path.join(target, 'resources', 'app', 'product.json')) as Record<
    string,
    string
  >;
  assert.deepEqual(after, product);
  assert.equal(
    (readJson(path.join(target, 'data', 'extensions', 'extensions.json')) as unknown[]).length,
    2,
  );

  fs.rmSync(target, { recursive: true, force: true });
});

test('the installer refuses a directory that is not a HIM+ Code build', () => {
  const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'himcode-empty-'));
  const result = install(empty);
  assert.equal(result.ok, false);
  assert.match(result.output, /product\.json not found/);
  fs.rmSync(empty, { recursive: true, force: true });
});
