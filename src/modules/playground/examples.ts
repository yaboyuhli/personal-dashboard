import { body, muscleChoices, muscleNames } from './body.ts';
import { weekdays } from './recipe.ts';
import type { Color, Condition, Recipe, Shape, Value } from './recipe.ts';
import { localDay } from './values.ts';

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

function gardenFlower(cx: number, cy: number, stemY: number, minCount: number, petalColor: '#e07a5f' | '#81b29a' | '#f2cc8f' | '#7b9acc' | '#c08497'): Shape[] {
  const fill: Color = {
    rules: [{
      if: { count: 'moods', where: [{ field: 'day', is: 'this_week' }] },
      is: 'more',
      than: minCount - 1,
      color: petalColor,
    }],
    otherwise: 'none',
  };
  const stemFill: Color = {
    rules: [{
      if: { count: 'moods', where: [{ field: 'day', is: 'this_week' }] },
      is: 'more',
      than: minCount - 1,
      color: '#5a8f69',
    }],
    otherwise: 'none',
  };
  return [
    { shape: 'line', x1: cx, y1: stemY, x2: cx, y2: cy + 5, stroke: stemFill, width: 2.5 },
    { shape: 'ellipse', x: cx - 7, y: stemY - 12, rx: 6, ry: 3, fill: stemFill },
    { shape: 'ellipse', x: cx + 7, y: stemY - 18, rx: 6, ry: 3, fill: stemFill },
    { shape: 'circle', x: cx, y: cy - 7, r: 5.5, fill, motion: 'sway' },
    { shape: 'circle', x: cx + 7, y: cy - 2, r: 5.5, fill, motion: 'sway' },
    { shape: 'circle', x: cx + 4, y: cy + 6, r: 5.5, fill, motion: 'sway' },
    { shape: 'circle', x: cx - 4, y: cy + 6, r: 5.5, fill, motion: 'sway' },
    { shape: 'circle', x: cx - 7, y: cy - 2, r: 5.5, fill, motion: 'sway' },
    { shape: 'circle', x: cx, y: cy, r: 4, fill: { rules: [{ if: { count: 'moods', where: [{ field: 'day', is: 'this_week' }] }, is: 'more', than: minCount - 1, color: '#f4d35e' }], otherwise: 'none' } },
  ];
}

const moodButtons: { mood: string; color: '#7b9acc' | '#f2cc8f' | '#81b29a' | '#c08497' | '#e07a5f'; x: number }[] = [
  { mood: 'Calm', color: '#7b9acc', x: 24 },
  { mood: 'Happy', color: '#f2cc8f', x: 68 },
  { mood: 'Focused', color: '#81b29a', x: 112 },
  { mood: 'Tired', color: '#c08497', x: 156 },
  { mood: 'Stressed', color: '#e07a5f', x: 200 },
];

const moodGarden: Recipe = {
  version: 1,
  title: 'Mood Garden',
  icon: 'sun',
  size: { w: 5, h: 16 },
  data: [{
    id: 'moods',
    name: 'Mood entries',
    fields: [
      { id: 'mood', name: 'Mood', type: 'choice', choices: ['Calm', 'Happy', 'Focused', 'Tired', 'Stressed'], required: true },
      { id: 'day', name: 'Day', type: 'date', required: true },
    ],
    samples: [
      { mood: 'Calm', day: 'today' },
      { mood: 'Focused', day: 'today' },
      { mood: 'Happy', day: 'today' },
    ],
  }],
  state: [],
  view: {
    part: 'column',
    gap: 'small',
    parts: [
      {
        part: 'drawing',
        name: 'Mood garden',
        width: 224,
        height: 118,
        shapes: [
          { shape: 'circle', x: 192, y: 24, r: 13, fill: 'glow', motion: 'breathe' },
          { shape: 'path', d: 'M0 94 Q60 72 130 90 T224 84 L224 118 L0 118 Z', fill: '#7fae84', opacity: 0.45 },
          { shape: 'path', d: 'M0 100 Q112 80 224 100 L224 118 L0 118 Z', fill: '#7fae84', opacity: 0.75 },
          ...gardenFlower(38, 66, 98, 1, '#7b9acc'),
          ...gardenFlower(82, 54, 94, 2, '#f2cc8f'),
          ...gardenFlower(124, 62, 95, 3, '#81b29a'),
          ...gardenFlower(162, 50, 96, 4, '#c08497'),
          ...gardenFlower(196, 68, 100, 5, '#e07a5f'),
        ],
      },
      {
        part: 'drawing',
        name: 'Pick your mood',
        width: 224,
        height: 46,
        shapes: moodButtons.flatMap<Shape>(({ mood, color, x }) => [
          {
            shape: 'circle',
            x,
            y: 16,
            r: 12,
            name: `Plant ${mood}`,
            fill: color,
            stroke: 'card',
            width: 1.5,
            press: [{ do: 'add_entry', to: 'moods', values: { mood, day: 'today' } }],
          },
          { shape: 'circle', x, y: 16, r: 4, fill: '#f4d35e' },
          { shape: 'words', x, y: 40, text: mood, size: 8, anchor: 'middle', fill: 'muted' },
        ]),
      },
      {
        part: 'number',
        name: 'Blooms this week',
        value: { count: 'moods', where: [{ field: 'day', is: 'this_week' }] },
      },
      {
        part: 'list',
        of: 'moods',
        title: 'mood',
        newest_first: true,
        limit: 4,
        empty: 'Tap a flower to plant a mood.',
        can_remove: true,
      },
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

export const examples: readonly Recipe[] = [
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
];
