export const appearances = ['system', 'light', 'dark'] as const;

export type ProfilePreferences = {
  appearance: typeof appearances[number];
  startPage: string;
};

export const defaultPreferences: Readonly<ProfilePreferences> = { appearance: 'system', startPage: 'home' };
