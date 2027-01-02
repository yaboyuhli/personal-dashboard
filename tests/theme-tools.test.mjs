import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { Profiles } from '../src/core/profiles.ts';
import { themeOperationLabels, themePermissions, themeTools } from '../src/core/theme-tools.ts';
import { builtInThemes } from '../src/shared/themes.ts';

test('an assistant can only show a readable theme draft; the user keeps or discards what they saw', async t => {
  const root = mkdtempSync(join(tmpdir(), 'dashboard-theme-tools-'));
  let tools;
  const changes = [];
  const provider = () => ({ status: async () => ({}), cancel() {}, reset() {}, signOut: async () => {}, signIn: async () => {}, send: async () => {} });
  const profiles = new Profiles(root, [], {
    operations: {}, themes: themeTools, onDataChange: id => changes.push(id),
    permissionLabels: new Map(themePermissions), operationLabels: new Map(themeOperationLabels),
    createProvider: (_folder, _signal, offered) => { tools = offered; return provider(); },
  });
  t.after(async () => {
    await profiles.close();
    rmSync(root, { recursive: true, force: true });
  });
  const { token } = (await profiles.create(null, 'Personal')).value;
  const signal = new AbortController().signal;
  assert.deepEqual(tools.tools(), []);
  await assert.rejects(tools.call('themes_draft', { theme: {} }, signal), { code: 'FORBIDDEN' });
  profiles.setPermission(token, 'themes.build', true);
  assert.deepEqual(tools.tools().map(({ name }) => name), ['themes_format', 'themes_list', 'themes_draft']);

  const { example } = await tools.call('themes_format', null, signal);
  const unreadable = structuredClone(example);
  unreadable.dark.text = '#3a2a20';
  const refused = await tools.call('themes_draft', { theme: unreadable }, signal);
  assert.equal(refused.shown, false);
  assert.match(refused.problems.join('\n'), /dark: text is hard to read/);
  assert.match((await tools.call('themes_draft', { theme: { ...example, script: 'x' } }, signal)).problems[0], /script/);
  assert.equal(profiles.readThemeDraft(token).value, null);

  const first = { ...example, name: 'Blue fire' };
  const second = { ...example, name: 'Green fire' };
  assert.deepEqual(await tools.call('themes_draft', { theme: first }, signal), { shown: true });
  assert.ok(changes.includes('themes'));
  assert.equal(profiles.readThemes(token).value.themes.length, 0);
  await tools.call('themes_draft', { theme: second }, signal);
  assert.equal(profiles.decideThemeDraft(token, first, true).ok, false);
  assert.equal(profiles.readThemeDraft(token).value.name, 'Green fire');
  const kept = profiles.decideThemeDraft(token, second, true).value;
  assert.equal(kept.themes.find(({ id }) => id === kept.active).theme.name, 'Green fire');
  assert.equal(profiles.readThemeDraft(token).value, null);
  assert.equal((await tools.call('themes_list', null, signal)).current.name, 'Green fire');

  await tools.call('themes_draft', { theme: second }, signal);
  const twice = profiles.decideThemeDraft(token, second, true).value;
  assert.equal(twice.themes.at(-1).theme.name, 'Green fire 2');
  profiles.saveThemes(token, kept);

  await tools.call('themes_draft', { theme: first }, signal);
  assert.deepEqual(profiles.decideThemeDraft(token, first, false).value, kept);
  assert.equal(profiles.readThemeDraft(token).value, null);
  assert.ok(builtInThemes.length);
});

test('a profile from before theme drafts upgrades and keeps its themes', async t => {
  const root = mkdtempSync(join(tmpdir(), 'dashboard-theme-upgrade-'));
  const first = new Profiles(root, []);
  const { id, token } = (await first.create(null, 'Personal')).value;
  const themes = { active: 'ember', themes: [] };
  assert.equal(first.saveThemes(token, themes).ok, true);
  await first.close();
  const db = new DatabaseSync(join(root, 'profiles', id, 'data.sqlite'));
  db.exec("DROP TABLE core_word_sources; DROP TABLE core_word_addresses; DROP TABLE core_welcome_starts; DROP TABLE core_welcome_settings; DROP TABLE core_assistant; DROP TABLE core_theme_draft; UPDATE core_migrations SET count = 5 WHERE id = 'core'");
  db.close();
  const second = new Profiles(root, []);
  t.after(async () => {
    await second.close();
    rmSync(root, { recursive: true, force: true });
  });
  const opened = await second.switch(null, id);
  assert.equal(opened.ok, true);
  assert.deepEqual(second.readThemes(opened.value.token).value, themes);
  assert.equal(second.readThemeDraft(opened.value.token).value, null);
});
