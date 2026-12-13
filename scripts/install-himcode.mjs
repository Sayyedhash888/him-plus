#!/usr/bin/env node
/**
 * Prepares a portable HIM+ IDE (formerly HIM+ Code) build for use.
 *
 * Two jobs, both idempotent:
 *
 *   1. Branding. The upstream VSCodium `product.json` still carries VSCodium's
 *      identity in places that surface to the user — the macOS bundle id, the
 *      tunnel application name, the Linux desktop name, the report-issue and
 *      licence links, and two malformed Windows app ids (`{{…}`). This rewrites
 *      only the fields listed below and leaves everything else — the extension
 *      gallery, the API proposal allowlists — exactly as shipped.
 *
 *      `updateUrl` is deliberately cleared: with it, "Check for Updates" would
 *      resolve against VSCodium's release channel and offer to replace HIM+ IDE
 *      with an unbranded VSCodium build. An empty value makes the update service
 *      disable itself, which is the honest state for a build with no channel.
 *
 *   2. The HIM+ extension. The VSIX is unpacked into `data/extensions`, stale
 *      `himplus.him-plus-*` directories are removed, and the `extensions.json`
 *      entry is pointed at the new one.
 *
 * Usage: node scripts/install-himcode.mjs [--target <dir>] [--vsix <file>] [--no-branding]
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');

function flag(name) {
  return process.argv.includes(name);
}

function option(name, fallback) {
  const index = process.argv.indexOf(name);
  return index !== -1 && process.argv[index + 1] ? process.argv[index + 1] : fallback;
}

const target = path.resolve(option('--target', path.join(root, 'release', 'HIM+Code-win32-x64')));
const extensionsDir = path.join(target, 'data', 'extensions');
const productFile = path.join(target, 'resources', 'app', 'product.json');

const EXTENSION_ID = 'himplus.him-plus';

/**
 * Identity fields this script owns. Anything not listed here is left alone so a
 * future upstream rebuild does not silently lose gallery or API configuration.
 */
const BRANDING = {
  nameShort: 'HIM+ IDE',
  nameLong: 'HIM+ IDE',
  applicationName: 'himcode',
  dataFolderName: '.himcode',
  sharedDataFolderName: '.himcode-shared',
  win32MutexName: 'himcode',
  win32DirName: 'HIM+ IDE',
  win32NameVersion: 'HIM+ IDE',
  win32RegValueName: 'HIMPlusCode',
  win32AppUserModelId: 'HIMPlus.Code',
  win32ShellNameShort: 'HIM+ IDE',
  win32AppId: '{{9C4B2E71-5A3D-4F86-B0C7-1D2E3F4A5B60}',
  win32UserAppId: '{{6E1F0A94-7C2B-4D53-9A68-0B3C4D5E6F71}',
  win32TunnelServiceMutex: 'himcode-tunnelservice',
  win32TunnelMutex: 'himcode-tunnel',
  serverApplicationName: 'himcode-server',
  serverDataFolderName: '.himcode-server',
  tunnelApplicationName: 'himcode-tunnel',
  darwinBundleIdentifier: 'com.himplus.code',
  linuxDesktopName: 'himplus-code.desktop',
  linuxIconName: 'himcode',
  urlProtocol: 'himplus-code',
  licenseName: 'MIT',
  licenseUrl: 'https://github.com/Sayyedhash888/him-plus/blob/main/LICENSE',
  reportIssueUrl: 'https://github.com/Sayyedhash888/him-plus/issues',
  downloadUrl: 'https://github.com/Sayyedhash888/him-plus/releases',
  updateUrl: '',
};

function fail(message) {
  console.error(message);
  process.exit(1);
}

/** VS Code writes its data files with a UTF-8 BOM; JSON.parse rejects it. */
function readJson(file) {
  const text = fs.readFileSync(file, 'utf8');
  return { value: JSON.parse(text.replace(/^\uFEFF/, '')), hadBom: text.startsWith('\uFEFF') };
}

function writeJson(file, value, hadBom) {
  fs.writeFileSync(file, `${hadBom ? '\uFEFF' : ''}${JSON.stringify(value, null, 1)}\n`, 'utf8');
}

if (!fs.existsSync(target)) fail(`HIM+ IDE build not found: ${target}`);
if (!fs.existsSync(productFile)) fail(`product.json not found: ${productFile}`);
if (!fs.existsSync(extensionsDir)) fail(`extensions directory not found: ${extensionsDir}`);

/* ------------------------------------------------------------------ branding */

function applyBranding() {
  const { value: product } = readJson(productFile);
  const changed = [];
  for (const [key, value] of Object.entries(BRANDING)) {
    if (product[key] === value) continue;
    changed.push(`${key}: ${JSON.stringify(product[key])} -> ${JSON.stringify(value)}`);
    product[key] = value;
  }
  if (!changed.length) {
    console.log('branding: already applied');
  } else {
    fs.writeFileSync(productFile, `${JSON.stringify(product, null, 2)}\n`, 'utf8');
    console.log(`branding: updated ${changed.length} field(s)`);
    for (const line of changed) console.log(`  ${line}`);
  }

  // The About dialog opens `licenseFileName` from the application root, and the
  // upstream build ships none — the link 404s. Copy the project licence in.
  const licenceName = product.licenseFileName || 'LICENSE.txt';
  const source = path.join(root, 'LICENSE');
  const destination = path.join(target, licenceName);
  if (fs.existsSync(source) && !fs.existsSync(destination)) {
    fs.copyFileSync(source, destination);
    console.log(`branding: added ${licenceName}`);
  }
}

/* ----------------------------------------------------------------- extension */

function resolveVsix() {
  const explicit = option('--vsix', '');
  if (explicit) {
    const file = path.resolve(explicit);
    if (!fs.existsSync(file)) fail(`VSIX not found: ${file}`);
    return file;
  }
  const manifest = JSON.parse(
    fs.readFileSync(path.join(root, 'vscode-extension', 'package.json'), 'utf8'),
  );
  const built = path.join(root, 'vscode-extension', `${manifest.name}-${manifest.version}.vsix`);
  if (!fs.existsSync(built)) {
    fail(`${path.relative(root, built)} is missing. Run: npm run package:vsix`);
  }
  return built;
}

/** Unpacks `extension/` from the VSIX into `destination`. */
function unpack(vsix, destination) {
  fs.rmSync(destination, { recursive: true, force: true });
  fs.mkdirSync(destination, { recursive: true });
  const script = `
import os, sys, zipfile
source, destination = sys.argv[1], sys.argv[2]
with zipfile.ZipFile(source) as archive:
    for info in archive.infolist():
        if not info.filename.startswith('extension/'):
            continue
        relative = info.filename[len('extension/'):]
        if not relative or relative.endswith('/'):
            continue
        target = os.path.normpath(os.path.join(destination, *relative.split('/')))
        if not target.startswith(os.path.normpath(destination) + os.sep):
            raise SystemExit('refusing to write outside the extension directory: ' + info.filename)
        os.makedirs(os.path.dirname(target), exist_ok=True)
        with archive.open(info) as reader, open(target, 'wb') as writer:
            writer.write(reader.read())
print('unpacked', destination)
`;
  const result = spawnSync('python', ['-c', script, vsix, destination], { stdio: 'inherit' });
  if (result.status !== 0) fail('Unpacking the VSIX failed.');
}

/** The URI shape VS Code writes into extensions.json for a local extension. */
function uriLocation(directory) {
  const fsPath = path.resolve(directory);
  const drive = fsPath.slice(0, 2).toLowerCase();
  const rest = fsPath.slice(2).replaceAll('\\', '/');
  const segments = rest.split('/').filter(Boolean);
  return {
    $mid: 1,
    fsPath,
    _sep: 1,
    external: `file:///${encodeURIComponent(drive)}/${segments.map(encodeURIComponent).join('/')}`,
    path: `/${drive.toUpperCase()}${rest}`,
    scheme: 'file',
  };
}

function installExtension() {
  const vsix = resolveVsix();
  const manifest = JSON.parse(
    fs.readFileSync(path.join(root, 'vscode-extension', 'package.json'), 'utf8'),
  );
  const folder = `${EXTENSION_ID}-${manifest.version}`;
  const destination = path.join(extensionsDir, folder);
  unpack(vsix, destination);

  for (const entry of fs.readdirSync(extensionsDir)) {
    if (entry === folder || !entry.startsWith(`${EXTENSION_ID}-`)) continue;
    fs.rmSync(path.join(extensionsDir, entry), { recursive: true, force: true });
    console.log(`  removed stale ${entry}`);
  }

  const indexFile = path.join(extensionsDir, 'extensions.json');
  const { value: index, hadBom } = fs.existsSync(indexFile)
    ? readJson(indexFile)
    : { value: [], hadBom: false };
  if (!Array.isArray(index)) fail('extensions.json is not an array.');

  const entry = {
    identifier: { id: EXTENSION_ID },
    version: manifest.version,
    location: uriLocation(destination),
    relativeLocation: folder,
  };
  const existing = index.findIndex((item) => item?.identifier?.id === EXTENSION_ID);
  if (existing === -1) index.push(entry);
  else index[existing] = entry;
  writeJson(indexFile, index, hadBom);

  console.log(`extension: ${EXTENSION_ID} ${manifest.version} -> ${path.relative(target, destination)}`);
}

/**
 * VS Code's settings parser tolerates a UTF-8 BOM, but its MCP config migration
 * does not — a BOM'd `settings.json` makes every MCP server in settings fail to
 * load with `Unexpected token '﻿'`. The file is rewritten byte for byte minus
 * the BOM; nothing else in it changes.
 */
function normalizeUserSettings() {
  const file = path.join(target, 'data', 'user-data', 'User', 'settings.json');
  if (!fs.existsSync(file)) return;
  const text = fs.readFileSync(file, 'utf8');
  if (!text.startsWith('\uFEFF')) return;
  fs.writeFileSync(file, text.slice(1), 'utf8');
  console.log('settings: removed a UTF-8 BOM that broke MCP config parsing');
}

/* --------------------------------------------------------------------- main */

if (!flag('--no-branding')) applyBranding();
normalizeUserSettings();
installExtension();
console.log(`\nHIM+ IDE is ready: ${target}`);
console.log('Start it to pick up the branding and the new extension.');
