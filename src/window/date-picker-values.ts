import { day, nextTime } from '../shared/calendar-dates.ts';
import { localMinute, readDue } from '../shared/dates.ts';
import calendar from './calendar-text.ts';

export const dateKey = (value: Date) => localMinute(value).split('T')[0];
export function civilDay(value: string) {
  const [year, month, dayOfMonth] = value.split('T')[0].split('-').map(Number);
  const result = new Date(2000, 0, 1);
  result.setFullYear(year, month - 1, dayOfMonth);
  return result;
}
export const validTime = (value: string) => readDue(value, () => {}, calendar);

export function chooseDay(value: Date, previous: string, now: Date, withTime: boolean) {
  const key = dateKey(value);
  if (!withTime) return key;
  const at = previous.split('T')[1] ?? (key === dateKey(now) ? nextTime(now) : '09:00');
  const candidate = key + 'T' + at;
  return !previous && !validTime(candidate) ? localMinute(new Date(candidate)) : candidate;
}

type Choice = ['today' | 'tonight' | 'tomorrow' | 'weekend' | 'nextWeek', string];

export function quickChoices(now: Date, withTime: boolean): Choice[] {
  const today = dateKey(now);
  const tomorrow = dateKey(day(now, 1));
  const nextWeek = dateKey(day(now, (8 - now.getDay()) % 7 || 7));
  if (!withTime) {
    const choices: Choice[] = [['today', today], ['tomorrow', tomorrow]];
    if (nextWeek !== tomorrow) choices.push(['nextWeek', nextWeek]);
    return choices;
  }

  const choices: Choice[] = [['tonight', today + 'T19:00'], ['tomorrow', tomorrow + 'T09:00']];
  if (now.getDay() >= 1 && now.getDay() <= 5) {
    choices.push(['weekend', dateKey(day(now, 6 - now.getDay())) + 'T09:00']);
  }
  choices.push(['nextWeek', nextWeek + 'T09:00']);
  const shown = new Set<string>();
  return choices.filter(([, value]) => {
    const iso = validTime(value);
    if (!iso || Date.parse(iso) <= +now || shown.has(value)) return false;
    shown.add(value);
    return true;
  });
}
