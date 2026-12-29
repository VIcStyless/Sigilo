import { clamp, toLL, toXY, type LngLat } from './geo.ts';

/** What a phone reports. Everything but position, accuracy and time is optional. */
export interface RawFix {
  lat: number; lng: number;
  /** 68 % accuracy radius in metres. */
  acc: number;
  /** Epoch ms, already in server time. */
  t: number;
  alt?: number | null; altAcc?: number | null;
  /** `alt` is above the ellipsoid, as satellites measure it, and not above the sea. */
  ell?: boolean;
  spd?: number | null; hdg?: number | null;
  /** Air pressure, hPa. */
  baro?: number | null;
  /** Accelerometer says the phone is at rest. */
  still?: boolean;
  /** Reported by the operating system as a simulated position. */
  mock?: boolean;
}
export interface Fix {
  lat: number; lng: number; acc: number;
  /** error the phone itself admits, smoothed. Averaging removes noise, never the bias of the whole sky view. */
  err: number;
  spd: number; hdg: number | null; t: number; still: boolean;
}
export type Quality = 'good' | 'fair' | 'poor' | 'lost';

/** Constant-velocity Kalman filter state, plain JSON so a match survives a server restart. */
export interface GpsState {
  o: LngLat; x: number; y: number; vx: number; vy: number;
  /** position variance, position/velocity covariance, velocity variance (same for both axes) */
  p: number; c: number; v: number;
  t: number; still: boolean; hdg: number | null;
  /** run of rejected fixes that agree with each other: a real relocation in the making */
  rej: { x: number; y: number; t0: number; n: number } | null;
  jumps: number; mocks: number;
  /** accepted fixes so far, and how many of the latest ones were at rest */
  n: number; rest: number;
  /** smoothed accuracy as reported by the phone */
  err: number;
}

/** Faster than this between two fixes is a GPS jump unless several fixes agree. */
export const MAX_SPEED = 14;
const SIGMA = 1.515; // 68 % radius of a 2D gaussian, in sigmas

const start = (f: RawFix): GpsState => ({
  o: [f.lng, f.lat], x: 0, y: 0, vx: 0, vy: 0, p: (Math.max(f.acc, 3) / SIGMA) ** 2, c: 0, v: 4,
  t: f.t, still: !!f.still, hdg: f.hdg ?? null, rej: null, jumps: 0, mocks: f.mock ? 1 : 0, n: 1, rest: 0, err: f.acc,
});

export const validFix = (f: RawFix): boolean =>
  Number.isFinite(f.lat) && Number.isFinite(f.lng) && Math.abs(f.lat) <= 85 && Math.abs(f.lng) <= 180 &&
  Number.isFinite(f.acc) && f.acc > 0 && f.acc <= 5000 && Number.isFinite(f.t) && !(f.lat === 0 && f.lng === 0);

export interface GpsResult { s: GpsState; accepted: boolean; relocated: boolean }

/** Feeds one fix. Impossible jumps are held back until enough later fixes confirm them. */
export function gpsUpdate(prev: GpsState | null, f: RawFix, maxSpeed = MAX_SPEED): GpsResult {
  if (!prev) return { s: start(f), accepted: true, relocated: false };
  const dt = (f.t - prev.t) / 1000;
  if (dt <= 0.05) return { s: prev, accepted: false, relocated: false }; // duplicate or late packet
  if (dt > 180) {
    return { s: { ...start(f), jumps: prev.jumps, mocks: prev.mocks + (f.mock ? 1 : 0) }, accepted: true, relocated: true };
  }
  const s: GpsState = { ...prev, mocks: prev.mocks + (f.mock ? 1 : 0) };
  // A phone held steady on a bus shakes as little as one on a table, but its speed gives it away.
  const still = f.still === true && !(f.spd != null && f.spd > 1.2 && f.acc <= 30);

  // predict
  if (still) { s.vx = 0; s.vy = 0; s.c = 0; s.v = 0.05; }
  const q = still ? 0.02 : 1.6;
  const move = Math.min(dt, 4);
  s.x += s.vx * move; s.y += s.vy * move;
  if (dt > 4) { const k = Math.exp(-(dt - 4) / 4); s.vx *= k; s.vy *= k; }
  s.p += 2 * dt * s.c + dt * dt * s.v + (q * q * dt ** 3) / 3;
  s.c += dt * s.v + (q * q * dt * dt) / 2;
  s.v = Math.min(s.v + q * q * dt, 40);

  // gate
  const z = toXY(s.o, [f.lng, f.lat]);
  const dx = z.x - s.x, dy = z.y - s.y, d = Math.hypot(dx, dy);
  // GPS errors at rest are correlated: average the first fixes evenly, then hold the position firmly.
  s.rest = still ? prev.rest + 1 : 0;
  const noise = (Math.max(f.acc, 3) / SIGMA) ** 2 * (still ? clamp(s.rest / 5, 1, 8) : 1);
  const S = s.p + noise;
  const reach = maxSpeed * dt + 2.5 * Math.sqrt(S) + 5;
  const settled = prev.n >= 8;
  const drift = still && settled && d > Math.max(12, 2 * f.acc);
  if (d > reach || drift || (d * d) / S > 30) {
    const r = prev.rej;
    const same = r && Math.hypot(z.x - r.x, z.y - r.y) < Math.max(25, f.acc) + maxSpeed * dt;
    const rej = same ? { x: z.x, y: z.y, t0: r.t0, n: r.n + 1 } : { x: z.x, y: z.y, t0: f.t, n: 1 };
    const need = still && settled ? { n: 6, ms: 15_000, acc: 30 } : { n: 3, ms: 2500, acc: 120 };
    if (rej.n >= need.n && f.t - rej.t0 >= need.ms && f.acc <= need.acc) {
      return { s: { ...start(f), jumps: s.jumps, mocks: s.mocks }, accepted: true, relocated: true };
    }
    // Keep the last trusted position, admit growing doubt.
    return {
      s: { ...prev, t: f.t, p: Math.min(prev.p + (still ? 0.2 : 9) * dt, 2500), vx: prev.vx * 0.5, vy: prev.vy * 0.5, rej, jumps: s.jumps + 1, mocks: s.mocks, still },
      accepted: false, relocated: false,
    };
  }

  // correct
  const kp = s.p / S, kv = s.c / S;
  s.x += kp * dx; s.y += kp * dy; s.vx += kv * dx; s.vy += kv * dy;
  s.v = Math.max(s.v - kv * s.c, 0.01); s.c *= 1 - kp; s.p *= 1 - kp;
  if (!still && f.spd != null && f.spd >= 0 && f.acc <= 40) {
    // Doppler speed is far more accurate than differencing positions.
    const h = f.hdg != null && f.spd > 0.6 ? (f.hdg * Math.PI) / 180 : null;
    if (h != null) { s.vx += 0.5 * (Math.sin(h) * f.spd - s.vx); s.vy += 0.5 * (Math.cos(h) * f.spd - s.vy); }
    else if (f.spd < 0.4) { s.vx *= 0.4; s.vy *= 0.4; }
  }
  const speed = Math.hypot(s.vx, s.vy);
  if (speed > maxSpeed) { s.vx *= maxSpeed / speed; s.vy *= maxSpeed / speed; }
  if (speed > 0.7) s.hdg = ((Math.atan2(s.vx, s.vy) * 180) / Math.PI + 360) % 360;
  s.t = f.t; s.still = still; s.rej = null; s.n = prev.n + 1; s.err = prev.err + 0.3 * (f.acc - prev.err);
  if (Math.hypot(s.x, s.y) > 3000) { s.o = toLL(s.o, s); s.x = 0; s.y = 0; }
  return { s, accepted: true, relocated: false };
}

/** Position now, sliding along the current velocity for at most two seconds. */
export function gpsAt(s: GpsState, now = s.t): Fix {
  const dt = clamp((now - s.t) / 1000, 0, 2);
  const [lng, lat] = toLL(s.o, { x: s.x + s.vx * dt, y: s.y + s.vy * dt });
  return { lat, lng, acc: Math.max(2, Math.sqrt(s.p) * SIGMA, s.err * 0.6), err: s.err, spd: Math.hypot(s.vx, s.vy), hdg: s.hdg, t: s.t, still: s.still };
}
export function quality(f: Pick<Fix, 'acc' | 't'> | null | undefined, now: number): Quality {
  if (!f || now - f.t > 25_000) return 'lost';
  return f.acc <= 14 && now - f.t < 12_000 ? 'good' : f.acc <= 40 ? 'fair' : 'poor';
}
/**
 * Distance that is certain once both GPS errors are discounted. Rules that punish or reward
 * use this, so doubt always favours the player who would lose.
 */
export const sureGap = (d: number, accA: number, accB: number): number =>
  Math.max(0, d - Math.min(18, 0.6 * Math.hypot(accA, accB)));
