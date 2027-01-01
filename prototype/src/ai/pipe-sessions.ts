import { randomBytes, timingSafeEqual } from 'node:crypto';

export function pipeSessions() {
  const active = new Map<string, AbortController>();
  return {
    open() {
      const key = randomBytes(32).toString('hex');
      const controller = new AbortController();
      active.set(key, controller);
      return {
        key,
        close() {
          active.delete(key);
          controller.abort();
        },
      };
    },
    authorize(key: string) {
      const supplied = Buffer.from(key);
      for (const [candidate, controller] of active) {
        const expected = Buffer.from(candidate);
        if (supplied.length === expected.length && timingSafeEqual(supplied, expected)) {
          return controller.signal;
        }
      }
      throw new Error('Unauthorized session');
    },
  };
}
