import { App } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import { Capacitor, registerPlugin, SystemBars, SystemBarsStyle, type PluginListenerHandle } from '@capacitor/core';
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';
import { Preferences } from '@capacitor/preferences';
import { Share } from '@capacitor/share';
import { SplashScreen } from '@capacitor/splash-screen';
import type { Haptic, RawFix } from '@sigilo/core';

/** The phone's own side: positions with the screen off, sensors, voice. See packages/tracker. */
export interface TrackerPlugin {
  start(o: { url: string; key: string; title: string; text: string; channel: string; lang: string; voice: boolean }): Promise<{ precise: boolean }>;
  stop(): Promise<void>;
  /** One position now, outside a match. */
  here(): Promise<{ lat: number; lng: number; acc: number }>;
  status(): Promise<{ on: boolean; perm: 'granted' | 'coarse' | 'denied' | 'prompt'; battery: boolean; gps: boolean; baro: boolean; notify: boolean }>;
  /** settings: the phone's location switch. battery: the app's own page, where the limit is. */
  ask(o: { what: 'location' | 'battery' | 'notify' | 'settings' }): Promise<{ perm: string }>;
  heading(o: { on: boolean }): Promise<void>;
  speak(o: { text: string; lang: string }): Promise<void>;
  hush(): Promise<void>;
  /** One notification per `id`; the same `key` is never shown twice. */
  note(o: { title: string; text: string; id: string; key: string }): Promise<void>;
  awake(o: { on: boolean }): Promise<void>;
  /** Where to ask for unread messages with the app closed. An empty session stops it. */
  inbox(o: { url: string; tok: string; lang: string }): Promise<void>;
  addListener(e: 'fix', f: (x: RawFix) => void): Promise<PluginListenerHandle>;
  addListener(e: 'heading', f: (x: { h: number; pitch: number; roll: number; acc: number; m?: number[] }) => void): Promise<PluginListenerHandle>;
}
export const isNative = Capacitor.isNativePlatform();
export const platform = Capacitor.getPlatform() as 'android' | 'ios' | 'web';
export const Tracker = registerPlugin<TrackerPlugin>('Tracker');
export const hasTracker = isNative && Capacitor.isPluginAvailable('Tracker');
/** With the app off screen, the phone's own service warns, speaks and buzzes: this side keeps quiet. */
export const pocketed = (): boolean => hasTracker && document.visibilityState !== 'visible';

/* ---------- storage ---------- */
export async function load(k: string): Promise<string | null> { try { return isNative ? (await Preferences.get({ key: k })).value : localStorage.getItem(k); } catch { return null; } }
export async function save(k: string, v: string | null): Promise<void> { try { if (isNative) await (v == null ? Preferences.remove({ key: k }) : Preferences.set({ key: k, value: v })); else if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* private mode */ } }

/* ---------- feel ---------- */
let feel = true; export const setFeel = (on: boolean): void => { feel = on; };
const PAT: Record<Haptic, number[]> = { light: [12], heavy: [40], double: [30, 70, 30], long: [180], alarm: [120, 80, 120, 80, 200] };
export function buzz(k: Haptic): void {
  if (!feel) return;
  if (!isNative) { navigator.vibrate?.(PAT[k]); return; }
  const go = k === 'light' ? Haptics.impact({ style: ImpactStyle.Light }) : k === 'heavy' ? Haptics.impact({ style: ImpactStyle.Heavy }) : k === 'double' ? Haptics.notification({ type: NotificationType.Warning }) : k === 'long' ? Haptics.vibrate({ duration: 250 }) : Haptics.notification({ type: NotificationType.Error }).then(() => Haptics.vibrate({ duration: 400 }));
  void go.catch(() => {});
}
/** One soft tap of the heartbeat. */
export const beatTap = (hard: boolean): void => { if (feel) { if (isNative) void Haptics.impact({ style: hard ? ImpactStyle.Medium : ImpactStyle.Light }).catch(() => {}); else navigator.vibrate?.(hard ? 28 : 14); } };

/* ---------- sharing, links and system ---------- */
export async function share(o: { title: string; text: string; url?: string }): Promise<boolean> {
  try { if (isNative) { await Share.share(o); return true; } if (navigator.share) { await navigator.share(o); return true; } } catch (e) { if ((e as Error).name === 'AbortError' || /cancel/i.test(String(e))) return true; }
  return copy(`${o.text}${o.url ? ` ${o.url}` : ''}`).then(() => false);
}
export async function copy(s: string): Promise<boolean> { try { await navigator.clipboard.writeText(s); return true; } catch { const a = document.createElement('textarea'); a.value = s; document.body.append(a); a.select(); const ok = document.execCommand('copy'); a.remove(); return ok; } }
export async function openPage(url: string): Promise<void> { if (isNative) await Browser.open({ url, toolbarColor: '#070b0a' }); else location.href = url; }
export const closePage = (): void => { if (isNative) void Browser.close().catch(() => {}); };
export function onLink(f: (url: string) => void): void { if (!isNative) return; void App.addListener('appUrlOpen', (e) => f(e.url)); void App.getLaunchUrl().then((u) => { if (u?.url) f(u.url); }); }
const backs: (() => boolean)[] = [];
/** The newest handler that returns true keeps the press; with none, the app goes to the background. */
export function onBack(f: () => boolean): () => void { backs.push(f); return () => { const i = backs.lastIndexOf(f); if (i >= 0) backs.splice(i, 1); }; }
export const goBack = (): boolean => { for (let i = backs.length - 1; i >= 0; i--) if (backs[i]!()) return true; return false; };
if (isNative) void App.addListener('backButton', () => { if (!goBack()) void App.minimizeApp(); });
export function onVisible(f: (on: boolean) => void): () => void { const h = (): void => f(document.visibilityState === 'visible'); document.addEventListener('visibilitychange', h); return () => document.removeEventListener('visibilitychange', h); }
/** Dark icons over the daylight theme, light ones over the night. */
export const barStyle = (light: boolean): void => { if (isNative) void SystemBars.setStyle({ style: light ? SystemBarsStyle.Light : SystemBarsStyle.Dark }).catch(() => {}); };
export const ready = (): void => { if (isNative) void SplashScreen.hide().catch(() => {}); };

let lock: WakeLockSentinel | null = null, want = false;
const relock = async (): Promise<void> => { if (!want || document.visibilityState !== 'visible' || lock) return; try { lock = await navigator.wakeLock.request('screen'); lock.addEventListener('release', () => { lock = null; }); } catch { /* not supported */ } };
export function awake(on: boolean): void { want = on; if (hasTracker) { void Tracker.awake({ on }).catch(() => {}); return; } if (on) void relock(); else { void lock?.release(); lock = null; } }
document.addEventListener('visibilitychange', () => void relock());

/* ---------- voice ---------- */
export function speak(text: string, lang: string): void { if (hasTracker) { void Tracker.speak({ text, lang }).catch(() => {}); return; } try { const u = new SpeechSynthesisUtterance(text); u.lang = lang === 'es' ? 'es-ES' : 'en-GB'; u.rate = 1.08; speechSynthesis.speak(u); } catch { /* no voice */ } }
export function hush(): void { if (hasTracker) void Tracker.hush().catch(() => {}); else try { speechSynthesis.cancel(); } catch { /* no voice */ } }
