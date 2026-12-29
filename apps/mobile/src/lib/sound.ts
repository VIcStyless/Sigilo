import type { Sfx } from '@sigilo/core';

/** Every sound is synthesised, so there are no files to load and nothing to license. */
let ctx: AudioContext | null = null, out: GainNode | null = null, vol = 0.8;
const ac = (): AudioContext | null => { try { if (!ctx) { ctx = new AudioContext(); out = ctx.createGain(); const c = ctx.createDynamicsCompressor(); out.connect(c); c.connect(ctx.destination); out.gain.value = vol; } if (ctx.state === 'suspended') void ctx.resume(); return ctx; } catch { return null; } };
export const setVolume = (v: number): void => { vol = v; if (out) out.gain.value = v; };
export const unlock = (): void => { ac(); };
interface Tone { f: number; to?: number; t?: number; d: number; g?: number; w?: OscillatorType; a?: number; pan?: number }
function tone({ f, to, t = 0, d, g = 0.2, w = 'sine', a = 0.005, pan = 0 }: Tone): void {
  const c = ac(); if (!c || !out || vol <= 0) return; const o = c.createOscillator(), v = c.createGain(), s = c.currentTime + t; o.type = w; o.frequency.setValueAtTime(f, s); if (to) o.frequency.exponentialRampToValueAtTime(to, s + d);
  v.gain.setValueAtTime(0, s); v.gain.linearRampToValueAtTime(g, s + a); v.gain.exponentialRampToValueAtTime(0.0008, s + d); o.connect(v); if (pan) { const p = c.createStereoPanner(); p.pan.value = pan; v.connect(p); p.connect(out); } else v.connect(out); o.start(s); o.stop(s + d + 0.02);
}
function noise({ t = 0, d, g = 0.2, f = 1200, to, q = 1, type = 'bandpass' as BiquadFilterType }: { t?: number; d: number; g?: number; f?: number; to?: number; q?: number; type?: BiquadFilterType }): void {
  const c = ac(); if (!c || !out || vol <= 0) return; const n = c.createBufferSource(), b = c.createBuffer(1, Math.ceil(c.sampleRate * d), c.sampleRate), x = b.getChannelData(0); for (let i = 0; i < x.length; i++) x[i] = Math.random() * 2 - 1;
  const fl = c.createBiquadFilter(), v = c.createGain(), s = c.currentTime + t; fl.type = type; fl.frequency.setValueAtTime(f, s); if (to) fl.frequency.exponentialRampToValueAtTime(to, s + d); fl.Q.value = q; v.gain.setValueAtTime(g, s); v.gain.exponentialRampToValueAtTime(0.0008, s + d); n.buffer = b; n.connect(fl); fl.connect(v); v.connect(out); n.start(s);
}
const S: Record<Sfx, () => void> = {
  tick: () => tone({ f: 1500, d: 0.05, g: 0.1, w: 'square' }),
  ping: () => { tone({ f: 1240, to: 1180, d: 0.9, g: 0.22 }); tone({ f: 2480, d: 0.35, g: 0.05 }); },
  pinged: () => { tone({ f: 520, d: 0.16, g: 0.24, w: 'triangle' }); tone({ f: 390, t: 0.17, d: 0.3, g: 0.24, w: 'triangle' }); },
  coin: () => { tone({ f: 988, d: 0.07, g: 0.12, w: 'square' }); tone({ f: 1319, t: 0.07, d: 0.22, g: 0.12, w: 'square' }); },
  core: () => [784, 988, 1175, 1568].forEach((f, i) => tone({ f, t: i * 0.06, d: 0.4, g: 0.12, w: 'triangle' })),
  buy: () => { noise({ d: 0.09, g: 0.12, f: 3000, to: 900 }); tone({ f: 660, to: 990, d: 0.16, g: 0.16, w: 'triangle' }); },
  alarm: () => [0, 0.22, 0.44].forEach((t) => tone({ f: 880, to: 660, t, d: 0.18, g: 0.2, w: 'sawtooth' })),
  caught: () => { noise({ d: 0.25, g: 0.4, f: 400, to: 90, type: 'lowpass' }); tone({ f: 330, to: 82, d: 0.6, g: 0.3, w: 'sawtooth' }); },
  free: () => [523, 659, 784, 1047].forEach((f, i) => tone({ f, t: i * 0.07, d: 0.3, g: 0.15, w: 'triangle' })),
  win: () => [523, 659, 784, 1047, 1319, 1568].forEach((f, i) => { tone({ f, t: i * 0.1, d: 0.6, g: 0.15, w: 'triangle' }); tone({ f: f / 2, t: i * 0.1, d: 0.6, g: 0.08 }); }),
  zone: () => { tone({ f: 140, to: 220, d: 0.9, g: 0.25, w: 'sawtooth', a: 0.2 }); tone({ f: 143, to: 226, d: 0.9, g: 0.18, w: 'sawtooth', a: 0.2 }); },
  boom: () => { noise({ d: 0.9, g: 0.7, f: 900, to: 50, type: 'lowpass' }); tone({ f: 120, to: 32, d: 0.8, g: 0.5 }); },
  drop: () => { tone({ f: 1400, to: 260, d: 0.55, g: 0.16 }); noise({ t: 0.5, d: 0.16, g: 0.3, f: 300, type: 'lowpass' }); },
  claim: () => { tone({ f: 740, d: 0.12, g: 0.18, w: 'square' }); tone({ f: 740, t: 0.18, d: 0.12, g: 0.18, w: 'square' }); },
  hush: () => noise({ d: 0.5, g: 0.14, f: 5200, to: 1800, q: 0.7 }),
  red: () => { tone({ f: 220, d: 0.8, g: 0.3, w: 'square' }); tone({ f: 233, d: 0.8, g: 0.3, w: 'square' }); },
  green: () => tone({ f: 660, to: 880, d: 0.25, g: 0.18, w: 'triangle' }),
  bomb: () => [0, 0.14, 0.28].forEach((t) => tone({ f: 1040, t, d: 0.07, g: 0.2, w: 'square' })),
  spook: () => { tone({ f: 310, to: 180, d: 1.3, g: 0.14, a: 0.3 }); tone({ f: 327, to: 172, d: 1.4, g: 0.12, a: 0.35 }); noise({ d: 1.2, g: 0.05, f: 700, to: 300 }); },
  start: () => { [262, 392, 523].forEach((f, i) => tone({ f, t: i * 0.12, d: 0.5, g: 0.2, w: 'sawtooth' })); noise({ d: 0.4, g: 0.1, f: 2000, to: 6000 }); },
};
export const play = (k: Sfx): void => S[k]();
/** Tap feedback for the interface. */
export const tap = (): void => tone({ f: 1900, d: 0.025, g: 0.035, w: 'triangle' });
/** Two thumps. The closer the hunter, the harder and more to one side only if the player may know it. */
export const heart = (k: number): void => { tone({ f: 62, to: 44, d: 0.13, g: 0.1 + k * 0.11, a: 0.008 }); tone({ f: 54, to: 38, t: 0.17, d: 0.16, g: 0.07 + k * 0.09, a: 0.008 }); };
/** Geiger-like clicks for hot and cold. */
export const geiger = (): void => noise({ d: 0.018, g: 0.25, f: 3800, q: 2 });
/** A short beep that comes from where something is, for headphones. */
export const locate = (rel: number, near: number): void => tone({ f: 700 + near * 700, d: 0.12, g: 0.12, w: 'triangle', pan: Math.sin((rel * Math.PI) / 180) });
export const audio = ac;
