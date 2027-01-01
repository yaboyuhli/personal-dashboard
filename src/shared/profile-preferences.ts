export const appearances = ['system', 'light', 'dark'] as const;
export const motions = ['calm', 'lively', 'off'] as const;

export type ProfilePreferences = {
  appearance: typeof appearances[number];
  startPage: string;
  motion: typeof motions[number];
};

export const defaultPreferences: Readonly<ProfilePreferences> = {
  appearance: 'system',
  startPage: 'home',
  motion: 'calm',
};
