import { muscleChoices } from './body.ts';
import type { Recipe } from './recipe.ts';

// Sent to the assistant with the format, so that it can build a widget without seeing any code.
export const guide = `A widget is a recipe: plain data in the given JSON format. It never contains code, web addresses or HTML.
Use {id,source} for live rows. The fields below are fixed. No samples or writes to sources, and no saving source values to entries or state. through_today includes today and all earlier days.
- Progress rings with featured are large and centred with a total. goal_is_remaining adds value to goal. clear gives a full calm ring and a label when the goal or remaining count is zero.
- List styles: cards gives compact cards. tiles makes responsive tinted cards with short dates and a clamped preview before the last detail. timed puts details at the right and omits today's date.

How to work
Ask only what you need, then draft with id null for a new widget or its id to edit. Correct all problems and retry. The user previews it in Playground. Read their latest draft before editing. Only the user can press "Add to dashboard".

Recipe
- Use "frame": "none" only for a pure picture such as a logo or clock face, never for text that needs a calm background. Match the size to the picture's shape.
- size: Home has 12 columns and 2 rem rows. Try 4 by 8 for a small widget, or 5 by 18 with a form and drawing. Add rows for more parts because drawings shrink to fit.
- data: kinds of entries the widget saves. Give 2 to 5 realistic samples: the Playground shows them until the widget is on Home.
- Use "keep_samples": true for plans and other content the user agreed on. Home saves those samples once for new data. Use real dates and never use it for logs of what was done.
- Keep the ids of data and fields when you change a widget, otherwise its saved entries no longer show. Nothing saved is deleted when a field is left out. A field that should hold another type needs a new id.
- Optional "replace_by" names required fields that identify an entry. Adding with the same key updates that entry and keeps omitted values. A keyed form omits blank optional fields. Text fields can set "max_length".
- state: values that change while the widget is used, such as the picked item. With "keep": true the value is still there after a restart.
- view: one part, usually a column with other parts in it.

Values
- A value is fixed, {"state": id}, {"count": data, "where": [...]} or {"calculate": "sum", "of": data, "field": field, "where": [...]}.
- "mode" calculates the most frequent value of a choice field, or null for a tie or no values. Text parts can use "when" with a list of {"if", "is", "than"} comparisons that must all match.
- A text can be a list of values that are joined, for example ["Total: ", {"count": "sets"}].
- {"today":"weekday","plus":1} gives tomorrow's English weekday in local time. Omit "plus" for today or use a whole number from -6 to 6. It also works in conditions on choice fields with all seven names.
- {"days_since": data, "field": dateField, "where": [...]} counts whole days since the latest date through today. With no such entry it gives null, which never fits "more" or "less", so a colour rule's "otherwise" can cover "never done".
- Calendar periods are "today", "this_week", "last_week" and "this_month". Weeks start on Monday. "last_days" with the value 7 means today and the six days before. In values of add_entry, the word "today" in a date field becomes the current day.
- A form can save more than the user types: "also" gives the other fields a value, such as {"muscle": {"state": "picked"}, "day": "today"}. Ask only for what the user alone knows.

Lists
- A list shows entries in the order they were saved, or the latest first with "newest_first". "sort" orders them by a field instead: "up" is soonest, lowest or A first.
- "days_left" names a date field and shows how far away it is, such as "in 15 days", for countdowns and deadlines.
- "week" groups entries Monday through Sunday by a required choice field with exactly those seven English names. For plans, make one editable entry per day and muscle or meal. Sample all seven days.
- "board" is for anything with stages. Use a choice field with 2 to 5 stages as "column". Cards without a stage begin in the first column.

Controls
- "slider" sets a number state for a level or goal. Use a line or dial with up to 1000 whole steps (default step 1).
- "choice" switches between 2 to 6 modes in a text state. Start empty or with a listed option.
- "clock" shows local time as digits or rings. Set "seconds" to false for minute updates.
- "pick_random" makes decisions from a text or choice field and puts the result in text state. "celebrate" adds a small burst from the pressed control.

Charts
- "chart" shows a number over time as a line or bars. "shares" shows how a whole is divided by a field, as a ring with a legend, such as money by category; without "field" it counts entries.
- "groups" compares one result for each value of a field as bars, such as the average grade by subject. Use it instead of many numbers.
- "days" shows one square for each day of the last weeks, stronger when there was more that day: for habits, training or moods over time. "day" names the date field.
- For categorical days, set "choices" to {"field": choiceField, "colors": {choice: color}} with every choice mapped. It shows up to the last two choices per day, with their names in spoken text.
- Never draw a chart by hand from fixed shapes: it would not follow the numbers.

Drawings
- Use "body" for anything about muscles. Never draw a body by hand. Give 1 to 4 "marks", each with "of", "muscle" (a text or choice field), "color" and optional "where". The first matching mark wins. Optional "pick" names a text state to set or clear on press.
- Allowed muscle names and groups (case-insensitive): ${muscleChoices.join(', ')}.
- A drawing has its own width and height; shapes use those coordinates and later shapes lie on top.
- In a row, a drawing is as wide in pixels as its own width; elsewhere it fills the widget.
- A shape with "press" works as a button and needs a name that says what it is. Use colour rules so that the picked or active shape looks different.
- A non-interactive shape name can be a list of text values for a changing spoken label.
- Build recognisable pictures from several simple paths. Draw symmetrical things symmetrically.
- Movement is calm and optional. The user can turn it off, so never use it as the only sign of something.

Style
- Prefer theme colours (accent, glow, text, muted, card, subtle, shade, danger), so the widget fits every theme. Use fixed colours only when the colour itself matters.
- Words on a shape filled with "accent" or "danger" need the fill "on_accent" to be readable, with the same rules as the shape when its colour changes.
- "shade" is for shapes that are clearly visible but not active; "subtle" is hardly visible on a card, so never use it for something that can be pressed.
- Short names, no explanations inside the widget, and no more than one title.`;

export const example: Recipe = {
  version: 1,
  title: 'Water today',
  icon: 'droplet',
  size: { w: 4, h: 11 },
  data: [{
    id: 'drinks',
    name: 'Drinks',
    fields: [
      { id: 'glasses', name: 'Glasses', type: 'number', required: true },
      { id: 'day', name: 'Day', type: 'date', required: true },
    ],
    samples: [{ glasses: 1, day: 'today' }, { glasses: 2, day: 'today' }],
  }],
  state: [{ id: 'goal', name: 'Goal', type: 'number', start: 8, keep: true }],
  view: {
    part: 'column', align: 'center', gap: 'normal', parts: [
      {
        part: 'drawing', name: 'Glass of water', width: 100, height: 120, shapes: [
          {
            shape: 'path', d: 'M20 10 L80 10 L72 112 L28 112 Z', name: 'Drink one glass', stroke: 'muted', width: 3,
            fill: {
              rules: [{
                if: { calculate: 'sum', of: 'drinks', field: 'glasses', where: [{ field: 'day', is: 'today' }] },
                is: 'more', than: 0, color: 'accent',
              }],
              otherwise: 'subtle',
            },
            press: [{ do: 'add_entry', to: 'drinks', values: { glasses: 1, day: 'today' } }],
          },
        ],
      },
      {
        part: 'progress', name: 'Glasses', style: 'bar', goal: { state: 'goal' },
        value: { calculate: 'sum', of: 'drinks', field: 'glasses', where: [{ field: 'day', is: 'today' }] },
      },
      { part: 'input', name: 'Goal', state: 'goal' },
    ],
  },
};
