export type UpdateStatus = {
  version: string;
  automatic: boolean;
  available: string | null;
  checked: boolean; // since the app was opened
};
