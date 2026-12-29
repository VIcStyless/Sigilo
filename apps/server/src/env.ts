import { resolve } from 'node:path';
import pkg from '../package.json' with { type: 'json' };

const e = process.env;
export interface Env {
  port: number; host: string; data: string; url: string; web: string; prod: boolean; version: string;
  groqKey: string; groqBase: string; googleId: string; googleSecret: string; scheme: string; admins: string[];
  /** bytes that ping photos and recordings may take in all; the oldest leave first */
  mediaMax: number;
  /** the machine sleeps when nobody is connected (Fly) */
  sleeps: boolean;
  /** fingerprints of the certificates that sign the Android app, so its links open in it */
  certs: string[];
  /** the header where the proxy in front writes who is calling; empty when there is none */
  ipHeader: string;
}
export const env = (over: Partial<Env> = {}): Env => ({
  port: Number(e.PORT ?? 8787), host: e.HOST ?? '0.0.0.0', data: resolve(e.DATA_DIR ?? '.data'), url: (e.PUBLIC_URL ?? `http://localhost:${e.PORT ?? 8787}`).replace(/\/$/, ''), web: resolve(e.WEB_DIR ?? '../mobile/dist'),
  prod: e.NODE_ENV === 'production', version: pkg.version, groqKey: e.GROQ_API_KEY ?? '', groqBase: e.GROQ_BASE_URL ?? 'https://api.groq.com/openai/v1', googleId: e.GOOGLE_CLIENT_ID ?? '', googleSecret: e.GOOGLE_CLIENT_SECRET ?? '',
  mediaMax: Number(e.MEDIA_MAX_MB ?? 2000) * 1e6, scheme: 'io.github.vicstyless.sigilo', sleeps: !!e.FLY_APP_NAME, ipHeader: (e.IP_HEADER ?? (e.FLY_APP_NAME ? 'fly-client-ip' : '')).toLowerCase(),
  certs: (e.ANDROID_CERTS ?? '1C:F0:FC:6A:81:D5:65:9D:E2:96:16:82:6C:7C:AA:8B:58:7A:3C:36:3E:A6:26:F0:99:67:3F:31:9B:10:77:C1').split(',').map((s) => s.trim()).filter(Boolean), admins: (e.ADMIN_TAGS ?? '').split(',').map((s) => s.trim()).filter(Boolean), ...over,
});
