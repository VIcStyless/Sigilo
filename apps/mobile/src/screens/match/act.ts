import { ERRORS, type Act, type ActResult } from '@sigilo/core';
import { L, X } from '../../lib/i18n.ts';
import { buzz } from '../../lib/native.ts';
import { act } from '../../lib/net.ts';
import { toast } from '../../lib/store.ts';

export const why = (r: Extract<ActResult, { ok: false }>): string => (r.err === 'wait' && r.n ? L(`Espera ${r.n} s`, `Wait ${r.n} s`) : r.err === 'credits' && r.n ? L(`Te faltan ${r.n} créditos`, `You need ${r.n} more credits`) : r.err === 'few' && r.n ? L(`Hacen falta ${r.n} jugadores`, `${r.n} players are needed`) : X(ERRORS[r.err]) || L('No se ha podido', 'It did not work'));
/** Sends an action and explains, in words, why it was refused. */
export async function doAct(a: Act, ok?: string): Promise<boolean> { const r = await act(a); if (r.ok) { if (ok) toast(ok, 'good'); return true; } buzz('light'); toast(why(r), 'warn'); return false; }
