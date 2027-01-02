import type { IconName } from '../shared/icons.ts';
import type { liveChips, welcomeModes, wordKinds, wordModes } from '../shared/welcome-day.ts';

export const welcomeText = {
  title: 'Welcome',
  greeting: 'Hi',
  open: 'Click anywhere to open your dashboard',
  addWords: 'Add words of the day',
  editWords: 'Words of the day settings',
  next: 'Next words',
  wordTitles: { quote: 'Quote of the day', wisdom: 'Words of wisdom', hadith: 'Narration of the day' },
  fullWords: 'Full text',
  scrollWords: 'Scroll to read the full text',
  openCount: ' open',
  dueCount: ' due',
  none: 'None',
  nothingPlanned: 'Nothing planned',
} as const;

export const welcomeModeLabels: Record<typeof welcomeModes[number], string> = {
  'every start': 'Every start',
  'once a day': 'Once a day',
  never: 'Never',
};

export const wordModeLabels: Record<typeof wordModes[number], string> = {
  'one a day': 'One a day',
  'new at every start': 'New at every start',
};

export const wordKindLabels: Record<typeof wordKinds[number], string> = {
  quote: 'Quote',
  wisdom: 'Wisdom',
  hadith: 'Hadith',
};

export const welcomeSettingsText = {
  earlier: 'Earlier',
  later: 'Later',
  remove: 'Remove',
  listName: 'List name',
  kind: 'Kind',
  texts: 'Texts',
  noText: 'No texts yet.',
  newText: '(New text)',
  addText: 'Add text',
  editText: 'Edit text',
  text: 'Text',
  author: 'Author',
  source: 'Source',
  requiredSource: 'Source (required)',
  grading: 'Grading',
  pasteMany: 'Paste many',
  pasteLabel: 'Paste texts, one per line (text | author | source)',
  addPasted: 'Add pasted texts',
  listFull: 'This list already has 500 texts.',
  tooManyTexts: (total: number) => `This list can hold at most 500 texts (this would make ${total}).`,
  tooLarge: 'Welcome settings can use up to 256 KB. These texts are too large.',
  saved: 'Welcome saved.',
  saveError: 'Could not save Welcome settings.',
  preview: 'Welcome preview',
  form: 'Welcome settings',
  frequency: 'Show welcome',
  orbit: 'Orbit',
  itemType: 'Item type',
  pageChoice: 'App page',
  customChoice: 'Own words',
  page: 'Page',
  shortWords: 'Short words',
  icon: 'Icon',
  addItem: 'Add item',
  liveValues: 'Live values',
  pages: 'Pages',
  words: 'Words of the day',
  wordFrequency: 'Choose words',
  edit: 'Edit',
  doneEditing: 'Done',
  newList: 'New list',
  unnamedList: '(Unnamed list)',
  addList: 'Add list',
  removeList: 'Remove list',
  save: 'Save Welcome',
  discard: 'Discard',
  unsavedChanges: 'Unsaved changes',
  textCount: (count: number) => count === 1 ? '1 text' : `${count} texts`,
  chipName: (index: number) => `chip ${index}`,
  textItemName: (index: number) => `text ${index}`,
  moveEarlier: (name: string) => `Move ${name} earlier`,
  moveLater: (name: string) => `Move ${name} later`,
  removeNamed: (name: string) => `Remove ${name}`,
  useList: (name: string) => `Use ${name}`,
} as const;

export const chipLabels = {
  tasks: { label: 'Tasks today', icon: 'list-check', page: 'module:tasks' },
  calendar: { label: 'Next up', icon: 'calendar', page: 'calendar' },
  reminders: { label: 'Reminders', icon: 'bell', page: 'module:reminders' },
  notes: { label: 'Latest note', icon: 'note', page: 'module:notes' },
  date: { label: 'Date', icon: 'calendar' },
  clock: { label: 'Clock', icon: 'clock' },
} satisfies Record<typeof liveChips[number], { label: string; icon: IconName; page?: string }>;
