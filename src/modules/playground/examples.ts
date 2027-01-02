import { body, muscleChoices, muscleNames } from './body.ts';
import { weekdays } from './recipe.ts';
import type { Color, Condition, Part, Recipe, Shape, State, Value } from './recipe.ts';
import { localDay } from './values.ts';

const today: Condition[] = [{ field: 'day', is: 'today' }];
const cyan = '#22d3ee';

function muscleFill(muscle: string): Color {
  return {
    rules: [
      { if: { state: 'picked' }, is: 'equal', than: muscle, color: 'accent' },
      {
        if: {
          count: 'sets',
          where: [
            { field: 'muscle', is: 'equal', value: muscle },
            { field: 'day', is: 'today' },
          ],
        },
        is: 'more',
        than: 0,
        color: 'glow',
      },
    ],
    otherwise: 'shade',
  };
}

const workoutMuscles: Recipe = {
  version: 1,
  title: "Today's Workout",
  icon: 'barbell',
  size: { w: 5, h: 21 },
  data: [{
    id: 'sets',
    name: 'Workout sets',
    fields: [
      { id: 'muscle', name: 'Muscle', type: 'choice', choices: muscleNames, required: true },
      { id: 'exercise', name: 'Exercise', type: 'text', required: true },
      { id: 'sets', name: 'Sets', type: 'number', unit: 'sets', required: true },
      { id: 'weight', name: 'Weight', type: 'number', unit: 'kg' },
      { id: 'day', name: 'Day', type: 'date', required: true },
    ],
    samples: [
      { muscle: 'Chest', exercise: 'Bench press', sets: 4, weight: 60, day: 'today' },
      { muscle: 'Chest', exercise: 'Incline dumbbell press', sets: 3, weight: 22, day: 'today' },
      { muscle: 'Quads', exercise: 'Back squat', sets: 4, weight: 80, day: 'today' },
    ],
  }],
  state: [{ id: 'picked', name: 'Picked muscle', type: 'text', start: 'Chest' }],
  view: {
    part: 'column',
    gap: 'small',
    parts: [
      {
        part: 'drawing',
        name: 'Muscle map front and back',
        width: 220,
        height: 215,
        shapes: [
          { shape: 'words', x: 55, y: 8, text: 'Front', size: 9, anchor: 'middle', fill: 'muted' },
          { shape: 'words', x: 165, y: 8, text: 'Back', size: 9, anchor: 'middle', fill: 'muted' },
          ...body.map<Shape>(part => !muscleNames.includes(part.muscle)
            ? { shape: 'path', d: part.d, fill: 'shade', stroke: 'card', width: 0.6 }
            : {
                shape: 'path',
                d: part.d,
                name: part.muscle,
                fill: muscleFill(part.muscle),
                stroke: 'card',
                width: 0.6,
                press: [{ do: 'set', state: 'picked', to: part.muscle }],
              }),
        ],
      },
      { part: 'text', text: [{ state: 'picked' }], style: 'title' },
      {
        part: 'form',
        to: 'sets',
        fields: ['exercise', 'sets', 'weight'],
        also: { muscle: { state: 'picked' }, day: 'today' },
        button: 'Log set',
      },
      {
        part: 'list',
        of: 'sets',
        title: 'exercise',
        details: ['sets', 'weight'],
        where: [
          { field: 'muscle', is: 'equal', value: { state: 'picked' } },
          { field: 'day', is: 'today' },
        ],
        newest_first: true,
        empty: 'No sets logged for this muscle today.',
        can_remove: true,
      },
    ],
  },
};

const habitWeek: Recipe = {
  version: 1,
  title: 'Habit Week',
  icon: 'list-check',
  size: { w: 4, h: 12 },
  data: [{
    id: 'habits',
    name: 'Habits',
    fields: [
      { id: 'habit', name: 'Habit', type: 'text', required: true },
      { id: 'done', name: 'Done', type: 'yesno' },
      { id: 'day', name: 'Day', type: 'date', required: true },
    ],
    samples: [
      { habit: 'Morning walk', done: true, day: 'today' },
      { habit: 'Read 20 pages', done: true, day: 'today' },
      { habit: 'Stretch before bed', done: false, day: 'today' },
    ],
  }],
  state: [{ id: 'goal', name: 'Weekly goal', type: 'number', start: 7, keep: true }],
  view: {
    part: 'column',
    gap: 'small',
    parts: [
      {
        part: 'drawing',
        name: 'Seven days of habits',
        width: 210,
        height: 36,
        shapes: [0, 1, 2, 3, 4, 5, 6].map<Shape>(index => ({
          shape: 'circle',
          x: 15 + index * 30,
          y: 18,
          r: 10,
          stroke: 'muted',
          width: 1.5,
          fill: {
            rules: [{
              if: {
                count: 'habits',
                where: [
                  { field: 'done', is: 'equal', value: true },
                  { field: 'day', is: 'this_week' },
                ],
              },
              is: 'more',
              than: index,
              color: 'accent',
            }],
            otherwise: 'subtle',
          },
        })),
      },
      {
        part: 'form',
        to: 'habits',
        fields: ['habit'],
        also: { day: 'today' },
        button: 'Add habit',
      },
      {
        part: 'list',
        of: 'habits',
        title: 'habit',
        check: 'done',
        where: [{ field: 'day', is: 'this_week' }],
        newest_first: true,
        empty: 'No habits yet this week.',
        can_remove: true,
      },
    ],
  },
};

const moodButtons = [
  { mood: 'calm', label: 'Calm', color: '#7b9acc' },
  { mood: 'happy', label: 'Happy', color: '#f2cc8f' },
  { mood: 'focused', label: 'Focused', color: '#81b29a' },
  { mood: 'tired', label: 'Tired', color: '#c08497' },
  { mood: 'stressed', label: 'Stressed', color: '#e07a5f' },
] as const;
const moodSlots = ['Morning', 'Evening'];
const moodSampleDay = new Date();
const thisWeek: Condition = { field: 'day', is: 'this_week' };
const lastWeek: Condition = { field: 'day', is: 'last_week' };
const moodCount = (week: Condition): Value => ({ count: 'moods', where: [week] });
const commonMood = (week: Condition): Value => ({ calculate: 'mode', of: 'moods', field: 'mood', where: [week] });
const moodToday = (slot: string): Value => ({
  count: 'moods', where: [...today, { field: 'slot', is: 'equal', value: slot }],
});
const morningToday = moodToday('Morning');
const eveningToday = moodToday('Evening');

function gardenFlower(day: typeof weekdays[number], x: number): Shape[] {
  const moodFor = (slot: string): Value => ({
    calculate: 'latest', of: 'moods', field: 'mood', where: [
      thisWeek, { field: 'weekday', is: 'equal', value: day }, { field: 'slot', is: 'equal', value: slot },
    ],
  });
  const morning = moodFor('Morning');
  const evening = moodFor('Evening');
  const petals = (primary: Value): Color => ({
    rules: moodButtons.map(({ mood, color }) => ({ if: primary, is: 'equal', than: mood, color })),
    otherwise: 'none',
  });
  const active: Color = {
    rules: [{ if: { today: 'weekday' }, is: 'equal', than: day, color: 'accent' }], otherwise: 'none',
  };
  const outer = petals(morning);
  const inner = petals(evening);
  const outerPetals = `M${x} 29 c-4 -7 -12 -1 -9 4 c-8 2 -5 10 1 10 c-1 7 7 9 8 3 c4 6 11 2 8 -4 c8 -1 8 -9 1 -10 c2 -7 -6 -10 -9 -3 Z`;
  const innerPetals = `M${x} 34 c-2 -4 -6 -1 -4 2 c-4 1 -2 5 1 4 c-1 4 4 5 4 1 c3 3 6 0 4 -2 c4 -2 2 -5 -1 -5 c1 -3 -3 -4 -4 0 Z`;
  return [
    { shape: 'line', x1: x, y1: 37, x2: x, y2: 66, stroke: '#659574', width: 2 },
    { shape: 'ellipse', x: x + 5, y: 57, rx: 5, ry: 2.5, fill: '#659574' },
    { shape: 'circle', x, y: 36, r: 4, fill: '#659574',
      name: [day, '. Morning: ', morning, '. Evening: ', evening, '.'] },
    { shape: 'path', d: outerPetals, fill: inner },
    { shape: 'path', d: outerPetals, fill: outer },
    { shape: 'path', d: innerPetals, fill: inner },
    { shape: 'words', x, y: 80, text: day.slice(0, 3), size: 9, anchor: 'middle', fill: 'text' },
    { shape: 'words', x, y: 90, text: 'Today', size: 7, anchor: 'middle', fill: active },
  ];
}

const moodGarden: Recipe = {
  version: 1,
  title: 'Mood Garden',
  icon: 'sun',
  size: { w: 5, h: 21 },
  data: [{
    id: 'moods',
    name: 'Mood entries',
    replace_by: ['day', 'slot'],
    fields: [
      { id: 'mood', name: 'Mood', type: 'choice', choices: moodButtons.map(({ mood }) => mood), required: true },
      { id: 'day', name: 'Day', type: 'date', required: true },
      { id: 'weekday', name: 'Weekday', type: 'choice', choices: [...weekdays], required: true },
      { id: 'slot', name: 'Time of day', type: 'choice', choices: moodSlots, required: true },
      { id: 'note', name: 'Short note (optional)', type: 'text', max_length: 120 },
    ],
    samples: [
      { mood: 'calm', slot: 'Morning', day: localDay(moodSampleDay), weekday: weekdays[(moodSampleDay.getDay() + 6) % 7] },
      { mood: 'focused', slot: 'Evening', day: localDay(moodSampleDay), weekday: weekdays[(moodSampleDay.getDay() + 6) % 7] },
    ],
  }],
  state: [
    { id: 'slot', name: 'Time of day', type: 'text', start: 'Morning' },
    { id: 'mood', name: 'Mood', type: 'text', start: '' },
  ],
  view: {
    part: 'column', gap: 'small', parts: [
      {
        part: 'drawing', name: 'This week in the garden', width: 252, height: 93,
        shapes: [
          { shape: 'path', d: 'M0 64 Q58 54 126 64 T252 61 L252 70 L0 70 Z', fill: '#659574', opacity: 0.25 },
          ...weekdays.flatMap((day, index) => gardenFlower(day, 18 + index * 36)),
        ],
      },
      { part: 'text', text: 'A little more time will give this week a shape.', when: [
        { if: moodCount(thisWeek), is: 'less', than: 3 },
      ] },
      { part: 'text', text: ['Mostly ', commonMood(thisWeek), ' this week'], when: [
        { if: moodCount(thisWeek), is: 'more', than: 2 },
        { if: commonMood(thisWeek), is: 'not_equal', than: null },
      ] },
      { part: 'text', text: 'A mix of feelings this week.', when: [
        { if: moodCount(thisWeek), is: 'more', than: 2 },
        { if: commonMood(thisWeek), is: 'equal', than: null },
      ] },
      { part: 'text', style: 'small', text: ['Last week leaned ', commonMood(lastWeek), '.'], when: [
        { if: moodCount(thisWeek), is: 'more', than: 2 },
        { if: moodCount(lastWeek), is: 'more', than: 2 },
        { if: commonMood(lastWeek), is: 'not_equal', than: null },
        { if: commonMood(lastWeek), is: 'not_equal', than: commonMood(thisWeek) },
      ] },
      { part: 'text', style: 'small', text: ['Last week also leaned ', commonMood(lastWeek), '.'], when: [
        { if: moodCount(thisWeek), is: 'more', than: 2 },
        { if: moodCount(lastWeek), is: 'more', than: 2 },
        { if: commonMood(lastWeek), is: 'not_equal', than: null },
        { if: commonMood(lastWeek), is: 'equal', than: commonMood(thisWeek) },
      ] },
      { part: 'text', style: 'small', text: 'Last week had a mix of feelings.', when: [
        { if: moodCount(thisWeek), is: 'more', than: 2 },
        { if: moodCount(lastWeek), is: 'more', than: 2 },
        { if: commonMood(lastWeek), is: 'equal', than: null },
      ] },
      { part: 'text', text: 'How was your morning?', when: [
        { if: morningToday, is: 'equal', than: 0 },
      ] },
      { part: 'text', text: 'How was your evening?', when: [
        { if: morningToday, is: 'more', than: 0 },
        { if: eveningToday, is: 'equal', than: 0 },
      ] },
      { part: 'text', text: 'Morning and evening are saved for today.', when: [
        { if: morningToday, is: 'more', than: 0 },
        { if: eveningToday, is: 'more', than: 0 },
      ] },
      { part: 'choice', name: 'Time of day', state: 'slot', options: moodSlots },
      {
        part: 'drawing', name: 'Choose a mood', width: 252, height: 43,
        shapes: moodButtons.flatMap<Shape>(({ mood, color, label }, index) => {
          const x = 26 + index * 50;
          return [
            { shape: 'circle', x, y: 15, r: 12, name: label, fill: color,
              width: 2, stroke: { rules: [
                { if: { state: 'mood' }, is: 'equal', than: mood, color: 'text' },
              ], otherwise: 'card' },
              press: [{ do: 'set', state: 'mood', to: mood }] },
            { shape: 'words', x, y: 39, size: 9, anchor: 'middle', text: label },
          ];
        }),
      },
      { part: 'column', show_if: { state: 'mood', is: 'not_equal', than: '' }, parts: [
        { part: 'form', to: 'moods', fields: ['note'], button: 'Save mood', also: {
          mood: { state: 'mood' }, slot: { state: 'slot' }, day: 'today', weekday: { today: 'weekday' },
        } },
      ] },
      { part: 'days', name: 'Recent weeks', of: 'moods', day: 'day', weeks: 4,
        choices: { field: 'mood', colors: Object.fromEntries(moodButtons.map(({ mood, color }) => [mood, color])) } },
      { part: 'list', of: 'moods', where: [{ field: 'day', is: 'today' }], title: 'mood', details: ['slot', 'note'],
        empty: 'Choose a mood whenever you feel ready.', can_remove: true },
    ],
  },
};

const focusTimer: Recipe = {
  version: 1,
  title: 'Focus Timer',
  icon: 'clock',
  size: { w: 4, h: 12 },
  data: [{
    id: 'sessions',
    name: 'Focus sessions',
    fields: [
      { id: 'topic', name: 'Topic', type: 'text', required: true },
      { id: 'minutes', name: 'Minutes', type: 'number', unit: 'min', required: true },
      { id: 'day', name: 'Day', type: 'date', required: true },
    ],
    samples: [
      { topic: 'Write report', minutes: 25, day: 'today' },
      { topic: 'Review notes', minutes: 25, day: 'today' },
    ],
  }],
  state: [{ id: 'topic', name: 'Focus topic', type: 'text', start: 'Deep work', keep: true }],
  view: {
    part: 'column',
    gap: 'small',
    parts: [
      { part: 'input', name: 'Focus topic', state: 'topic' },
      {
        part: 'timer',
        name: 'Focus session',
        seconds: 1500,
        done: [{ do: 'add_entry', to: 'sessions', values: { topic: { state: 'topic' }, minutes: 25, day: 'today' } }],
      },
      {
        part: 'row',
        gap: 'normal',
        align: 'spread',
        parts: [
          {
            part: 'number',
            name: 'Sessions today',
            value: { count: 'sessions', where: [{ field: 'day', is: 'today' }] },
          },
          {
            part: 'number',
            name: 'Minutes today',
            unit: 'min',
            value: { calculate: 'sum', of: 'sessions', field: 'minutes', where: [{ field: 'day', is: 'today' }] },
          },
        ],
      },
      {
        part: 'list',
        of: 'sessions',
        title: 'topic',
        details: ['minutes'],
        where: [{ field: 'day', is: 'today' }],
        newest_first: true,
        limit: 5,
        empty: 'No focus sessions yet today.',
        can_remove: true,
      },
    ],
  },
};

const thisMonth: Condition[] = [{ field: 'day', is: 'this_month' }];
const spentThisMonth: Value = { calculate: 'sum', of: 'expenses', field: 'amount', where: thisMonth };

const spending: Recipe = {
  version: 1,
  title: 'Spending',
  icon: 'wallet',
  size: { w: 5, h: 22 },
  data: [{
    id: 'expenses',
    name: 'Expenses',
    fields: [
      { id: 'amount', name: 'Amount', type: 'number', unit: '$', required: true },
      { id: 'category', name: 'Category', type: 'choice', choices: ['Food', 'Home', 'Fun', 'Travel', 'Health', 'Other'], required: true },
      { id: 'note', name: 'Note', type: 'text' },
      { id: 'day', name: 'Day', type: 'date', required: true },
    ],
    samples: [
      { amount: 120, category: 'Home', note: 'Electricity', day: 'today' },
      { amount: 65, category: 'Travel', note: 'Train pass', day: 'today' },
      { amount: 42, category: 'Food', note: 'Groceries', day: 'today' },
      { amount: 28, category: 'Fun', note: 'Cinema', day: 'today' },
    ],
  }],
  state: [],
  view: {
    part: 'column',
    gap: 'normal',
    parts: [
      { part: 'progress', name: 'Budget this month', value: spentThisMonth, goal: 800, style: 'bar', unit: '$',
        color: { rules: [{ if: spentThisMonth, is: 'more', than: 800, color: 'danger' }], otherwise: 'accent' } },
      { part: 'shares', name: 'By category', of: 'expenses', by: 'category', field: 'amount', where: thisMonth, unit: '$' },
      { part: 'form', to: 'expenses', fields: ['amount', 'category', 'note'], also: { day: 'today' }, button: 'Add' },
      { part: 'list', of: 'expenses', title: 'category', details: ['amount', 'note'], where: thisMonth, newest_first: true, limit: 5,
        empty: 'Nothing spent this month.', can_remove: true },
    ],
  },
};

function daysAgo(count: number) {
  const now = new Date();
  return localDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() - count));
}

const readingLog: Recipe = {
  version: 1,
  title: 'Reading Log',
  icon: 'book',
  size: { w: 6, h: 17 },
  data: [{
    id: 'reading',
    name: 'Reading',
    fields: [
      { id: 'book', name: 'Book', type: 'text', required: true },
      { id: 'pages', name: 'Pages', type: 'number', unit: 'pages', required: true },
      { id: 'day', name: 'Day', type: 'date', required: true },
    ],
    samples: [[0, 42], [1, 18], [2, 35], [4, 58], [5, 12], [8, 28], [9, 44], [12, 20], [15, 61], [16, 25], [19, 33], [23, 14], [26, 48], [30, 22], [33, 39], [40, 30]]
      .map(([ago, pages], index) => ({ book: index < 5 ? 'The Secret Garden' : index < 11 ? 'Treasure Island' : 'Little Women', pages, day: daysAgo(ago) })),
  }],
  state: [],
  view: {
    part: 'column',
    gap: 'normal',
    parts: [
      { part: 'days', name: 'Last half year', of: 'reading', day: 'day', field: 'pages', weeks: 26, unit: 'pages' },
      { part: 'shares', name: 'By book', of: 'reading', by: 'book', field: 'pages', unit: 'pages' },
      { part: 'form', to: 'reading', fields: ['book', 'pages'], also: { day: 'today' }, button: 'Log reading' },
    ],
  },
};

const trainingPlan = [
  { weekday: 'Monday', focus: 'Chest', muscle: 'Chest' },
  { weekday: 'Tuesday', focus: 'Back', muscle: 'Upper back' },
  { weekday: 'Tuesday', focus: 'Back', muscle: 'Lower back' },
  { weekday: 'Wednesday', focus: 'Legs', muscle: 'Quads' },
  { weekday: 'Wednesday', focus: 'Legs', muscle: 'Hamstrings' },
  { weekday: 'Thursday', focus: 'Shoulders', muscle: 'Shoulders' },
  { weekday: 'Friday', focus: 'Arms and abs', muscle: 'Biceps' },
  { weekday: 'Friday', focus: 'Arms and abs', muscle: 'Triceps' },
  { weekday: 'Friday', focus: 'Arms and abs', muscle: 'Abs' },
  { weekday: 'Saturday', focus: 'Rest', muscle: null },
  { weekday: 'Sunday', focus: 'Rest', muscle: null },
];

const trainingToday: Condition = { field: 'weekday', is: 'equal', value: { today: 'weekday' } };
const muscleRest: Value = {
  days_since: 'training', field: 'day', where: [{ field: 'muscle', is: 'equal', value: { state: 'muscle' } }],
};

const trainingWeek: Recipe = {
  version: 1,
  title: 'Training week',
  icon: 'barbell',
  size: { w: 5, h: 25 },
  data: [
    { id: 'plan', name: 'Training plan', fields: [
      { id: 'weekday', name: 'Weekday', type: 'choice', choices: [...weekdays], required: true },
      { id: 'focus', name: 'Focus', type: 'text', required: true },
      { id: 'muscle', name: 'Muscle', type: 'choice', choices: muscleChoices },
    ], samples: trainingPlan, keep_samples: true },
    { id: 'training', name: 'Completed training', fields: [
      { id: 'muscle', name: 'Muscle', type: 'choice', choices: muscleNames, required: true },
      { id: 'day', name: 'Day', type: 'date', required: true },
    ] },
  ],
  state: [
    { id: 'muscle', name: 'Selected muscle', type: 'text', start: '' },
    { id: 'editing', name: 'Editing plan', type: 'yesno', start: false },
  ],
  view: { part: 'column', gap: 'small', parts: [
    { part: 'text', style: 'title', text: ['Today: ', { calculate: 'latest', of: 'plan', field: 'focus', where: [trainingToday] }] },
    { part: 'text', text: ['Tomorrow: ', { calculate: 'latest', of: 'plan', field: 'focus', where: [
      { field: 'weekday', is: 'equal', value: { today: 'weekday', plus: 1 } },
    ] }] },
    { part: 'body', name: 'Select a muscle', pick: 'muscle',
      marks: [{ of: 'plan', muscle: 'muscle', where: [trainingToday], color: 'danger' }] },
    { part: 'column', show_if: { state: 'muscle', is: 'equal', than: '' }, parts: [
      { part: 'text', text: 'Pick a muscle', style: 'small' },
    ] },
    { part: 'row', align: 'spread', gap: 'normal', show_if: { state: 'muscle', is: 'not_equal', than: '' }, parts: [
      { part: 'text', text: ['Picked: ', { state: 'muscle' }] },
      { part: 'number', name: 'Days rested', value: muscleRest, color: {
        rules: [{ if: muscleRest, is: 'more', than: 3, color: 'accent' }, { if: muscleRest, is: 'less', than: 4, color: 'text' }],
        otherwise: 'muted',
      } },
      { part: 'button', name: 'Trained today', press: [
        { do: 'add_entry', to: 'training', values: { muscle: { state: 'muscle' }, day: 'today' } },
      ] },
    ] },
    { part: 'week', name: 'Training plan', of: 'plan', weekday: 'weekday', title: 'focus', details: ['muscle'], can_remove: true },
    { part: 'button', name: 'Edit plan', press: [{ do: 'toggle', state: 'editing' }] },
    { part: 'column', show_if: { state: 'editing', is: 'equal', than: true }, parts: [
      { part: 'form', to: 'plan', fields: ['weekday', 'focus', 'muscle'], button: 'Add to plan' },
    ] },
  ] },
};

const projectBoard: Recipe = {
  version: 1, title: 'Project board', icon: 'list-check', size: { w: 8, h: 14 }, state: [],
  data: [{
    id: 'cards', name: 'Cards', keep_samples: false,
    fields: [
      { id: 'title', name: 'Card', type: 'text', required: true },
      { id: 'stage', name: 'Stage', type: 'choice', choices: ['To do', 'Doing', 'Done'] },
    ],
    samples: [{ title: 'Sketch ideas' }, { title: 'Build a prototype', stage: 'Doing' }, { title: 'Set a goal', stage: 'Done' }],
  }],
  view: { part: 'column', parts: [
    { part: 'form', to: 'cards', fields: ['title'], button: 'Add card' },
    { part: 'board', name: 'Stages', of: 'cards', column: 'stage', title: 'title', can_remove: true },
  ] },
};

const decideForMe: Recipe = {
  version: 1, title: 'Decide for me', icon: 'sparkles', size: { w: 4, h: 15 },
  state: [{ id: 'result', name: 'Result', type: 'text', start: '' }],
  data: [{
    id: 'options', name: 'Options',
    fields: [{ id: 'label', name: 'Option', type: 'text', required: true }],
    samples: ['Take a walk', 'Read a chapter', 'Make tea'].map(label => ({ label })),
  }],
  view: { part: 'column', parts: [
    { part: 'text', style: 'big_number', text: [{ state: 'result' }] },
    { part: 'button', name: 'Pick for me', strong: true, press: [
      { do: 'pick_random', from: 'options', field: 'label', state: 'result' }, { do: 'celebrate' },
    ] },
    { part: 'form', to: 'options', fields: ['label'], button: 'Add option' },
    { part: 'list', of: 'options', title: 'label', can_remove: true },
  ] },
};

const commandCenter: Recipe = {
  version: 1, title: 'Command center', icon: 'clock', size: { w: 6, h: 18 },
  state: [
    { id: 'energy', name: 'Energy', type: 'number', start: 50, keep: true },
    { id: 'mode', name: 'Mode', type: 'text', start: 'Focus' },
  ],
  data: [{
    id: 'goals', name: 'Goals', keep_samples: true,
    fields: [{ id: 'title', name: 'Goal', type: 'text' }, { id: 'done', name: 'Done', type: 'yesno' }],
    samples: ['Finish one priority', 'Make something', 'Take a break'].map(title => ({ title, done: false })),
  }],
  view: { part: 'column', parts: [
    { part: 'row', align: 'spread', parts: [
      { part: 'clock', name: 'Local time', style: 'rings', seconds: true },
      { part: 'slider', name: 'Energy', state: 'energy', min: 0, max: 100, unit: '%', style: 'dial' },
    ] },
    { part: 'choice', name: 'Mode', state: 'mode', options: ['Focus', 'Create', 'Rest'] },
    { part: 'text', style: 'title', text: "Today's goals" },
    { part: 'list', of: 'goals', title: 'title', check: 'done' },
  ] },
};

const openDue = [
  { field: 'done', is: 'equal', value: false },
  { field: 'due', is: 'through_today' },
] as const;

const todaysProgress: Recipe = {
  version: 1, title: "Today's progress", icon: 'list-check', size: { w: 4, h: 14 },
  data: [{ id: 'tasks', source: 'tasks' }], state: [],
  view: { part: 'column', gap: 'small', parts: [
    { part: 'progress', name: 'Tasks finished today', style: 'ring', featured: true,
      goal_is_remaining: true, clear: 'All clear for today',
      value: { count: 'tasks', where: [{ field: 'done_on', is: 'today' }] },
      goal: { count: 'tasks', where: [...openDue] } },
    { part: 'list', style: 'timed', of: 'tasks', title: 'title', details: ['due_time', 'due'],
      where: [...openDue], sort: { by: 'due', order: 'up' }, limit: 5, empty: 'No open tasks due today or earlier.' },
  ] },
};

const noteWall: Recipe = {
  version: 1, title: 'Note wall', icon: 'note', size: { w: 5, h: 13 },
  data: [{ id: 'notes', source: 'notes' }], state: [],
  view: { part: 'list', style: 'tiles', of: 'notes', title: 'title', details: ['preview', 'updated'],
    limit: 4, empty: 'Your latest notes will appear here.' },
};

const doneToday: Condition[] = [...today, { field: 'done', is: 'equal', value: true }];

const todaysTraining: Recipe = {
  version: 1, title: "Today's training", icon: 'barbell', size: { w: 8, h: 26 },
  state: [],
  data: [{
    id: 'moves', name: 'Exercises',
    fields: [
      { id: 'muscle', name: 'Muscle', type: 'choice', choices: muscleNames, required: true },
      { id: 'exercise', name: 'Exercise', type: 'text', required: true },
      { id: 'sets', name: 'Sets', type: 'number', unit: 'sets' },
      { id: 'plan', name: 'Plan', type: 'text' },
      { id: 'done', name: 'Done', type: 'yesno', required: true },
      { id: 'day', name: 'Day', type: 'date', required: true },
    ],
    samples: [
      { muscle: 'Chest', exercise: 'Bench press', sets: 4, plan: '8 reps · 60 kg', done: true, day: 'today' },
      { muscle: 'Chest', exercise: 'Incline press', sets: 3, plan: '10 reps · 22 kg', done: true, day: 'today' },
      { muscle: 'Shoulders', exercise: 'Shoulder press', sets: 3, plan: '10 reps · 30 kg', done: false, day: 'today' },
      { muscle: 'Triceps', exercise: 'Rope pushdown', sets: 3, plan: '12 reps · 25 kg', done: false, day: 'today' },
      { muscle: 'Abs', exercise: 'Plank', sets: 3, plan: '60 seconds', done: false, day: 'today' },
    ],
  }],
  view: { part: 'column', parts: [
    { part: 'row', gap: 'large', parts: [
      { part: 'body', name: 'Muscles today', marks: [
        { of: 'moves', muscle: 'muscle', where: [...today, { field: 'done', is: 'not_equal', value: true }], color: 'accent' },
        { of: 'moves', muscle: 'muscle', where: doneToday, color: cyan },
      ] },
      { part: 'column', gap: 'small', parts: [
        { part: 'progress', name: 'Exercises done', style: 'bar', color: cyan,
          value: { count: 'moves', where: doneToday }, goal: { count: 'moves', where: today } },
        { part: 'list', of: 'moves', title: 'exercise', details: ['sets', 'plan'], check: 'done',
          where: today, can_remove: true, empty: 'No exercises yet.' },
      ] },
    ] },
    { part: 'form', to: 'moves', fields: ['muscle', 'exercise', 'sets', 'plan'],
      button: 'Add exercise', also: { day: 'today', done: false } },
  ] },
};

const goalsOpen: State = { id: 'goals_open', name: 'Show goals', type: 'yesno', start: false };

function goalControls(button: string, goals: State[]): Part[] {
  return [
    { part: 'button', name: button, press: [{ do: 'toggle', state: goalsOpen.id }] },
    { part: 'row', show_if: { state: goalsOpen.id, is: 'equal', than: true },
      parts: goals.map(({ id, name }) => ({ part: 'input', name, state: id })) },
  ];
}

const calorieGoals: State[] = [
  { id: 'calorie_goal', name: 'Calories goal (kcal)', type: 'number', start: 2400, keep: true },
  { id: 'protein_goal', name: 'Protein goal (g)', type: 'number', start: 160, keep: true },
];
const caloriesToday: Value = { calculate: 'sum', of: 'meals', field: 'kcal', where: today };
const proteinToday: Value = { calculate: 'sum', of: 'meals', field: 'protein', where: today };
const mealSamples = [
  { meal: 'Day total', kcal: 2310, protein: 150, offset: -6 },
  { meal: 'Day total', kcal: 2450, protein: 162, offset: -5 },
  { meal: 'Day total', kcal: 2180, protein: 141, offset: -4 },
  { meal: 'Day total', kcal: 2390, protein: 158, offset: -3 },
  { meal: 'Day total', kcal: 2620, protein: 149, offset: -2 },
  { meal: 'Day total', kcal: 2280, protein: 165, offset: -1 },
  { meal: 'Eggs and toast', kcal: 480, protein: 32, offset: 0 },
  { meal: 'Chicken and rice', kcal: 720, protein: 55, offset: 0 },
  { meal: 'Protein shake', kcal: 210, protein: 32, offset: 0 },
  { meal: 'Banana', kcal: 100, protein: 8, offset: 0 },
].map(({ offset, ...meal }) => {
  const day = new Date();
  day.setDate(day.getDate() + offset);
  return { ...meal, day: localDay(day), weekday: weekdays[(day.getDay() + 6) % 7] };
});

const calories: Recipe = {
  version: 1, title: 'Calories', icon: 'flame', size: { w: 4, h: 27 },
  state: [goalsOpen, ...calorieGoals],
  data: [{
    id: 'meals', name: 'Meals',
    fields: [
      { id: 'meal', name: 'Meal', type: 'text', required: true },
      { id: 'kcal', name: 'Calories', type: 'number', unit: 'kcal', required: true },
      { id: 'protein', name: 'Protein', type: 'number', unit: 'g', required: true },
      { id: 'day', name: 'Day', type: 'date', required: true },
      { id: 'weekday', name: 'Weekday', type: 'choice', choices: [...weekdays], required: true },
    ],
    samples: mealSamples,
  }],
  view: { part: 'column', parts: [
    { part: 'row', align: 'center', parts: [
      { part: 'progress', name: 'Eaten today', style: 'ring', value: caloriesToday,
        goal: { state: 'calorie_goal' }, unit: 'kcal', color: 'accent' },
      { part: 'progress', name: 'Protein today', style: 'ring', value: proteinToday,
        goal: { state: 'protein_goal' }, unit: 'g', color: cyan },
      { part: 'column', gap: 'small', parts: [
        { part: 'number', name: 'Eaten', value: caloriesToday, unit: 'kcal' },
        { part: 'number', name: 'Protein', value: proteinToday, unit: 'g' },
      ] },
    ] },
    ...goalControls('Change goals', calorieGoals),
    { part: 'list', of: 'meals', title: 'meal', details: ['kcal', 'protein'], where: today,
      can_remove: true, empty: 'No meals yet today.' },
    { part: 'form', to: 'meals', fields: ['meal', 'kcal', 'protein'],
      button: 'Add meal', also: { day: 'today', weekday: { today: 'weekday' } } },
    { part: 'groups', name: 'This week', of: 'meals', by: 'weekday', calculate: 'sum',
      field: 'kcal', unit: 'kcal', where: [thisWeek], color: 'accent' },
  ] },
};

const waterGoal: State = { id: 'water_goal', name: 'Water goal (ml)', type: 'number', start: 2500, keep: true };
const waterToday: Value = { calculate: 'sum', of: 'drinks', field: 'ml', where: today };
const water: Recipe = {
  version: 1, title: 'Water', icon: 'droplet', size: { w: 4, h: 18 },
  state: [goalsOpen, waterGoal],
  data: [{
    id: 'drinks', name: 'Water',
    fields: [
      { id: 'ml', name: 'Amount', type: 'number', unit: 'ml', required: true },
      { id: 'day', name: 'Day', type: 'date', required: true },
    ],
    samples: [
      ...[1900, 2400, 2100, 2600, 1700, 2250].map((ml, index) => ({ ml, day: daysAgo(6 - index) })),
      ...[500, 500, 250, 250].map(ml => ({ ml, day: 'today' })),
    ],
  }],
  view: { part: 'column', parts: [
    { part: 'row', align: 'center', parts: [
      { part: 'progress', name: 'Today', style: 'ring', value: waterToday,
        goal: { state: waterGoal.id }, unit: 'ml', color: cyan },
      { part: 'column', gap: 'small', parts: [250, 500].map(ml => ({
        part: 'button', name: `+${ml} ml`, icon: 'droplet', strong: ml === 250,
        press: [{ do: 'add_entry', to: 'drinks', values: { ml, day: 'today' } }],
      })) },
      { part: 'number', name: 'Drunk today', value: waterToday, unit: 'ml' },
    ] },
    ...goalControls('Change goal', [waterGoal]),
    { part: 'days', name: 'Last 4 weeks', of: 'drinks', day: 'day', field: 'ml', weeks: 4, unit: 'ml', color: cyan },
    { part: 'list', of: 'drinks', title: 'ml', where: today, newest_first: true, limit: 4,
      can_remove: true, empty: 'No water logged today.' },
  ] },
};

const eventList: Extract<Part, { part: 'list' }> = {
  part: 'list', of: 'events', title: 'title', details: ['day', 'place'], days_left: 'day',
  sort: { by: 'day', order: 'up' }, can_remove: true,
};

const upcoming: Recipe = {
  version: 1, title: 'Upcoming', icon: 'calendar', size: { w: 4, h: 17 },
  state: [],
  data: [{
    id: 'events', name: 'Events',
    fields: [
      { id: 'title', name: 'Event', type: 'text', required: true },
      { id: 'day', name: 'Date', type: 'date', required: true },
      { id: 'place', name: 'Place (optional)', type: 'text' },
    ],
    samples: [
      { title: 'Dentist', place: 'Dental clinic', day: daysAgo(-1) },
      { title: 'Team dinner', place: 'Downtown', day: daysAgo(-2) },
      { title: 'Leg day with Sam', place: 'Gym', day: daysAgo(-3) },
      { title: 'Flight to Dallas', place: 'Airport', day: daysAgo(-6) },
    ],
  }],
  view: { part: 'column', parts: [
    { ...eventList, where: today, empty: 'Nothing planned for today.' },
    { ...eventList, where: [{ field: 'day', is: 'more', value: 'today' }], empty: 'No later events yet.' },
    { part: 'form', to: 'events', fields: ['title', 'day', 'place'], button: 'Add event' },
  ] },
};

export const examples: readonly Recipe[] = [
  todaysTraining,
  calories,
  water,
  upcoming,
  workoutMuscles,
  habitWeek,
  moodGarden,
  focusTimer,
  spending,
  readingLog,
  trainingWeek,
  projectBoard,
  decideForMe,
  commandCenter,
  todaysProgress,
  noteWall,
];
