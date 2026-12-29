import { create } from 'zustand';
import type { ModeId, Settings, Shape } from '@sigilo/core';

/** The match being set up, before it exists on the server. */
export interface Draft { mode: ModeId; area: Shape | null; cfg: Partial<Settings>; name: string; bots: number }
const fresh: Draft = { mode: 'classic', area: null, cfg: {}, name: '', bots: 0 };
export const useDraft = create<Draft>()(() => fresh);
export const newDraft = (bots: number): void => useDraft.setState({ ...fresh, bots }, true);
