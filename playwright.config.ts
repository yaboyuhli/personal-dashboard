import { defineConfig } from '@playwright/test';

// App windows take focus from each other, so only one may be open at a time.
export default defineConfig({ testDir: 'tests', workers: 1 });
