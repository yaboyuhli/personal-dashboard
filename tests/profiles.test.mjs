import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setImmediate } from 'node:timers/promises';
import test from 'node:test';
import { z } from 'zod';
import { moduleDatabase } from '../src/core/database.ts';
import { assistantSizeLimits, clampAssistantSize } from '../src/shared/profile-preferences.ts';
import { defaultWelcome, pasteWelcomeWords, welcomeSchema, wordsOfDay } from '../src/shared/welcome-day.ts';
import { Profiles } from '../src/core/profiles.ts';
import {
  changeHomeWidget, defaultHomeLayout, homeGreetingHeight, homeGreetingId, homeLayoutSchema,
  homeMaxRows, mergeHomeLayout, readHomeLayout, reorderHomeWidget, resizeHomeWidget,
  setHomeWidgetHidden, setHomeWidgetStyle, snapHomeRect,
} from '../src/shared/home-layout.ts';
import { backdropPresets, scaleBackdrop, backdropSchema } from '../src/shared/backdrop.ts';
import { builtInThemes, checkReadability, contrast, defaultThemes, pageGlow, suggestColor, themeSchema } from '../src/shared/themes.ts';

test('profile preferences upgrade, validate, and stay with their profile', async t => {
  const root = mkdtempSync(join(tmpdir(), 'dashboard-'));
  const migrations = [{ id: 'alpha', migrations: [
    "CREATE TABLE alpha_items (value TEXT); INSERT INTO alpha_items VALUES ('kept')",
  ] }];
  const original = new Profiles(root, migrations);
  const profiles = new Profiles(root, migrations);
  t.after(async () => {
    await original.close();
    await profiles.close();
    rmSync(root, { recursive: true, force: true });
  });

  const created = await original.create(null, 'Personal');
  assert.equal(created.ok, true);
  await original.close();
  const folder = join(root, 'profiles');
  const file = join(folder, created.value.id, 'data.sqlite');
  const db = new DatabaseSync(file);
  db.exec("DROP TABLE core_word_sources; DROP TABLE core_word_addresses; DROP TABLE core_welcome_starts; DROP TABLE core_welcome_settings; DROP TABLE core_assistant; DROP TABLE core_theme_draft; DROP TABLE core_themes; DROP TABLE core_preferences; UPDATE core_migrations SET count = 3 WHERE id = 'core'");
  db.close();

  const opened = await profiles.switch(null, created.value.id);
  assert.equal(opened.ok, true);
  const { token } = opened.value;
  const defaults = { ok: true, value: { appearance: 'system', startPage: 'home', motion: 'calm' } };
  const preferences = { appearance: 'dark', startPage: 'module:removed', motion: 'lively' };
  const invalid = { ok: false, code: 'INVALID_INPUT' };
  assert.deepEqual(profiles.readPreferences(token), defaults);
  for (const input of [
    { ...preferences, appearance: 'auto' }, { ...preferences, startPage: 'settings' },
    { ...preferences, motion: 'fast' }, { ...preferences, extra: true }, { appearance: 'dark' },
    ...[-1, 101, 0.5, '50'].map(seeThrough => ({ ...preferences, seeThrough })),
    ...[['titlebar'], ['sidebar', 'sidebar']].map(seeThroughPlaces => ({ ...preferences, seeThroughPlaces })),
  ]) assert.deepEqual(profiles.savePreferences(token, input), invalid);
  assert.deepEqual(await profiles.create(token, 'Invalid', { ...preferences, startPage: 'settings' }), invalid);
  assert.deepEqual(await profiles.create(token, 'Invalid', { ...preferences, motion: 'fast' }), invalid);
  assert.deepEqual(profiles.savePreferences(token, preferences), { ok: true, value: null });
  assert.deepEqual(profiles.readPreferences(token), { ok: true, value: preferences });

  const legacy = new DatabaseSync(file);
  legacy.prepare('UPDATE core_preferences SET preferences = ?').run('{"appearance":"dark","startPage":"home"}');
  legacy.close();
  assert.deepEqual(profiles.readPreferences(token), {
    ok: true, value: { appearance: 'dark', startPage: 'home', motion: 'calm' },
  });

  const glass = { ...preferences, seeThrough: 75, seeThroughPlaces: ['sidebar', 'widgets'] };
  assert.deepEqual(profiles.savePreferences(token, glass), { ok: true, value: null });
  assert.deepEqual(profiles.readPreferences(token), { ok: true, value: glass });

  const dock = { assistantPlace: 'bottom', assistantSideWidth: 480, assistantBottomHeight: 360 };
  const damagedDock = new DatabaseSync(file);
  damagedDock.prepare('UPDATE core_preferences SET preferences = ?').run(JSON.stringify({
    ...preferences, ...dock, assistantPlace: 'float', assistantSideWidth: '480', futureField: true,
    seeThrough: 101, seeThroughPlaces: ['titlebar'],
  }));
  damagedDock.close();
  assert.deepEqual(profiles.readPreferences(token), {
    ok: true, value: { ...preferences, assistantBottomHeight: 360 },
  });
  assert.deepEqual(profiles.savePreferences(token, { ...preferences, assistantBottomHeight: -1 }), invalid);
  assert.deepEqual(profiles.savePreferences(token, { ...preferences, ...dock }), { ok: true, value: null });
  const changedMotion = { ...preferences, motion: 'off' };
  assert.deepEqual(profiles.savePreferences(token, changedMotion), { ok: true, value: null });
  assert.deepEqual(profiles.readPreferences(token), { ok: true, value: { ...changedMotion, ...dock } });

  const lastFile = join(root, 'last-profile.json');
  const savedLast = readFileSync(lastFile);
  renameSync(lastFile, lastFile + '.saved');
  mkdirSync(lastFile); // Block the atomic rename of the startup preference.
  let other;
  try {
    other = await profiles.create(token, 'Work');
    assert.equal(other.ok, true);
    assert.deepEqual(profiles.list().active, other.value);
    assert.equal(profiles.list().last, other.value.id);
    assert.deepEqual(profiles.readPreferences(other.value.token), defaults);
  } finally {
    rmSync(lastFile, { recursive: true });
    renameSync(lastFile + '.saved', lastFile);
  }
  assert.deepEqual(readFileSync(lastFile), savedLast);

  assert.deepEqual(profiles.readPreferences(token), { ok: false, code: 'PROFILE_CHANGED' });
  assert.deepEqual(profiles.savePreferences(token, defaults.value), { ok: false, code: 'PROFILE_CHANGED' });
  const damage = new DatabaseSync(file);
  assert.equal(damage.prepare('SELECT value FROM alpha_items').get().value, 'kept');
  damage.prepare('UPDATE core_preferences SET preferences = ?').run('{"appearance":"dark","startPage":"settings"}');
  damage.close();
  const reopened = await profiles.switch(other.value.token, created.value.id);
  assert.equal(reopened.ok, true);
  assert.deepEqual(profiles.readPreferences(reopened.value.token), defaults);

  const broken = new Profiles(root, [{ id: 'alpha', migrations: ['invalid SQL'] }]);
  try {
    const previous = await broken.switch(null, created.value.id);
    assert.equal(previous.ok, true);
    assert.equal((await broken.create(previous.value.token, 'Incomplete', preferences)).ok, false);
    assert.deepEqual(broken.list().active, previous.value);
    assert.deepEqual(broken.readPreferences(previous.value.token), defaults);
    assert.deepEqual(readdirSync(folder).sort(), [created.value.id, other.value.id].sort());
  } finally {
    await broken.close();
  }
});

test('assistant size leaves room for the page and keeps the requested size on window changes', () => {
  for (const [place, room, smaller, min, smallerMax] of [
    ['side', 1100, 790, 312, 470],
    ['bottom', 880, 500, 240, 340],
  ]) {
    const wish = 500;
    assert.equal(clampAssistantSize(1, assistantSizeLimits(place, room)), min);
    assert.equal(clampAssistantSize(wish, assistantSizeLimits(place, smaller)), smallerMax);
    assert.equal(clampAssistantSize(wish, assistantSizeLimits(place, room)), wish);
    assert.equal(clampAssistantSize(wish, assistantSizeLimits(place, 0)), 0);
  }
});

test('themes upgrade, validate, stay with their profile, and check readability', async t => {
  const root = mkdtempSync(join(tmpdir(), 'dashboard-'));
  const migrations = [{ id: 'alpha', migrations: [
    "CREATE TABLE alpha_items (value TEXT); INSERT INTO alpha_items VALUES ('kept')",
  ] }];
  const original = new Profiles(root, migrations);
  const profiles = new Profiles(root, migrations);
  t.after(async () => {
    await original.close();
    await profiles.close();
    rmSync(root, { recursive: true, force: true });
  });
  const created = await original.create(null, 'Personal', { appearance: 'dark', startPage: 'home' });
  assert.equal(created.ok, true);
  await original.close();
  const file = join(root, 'profiles', created.value.id, 'data.sqlite');
  const db = new DatabaseSync(file);
  db.exec("DROP TABLE core_word_sources; DROP TABLE core_word_addresses; DROP TABLE core_welcome_starts; DROP TABLE core_welcome_settings; DROP TABLE core_assistant; DROP TABLE core_theme_draft; DROP TABLE core_themes; UPDATE core_migrations SET count = 4 WHERE id = 'core'");
  db.close();

  const opened = await profiles.switch(null, created.value.id);
  assert.equal(opened.ok, true);
  const { token } = opened.value;
  const defaults = { ok: true, value: defaultThemes };
  assert.deepEqual(profiles.readThemes(token), defaults);
  const id = '36ac9180-c0bd-4c45-934a-cff128bf6cfe';
  const theme = { ...builtInThemes[1].theme, name: 'Personal theme' };
  const value = { active: id, themes: [{ id, theme }] };
  for (const invalid of [
    { ...value, active: 'missing' },
    { ...value, themes: [{ id: 'plum', theme }] },
    { ...value, themes: Array(51).fill({ id, theme }) },
    ...[
      { version: 2 }, { name: '' }, { textFont: 'custom' }, { radius: -1 }, { glow: 1.5 },
      { light: { ...theme.light, accent: 'red' } }, { css: 'color: red' },
    ].map(change => ({ ...value, themes: [{ id, theme: { ...theme, ...change } }] })),
  ]) assert.deepEqual(profiles.saveThemes(token, invalid), { ok: false, code: 'INVALID_INPUT' });
  assert.deepEqual(profiles.saveThemes(token, value), { ok: true, value: null });
  assert.deepEqual(profiles.readThemes(token), { ok: true, value });

  const other = await profiles.create(token, 'Work');
  assert.equal(other.ok, true);
  assert.deepEqual(profiles.readThemes(other.value.token), defaults);
  assert.deepEqual(profiles.saveThemes(token, defaultThemes), { ok: false, code: 'PROFILE_CHANGED' });
  const damage = new DatabaseSync(file);
  assert.equal(damage.prepare('SELECT value FROM alpha_items').get().value, 'kept');
  damage.prepare('UPDATE core_themes SET themes = ?').run('{broken');
  damage.close();
  const reopened = await profiles.switch(other.value.token, created.value.id);
  assert.equal(reopened.ok, true);
  assert.deepEqual(profiles.readThemes(reopened.value.token), defaults);
  assert.deepEqual(profiles.readPreferences(reopened.value.token), {
    ok: true, value: { appearance: 'dark', startPage: 'home', motion: 'calm' },
  });
  for (const { id, theme } of builtInThemes) assert.deepEqual(checkReadability(theme, id === 'calm'), []);
  const plain = { background: '#ffffff', card: '#ffffff', text: '#000000', accent: '#000000', glow: '#000000' };
  assert.equal(pageGlow(plain, 100, ['#000000']), 16);
  assert.ok(pageGlow(plain, 100, ['#767676']) < 2);
  const suggestion = suggestColor('#cccccc', ['#ffffff']);
  assert.ok(suggestion && contrast(suggestion, '#ffffff') >= 4.5);

  // Moving backdrop validation and presets
  const withoutBackdrop = { ...builtInThemes[1].theme };
  delete withoutBackdrop.backdrop;
  assert.equal(themeSchema.safeParse(withoutBackdrop).success, true);
  for (const preset of Object.values(backdropPresets)) {
    assert.equal(backdropSchema.safeParse(preset).success, true);
  }
  assert.deepEqual([0.1, 1, 5].map(scale => scaleBackdrop(backdropPresets.waves, 1, scale).layers[0].amount), [2, 5, 8]);
  const baseLayer = backdropPresets.fire.layers[0];
  const flameLayer = backdropPresets.fire.layers[1];
  for (const invalidBackdrop of [
    { strength: 101, layers: [baseLayer] },
    { strength: 50, layers: [] },
    { strength: 50, layers: [baseLayer, baseLayer, baseLayer, baseLayer] },
    { strength: 50, layers: [flameLayer, flameLayer] },
    { strength: 50, layers: [flameLayer, { ...flameLayer, shape: 'aurora' }] },
    { strength: 50, layers: [flameLayer, { ...flameLayer, shape: 'wave' }] },
    { strength: 50, layers: [{ ...flameLayer, size: [4, 40] }] },
    { strength: 50, layers: [{ ...flameLayer, size: [10, 101] }] },
    { strength: 50, layers: [{ ...baseLayer, amount: 150 }, { ...baseLayer, amount: 101 }] },
    { strength: 50, layers: [{ ...baseLayer, amount: 151 }] },
    { strength: 50, layers: [{ ...baseLayer, size: [40, 20] }] },
    { strength: 50, layers: [{ ...baseLayer, life: [5, 2] }] },
    { strength: 50, layers: [{ ...baseLayer, colors: [] }] },
    { strength: 50, layers: [{ ...baseLayer, colors: ['#111111', '#222222', '#333333', '#444444', '#555555'] }] },
    { strength: 50, layers: [{ ...baseLayer, shape: 'square' }] },
    { strength: 50, layers: [baseLayer], extra: true },
  ]) assert.equal(backdropSchema.safeParse(invalidBackdrop).success, false);
});

test('Home layouts upgrade, validate, merge, and stay with their profile', async t => {
  const root = mkdtempSync(join(tmpdir(), 'dashboard-'));
  const migrations = [{ id: 'alpha', migrations: [
    "CREATE TABLE alpha_items (value TEXT); INSERT INTO alpha_items VALUES ('kept')",
  ] }];
  const original = new Profiles(root, migrations);
  const profiles = new Profiles(root, migrations);
  t.after(async () => {
    await original.close();
    await profiles.close();
    rmSync(root, { recursive: true, force: true });
  });
  const created = await original.create(null, 'Personal');
  assert.equal(created.ok, true);
  await original.close();
  const file = join(root, 'profiles', created.value.id, 'data.sqlite');
  const db = new DatabaseSync(file);
  db.exec("DROP TABLE core_word_sources; DROP TABLE core_word_addresses; DROP TABLE core_welcome_starts; DROP TABLE core_welcome_settings; DROP TABLE core_assistant; DROP TABLE core_theme_draft; DROP TABLE core_themes; DROP TABLE core_preferences; DROP TABLE core_home_layout; UPDATE core_migrations SET count = 2 WHERE id = 'core'");
  db.close();

  const opened = await profiles.switch(null, created.value.id);
  assert.equal(opened.ok, true);
  const { token } = opened.value;
  const defaults = { ok: true, value: defaultHomeLayout };
  assert.deepEqual(profiles.readHomeLayout(token), defaults);

  // Legacy ordered list upgrades to version 3 with greeting at top and widgets shifted down.
  const legacy = [
    { id: 'old.widget', size: 'medium', hidden: false },
    { id: 'alpha.widget', size: 'small', hidden: true },
  ];
  const stored = new DatabaseSync(file);
  stored.prepare('INSERT INTO core_home_layout VALUES (1, ?)').run(JSON.stringify(legacy));
  const greeting = { id: homeGreetingId, x: 0, y: 0, w: 120, h: homeGreetingHeight, hidden: false, title: false };
  const removed = { id: 'old.widget', x: 0, y: homeGreetingHeight, w: 60, h: 96, hidden: false };
  const existing = { id: 'alpha.widget', x: 60, y: homeGreetingHeight, w: 40, h: 64, hidden: true };
  const layout = { version: 3, widgets: [greeting, removed, existing] };
  assert.deepEqual(profiles.readHomeLayout(token), { ok: true, value: layout });

  // Version 2 layout (including 1x1 entries, hidden and unavailable widgets) upgrades to version 3.
  const v2 = {
    version: 2,
    widgets: [
      { id: 'old.tiny', x: 0, y: 0, w: 1, h: 1, hidden: false },
      { id: 'alpha.widget', x: 6, y: 1, w: 4, h: 8, hidden: true },
    ],
  };
  assert.deepEqual(readHomeLayout(v2), {
    version: 3,
    widgets: [
      greeting,
      { id: 'old.tiny', x: 0, y: homeGreetingHeight, w: 10, h: 16, hidden: false },
      { id: 'alpha.widget', x: 60, y: homeGreetingHeight + 8, w: 40, h: 64, hidden: true },
    ],
  });

  // Upgrading a 200-entry v2 layout never drops data, leaves greeting out, and stays saveable.
  const fullV2 = {
    version: 2,
    widgets: Array.from({ length: 200 }, (_, i) => ({
      id: `alpha.item${i}`, x: 0, y: i, w: 4, h: 1, hidden: false,
    })),
  };
  const upgradedFull = readHomeLayout(fullV2);
  assert.ok(upgradedFull);
  assert.equal(upgradedFull.widgets.length, 200);
  assert.equal(homeLayoutSchema.safeParse(upgradedFull).success, true);
  assert.equal(mergeHomeLayout(upgradedFull, [{ id: homeGreetingId, size: { w: 12, h: 3 }, title: false }]).widgets.length, 200);

  // Upgrading far-down or very tall v2 entries keeps them visible, preserves top-to-bottom order, and passes schema.
  const deepV2 = {
    version: 2,
    widgets: [
      { id: 'alpha.top', x: 0, y: 10, w: 6, h: 4, hidden: false },
      { id: 'alpha.deep', x: 0, y: 600, w: 6, h: 10, hidden: false },
      { id: 'alpha.tall', x: 6, y: 620, w: 6, h: 600, hidden: false },
    ],
  };
  const upgradedDeep = readHomeLayout(deepV2);
  assert.ok(upgradedDeep);
  assert.equal(homeLayoutSchema.safeParse(upgradedDeep).success, true);
  const [, uTop, uDeep, uTall] = upgradedDeep.widgets;
  assert.ok(uTop.y <= uDeep.y);
  assert.ok(uTall.h <= homeMaxRows && uTall.y + uTall.h <= homeMaxRows);

  // A tall hidden widget must never affect visible widgets during upgrade.
  const tallHiddenV2 = {
    version: 2,
    widgets: [
      { id: 'alpha.first', x: 0, y: 0, w: 12, h: 12, hidden: false },
      { id: 'alpha.second', x: 0, y: 12, w: 12, h: 12, hidden: false },
      { id: 'alpha.hiddenTall', x: 0, y: 24, w: 12, h: 500, hidden: true },
    ],
  };
  const upgradedTallHidden = readHomeLayout(tallHiddenV2);
  assert.ok(upgradedTallHidden);
  assert.equal(homeLayoutSchema.safeParse(upgradedTallHidden).success, true);
  assert.deepEqual(upgradedTallHidden.widgets[1], { id: 'alpha.first', x: 0, y: homeGreetingHeight, w: 120, h: 96, hidden: false });
  assert.deepEqual(upgradedTallHidden.widgets[2], { id: 'alpha.second', x: 0, y: homeGreetingHeight + 96, w: 120, h: 96, hidden: false });
  assert.equal(upgradedTallHidden.widgets[3].hidden, true);
  assert.ok(upgradedTallHidden.widgets[3].y + upgradedTallHidden.widgets[3].h <= homeMaxRows);

  // Save and read back version 3 layout (including card: false and title: false).
  assert.deepEqual(profiles.saveHomeLayout(token, layout), { ok: true, value: null });
  assert.deepEqual(JSON.parse(stored.prepare('SELECT layout FROM core_home_layout').get().layout), layout);
  stored.close();

  // Schema limits and strict validation.
  for (const invalid of [
    legacy, v2, { ...layout, extra: true }, { ...layout, version: 1 },
    ...[
      [existing, existing],
      [{ ...existing, hidden: 1 }],
      [{ ...existing, extra: true }],
      [{ ...existing, id: ' ' }],
      [{ ...existing, x: 81 }],
      [{ ...existing, y: -1 }],
      [{ ...existing, w: 3 }],
      [{ ...existing, h: 15 }],
      [{ ...existing, y: homeMaxRows - existing.h + 1 }],
      [{ ...existing, h: 1.5 }],
      [{ ...existing, card: true }],
      [{ ...existing, title: true }],
      Array.from({ length: 201 }, (_, index) => ({ ...existing, id: `alpha.widget${index}` })),
    ].map(widgets => ({ version: 3, widgets })),
  ]) assert.deepEqual(profiles.saveHomeLayout(token, invalid), { ok: false, code: 'INVALID_INPUT' });
  assert.deepEqual(profiles.readHomeLayout(token), { ok: true, value: layout });

  // Merge keeps unavailable widgets untouched and places new ones in first free spot.
  const added = { id: 'new.widget', size: 'medium' };
  const offered = [{ id: homeGreetingId, size: { w: 12, h: 3 }, card: false, title: false }, { id: existing.id, size: 'large' }, added];
  const merged = mergeHomeLayout(layout, offered);
  const placed = { id: added.id, x: 0, y: homeGreetingHeight, w: 60, h: 96, hidden: false };
  assert.deepEqual(merged.widgets, [greeting, removed, existing, placed]);

  const frameless = { card: false, title: false };
  const withFrameDefaults = mergeHomeLayout(merged, [
    ...offered.slice(0, -1),
    { ...added, ...frameless },
    { id: 'playground.picture', size: { w: 4, h: 8 }, ...frameless },
  ]);
  assert.deepEqual(withFrameDefaults.widgets, [
    ...merged.widgets,
    { id: 'playground.picture', x: 60, y: homeGreetingHeight, w: 40, h: 64, hidden: false, ...frameless },
  ]);

  // Moving and resizing allow overlap without pushing other widgets, and layers follow array order.
  const ids = new Set([homeGreetingId, removed.id, existing.id, placed.id]);
  const shown = setHomeWidgetHidden(merged, ids, existing.id, false);
  assert.deepEqual(shown.widgets[2], { ...existing, x: 60, y: homeGreetingHeight, hidden: false });
  const overlapped = changeHomeWidget(shown, ids, placed.id, 'move', 30, 0);
  assert.deepEqual(overlapped.widgets[1], removed);
  assert.deepEqual(overlapped.widgets[2], shown.widgets[2]);
  assert.deepEqual(overlapped.widgets[3], { ...placed, x: 30 });
  const resized = resizeHomeWidget(overlapped, ids, placed.id, { left: -10, top: -4, right: 10, bottom: 8 });
  assert.deepEqual(resized.widgets[3], { ...placed, x: 20, y: homeGreetingHeight - 4, w: 80, h: 108 });
  const styled = setHomeWidgetStyle(resized, ids, placed.id, { card: false, title: false });
  assert.equal(styled.widgets[3].card, false);
  assert.equal(styled.widgets[3].title, false);
  const restoredStyle = setHomeWidgetStyle(styled, ids, placed.id, { card: true, title: true });
  assert.equal('card' in restoredStyle.widgets[3], false);
  assert.equal('title' in restoredStyle.widgets[3], false);
  const toBack = reorderHomeWidget(restoredStyle, ids, placed.id, 'back');
  assert.equal(toBack.widgets[0].id, placed.id);
  const toFront = reorderHomeWidget(toBack, ids, placed.id, 'front');
  assert.equal(toFront.widgets[toFront.widgets.length - 1].id, placed.id);

  // Snapping aligns edges and centres to other widgets and page edges/centre.
  const snappedEdge = snapHomeRect({ x: 59, y: 24, w: 30, h: 40 }, [{ x: 0, y: 24, w: 60, h: 40 }], 'move', 2, 2);
  assert.equal(snappedEdge.rect.x, 60);
  assert.ok(snappedEdge.guides.some(g => g.axis === 'x' && g.value === 60));
  const snappedCentre = snapHomeRect({ x: 46, y: 100, w: 30, h: 40 }, [], 'move', 2, 2);
  assert.equal(snappedCentre.rect.x, 45); // centre 45 + 15 = 60 (page centre)
  assert.ok(snappedCentre.guides.some(g => g.axis === 'x' && g.value === 60));

  const other = await profiles.create(token, 'Work');
  assert.equal(other.ok, true);
  assert.deepEqual(profiles.readHomeLayout(other.value.token), defaults);
  assert.deepEqual(profiles.saveHomeLayout(token, []), { ok: false, code: 'PROFILE_CHANGED' });
  const damage = new DatabaseSync(file);
  assert.equal(damage.prepare('SELECT value FROM alpha_items').get().value, 'kept');
  damage.prepare('UPDATE core_home_layout SET layout = ?').run(JSON.stringify({ version: 3, widgets: [existing, existing] }));
  damage.close();
  const reopened = await profiles.switch(other.value.token, created.value.id);
  assert.equal(reopened.ok, true);
  assert.deepEqual(profiles.readHomeLayout(reopened.value.token), defaults);
});

test('module SQL stays inside its namespace', () => {
  const handle = new DatabaseSync(':memory:');
  try {
    handle.exec('CREATE TABLE beta_items (id PRIMARY KEY); CREATE TABLE core_migrations (id, count)');
    const alpha = moduleDatabase(handle, 'alpha');
    alpha.exec(`
      CREATE TABLE alpha_items (id TEXT PRIMARY KEY, title TEXT);
      CREATE INDEX alpha_title ON alpha_items (title);
      ALTER TABLE alpha_items ADD COLUMN done INTEGER DEFAULT 0;
      INSERT INTO alpha_items VALUES ('a', 'Mine', 0);
    `);
    const own = alpha.prepare('SELECT title FROM alpha_items');
    assert.equal(own.get().title, 'Mine');
    for (const table of ['beta_items', 'core_migrations']) {
      for (const statement of [
        `SELECT * FROM ${table}`,
        `INSERT INTO ${table} (id) VALUES (1)`,
        `UPDATE ${table} SET id = 2`,
        `DELETE FROM ${table}`,
        `SELECT * FROM alpha_items JOIN ${table}`,
        `ALTER TABLE ${table} ADD COLUMN title`,
        `DROP TABLE ${table}`,
      ]) assert.throws(() => alpha.exec(statement), /authoriz|prohibit/, statement);
    }
    for (const statement of [
      "ATTACH ':memory:' AS other",
      'PRAGMA user_version',
      'SELECT * FROM sqlite_schema',
      'CREATE TABLE alpha_catalog AS SELECT * FROM sqlite_schema',
      'DELETE FROM sqlite_schema',
      'ALTER TABLE alpha_items RENAME TO beta_stolen',
      'CREATE TEMP TABLE alpha_temp (id)',
      'CREATE VIEW alpha_view AS SELECT * FROM alpha_items',
      'CREATE TRIGGER alpha_trigger AFTER INSERT ON alpha_items BEGIN SELECT 1; END',
      'CREATE VIRTUAL TABLE alpha_search USING fts5(title)',
      "SELECT load_extension('missing')",
    ]) assert.throws(() => alpha.exec(statement), /authoriz|prohibit|may not be modified/, statement);
    assert.throws(() => alpha.exec('CREATE TABLE alpha_link (id REFERENCES beta_items(id))'), /same module/);
    assert.throws(() => alpha.prepare('SELECT * FROM alpha_link'), /no such table/);
    assert.throws(() => moduleDatabase(handle, 'sqlite').exec('SELECT * FROM sqlite_master'), /authoriz|prohibit/);
    assert.throws(() => moduleDatabase(handle, 'json').exec("SELECT * FROM json_each('[1]')"), /authoriz|prohibit/);
    assert.equal(own.get().title, 'Mine');
  } finally {
    handle.close();
  }
});

test('profiles upgrade with a readable backup, restore failures, and refuse newer data', async t => {
  const root = mkdtempSync(join(tmpdir(), 'dashboard-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const base = ["CREATE TABLE alpha_items (value TEXT); INSERT INTO alpha_items VALUES ('old')"];
  const original = new Profiles(root, [{ id: 'alpha', migrations: base }]);
  const created = await original.create(null, 'Personal');
  assert.equal(created.ok, true);
  const { id } = created.value;
  await original.close();
  const folder = join(root, 'profiles', id);
  const file = join(folder, 'data.sqlite');
  const backups = join(folder, 'backups');
  assert.throws(() => readdirSync(backups), { code: 'ENOENT' });

  function saved(path) {
    const db = new DatabaseSync(path, { readOnly: true });
    try {
      return {
        value: db.prepare('SELECT value FROM alpha_items').get().value,
        count: db.prepare("SELECT count FROM core_migrations WHERE id = 'alpha'").get().count,
      };
    } finally {
      db.close();
    }
  }

  const versionTwo = [...base, "UPDATE alpha_items SET value = 'upgraded'"];
  const newer = new Profiles(root, [{ id: 'alpha', migrations: versionTwo }]);
  assert.equal((await newer.switch(null, id)).ok, true);
  await newer.close();
  const [backup] = readdirSync(backups);
  assert.deepEqual(saved(join(backups, backup)), { value: 'old', count: 1 });
  assert.deepEqual(saved(file), { value: 'upgraded', count: 2 });

  const broken = new Profiles(root, [{
    id: 'alpha',
    migrations: [...versionTwo, "UPDATE alpha_items SET value = 'failed'", 'invalid SQL'],
  }]);
  assert.deepEqual(await broken.switch(null, id), { ok: false, code: 'UPGRADE_FAILED' });
  assert.equal(broken.list().active, null);
  assert.deepEqual(saved(file), { value: 'upgraded', count: 2 });
  assert.equal(new Profiles(root, []).list().last, null);

  const before = readFileSync(file);
  const older = new Profiles(root, [{ id: 'alpha', migrations: base }]);
  assert.deepEqual(await older.switch(null, id), { ok: false, code: 'NEWER_DATA' });
  assert.equal(older.list().active, null);
  assert.deepEqual(readFileSync(file), before);
});

test('Welcome words rotate by local day and paste entries with missing fields', () => {
  const entries = pasteWelcomeWords('First | Author | Source\r\nSecond\n\nThird | | Other');
  assert.deepEqual(entries, [
    { text: 'First', author: 'Author', source: 'Source' },
    { text: 'Second', author: undefined, source: undefined },
    { text: 'Third', author: '', source: 'Other' },
  ]);
  const start = new Date(2026, 11, 31, 1);
  const first = wordsOfDay(entries, start);
  assert.equal(wordsOfDay(entries, new Date(2026, 11, 31, 23, 59)), first);
  const next = wordsOfDay(entries, new Date(2027, 0, 1, 0));
  const last = wordsOfDay(entries, new Date(2027, 0, 2, 0));
  assert.equal(new Set([first, next, last]).size, 3);
  assert.equal(wordsOfDay(entries, new Date(2027, 0, 3, 0)), first);
  assert.equal(wordsOfDay([], start), undefined);
});

test('Welcome settings enforce limits and keep damaged data and profiles separate', async t => {
  const root = mkdtempSync(join(tmpdir(), 'dashboard-'));
  const profiles = new Profiles(root, []);
  t.after(async () => {
    await profiles.close();
    rmSync(root, { recursive: true, force: true });
  });
  const first = await profiles.create(null, 'Personal');
  assert.equal(first.ok, true);
  const { token, id } = first.value;
  const list = { name: 'Reading', kind: 'hadith', enabled: true, entries: [
    { text: 'Translation', original: 'النص', author: 'Author', source: 'Book', grading: 'Grading', link: 'https://example.org/source' },
  ] };
  const settings = { ...defaultWelcome, lists: [list] };
  assert.deepEqual(profiles.saveWelcomeSettings(token, settings), { ok: true, value: null });
  for (const invalid of [
    { ...settings, orbit: Array(9).fill({ kind: 'clock' }) },
    { ...settings, orbit: [{ kind: 'custom', text: 'x'.repeat(41), icon: 'star' }] },
    { ...settings, lists: Array(31).fill(list) },
    { ...settings, lists: [{ ...list, entries: Array(501).fill(list.entries[0]) }] },
    { ...settings, lists: [{ ...list, entries: Array(100).fill({ text: '文'.repeat(900), source: 'Book' }) }] },
    { ...settings, lists: [{ ...list, entries: [{ text: 'Translation', source: ' ' }] }] },
    { ...settings, lists: [{ ...list, kind: 'quote' }] },
  ]) {
    assert.equal(welcomeSchema.safeParse(invalid).success, false);
    assert.deepEqual(profiles.saveWelcomeSettings(token, invalid), { ok: false, code: 'INVALID_INPUT' });
  }
  assert.deepEqual(profiles.readWelcomeSettings(token), { ok: true, value: settings });
  const second = await profiles.create(token, 'Work');
  assert.equal(second.ok, true);
  assert.deepEqual(profiles.readWelcomeSettings(second.value.token), { ok: true, value: defaultWelcome });
  assert.deepEqual(profiles.saveWelcomeSettings(token, defaultWelcome), { ok: false, code: 'PROFILE_CHANGED' });

  const db = new DatabaseSync(join(root, 'profiles', id, 'data.sqlite'));
  try {
    db.prepare('UPDATE core_welcome_settings SET settings = ?').run('{damaged');
    const opened = await profiles.switch(second.value.token, id);
    assert.equal(opened.ok, true);
    assert.deepEqual(profiles.readWelcomeSettings(opened.value.token), { ok: true, value: defaultWelcome });
    assert.equal(db.prepare('SELECT settings FROM core_welcome_settings').get().settings, '{damaged');
  } finally {
    db.close();
  }
});

test('overlapping switches cannot mix profiles or admit stale calls', async t => {
  const root = mkdtempSync(join(tmpdir(), 'dashboard-'));
  const profiles = new Profiles(root, []);
  t.after(async () => {
    await profiles.close();
    rmSync(root, { recursive: true, force: true });
  });
  const first = await profiles.create(null, 'Personal');
  assert.equal(first.ok, true);
  const day = new Date(2026, 11, 31, 12);
  assert.equal(profiles.saveWelcomeSettings(first.value.token, { ...defaultWelcome, mode: 'once a day' }).ok, true);
  assert.deepEqual(profiles.welcome(first.value.token, day), { ok: true, value: { show: true, wordIndex: 0 } });
  assert.deepEqual(profiles.welcome(first.value.token, day), { ok: true, value: { show: false, wordIndex: 0 } });
  const second = await profiles.create(first.value.token, 'Work');
  assert.equal(second.ok, true);
  assert.deepEqual(profiles.welcome(second.value.token, day), { ok: true, value: { show: true, wordIndex: 0 } });
  assert.deepEqual(profiles.welcome(second.value.token, day), { ok: true, value: { show: true, wordIndex: 1 } });
  assert.equal(profiles.saveWelcomeSettings(second.value.token, { ...defaultWelcome, mode: 'never' }).ok, true);
  assert.deepEqual(profiles.welcome(second.value.token, day), { ok: true, value: { show: false, wordIndex: 0 } });
  const opening = profiles.switch(second.value.token, first.value.id);
  const overlapping = profiles.switch(second.value.token, second.value.id);
  assert.deepEqual(await profiles.listPermissions(second.value.token), { ok: false, code: 'PROFILE_CHANGED' });
  assert.deepEqual(await overlapping, { ok: false, code: 'PROFILE_CHANGED' });
  const opened = await opening;
  assert.equal(opened.ok, true);
  assert.equal(opened.value.id, first.value.id);
  assert.deepEqual(profiles.list().active, opened.value);
  assert.deepEqual(profiles.welcome(opened.value.token, day), { ok: true, value: { show: false, wordIndex: 0 } });
  assert.deepEqual(profiles.welcome(opened.value.token, new Date(2027, 0, 1, 12)), { ok: true, value: { show: true, wordIndex: 1 } });
});

test('a slow operation cannot return data after switching profiles', async t => {
  const root = mkdtempSync(join(tmpdir(), 'dashboard-'));
  const profiles = new Profiles(root, [{ id: 'alpha', migrations: [] }]);
  t.after(async () => {
    await profiles.close();
    rmSync(root, { recursive: true, force: true });
  });
  const first = await profiles.create(null, 'Personal');
  assert.equal(first.ok, true);
  const started = Promise.withResolvers();
  const finish = Promise.withResolvers();
  const operations = {
    'alpha.slow': {
      moduleId: 'alpha',
      risk: 'read',
      input: z.null(),
      output: z.string(),
      async run(_, { database, signal }) {
        started.resolve({ database, signal });
        await finish.promise;
        return 'private';
      },
    },
  };
  const pending = profiles.call(operations, first.value.token, 'alpha.slow', null);
  const { database, signal } = await started.promise;
  assert.equal((await profiles.create(first.value.token, 'Work')).ok, true);
  assert.equal(signal.aborted, true);
  assert.throws(() => database.prepare('SELECT 1'), /not open/);
  finish.resolve();
  assert.deepEqual(await pending, { ok: false, code: 'PROFILE_CHANGED' });
  assert.deepEqual(await profiles.call(operations, first.value.token, 'alpha.slow', null),
    { ok: false, code: 'PROFILE_CHANGED' });
});

test('successful window and AI changes are grouped for the active profile', async t => {
  const root = mkdtempSync(join(tmpdir(), 'dashboard-'));
  const events = [];
  const draft = {
    name: 'alpha.save', moduleId: 'alpha', risk: 'draft', permission: 'alpha.write',
    input: z.strictObject({ fail: z.boolean() }), output: z.null(),
    run({ fail }, { database }) {
      if (fail) throw new Error('Save failed');
      database.prepare('INSERT INTO alpha_items DEFAULT VALUES').run();
      return null;
    },
  };
  const operations = { [draft.name]: draft };
  const profiles = new Profiles(root, [{ id: 'alpha', migrations: ['CREATE TABLE alpha_items (id INTEGER PRIMARY KEY)'] }], {
    operations, permissionLabels: new Map([[draft.permission, 'Write']]), operationLabels: new Map(),
    onDataChange: (...args) => events.push(args),
  });
  t.after(async () => {
    await profiles.close();
    rmSync(root, { recursive: true, force: true });
  });
  const first = await profiles.create(null, 'Personal');
  assert.equal(first.ok, true);
  const { token } = first.value;
  assert.equal(profiles.setPermission(token, draft.permission, true).ok, true);
  const save = fail => profiles.call(operations, token, draft.name, { fail });
  const [windowResult, aiResult] = await Promise.all([
    save(false), profiles.callTool('alpha_save', { fail: false }, new AbortController().signal),
  ]);
  assert.deepEqual(windowResult, { ok: true, value: null });
  assert.equal(aiResult, null);
  await setImmediate();
  assert.deepEqual(events, [['alpha']]);

  assert.deepEqual(await save(true), { ok: false, code: 'FAILED' });
  await setImmediate();
  assert.deepEqual(events, [['alpha']]);

  assert.equal((await save(false)).ok, true);
  assert.equal((await profiles.create(token, 'Work')).ok, true);
  await setImmediate();
  assert.deepEqual(events, [['alpha']]);
});
