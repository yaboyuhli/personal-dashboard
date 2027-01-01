import { GatewayError } from '../src/core/gateway.ts';
import { startDashboard } from '../src/core/main.ts';

startDashboard(new URL(/* @vite-ignore */ '../../dist/', import.meta.url), profiles => {
  Reflect.set(globalThis, 'simulateTask', async (title: string) => {
    try {
      await profiles.callTool('tasks_add', { title }, new AbortController().signal);
      return 'OK';
    } catch (error) {
      if (error instanceof GatewayError) return error.code;
      throw error;
    }
  });
});
