import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ALL_TOOL_NAMES,
  READ_TOOL_NAMES,
  approvalPolicy,
  isDestructiveCommand,
} from '../src/lib/agent/approvalPolicy.ts';

/**
 * The approval policy decides whether an agent tool call runs, pauses for the
 * user, or is refused. It is pure policy, so it is tested directly rather than
 * through the Electron-coupled tool executor.
 */

test('auto mode gates destructive foreground commands', () => {
  assert.equal(approvalPolicy('auto', 'run_terminal_command', { command: 'rm -rf build' }), 'ask');
  assert.equal(approvalPolicy('auto', 'run_terminal_command', { command: 'npm test' }), 'allow');
});

test('auto mode gates destructive background commands', () => {
  // A background process is a real shell, so the destructive-command gate has
  // to cover it exactly like the foreground tool.
  assert.equal(
    approvalPolicy('auto', 'start_background_process', { command: 'rm -rf build' }),
    'ask',
  );
  assert.equal(
    approvalPolicy('auto', 'start_background_process', { command: 'git reset --hard' }),
    'ask',
  );
  assert.equal(approvalPolicy('auto', 'start_background_process', { command: 'npm run dev' }), 'allow');
});

test('background processes are never available in plan mode', () => {
  assert.equal(approvalPolicy('plan', 'start_background_process', { command: 'npm run dev' }), 'deny');
  assert.equal(approvalPolicy('plan', 'stop_background_process', { id: 'bg-1' }), 'deny');
});

test('review mode asks before starting a background process', () => {
  assert.equal(approvalPolicy('review', 'start_background_process', { command: 'npm run dev' }), 'ask');
  assert.equal(approvalPolicy('review', 'run_terminal_command', { command: 'npm test' }), 'ask');
});

test('read-only tools stay allowed in plan mode', () => {
  assert.equal(approvalPolicy('plan', 'read_file', { path: 'a.ts' }), 'allow');
  assert.equal(approvalPolicy('plan', 'lsp_references', { path: 'a.ts', line: 1, character: 1 }), 'allow');
  assert.equal(approvalPolicy('plan', 'read_background_process', { id: 'bg-1' }), 'allow');
});

test('write tools are denied in plan mode and asked for in review mode', () => {
  assert.equal(approvalPolicy('plan', 'write_file', { path: 'a.ts', content: 'x' }), 'deny');
  assert.equal(approvalPolicy('review', 'write_file', { path: 'a.ts', content: 'x' }), 'ask');
});

test('unknown tools are denied rather than allowed by default', () => {
  assert.equal(approvalPolicy('auto', 'rm_everything', {}), 'deny');
  assert.equal(approvalPolicy('review', 'rm_everything', {}), 'deny');
});

test('mcp tools follow the session mode', () => {
  assert.equal(approvalPolicy('plan', 'mcp__server__tool', {}), 'deny');
  assert.equal(approvalPolicy('review', 'mcp__server__tool', {}), 'ask');
  assert.equal(approvalPolicy('auto', 'mcp__server__tool', {}), 'allow');
});

test('destructive command detection covers the documented patterns', () => {
  assert.equal(isDestructiveCommand('rm -rf /'), true);
  assert.equal(isDestructiveCommand('git push --force origin main'), true);
  assert.equal(isDestructiveCommand('Remove-Item -Recurse -Force .'), true);
  assert.equal(isDestructiveCommand('npm run build'), false);
  assert.equal(isDestructiveCommand('git status'), false);
});

test('permission tool sets separate read-only from mutating tools', () => {
  assert.ok(READ_TOOL_NAMES.includes('read_file'));
  assert.ok(!READ_TOOL_NAMES.includes('write_file'));
  assert.ok(!READ_TOOL_NAMES.includes('start_background_process'));
  assert.ok(ALL_TOOL_NAMES.includes('write_file'));
  assert.ok(ALL_TOOL_NAMES.includes('start_background_process'));
  assert.ok(READ_TOOL_NAMES.every((name) => ALL_TOOL_NAMES.includes(name)));
});
