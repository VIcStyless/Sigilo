// Nobody confirms the address by email when an account is created, so a slip is caught here, while typing.
const KNOWN = 'gmail.com hotmail.com hotmail.es outlook.com outlook.es yahoo.com yahoo.es ymail.com icloud.com live.com email.com mail.com proton.me protonmail.com telefonica.net movistar.es orange.es'.split(' ');
export const okMail = (x: string): boolean => /^[^\s@]+@[^\s@]+\.[^\s@.]{2,}$/.test(x.trim());
/** How many slips there are between two words: a letter missing, added, changed or swapped with the next one. */
function slips(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => Array.from({ length: b.length + 1 }, (_, j) => (i && j ? 0 : i + j)));
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
    d[i]![j] = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + Number(a[i - 1] !== b[j - 1]));
    if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i]![j] = Math.min(d[i]![j]!, d[i - 2]![j - 2]! + 1);
  }
  return d[a.length]![b.length]!;
}
/** The address that was probably meant: vega@gmial.com, vega@gmail.es, vega@hotmail.con… */
export function suggest(x: string): string | null {
  const m = /^([^\s@]+)@([^\s@]+)$/.exec(x.trim().toLowerCase()); if (!m) return null; const [, who = '', at = ''] = m; if (KNOWN.includes(at) || !at.includes('.')) return null;
  if (at.startsWith('gmail.')) return `${who}@gmail.com`;
  const [best, n] = KNOWN.filter((k) => k.length > 7).map((k) => [k, slips(at, k)] as const).reduce((p, q) => (q[1] < p[1] ? q : p)); return n <= (best.length > 9 ? 2 : 1) ? `${who}@${best}` : null;
}
