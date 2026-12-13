import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { NO_ACTIVE_FILE_ERROR, resolveDebugAdapter } from '../electron/debugAdapter.ts';
import type {
  DebugAdapterLaunchConfig,
  ResolvedDebugAdapter,
  ResolveDebugAdapterResult,
} from '../electron/debugAdapter.ts';

/**
 * Adapter selection for a debug session is pure policy: given a file extension,
 * an optional `.him/launch.json` configuration and two PATH probes, it decides
 * which DAP adapter to spawn — or refuses before anything is spawned.
 *
 * These tests pin the behaviour that keeps the Electron main process alive:
 * an adapter binary that is not on PATH must be rejected by the resolver rather
 * than handed to `spawn`, and a machine without Python must still be able to
 * debug Go / C / Rust / custom adapters.
 */

function pathWith(...commands: string[]): (cmd: string) => boolean {
  const known = new Set(commands);
  return (cmd: string) => known.has(cmd);
}

function expectAdapter(result: ResolveDebugAdapterResult): ResolvedDebugAdapter {
  assert.ok(
    !('error' in result),
    `expected a resolved adapter, got error: ${(result as { error?: string }).error}`,
  );
  return result as ResolvedDebugAdapter;
}

function expectError(result: ResolveDebugAdapterResult): string {
  assert.ok(
    'error' in result,
    `expected an error, got adapter: ${JSON.stringify(result)}`,
  );
  return (result as { error: string }).error;
}

test('.py with python available resolves to the debugpy preset', () => {
  const adapter = expectAdapter(
    resolveDebugAdapter({
      ext: '.py',
      launchCfg: null,
      pythonAvailable: true,
      commandOnPath: pathWith('python'),
    }),
  );
  assert.equal(adapter.adapterId, 'python');
  assert.equal(adapter.adapterLabel, 'debugpy');
  assert.equal(adapter.spawnCmd, 'python');
  assert.deepEqual(adapter.spawnArgs, ['-Xfrozen_modules=off', '-m', 'debugpy.adapter']);
  assert.equal(adapter.installHint, 'install the adapter with "pip install debugpy".');
});

test('.py WITHOUT python returns the Python install error', () => {
  const error = expectError(
    resolveDebugAdapter({
      ext: '.py',
      launchCfg: null,
      pythonAvailable: false,
      commandOnPath: pathWith(),
    }),
  );
  assert.match(error, /Python is not on PATH/);
  assert.match(error, /pip install debugpy/);
});

test('.go with dlv on PATH starts without python (regression)', () => {
  // The Python probe used to run before the extension dispatch, so a Go file
  // could never be debugged on a machine without Python.
  const adapter = expectAdapter(
    resolveDebugAdapter({
      ext: '.go',
      launchCfg: null,
      pythonAvailable: false,
      commandOnPath: pathWith('dlv'),
    }),
  );
  assert.equal(adapter.adapterId, 'go');
  assert.equal(adapter.adapterLabel, 'delve');
  assert.equal(adapter.spawnCmd, 'dlv');
  assert.deepEqual(adapter.spawnArgs, ['dap']);
  assert.equal(
    adapter.installHint,
    'install Delve with "go install github.com/go-delve/delve/cmd/dlv@latest".',
  );
});

test('.go without dlv returns the delve install-hint error', () => {
  const error = expectError(
    resolveDebugAdapter({
      ext: '.go',
      launchCfg: null,
      pythonAvailable: true,
      commandOnPath: pathWith('python'),
    }),
  );
  assert.match(error, /Delve \(dlv\) is not on PATH/);
  assert.match(error, /go install github\.com\/go-delve\/delve\/cmd\/dlv@latest/);
});

for (const ext of ['.rs', '.c', '.cpp']) {
  test(`${ext} with codelldb on PATH resolves to the codelldb preset`, () => {
    const adapter = expectAdapter(
      resolveDebugAdapter({
        ext,
        launchCfg: null,
        pythonAvailable: false,
        commandOnPath: pathWith('codelldb'),
      }),
    );
    assert.equal(adapter.adapterId, 'lldb');
    assert.equal(adapter.adapterLabel, 'codelldb');
    assert.equal(adapter.spawnCmd, 'codelldb');
    assert.deepEqual(adapter.spawnArgs, []);
    assert.equal(adapter.installHint, 'install codelldb on PATH or configure .him/launch.json.');
  });
}

for (const ext of ['.c', '.cpp']) {
  test(`${ext} falls back to gdb DAP when codelldb is absent and gdb is on PATH`, () => {
    const adapter = expectAdapter(
      resolveDebugAdapter({
        ext,
        launchCfg: null,
        pythonAvailable: false,
        commandOnPath: pathWith('gdb'),
      }),
    );
    assert.equal(adapter.adapterId, 'gdb');
    assert.equal(adapter.adapterLabel, 'gdb');
    assert.equal(adapter.spawnCmd, 'gdb');
    assert.deepEqual(adapter.spawnArgs, ['-q', '-i=dap']);
  });

  test(`${ext} without codelldb or gdb returns a clear install-hint error`, () => {
    const error = expectError(
      resolveDebugAdapter({
        ext,
        launchCfg: null,
        pythonAvailable: false,
        commandOnPath: pathWith(),
      }),
    );
    assert.match(error, /Neither codelldb nor gdb is on PATH/);
    assert.match(error, /\.him\/launch\.json/);
  });
}

test('.rs without codelldb returns the codelldb install-hint error', () => {
  const error = expectError(
    resolveDebugAdapter({
      ext: '.rs',
      launchCfg: null,
      pythonAvailable: false,
      commandOnPath: pathWith(),
    }),
  );
  assert.match(error, /codelldb is not on PATH/);
  assert.match(error, /install codelldb on PATH or configure \.him\/launch\.json\./);
});

test('a custom adapterCommand that is NOT on PATH is rejected before spawn', () => {
  const launchCfg: DebugAdapterLaunchConfig = {
    name: 'My adapter',
    type: 'custom',
    adapterCommand: 'not-a-real-adapter',
    adapterArgs: ['--stdio'],
  };
  const error = expectError(
    resolveDebugAdapter({
      ext: '.py',
      launchCfg,
      pythonAvailable: true,
      commandOnPath: pathWith('python'),
    }),
  );
  assert.match(error, /not-a-real-adapter/);
  assert.match(error, /is not on PATH/);
});

test('a custom adapterCommand on PATH resolves and preserves adapterArgs', () => {
  const launchCfg: DebugAdapterLaunchConfig = {
    name: 'My adapter',
    type: 'custom',
    adapterCommand: 'my-dap',
    adapterArgs: ['--stdio', '--log'],
  };
  const adapter = expectAdapter(
    resolveDebugAdapter({
      ext: '.py',
      launchCfg,
      pythonAvailable: false,
      commandOnPath: pathWith('my-dap'),
    }),
  );
  assert.equal(adapter.adapterId, 'custom');
  assert.equal(adapter.adapterLabel, 'My adapter');
  assert.equal(adapter.spawnCmd, 'my-dap');
  assert.deepEqual(adapter.spawnArgs, ['--stdio', '--log']);
  assert.equal(adapter.installHint, 'ensure "my-dap" is installed and on PATH.');
});

test('a custom adapterCommand without adapterArgs spawns with no arguments', () => {
  const adapter = expectAdapter(
    resolveDebugAdapter({
      ext: '.ts',
      launchCfg: { adapterCommand: 'my-dap' },
      pythonAvailable: false,
      commandOnPath: pathWith('my-dap'),
    }),
  );
  assert.equal(adapter.adapterId, 'custom');
  assert.equal(adapter.adapterLabel, 'my-dap');
  assert.deepEqual(adapter.spawnArgs, []);
});

test('an unsupported extension returns the no-preset error', () => {
  const error = expectError(
    resolveDebugAdapter({
      ext: '.ts',
      launchCfg: null,
      pythonAvailable: true,
      commandOnPath: pathWith('python'),
    }),
  );
  assert.match(error, /No built-in DAP preset for "\.ts"/);
  assert.match(error, /\.py \(debugpy\), \.go \(dlv\), \.c\/\.cpp \(gdb\/codelldb\), \.rs \(codelldb\)/);
});

test('a launch.json without adapterCommand falls through to the extension presets', () => {
  const adapter = expectAdapter(
    resolveDebugAdapter({
      ext: '.go',
      launchCfg: { name: 'Go launch', request: 'launch' },
      pythonAvailable: false,
      commandOnPath: pathWith('dlv'),
    }),
  );
  assert.equal(adapter.adapterId, 'go');
  assert.equal(adapter.spawnCmd, 'dlv');
});

test('the "no file open" message does not claim debugging is Python-only', () => {
  assert.ok(NO_ACTIVE_FILE_ERROR.length > 0);
  assert.doesNotMatch(NO_ACTIVE_FILE_ERROR, /python/i);
  const source = readFileSync(new URL('../electron/debug.ts', import.meta.url), 'utf8');
  assert.match(source, /NO_ACTIVE_FILE_ERROR/);
});
