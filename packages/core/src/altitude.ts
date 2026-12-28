import type { RawFix } from './gps.ts';

/**
 * Altitude fusion. The barometer sees a single step of a staircase but drifts with the weather;
 * GPS altitude is absolute but noisy. Every phone keeps one offset between both, fixed when the
 * group calibrates together, so differences between players stay accurate for the whole match.
 */
export interface AltState {
  /** offset that turns barometric height into metres above sea level */
  b: number | null; bs: number;
  alt: number | null; sig: number; t: number; baro: boolean;
}
export const newAlt = (): AltState => ({ b: null, bs: 60, alt: null, sig: 60, t: 0, baro: false });

export const baroHeight = (hPa: number): number => 44330.77 * (1 - (hPa / 1013.25) ** 0.190263);
const okBaro = (p: number | null | undefined): p is number => p != null && p > 600 && p < 1100;

export function altUpdate(s: AltState, f: Pick<RawFix, 'alt' | 'altAcc' | 'baro' | 't'>): AltState {
  const gps = f.alt != null && Number.isFinite(f.alt) && Math.abs(f.alt) < 9000 ? f.alt : null;
  const gs = Math.max(4, (f.altAcc ?? 12) * 1.5);
  if (okBaro(f.baro)) {
    const h = baroHeight(f.baro);
    let { b, bs } = s;
    if (b == null) { b = gps != null ? gps - h : 0; bs = gps != null ? gs : 60; }
    else if (gps != null && bs > 1.5) {
      const k = (bs * bs) / (bs * bs + gs * gs * 9); // GPS altitude errors are correlated: trust it slowly
      b += k * (gps - h - b); bs = Math.max(3, bs * Math.sqrt(1 - k));
    }
    return { b, bs, alt: h + b, sig: Math.hypot(bs, 0.5), t: f.t, baro: true };
  }
  if (gps == null) return s;
  if (s.alt == null || s.baro) return { ...s, alt: gps, sig: gs, t: f.t, baro: false };
  const k = 0.18;
  return { ...s, alt: s.alt + k * (gps - s.alt), sig: Math.max(4, s.sig + k * (gs * 0.7 - s.sig)), t: f.t };
}
/** Everyone stands together at a known height: pins the offset (1 m) or, without barometer, the GPS bias. */
export function altCalibrate(s: AltState, trueAlt: number): AltState {
  if (s.alt == null) return s;
  if (s.baro && s.b != null) return { ...s, b: s.b + trueAlt - s.alt, bs: 1, alt: trueAlt, sig: 1.1 };
  return { ...s, alt: trueAlt, sig: Math.max(4, s.sig * 0.8) };
}

export type Level = 'same' | 'other' | 'unknown';
export const FLOOR = 3.2;
/** Only answers "other" when both heights are certain enough to swear by it. */
export function sameLevel(a: AltState, b: AltState, tolerance = 2.2): Level {
  if (a.alt == null || b.alt == null) return 'unknown';
  const s = Math.hypot(a.sig, b.sig);
  if (s > 4) return 'unknown';
  return Math.abs(a.alt - b.alt) > tolerance + 1.2 * s ? 'other' : 'same';
}
/** Storeys above (or below) the reference height, or null when it would be a guess. */
export const floorOf = (s: AltState, ref: number | null): number | null =>
  s.alt == null || ref == null || s.sig > 3 ? null : Math.round((s.alt - ref) / FLOOR);
