export const date = new Intl.DateTimeFormat(undefined, { dateStyle: 'full', calendar: 'gregory' });
export const month = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric', calendar: 'gregory' });
export const weekday = new Intl.DateTimeFormat(undefined, { weekday: 'short' });
export const time = new Intl.DateTimeFormat(undefined, { timeStyle: 'short' });
export const number = new Intl.NumberFormat();
type WeekInfo = { firstDay: number };
const locale = new Intl.Locale(date.resolvedOptions().locale) as Intl.Locale & {
  getWeekInfo?(): WeekInfo;
  weekInfo?: WeekInfo;
};
const firstDay = (locale.getWeekInfo?.() ?? locale.weekInfo)?.firstDay ?? 1;
export function day(value: Date, offset = 0) {
  const result = new Date(2000, 0, 1);
  result.setFullYear(value.getFullYear(), value.getMonth(), value.getDate() + offset);
  return result;
}

export function weekStart(value: Date) {
  return day(value, -((value.getDay() - firstDay + 7) % 7));
}

export function monthStart(value: Date, offset = 0) {
  const result = day(value);
  result.setFullYear(value.getFullYear(), value.getMonth() + offset, 1);
  return result;
}

export function shiftMonth(value: Date, offset: number) {
  const start = monthStart(value, offset);
  const last = day(monthStart(start, 1), -1).getDate();
  return day(start, Math.min(value.getDate(), last) - 1);
}

export function nextTime(now = new Date()) {
  const hour = now.getHours();
  return hour === 23 ? '23:59' : String(hour + 1).padStart(2, '0') + ':00';
}

const relative = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
export function relativeDay(at: string | Date, now = new Date()) {
  // Compare civil dates, so a short or long local day still counts as one day.
  const civil = (value: Date) => new Date(0).setUTCFullYear(value.getFullYear(), value.getMonth(), value.getDate());
  return relative.format((civil(new Date(at)) - civil(now)) / 86_400_000, 'day');
}
