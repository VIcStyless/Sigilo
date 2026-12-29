import { useState, type ReactNode } from 'react';
import { L } from '../lib/i18n.ts';
import { post } from '../lib/net.ts';
import { toast, tryIt } from '../lib/store.ts';
import { Btn, Chip, Sheet } from './kit.tsx';

const KINDS: [string, string, string][] = [['abuse', 'Insultos o acoso', 'Insults or harassment'], ['cheat', 'Hace trampas', 'Cheating'], ['danger', 'Pone a alguien en peligro', 'Puts someone in danger'], ['sexual', 'Contenido sexual', 'Sexual content'], ['underage', 'Es menor de 14 años', 'Under 14'], ['spam', 'Spam', 'Spam'], ['other', 'Otra cosa', 'Something else']];
export function ReportSheet({ target, refer, onClose }: { target?: string; refer?: string; onClose: () => void }): ReactNode {
  const [k, setK] = useState<string | null>(null), [x, setX] = useState(''); return <Sheet title={L('Denunciar', 'Report')} onClose={onClose} foot={<Btn full kind="main" disabled={!k} onClick={async () => { if (await tryIt(() => post('/api/reports', { target, kind: k, ref: refer, x }))) { toast(L('Gracias. Lo revisará una persona.', 'Thank you. A person will review it.'), 'good'); onClose(); } }}>{L('Enviar', 'Send')}</Btn>}><p className="dim small" style={{ marginBottom: 12 }}>{L('No le diremos quién ha sido.', 'We will not say who reported it.')}</p><div className="row wrap g6">{KINDS.map(([id, es, en]) => <Chip key={id} on={k === id} onClick={() => setK(id)}>{L(es, en)}</Chip>)}</div><textarea className="input" style={{ marginTop: 14, minHeight: 100, resize: 'none' }} maxLength={1000} value={x} placeholder={L('Qué ha pasado (opcional)', 'What happened (optional)')} onChange={(e) => setX(e.target.value)} /></Sheet>;
}
