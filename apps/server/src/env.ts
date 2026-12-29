import { resolve } from 'node:path';

const e = process.env;
export interface Env {
  port: number; host: string; data: string; url: string; web: string; prod: boolean; version: string;
  groqKey: string; groqBase: string; googleId: string; googleSecret: string; scheme: string; admins: string[];
  /** bytes that ping photos and recordings may take in all; the oldest leave first */
  mediaMax: number;
}
export const env = (over: Partial<Env> = {}): Env => ({
  port: Number(e.PORT ?? 8787), host: e.HOST ?? '0.0.0.0', data: resolve(e.DATA_DIR ?? '.data'), url: (e.PUBLIC_URL ?? `http://localhost:${e.PORT ?? 8787}`).replace(/\/$/, ''), web: resolve(e.WEB_DIR ?? '../mobile/dist'),
  prod: e.NODE_ENV === 'production', version: e.APP_VERSION ?? 'dev', groqKey: e.GROQ_API_KEY ?? '', groqBase: e.GROQ_BASE_URL ?? 'https://api.groq.com/openai/v1', googleId: e.GOOGLE_CLIENT_ID ?? '', googleSecret: e.GOOGLE_CLIENT_SECRET ?? '',
  mediaMax: Number(e.MEDIA_MAX_MB ?? 2000) * 1e6, scheme: 'io.github.vicstyless.sigilo', admins: (e.ADMIN_TAGS ?? '').split(',').map((s) => s.trim()).filter(Boolean), ...over,
});
