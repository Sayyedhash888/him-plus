import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildFixedCommandInvocation,
  isAllowedKernelPath,
  isPythonExecutableBasename,
} from '../electron/nbKernelGuard.ts';

const DISCOVERED = [
  'C:\\Users\\dev\\project\\.venv\\Scripts\\python.exe',
  '/home/dev/project/.venv/bin/python',
  'python',
  'python3',
];

test('allows a discovered absolute python.exe path', () => {
  assert.equal(
    isAllowedKernelPath('C:\\Users\\dev\\project\\.venv\\Scripts\\python.exe', DISCOVERED),
    true,
  );
});

test('allows a discovered POSIX python path', () => {
  assert.equal(isAllowedKernelPath('/home/dev/project/.venv/bin/python', DISCOVERED), true);
});

test('allows a discovered python command name', () => {
  assert.equal(isAllowedKernelPath('python', DISCOVERED), true);
  assert.equal(isAllowedKernelPath('python3', DISCOVERED), true);
});

test('allows a discovered path that arrives with surrounding whitespace', () => {
  assert.equal(
    isAllowedKernelPath('  C:\\Users\\dev\\project\\.venv\\Scripts\\python.exe  ', DISCOVERED),
    true,
  );
});

test('rejects an undiscovered absolute path', () => {
  assert.equal(
    isAllowedKernelPath('C:\\Users\\dev\\other\\python.exe', DISCOVERED),
    false,
  );
});

test('rejects an undiscovered path whose basename is python.exe', () => {
  assert.equal(
    isAllowedKernelPath('C:\\Windows\\Temp\\python.exe', DISCOVERED),
    false,
    'discovery is required; the basename rule alone must not allow a path',
  );
});

test('rejects every path when nothing has been discovered', () => {
  assert.equal(isAllowedKernelPath('C:\\Users\\dev\\project\\.venv\\Scripts\\python.exe', []), false);
  assert.equal(isAllowedKernelPath('python', []), false);
});

test('rejects .bat and .cmd shims even when they were discovered', () => {
  const discovered = [
    'C:\\ProgramData\\anaconda3\\Scripts\\conda.bat',
    'C:\\ProgramData\\anaconda3\\Scripts\\python.cmd',
  ];
  assert.equal(isAllowedKernelPath('C:\\ProgramData\\anaconda3\\Scripts\\conda.bat', discovered), false);
  assert.equal(isAllowedKernelPath('C:\\ProgramData\\anaconda3\\Scripts\\python.cmd', discovered), false);
});

test('rejects non-python executables even when they were discovered', () => {
  const discovered = [
    'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe',
    'C:\\Program Files\\nodejs\\node.exe',
    '/usr/bin/sh',
  ];
  assert.equal(
    isAllowedKernelPath('C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe', discovered),
    false,
  );
  assert.equal(isAllowedKernelPath('C:\\Program Files\\nodejs\\node.exe', discovered), false);
  assert.equal(isAllowedKernelPath('/usr/bin/sh', discovered), false);
});

test('rejects non-string input', () => {
  for (const value of [undefined, null, 42, {}, [], true, { pythonPath: 'python' }]) {
    assert.equal(isAllowedKernelPath(value, DISCOVERED), false, `expected rejection for ${String(value)}`);
  }
});

test('rejects empty and whitespace-only input', () => {
  assert.equal(isAllowedKernelPath('', DISCOVERED), false);
  assert.equal(isAllowedKernelPath('   ', DISCOVERED), false);
  assert.equal(isAllowedKernelPath('\\', DISCOVERED), false);
});

test('ignores non-string entries in the discovered list', () => {
  const discovered = [null, 7, undefined, 'python'] as unknown as string[];
  assert.equal(isAllowedKernelPath('python', discovered), true);
  assert.equal(isAllowedKernelPath('python3', discovered), false);
});

test('basename rule accepts only python interpreter names', () => {
  assert.equal(isPythonExecutableBasename('python'), true);
  assert.equal(isPythonExecutableBasename('python.exe'), true);
  assert.equal(isPythonExecutableBasename('python3'), true);
  assert.equal(isPythonExecutableBasename('python3.exe'), true);
  assert.equal(isPythonExecutableBasename('C:\\venv\\Scripts\\python.exe'), true);
  assert.equal(isPythonExecutableBasename('/usr/bin/python3'), true);
  assert.equal(isPythonExecutableBasename('pythonw.exe'), false);
  assert.equal(isPythonExecutableBasename('python.exe.bat'), false);
  assert.equal(isPythonExecutableBasename('powershell.exe'), false);
  assert.equal(isPythonExecutableBasename('node.exe'), false);
  assert.equal(isPythonExecutableBasename(''), false);
  assert.equal(isPythonExecutableBasename(undefined), false);
});

test('fixed command invocation runs shims through cmd.exe on Windows', () => {
  const invocation = buildFixedCommandInvocation('conda', ['info', '--envs', '--json'], 'win32');
  assert.match(invocation.file.toLowerCase(), /cmd(\.exe)?$/);
  assert.deepEqual(invocation.args, ['/d', '/s', '/c', '"conda info --envs --json"']);
  assert.equal(invocation.windowsVerbatimArguments, true);
});

test('fixed command invocation execs directly off Windows', () => {
  const invocation = buildFixedCommandInvocation('jupyter', ['kernelspec', 'list', '--json'], 'linux');
  assert.equal(invocation.file, 'jupyter');
  assert.deepEqual(invocation.args, ['kernelspec', 'list', '--json']);
  assert.equal(invocation.windowsVerbatimArguments, false);
});

test('fixed command invocation refuses shell metacharacters', () => {
  for (const command of ['conda & calc', 'conda" & calc', 'conda|calc', 'conda^calc', 'conda>out']) {
    assert.throws(
      () => buildFixedCommandInvocation(command, ['info'], 'win32'),
      /metacharacter|unsafe/i,
      `expected rejection for ${command}`,
    );
  }
  assert.throws(() => buildFixedCommandInvocation('conda', ['info & calc'], 'win32'), /metacharacter|unsafe/i);
});
