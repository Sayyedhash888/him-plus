import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  approvalPolicy,
  isDestructiveCommand,
} from '../src/lib/agent/approvalPolicy.ts';
import { assessShellCommand } from '../src/lib/agent/shellCommandPolicy.ts';

const dangerous = [
  'git -C . reset --hard',
  'git reset -q --hard',
  'git clean --force -d',
  'git push origin +main',
  'git push --force-with-lease origin main',
  'rm --recursive --force /',
  'rm "-rf" /',
  'rm -rf${IFS}/',
  'R=rf; rm -$R /',
  'rm -$UNKNOWN /',
  'erase /q /s C:\\x',
  'ri -Recurse -Force C:\\x',
  'Remove-Item -Rec C:\\x',
  'Get-ChildItem -Recurse | Remove-Item -Force',
  'format.com C:',
  'mke2fs /dev/sda1',
  'dd of=/dev/sda',
  'chmod 777 -R /',
  'find . -type f -delete',
  'npm test && git -C . reset --hard',
  'npm test; rm -r build',
  'bash -c "git reset --hard"',
  'python -c "import shutil; shutil.rmtree(\'/\')"',
  'node --eval "require(\'fs\').rmSync(\'/\')"',
  'Invoke-Expression $payload',
  'echo "unbalanced',
  'echo $(git reset --hard)',
];

for (const command of dangerous) {
  test(`Auto mode escalates dangerous or opaque command: ${command}`, () => {
    assert.equal(isDestructiveCommand(command), true, command);
    assert.equal(
      approvalPolicy('auto', 'run_terminal_command', { command }),
      'ask',
      command,
    );
  });
}

test('PowerShell EncodedCommand is decoded and inspected recursively', () => {
  const encoded = Buffer.from('Remove-Item -Recurse -Force C:\\x', 'utf16le').toString('base64');
  const result = assessShellCommand(`powershell -NoProfile -EncodedCommand ${encoded}`);
  assert.equal(result.requiresApproval, true);
  assert.match(result.reason, /recursive removal/i);
});

test('PowerShell abbreviated EncodedCommand cannot hide a payload', () => {
  const encoded = Buffer.from('git reset --hard', 'utf16le').toString('base64');
  assert.equal(isDestructiveCommand(`pwsh -enc ${encoded}`), true);
});

test('undecodable encoded PowerShell fails closed', () => {
  assert.equal(isDestructiveCommand('powershell -EncodedCommand !!!not-base64!!!'), true);
  assert.equal(isDestructiveCommand('powershell -EncodedCommand'), true);
});

const safe = [
  'npm test',
  'npm test && git status',
  'git status',
  'git diff --stat',
  'echo "git push --force"',
  "printf 'rm -rf /'",
  'echo "DROP TABLE users"',
  'npm test # git reset --hard',
  'echo foo#bar',
  'FOO=bar npm test',
  'bash -c "npm test && git status"',
  'echo $HOME',
  'Get-ChildItem -Recurse',
  'Remove-Item -Force README.md',
];

for (const command of safe) {
  test(`Auto mode permits ordinary command without false positive: ${command}`, () => {
    assert.equal(isDestructiveCommand(command), false, command);
  });
}

test('background process approval uses the same analyzer', () => {
  const command = 'git -C . reset --hard';
  assert.equal(approvalPolicy('auto', 'start_background_process', { command }), 'ask');
});
