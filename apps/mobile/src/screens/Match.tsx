import { useEffect, type ReactNode } from 'react';
import { useCams, useMatchMap, useSenses, useStill, stopCam } from '../game/hooks.ts';
import { useStore } from '../lib/store.ts';
import { Weather } from '../map/Weather.tsx';
import { stage } from '../map/host.ts';
import { Ended } from './match/Ended.tsx';
import { Hud } from './match/Hud.tsx';
import { Lobby } from './match/Lobby.tsx';
import { useRecording } from './match/Rec.tsx';

const NONE = {};
export function Match(): ReactNode {
  const v = useStore((s) => s.view)!, cams = useStore((s) => s.cams); useSenses(v); useStill(v); useRecording(v);
  useCams(v.phase === 'playing' || v.phase === 'hiding' ? Object.keys(cams).filter((id) => id !== v.me.id).slice(0, 6) : []); useEffect(() => stopCam, []); useEffect(() => { if (v.phase === 'ended' || !v.cfg.camera) stopCam(); }, [v.phase, v.cfg.camera]);
  useEffect(() => () => { stage()?.setFollow(false); }, []); useMatchMap(v, NONE, v.phase === 'lobby');
  return <><Weather at={v.area} />{v.phase === 'lobby' ? <Lobby v={v} /> : v.phase === 'ended' ? <Ended v={v} /> : <Hud v={v} />}</>;
}
