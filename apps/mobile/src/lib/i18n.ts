import type { L10n, Lang } from '@sigilo/core';

const guess = (): Lang => { try { const s = localStorage.getItem('lang'); if (s === 'es' || s === 'en') return s; } catch { /* storage can be blocked */ } return /^(es|ca|gl|eu)/i.test(navigator.language) ? 'es' : 'en'; };
let lang: Lang = guess();
export const getLang = (): Lang => lang;
export function setLang(l: Lang): void { lang = l; document.documentElement.lang = l; try { localStorage.setItem('lang', l); } catch { /* ignored */ } }
/** Picks the text for the current language. */
export const L = (es: string, en: string): string => (lang === 'es' ? es : en);
export const X = (t: L10n | undefined): string => t?.[lang] ?? '';
export const num = (n: number, d = 0): string => n.toLocaleString(lang === 'es' ? 'es-ES' : 'en-GB', { maximumFractionDigits: d, minimumFractionDigits: 0 });
export const clock = (ms: number): string => { const s = Math.max(0, Math.ceil(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), p = (n: number): string => String(n).padStart(2, '0'); return h ? `${h}:${p(m)}:${p(s % 60)}` : `${m}:${p(s % 60)}`; };
/** 1st, 2nd, 3rd. */
export const nth = (n: number): string => (lang === 'es' ? `${n}.º` : `${n}${n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`);
export const metres = (m: number): string => (m >= 1000 ? `${num(m / 1000, m >= 10_000 ? 0 : 1)} km` : `${Math.round(m)} m`);
export const span = (sec: number): string => { const h = Math.floor(sec / 3600), m = Math.round((sec % 3600) / 60); return h ? `${h} h${m ? ` ${m} min` : ''}` : sec < 60 ? `${Math.round(sec)} s` : `${m} min`; };
export function ago(t: number, now = Date.now()): string {
  const s = Math.max(0, (now - t) / 1000); if (s < 60) return L('ahora', 'now'); if (s < 3600) return L(`hace ${Math.floor(s / 60)} min`, `${Math.floor(s / 60)} min ago`);
  const d = new Date(t), today = new Date(now); if (d.toDateString() === today.toDateString()) return hour(t); return s < 6 * 86_400 ? d.toLocaleDateString(lang, { weekday: 'short' }) : d.toLocaleDateString(lang, { day: 'numeric', month: 'short' });
}
export const hour = (t: number): string => new Date(t).toLocaleTimeString(lang, { hour: '2-digit', minute: '2-digit' });
export const day = (t: number): string => new Date(t).toLocaleDateString(lang, { weekday: 'long', day: 'numeric', month: 'long' });

const ERR: Record<string, L10n> = {
  offline: { es: 'Sin conexión. Lo reintento solo.', en: 'No connection. Retrying on its own.' }, server: { es: 'El servidor ha fallado. Prueba otra vez.', en: 'The server failed. Try again.' }, slow: { es: 'Vas muy rápido. Espera unos segundos.', en: 'Too fast. Wait a few seconds.' },
  name: { es: 'Usa entre 3 y 24 letras, números o espacios.', en: 'Use 3 to 24 letters, numbers or spaces.' }, age: { es: 'Sigilo es para mayores de 14 años.', en: 'Sigilo is for people aged 14 and over.' }, code: { es: 'Esa clave no corresponde a ninguna cuenta.', en: 'That key matches no account.' },
  mail: { es: 'Escribe un correo válido, por ejemplo vega@gmail.com.', en: 'Enter a valid email, for example vega@gmail.com.' }, taken: { es: 'Ya hay una cuenta con ese correo. Entra con ella o usa otro.', en: 'There is already an account with that email. Sign in to it or use another one.' }, pass: { es: 'Tiene que tener 8 caracteres o más.', en: 'It must have 8 characters or more.' }, weak: { es: 'Es de las primeras que probaría cualquiera. Elige otra.', en: 'It is one of the first that anybody would try. Choose another one.' },
  login: { es: 'El correo o la contraseña no son correctos.', en: 'The email or the password is wrong.' }, tries: { es: 'Demasiados intentos. Espera un minuto y prueba otra vez.', en: 'Too many attempts. Wait a minute and try again.' }, otp: { es: 'Ese código no vale o ha caducado.', en: 'That code is wrong or has expired.' }, post: { es: 'Este servidor no puede enviar correos. Usa tu clave de recuperación.', en: 'This server cannot send emails. Use your recovery key.' },
  room: { es: 'No hay ninguna partida con ese código.', en: 'No match with that code.' }, full: { es: 'La sala está llena.', en: 'The room is full.' }, banned: { es: 'No puedes entrar aquí.', en: 'You cannot enter here.' }, auth: { es: 'Tu sesión ha terminado. Entra de nuevo.', en: 'Your session ended. Sign in again.' },
  cores: { es: 'No te llegan los Núcleos.', en: 'Not enough Cores.' }, owned: { es: 'Ya lo tienes.', en: 'You already own it.' }, friend: { es: 'Primero tenéis que ser amigos.', en: 'You need to be friends first.' }, blocked: { es: 'No es posible con esta persona.', en: 'Not possible with this person.' }, muted: { es: 'Tienes el chat en pausa por una denuncia.', en: 'Your chat is paused after a report.' },
  perm: { es: 'No tienes permiso para eso.', en: 'You are not allowed to do that.' }, big: { es: 'El archivo es demasiado grande.', en: 'The file is too large.' }, media: { es: 'Ese archivo no sirve.', en: 'That file cannot be used.' }, quota: { es: 'Has llenado tu espacio de archivos.', en: 'Your file space is full.' }, expired: { es: 'Ha caducado.', en: 'It has expired.' },
  invite: { es: 'Esa invitación no vale.', en: 'That invitation is not valid.' }, limit: { es: 'Has llegado al límite.', en: 'You reached the limit.' }, owner: { es: 'Quien creó la comunidad no puede salir. Pásala o bórrala.', en: 'The owner cannot leave. Transfer or delete it.' },
  ai: { es: 'La IA no está disponible ahora.', en: 'AI is not available right now.' }, weather: { es: 'No hay datos del tiempo.', en: 'No weather data.' }, update: { es: 'Actualiza la app para seguir jugando.', en: 'Update the app to keep playing.' },
  self: { es: 'Esa cuenta es la tuya.', en: 'That is your own account.' }, bad: { es: 'Hay un dato que no vale.', en: 'Something is not valid.' }, off: { es: 'El anfitrión lo ha desactivado.', en: 'The host turned this off.' }, message: { es: 'Ese mensaje ya no está.', en: 'That message is gone.' }, user: { es: 'No encuentro a esa persona.', en: 'I cannot find that person.' },
};
export const errText = (tag: string): string => X(ERR[tag]) || L('Algo ha fallado. Prueba otra vez.', 'Something went wrong. Try again.');
