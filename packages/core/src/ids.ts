/** Text in every language the game ships with. */
export interface L10n { es: string; en: string }
export type Lang = keyof L10n;
export const t = (es: string, en: string): L10n => ({ es, en });

export const MODE_IDS = [
  'classic', 'infection', 'jail', 'freeze', 'flag', 'assassin', 'bomb', 'mrx', 'sardines', 'mystery', 'meteor',
  'hotcold', 'extraction', 'witness', 'mole', 'vip', 'gold', 'summit', 'operator', 'redlight', 'silence', 'royale',
] as const;
export type ModeId = (typeof MODE_IDS)[number];

export const ITEM_IDS = [
  // hunters
  'scan', 'drone', 'track', 'ghost', 'mine', 'glue', 'nuke', 'deadzone', 'zonemove', 'blackout', 'clones', 'thermal', 'snapshot',
  // hiders
  'camo', 'decoy', 'shield', 'freeze', 'undercover', 'smoke', 'gut', 'secondlife', 'swap', 'falsetrail', 'emp', 'jam', 'oracle',
  // anyone
  'airdrop', 'magnet', 'boost', 'xray',
] as const;
export type ItemId = (typeof ITEM_IDS)[number];

export type Team = 'hunter' | 'hider' | 'red' | 'blue' | 'solo' | 'spectator';
export type Status = 'active' | 'frozen' | 'jailed' | 'safe' | 'out';
export const TAG_METHODS = ['near', 'pin', 'qr', 'bump', 'photo', 'self'] as const;
export type TagMethod = (typeof TAG_METHODS)[number] | 'auto';
