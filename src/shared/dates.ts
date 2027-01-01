import { z } from 'zod';

export const dueAt = z.iso.datetime({ precision: 3 });
export const dueInput = z.iso.datetime().regex(/:\d{2}:\d{2}(?:\.\d{1,3})?Z$/)
  .transform(value => new Date(value).toISOString());

export const dueFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

export function compactTime(locale?: string) {
  const full = new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit' });
  const { locale: resolved, hour12, hourCycle, numberingSystem } = full.resolvedOptions();
  const hour = new Intl.DateTimeFormat(locale, { hour: 'numeric' });
  const digits = new Intl.NumberFormat(resolved, { numberingSystem, useGrouping: false });
  return (value: Date) => {
    const parts = hour12 && value.getMinutes() === 0 ? hour.formatToParts(value) : full.formatToParts(value);
    return parts.map(part => {
      if (!hour12 && part.type === 'hour') {
        return digits.format(hourCycle === 'h24' && value.getHours() === 0 ? 24 : value.getHours());
      }
      if (resolved !== 'en-US') return part.value;
      if (part.type === 'dayPeriod') return value.getHours() < 12 ? 'a' : 'p';
      return part.type === 'literal' && !part.value.trim() ? '' : part.value;
    }).join('');
  };
}

export function localMinute(date: Date) {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${String(date.getFullYear()).padStart(4, '0')}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
    `T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function readDue(value: string, setError: (message: string) => void, text: { invalidDue: string; skippedTime: string }) {
  if (!value) return null;
  const date = new Date(value);
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value) || !Number.isFinite(date.getTime())) {
    setError(text.invalidDue);
    return undefined;
  }
  if (localMinute(date) !== value) {
    setError(text.skippedTime);
    return undefined;
  }
  return date.toISOString();
}

export function onLocalDay(at: string, day: Date) {
  const time = new Date(at);
  const moved = new Date(day);
  moved.setHours(time.getHours(), time.getMinutes(), time.getSeconds(), time.getMilliseconds());
  return moved.getHours() === time.getHours() && moved.getMinutes() === time.getMinutes()
    ? moved.toISOString() : undefined;
}
