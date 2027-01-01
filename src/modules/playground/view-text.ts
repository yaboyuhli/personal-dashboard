export const viewText = {
  saveFailed: 'Could not save. Try again.',
  requiredField: (name: string) => `${name} is required.`,
  chooseOption: 'Choose…',
  emptyList: 'Nothing here yet.',
  emptyDay: '—',
  showMore: 'Show more',
  remove: 'Remove',
  removeItem: (title: string) => `Remove ${title}`,
  move: 'Move',
  moveItem: (title: string) => `Move ${title}`,
  noData: 'No data yet.',
  chartSummary: (name: string, count: number, min: string, max: string) =>
    `${name}: ${count} points, from ${min} to ${max}`,
  chartSingle: (name: string, label: string, value: string) =>
    `${name}: ${label} ${value}`,
  shareNames: { blank: 'Not set', rest: 'All others' },
  shareTotal: (name: string, total: string) => `${name}: ${total}`,
  dayLabel: (day: string, detail: string) => detail ? `${day}: ${detail}` : day,
  daysSummary: (name: string, filled: number, all: number) => `${name}: ${filled} of ${all} days`,
  bodySummary: (name: string, marked: string[]) =>
    marked.length ? `${name}. Marked muscles: ${marked.join(', ')}` : `${name}. No muscles marked.`,
  daysLeft: (days: number) => new Intl.RelativeTimeFormat('en', { numeric: 'auto' }).format(days, 'day'),
  start: 'Start',
  pause: 'Pause',
  reset: 'Reset',
  timerRemaining: (name: string, time: string) => `${name}: ${time}`,
  today: 'Today',
  ringTotal: (value: string, goal: string) => `${value} of ${goal}`,
  progressOf: (value: string, goal: string, unit?: string) =>
    unit ? `${value} / ${goal} ${unit}` : `${value} / ${goal}`,
  yes: 'Yes',
  no: 'No',
} as const;
