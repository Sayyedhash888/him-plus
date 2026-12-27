import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SOUND_SAMPLES } from '../src/assets/sounds/samples.ts';
import { playTypingSound, prepareRecording, primeTypingSounds } from '../src/lib/keyboardSound.ts';

for (const kind of ['space', 'enter'] as const) {
  test(kind + ' starts within one millisecond of triggering', () => {
    const wave = Buffer.from(SOUND_SAMPLES[kind][0].split(',')[1], 'base64');
    const rate = wave.readUInt32LE(24);
    const offset = wave.indexOf('data') + 8;
    const frames = wave.readUInt32LE(offset - 4) / 2;
    const data = Float32Array.from({ length: frames }, (_, i) => wave.readInt16LE(offset + i * 2) / 32768);
    const clip = prepareRecording(data, rate, 0.26);
    const peak = clip.reduce((max, n) => Math.max(max, Math.abs(n)), 0);
    const onset = clip.findIndex(n => Math.abs(n) >= peak * 0.1);
    assert.ok(peak > 0 && peak <= 0.26);
    assert.ok(onset >= 0 && onset < rate / 1000);
    assert.equal(Math.abs(clip[0]), 0);
  });
}

test('silent and very short clips remain finite', () => {
  for (const data of [new Float32Array(), new Float32Array(200), Float32Array.of(0, 1, 0)]) {
    assert.ok(prepareRecording(data, 48000, 1).every(Number.isFinite));
  }
});

test('keydown never waits for a decode, creates filters or drops a second ready click', async () => {
  const env = globalThis as any;
  const decoded = Promise.withResolvers<any>();
  const buffer = { sampleRate: 48000, getChannelData: () => new Float32Array(200) };
  let starts = 0;
  class Context {
    sampleRate = 48000;
    state = 'running';
    decodeAudioData() { return decoded.promise; }
    createBuffer() { return buffer; }
    createBufferSource() {
      return { playbackRate: {}, connect() {}, start() { starts++; } };
    }
  }
  env.window = { AudioContext: Context };
  // Keep offline rendering pending to isolate recorded sample playback.
  env.OfflineAudioContext = class extends Context {
    createBiquadFilter() { return { frequency: this.param(), Q: {} }; }
    param() { return { setValueAtTime() {}, exponentialRampToValueAtTime() {} }; }
    createGain() { return { gain: this.param() }; }
    createBufferSource() {
      const node = { connect: () => node, playbackRate: {}, start() {} };
      return node;
    }
    startRendering() { return new Promise(() => {}); }
  };
  try {
    primeTypingSounds();
    playTypingSound('space');
    decoded.resolve(buffer);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(starts, 0, 'no delayed replay from an earlier key');
    playTypingSound('space');
    playTypingSound('enter');
    assert.equal(starts, 2);
  } finally {
    delete env.window;
    delete env.OfflineAudioContext;
  }
});
