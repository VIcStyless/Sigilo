import { REPO } from '../privacy.ts';
import { isNative, openPage, platform } from './native.ts';

/** Always the last published version: the name of the file never changes. */
const APK = `${REPO}/releases/latest/download/Sigilo.apk`, NEWS = `${REPO}/releases/latest`;
/** Which phone is showing the website, when it is a phone. */
export const webOn: 'android' | 'ios' | null = isNative ? null : /Android/.test(navigator.userAgent) ? 'android' : /iPhone|iPad/.test(navigator.userAgent) ? 'ios' : null;
export const getApp = (): Promise<void> => openPage(webOn === 'android' || platform === 'android' ? APK : NEWS);

/** The same invitation, inside the app. Android does it by itself; an iPhone needs to be told. */
let came = '';
export const cameBy = (path: string): void => { came = path; };
export const canOpenApp = (): boolean => webOn === 'ios' && came !== '';
export const openInApp = (): void => { location.href = `io.github.vicstyless.sigilo:/${came}`; };

/** Is version `a` later than `b`? Anything that is not a version, like "dev", never is. */
export const later = (a: string, b: string): boolean => { const n = (x: string): number[] => (/^\d+\.\d+\.\d+$/.test(x) ? x.split('.').map(Number) : []), p = n(a), q = n(b); if (!p.length || !q.length) return false; const i = p.findIndex((v, k) => v !== q[k]); return i >= 0 && p[i]! > q[i]!; };
