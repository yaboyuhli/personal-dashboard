export const appearances = ['system', 'light', 'dark'] as const;
export const motions = ['calm', 'lively', 'off'] as const;
export type Motion = typeof motions[number];

export const seeThroughPlaces = ['sidebar', 'assistant', 'pages', 'widgets'] as const;
export type SeeThroughPlace = typeof seeThroughPlaces[number];

export const assistantPlaces = ['side', 'bottom'] as const;
export type AssistantPlace = typeof assistantPlaces[number];

export type AssistantDock = {
  assistantPlace?: AssistantPlace;
  assistantSideWidth?: number;
  assistantBottomHeight?: number;
};

export function assistantSizeLimits(place: AssistantPlace, available: number) {
  const bottom = place === 'bottom';
  const pageMinimum = bottom ? 160 : 320;
  const max = Math.max(0, Math.floor(available) - pageMinimum);
  return { min: Math.min(bottom ? 240 : 312, max), max, usual: bottom ? 320 : 384 };
}

export function clampAssistantSize(size: number, { min, max }: { min: number; max: number }) {
  return Math.min(max, Math.max(min, Math.round(size)));
}

export type ProfilePreferences = AssistantDock & {
  appearance: typeof appearances[number];
  startPage: string;
  motion: Motion;
  seeThrough?: number;
  seeThroughPlaces?: SeeThroughPlace[];
};

export const defaultPreferences: Readonly<ProfilePreferences> = {
  appearance: 'system',
  startPage: 'home',
  motion: 'calm',
};
