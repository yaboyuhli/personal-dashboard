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
}, async address => {
  if (address === 'https://words.example.org/today') {
    return { status: 200, data: [{ q: 'A text from the test service.', a: 'Test Author' }] };
  }
  if (/^https:\/\/www\.thaqalayn-api\.net\/api\/v2\/Nahj-al-Balagha-Radi\/\d+$/.test(address)) {
    return {
      status: 200,
      data: {
        englishText: 'Patience is of two kinds: patience over what pains you, and patience against what you covet.',
        arabicText: 'الصبر صبران',
        book: 'Nahj al-Balagha',
        volume: '',
        translator: 'Askari Jafari',
        author: 'Imam Ali',
        majlisiGrading: '',
      },
    };
  }
  throw new Error('Unknown test source.');
});
