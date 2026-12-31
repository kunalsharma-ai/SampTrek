/**
 * Greeting sounds (docs/CINEMATIC_GREETINGS.md). Every sound is original and made in the browser
 * with the Web Audio API, so nothing is downloaded and there is nothing to license.
 *
 * Rules: sounds play only after the person turned them on (a click, which also satisfies the
 * browser's autoplay rule) or already saved "Sound: On"; one greeting sound at a time (a new cue
 * stops the last); never while the tab is hidden; every cue is under four seconds and quiet.
 */
import type { SoundId } from './greetings';

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let live: AudioScheduledSourceNode[] = [];

function context(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return null;
  if (!ctx) {
    ctx = new AC();
    master = ctx.createGain();
    // Gentle limiter so overlapping partials never clip.
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -18;
    comp.ratio.value = 6;
    master.connect(comp).connect(ctx.destination);
  }
  return ctx;
}

/** Whether the browser will let us play right now without a click. */
export function canPlayNow() {
  const c = context();
  return !!c && c.state === 'running';
}

/** Call from a click: wakes the audio engine (browser autoplay rule). */
export async function unlockSound() {
  const c = context();
  if (c && c.state !== 'running') await c.resume().catch(() => undefined);
  return !!c && c.state === 'running';
}

export function stopSound() {
  for (const n of live) { try { n.stop(); } catch { /* already stopped */ } }
  live = [];
}

function tone(c: AudioContext, at: number, freq: number, dur: number, gain: number, type: OscillatorType = 'sine', bend = 0) {
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, at);
  if (bend) o.frequency.exponentialRampToValueAtTime(freq * bend, at + dur);
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(gain, at + 0.02);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  o.connect(g).connect(master!);
  o.start(at);
  o.stop(at + dur + 0.05);
  live.push(o);
}

/** Bell: a fundamental plus inharmonic partials, the way a real chime rings. */
function bell(c: AudioContext, at: number, freq: number, gain: number, dur = 2.2) {
  tone(c, at, freq, dur, gain);
  tone(c, at, freq * 2.01, dur * 0.6, gain * 0.35);
  tone(c, at, freq * 3.02, dur * 0.35, gain * 0.15);
}

/** Soft air swell: filtered noise that opens and closes, for the scene opening. */
function swell(c: AudioContext, at: number, dur: number, gain: number) {
  const len = Math.floor(c.sampleRate * dur);
  const buf = c.createBuffer(1, len, c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  const src = c.createBufferSource();
  src.buffer = buf;
  const f = c.createBiquadFilter();
  f.type = 'bandpass';
  f.Q.value = 0.8;
  f.frequency.setValueAtTime(300, at);
  f.frequency.exponentialRampToValueAtTime(2400, at + dur * 0.6);
  f.frequency.exponentialRampToValueAtTime(900, at + dur);
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(gain, at + dur * 0.55);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  src.connect(f).connect(g).connect(master!);
  src.start(at);
  src.stop(at + dur + 0.05);
  live.push(src);
}

function sparkle(c: AudioContext, at: number, count: number, gain: number) {
  const notes = [1568, 1760, 2093, 2349, 2637, 3136];
  for (let i = 0; i < count; i++) tone(c, at + i * 0.07 + Math.random() * 0.03, notes[(i * 3 + 1) % notes.length], 0.35, gain * (1 - i / (count + 2)), 'triangle');
}

function pad(c: AudioContext, at: number, freqs: number[], dur: number, gain: number) {
  for (const f of freqs) {
    tone(c, at, f, dur, gain, 'sine');
    tone(c, at, f * 1.003, dur, gain * 0.6, 'sine');
  }
}

export type Cue = 'open' | 'title' | 'accent' | 'close';

/**
 * Play one cue of a greeting's sound. The stage calls 'open' with the background, 'title' when
 * the main title lands, 'accent' with the supporting chapter and 'close' as the scene leaves.
 */
export function playCue(sound: SoundId, cue: Cue, volume: number) {
  if (sound === 'none' || typeof document === 'undefined' || document.hidden) return;
  const c = context();
  if (!c || c.state !== 'running' || !master) return;
  if (cue === 'open') stopSound();
  master.gain.value = Math.max(0, Math.min(1, volume / 100)) * 0.5;
  const t = c.currentTime + 0.02;
  // C major / A minor family keeps every cue consonant with the others.
  switch (cue) {
    case 'open':
      swell(c, t, 1.6, sound === 'ambient' ? 0.1 : 0.06);
      if (sound === 'ambient') pad(c, t + 0.2, [130.8, 196, 261.6], 3.2, 0.05);
      break;
    case 'title':
      if (sound === 'celebrate') { [523.3, 659.3, 784, 1046.5].forEach((f, i) => bell(c, t + i * 0.11, f, 0.12, 1.4)); sparkle(c, t + 0.45, 6, 0.05); }
      else if (sound === 'fanfare') { [392, 523.3, 659.3].forEach((f, i) => tone(c, t + i * 0.14, f, 0.5 + i * 0.25, 0.09, 'triangle')); bell(c, t + 0.42, 1046.5, 0.1, 2); }
      else if (sound === 'sparkle') sparkle(c, t, 7, 0.06);
      else if (sound === 'ambient') bell(c, t, 659.3, 0.08, 2.6);
      else { bell(c, t, 784, 0.12); bell(c, t + 0.16, 1174.7, 0.08); }
      break;
    case 'accent':
      if (sound === 'celebrate' || sound === 'sparkle' || sound === 'fanfare') sparkle(c, t, 4, 0.04);
      else bell(c, t, 1318.5, 0.05, 1.2);
      break;
    case 'close':
      swell(c, t, 0.7, 0.035);
      break;
  }
}
