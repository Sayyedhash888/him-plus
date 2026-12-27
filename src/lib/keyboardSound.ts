import { SOUND_SAMPLES } from '../assets/sounds/samples.ts';

export type TypingSound = 'key' | 'space' | 'enter' | 'backspace';

let audioContext: AudioContext | null = null;
const clips: Record<TypingSound, AudioBuffer[]> = { key: [], space: [], enter: [], backspace: [] };

function dataUrlToArrayBuffer(dataUrl: string): ArrayBuffer {
  const binary = atob(dataUrl.slice(dataUrl.indexOf(',') + 1));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}

// Leave half a millisecond before the first attack for a short fade-in.
// These are the bundled mono Space and Enter recordings.
export function prepareRecording(data: Float32Array, rate: number, volume: number): Float32Array {
  let peak = 0;
  for (const sample of data) peak = Math.max(peak, Math.abs(sample));
  const attack = data.findIndex(sample => Math.abs(sample) >= peak * 0.1);
  const fade = Math.max(1, Math.round(rate * 0.0005));
  const clip = data.slice(Math.max(0, attack - fade));
  for (let i = 0; i < clip.length; i++) clip[i] *= volume * Math.min(1, i / fade);
  return clip;
}

async function loadRecording(context: AudioContext, kind: 'space' | 'enter') {
  const raw = await context.decodeAudioData(dataUrlToArrayBuffer(SOUND_SAMPLES[kind][0]));
  const samples = prepareRecording(raw.getChannelData(0), raw.sampleRate, kind === 'space' ? 0.26 : 0.28);
  const clip = context.createBuffer(1, samples.length, raw.sampleRate);
  clip.getChannelData(0).set(samples);
  clips[kind].push(clip);
}

// Render several variations of the classic filtered click in one offline pass.
// No filter, gain envelope or decoding work belongs in the keydown handler.
async function renderClicks(context: AudioContext) {
  const rate = context.sampleRate;
  const frames = Math.ceil(rate * 0.035);
  const count = 8;
  const offline = new OfflineAudioContext(1, frames * count, rate);
  for (let i = 0; i < count; i++) {
    const backspace = i >= count - 2;
    const start = i * frames / rate;
    const decay = backspace ? 0.022 : 0.025;
    const frequency = backspace ? 2100 : 1800 + i * 160;
    const source = offline.createBufferSource();
    source.buffer = offline.createBuffer(1, frames, rate);
    const noise = source.buffer.getChannelData(0);
    for (let j = 0; j < frames; j++) noise[j] = Math.random() * 2 - 1;
    const filter = offline.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(frequency, start);
    filter.frequency.exponentialRampToValueAtTime(frequency * 0.75, start + decay);
    filter.Q.value = backspace ? 0.9 : 0.85;
    const gain = offline.createGain();
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(backspace ? 0.025 : 0.028, start + 0.0006);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + decay);
    source.connect(filter).connect(gain).connect(offline.destination);
    source.start(start);
  }
  const data = (await offline.startRendering()).getChannelData(0);
  for (let i = 0; i < count; i++) {
    const clip = context.createBuffer(1, frames, rate);
    clip.getChannelData(0).set(data.subarray(i * frames, (i + 1) * frames));
    clips[i >= count - 2 ? 'backspace' : 'key'].push(clip);
  }
}

export function primeTypingSounds(): void {
  if (typeof window === 'undefined' || !window.AudioContext) return;
  if (!audioContext) {
    try {
      audioContext = new window.AudioContext({ latencyHint: 'interactive' });
    } catch {
      return; // An unavailable audio device must never block typing.
    }
    const context = audioContext;
    void renderClicks(context).catch(error => console.warn('[sound] click rendering failed', error));
    for (const kind of ['space', 'enter'] as const) {
      void loadRecording(context, kind).catch(error => console.warn('[sound] sample unavailable', error));
    }
  }
  if (audioContext.state === 'suspended') void audioContext.resume().catch(() => {});
}

export function playTypingSound(kind: TypingSound): void {
  if (!audioContext || audioContext.state === 'suspended') primeTypingSounds();
  const context = audioContext;
  if (!context || context.state === 'closed') return;
  // Never queue a late sound behind a pending decode or a suspended output.
  if (context.state !== 'running') return;
  const choices = clips[kind].length ? clips[kind] : clips.key;
  if (!choices.length) return;
  const source = context.createBufferSource();
  source.buffer = choices[Math.floor(Math.random() * choices.length)];
  source.playbackRate.value = 0.985 + Math.random() * 0.03;
  source.connect(context.destination);
  source.start();
}

export function playSoundPreview(): void {
  primeTypingSounds();
  playTypingSound('key');
  window.setTimeout(() => playTypingSound('space'), 150);
  window.setTimeout(() => playTypingSound('enter'), 380);
}
