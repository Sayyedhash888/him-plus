import { test } from 'node:test';
import assert from 'node:assert/strict';
import fsSync from 'node:fs';
import path from 'node:path';
import {
  acpFsWriteDecision,
  acpGrantKey,
  classifyAcpPermission,
} from '../electron/acpPermission.ts';

test('plan mode denies direct ACP filesystem writes, even with a grant', () => {
  const grants = new Set([acpGrantKey('write', { title: 'Write src/a.ts' })]);
  assert.equal(acpFsWriteDecision('plan', grants, 'Write src/a.ts'), 'deny');
  assert.equal(acpFsWriteDecision('plan', new Set(), 'Write src/a.ts'), 'deny');
});

test('auto mode allows direct ACP filesystem writes', () => {
  assert.equal(acpFsWriteDecision('auto', new Set(), 'Write src/a.ts'), 'allow');
});

test('review mode asks for a write until the same write is granted', () => {
  const grants = new Set<string>();
  assert.equal(acpFsWriteDecision('review', grants, 'Write src/a.ts'), 'ask');
  grants.add(acpGrantKey('write', { title: 'Write src/a.ts' }));
  assert.equal(acpFsWriteDecision('review', grants, 'Write src/a.ts'), 'allow');
  assert.equal(acpFsWriteDecision('review', grants, 'Write src/b.ts'), 'ask');
});

test('the synthetic write request classifies as a write, so dialog grants match the gate', () => {
  // decidePermission records "Always allow" under acpGrantKey(classify(toolCall),
  // toolCall). The synthetic request built for fs/writeTextFile must classify as
  // 'write' with the same title the gate consults, or grants would never apply.
  const title = 'Write src/a.ts';
  const toolCall = {
    kind: 'edit',
    title,
    locations: [{ path: 'C:/ws/src/a.ts' }],
    rawInput: { path: 'C:/ws/src/a.ts', contentBytes: 12 },
  };
  assert.equal(classifyAcpPermission(toolCall), 'write');
  const grants = new Set([acpGrantKey(classifyAcpPermission(toolCall), toolCall)]);
  assert.equal(acpFsWriteDecision('review', grants, title), 'allow');
});

test('grant keys stay consistent for titles longer than 80 characters', () => {
  const title = `Write ${'nested/'.repeat(20)}file.ts`;
  const grants = new Set([acpGrantKey('write', { title })]);
  assert.equal(acpFsWriteDecision('review', grants, title), 'allow');
});

test('writeTextFile is wired through the permission gate before any write', () => {
  // Static guard: the ACP handler imports Electron and cannot be executed here,
  // so assert the wiring directly. A refactor that drops the gate fails loudly.
  const source = fsSync.readFileSync(path.join(import.meta.dirname, '../electron/acp.ts'), 'utf8');
  const start = source.indexOf('async function writeTextFile(');
  assert.notEqual(start, -1, 'writeTextFile exists');
  const end = source.indexOf('\nfunction ', start + 1);
  const body = source.slice(start, end === -1 ? undefined : end);
  const gateIndex = body.indexOf('acpFsWriteDecision(');
  const writeIndex = body.indexOf('fs.writeFile(');
  assert.notEqual(gateIndex, -1, 'writeTextFile consults acpFsWriteDecision');
  assert.notEqual(writeIndex, -1, 'writeTextFile performs the write');
  assert.ok(gateIndex < writeIndex, 'the permission gate runs before fs.writeFile');
  assert.ok(body.includes('decidePermission('), 'review writes use the approval dialog');
});

test('ACP path resolution goes through realpath containment', () => {
  const source = fsSync.readFileSync(path.join(import.meta.dirname, '../electron/acp.ts'), 'utf8');
  const start = source.indexOf('function resolveInside(');
  assert.notEqual(start, -1, 'resolveInside exists');
  const end = source.indexOf('\nasync function ', start + 1);
  const body = source.slice(start, end === -1 ? undefined : end);
  assert.ok(body.includes('resolveContainedReal('), 'resolveInside resolves real paths');
});

test('renderer file IPC goes through realpath containment', () => {
  const source = fsSync.readFileSync(path.join(import.meta.dirname, '../electron/fsops.ts'), 'utf8');
  const start = source.indexOf('function guardWorkspacePath(');
  assert.notEqual(start, -1, 'guardWorkspacePath exists');
  const end = source.indexOf('\nfunction ', start + 1);
  const body = source.slice(start, end === -1 ? undefined : end);
  assert.ok(body.includes('resolveContainedReal('), 'guardWorkspacePath resolves real paths');
});
