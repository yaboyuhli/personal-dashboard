import type { Color, Recipe, Shape } from './recipe.ts';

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
    otherwise: 'subtle',
  };
}

function musclePath(name: string, d: string): Shape {
  return {
    shape: 'path',
    d,
    name,
    fill: muscleFill(name),
    stroke: 'muted',
    width: 1.5,
    press: [{ do: 'set', state: 'picked', to: name }],
  };
}

const workoutMuscles: Recipe = {
  version: 1,
  title: "Today's Workout",
  icon: 'barbell',
  size: { w: 6, h: 16 },
  data: [{
    id: 'sets',
    name: 'Workout sets',
    fields: [
      {
        id: 'muscle',
        name: 'Muscle',
        type: 'choice',
        choices: [
          'Chest', 'Shoulders', 'Biceps', 'Forearms', 'Abs', 'Quads',
          'Upper back', 'Lats', 'Triceps', 'Lower back', 'Glutes', 'Hamstrings',
        ],
        required: true,
      },
      { id: 'exercise', name: 'Exercise', type: 'text', required: true },
      { id: 'sets', name: 'Sets', type: 'number', required: true },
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
        width: 240,
        height: 150,
        shapes: [
          { shape: 'words', x: 60, y: 12, text: 'Front', size: 10, fill: 'muted' },
          { shape: 'words', x: 180, y: 12, text: 'Back', size: 10, fill: 'muted' },
          // Heads
          { shape: 'circle', x: 60, y: 26, r: 9, fill: 'card', stroke: 'muted', width: 1.5 },
          { shape: 'circle', x: 180, y: 26, r: 9, fill: 'card', stroke: 'muted', width: 1.5 },
          // Front muscles (6 groups, symmetrical around x=60)
          musclePath('Shoulders', 'M36 39 C38 35 45 35 48 39 L46 50 L35 49 Z M84 39 C82 35 75 35 72 39 L74 50 L85 49 Z'),
          musclePath('Chest', 'M48 40 L60 42 L72 40 L71 57 L60 55 L49 57 Z'),
          musclePath('Biceps', 'M34 51 L43 52 L41 69 L32 68 Z M86 51 L77 52 L79 69 L88 68 Z'),
          musclePath('Forearms', 'M31 71 L40 72 L37 92 L29 91 Z M89 71 L80 72 L83 92 L91 91 Z'),
          musclePath('Abs', 'M50 59 L70 59 L68 88 L52 88 Z'),
          musclePath('Quads', 'M48 91 L59 91 L57 132 L46 132 Z M72 91 L61 91 L63 132 L74 132 Z'),
          // Back muscles (6 groups, symmetrical around x=180)
          musclePath('Upper back', 'M164 38 L180 36 L196 38 L192 54 L168 54 Z'),
          musclePath('Lats', 'M165 55 L179 55 L177 74 L167 72 Z M195 55 L181 55 L183 74 L193 72 Z'),
          musclePath('Triceps', 'M154 48 L163 49 L161 69 L152 68 Z M206 48 L197 49 L199 69 L208 68 Z'),
          musclePath('Lower back', 'M170 74 L190 74 L188 89 L172 89 Z'),
          musclePath('Glutes', 'M167 90 L179 90 L178 106 L166 104 Z M193 90 L181 90 L182 106 L194 104 Z'),
          musclePath('Hamstrings', 'M167 108 L178 108 L176 134 L166 134 Z M193 108 L182 108 L184 134 L194 134 Z'),
        ],
      },
      { part: 'text', text: ['Selected: ', { state: 'picked' }], style: 'small', color: 'muted' },
      { part: 'form', to: 'sets', fields: ['muscle', 'exercise', 'sets', 'weight', 'day'], button: 'Log set' },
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
        part: 'progress',
        name: 'Completed this week',
        style: 'bar',
        value: {
          count: 'habits',
          where: [
            { field: 'done', is: 'equal', value: true },
            { field: 'day', is: 'this_week' },
          ],
        },
        goal: { state: 'goal' },
      },
      { part: 'form', to: 'habits', fields: ['habit', 'day'], button: 'Add habit' },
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

const moodGarden: Recipe = {
  version: 1,
  title: 'Mood Garden',
  icon: 'sun',
  size: { w: 4, h: 13 },
  data: [{
    id: 'moods',
    name: 'Mood entries',
    fields: [
      {
        id: 'mood',
        name: 'Mood',
        type: 'choice',
        choices: ['Calm', 'Happy', 'Focused', 'Tired', 'Stressed'],
        required: true,
      },
      { id: 'note', name: 'Note', type: 'text' },
      { id: 'day', name: 'Day', type: 'date', required: true },
    ],
    samples: [
      { mood: 'Calm', note: 'Quiet morning tea', day: 'today' },
      { mood: 'Focused', note: 'Finished deep work', day: 'today' },
      { mood: 'Happy', note: 'Sunny walk outside', day: 'today' },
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
        width: 200,
        height: 110,
        shapes: [
          { shape: 'circle', x: 168, y: 24, r: 12, fill: 'glow', motion: 'breathe' },
          { shape: 'path', d: 'M0 92 Q100 76 200 92 L200 110 L0 110 Z', fill: 'subtle' },
          // Flower 1 (grows at 1+ entries)
          { shape: 'line', x1: 50, y1: 90, x2: 50, y2: 60, stroke: 'muted', width: 2.5 },
          {
            shape: 'circle', x: 50, y: 54, r: 10, motion: 'sway',
            fill: {
              rules: [{ if: { count: 'moods', where: [{ field: 'day', is: 'this_week' }] }, is: 'more', than: 0, color: 'accent' }],
              otherwise: 'card',
            },
            stroke: 'muted', width: 1.5,
          },
          // Flower 2 (grows at 2+ entries)
          { shape: 'line', x1: 100, y1: 86, x2: 100, y2: 46, stroke: 'muted', width: 2.5 },
          {
            shape: 'circle', x: 100, y: 39, r: 12, motion: 'float',
            fill: {
              rules: [{ if: { count: 'moods', where: [{ field: 'day', is: 'this_week' }] }, is: 'more', than: 1, color: 'glow' }],
              otherwise: 'card',
            },
            stroke: 'muted', width: 1.5,
          },
          // Flower 3 (grows at 3+ entries)
          { shape: 'line', x1: 150, y1: 90, x2: 150, y2: 58, stroke: 'muted', width: 2.5 },
          {
            shape: 'circle', x: 150, y: 52, r: 10, motion: 'sway',
            fill: {
              rules: [{ if: { count: 'moods', where: [{ field: 'day', is: 'this_week' }] }, is: 'more', than: 2, color: 'accent' }],
              otherwise: 'card',
            },
            stroke: 'muted', width: 1.5,
          },
        ],
      },
      {
        part: 'number',
        name: 'Blooms this week',
        value: { count: 'moods', where: [{ field: 'day', is: 'this_week' }] },
      },
      { part: 'form', to: 'moods', fields: ['mood', 'note', 'day'], button: 'Plant mood' },
      {
        part: 'list',
        of: 'moods',
        title: 'mood',
        details: ['note'],
        newest_first: true,
        limit: 5,
        empty: 'Plant your first mood.',
        can_remove: true,
      },
    ],
  },
};

const focusTimer: Recipe = {
  version: 1,
  title: 'Focus Timer',
  icon: 'clock',
  size: { w: 4, h: 11 },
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
