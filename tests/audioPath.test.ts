import { test } from 'node:test';
import assert from 'node:assert/strict';
import { audioMimeForPath, isAudioFilePath, isPdfFilePath } from '../src/lib/audioPath.ts';

test('recognizes PDF paths case-insensitively', () => {
  assert.equal(isPdfFilePath('D:\\C++ Programming\\C++ Cheatsheet.pdf'), true);
  assert.equal(isPdfFilePath('C:\\docs\\MANUAL.PDF'), true);
  assert.equal(isPdfFilePath('D:\\C++ Programming\\main.cpp'), false);
});

test('recognizes game audio formats and resolves MIME types', () => {
  assert.equal(isAudioFilePath('assets/sfx/jump.wav'), true);
  assert.equal(audioMimeForPath('assets/music/theme.ogg'), 'audio/ogg');
  assert.equal(audioMimeForPath('assets/music/boss.mp3'), 'audio/mpeg');
  assert.equal(audioMimeForPath('assets/sfx/hit.flac'), 'audio/flac');
  assert.equal(isAudioFilePath('assets/sprites/hero.png'), false);
});
