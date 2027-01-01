import { body } from './body.ts';
import type { Color, Recipe, Shape } from './recipe.ts';

const passiveParts = new Set(['Head', 'Neck', 'Knees']);
const muscleChoices = [...new Set(body.map(part => part.muscle).filter(name => !passiveParts.has(name)))];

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
      { id: 'muscle', name: 'Muscle', type: 'choice', choices: muscleChoices, required: true },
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
          ...body.map<Shape>(part => passiveParts.has(part.muscle)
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

export const examples: readonly Recipe[] = [
  workoutMuscles,
  habitWeek,
  moodGarden,
  focusTimer,
];
