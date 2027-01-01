import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { Profiles } from '../src/core/profiles.ts';
import { register } from '../src/shared/modules.ts';
import notesContracts from '../src/modules/notes/contracts.ts';
import notes, { migrations as noteMigrations, search as searchNotes } from '../src/modules/notes/core.ts';
import tasksContracts from '../src/modules/tasks/contracts.ts';
import tasks, { migrations as taskMigrations, search as searchTasks } from '../src/modules/tasks/core.ts';

test('window search matches literal text, caps each module and isolates profiles despite a failed contribution', async t => {
  const root = mkdtempSync(join(tmpdir(), 'dashboard-search-'));
  const profiles = new Profiles(root, [
    { id: 'notes', migrations: noteMigrations },
    { id: 'tasks', migrations: taskMigrations },
    { id: 'broken', migrations: [] },
  ]);
  t.after(async () => {
    await profiles.close();
    rmSync(root, { recursive: true, force: true });
  });
  const operations = Object.fromEntries([
    ...register('notes', notesContracts, notes),
    ...register('tasks', tasksContracts, tasks),
  ].map(operation => [operation.name, operation]));
  const query = '%_\\';
  const created = await profiles.create(null, 'Personal');
  assert.equal(created.ok, true);
  const { token } = created.value;
  assert.equal((await profiles.call(operations, token, 'tasks.add', { title: 'Near miss %a\\' })).ok, true);
  for (let index = 0; index < 21; index++) {
    assert.equal((await profiles.call(operations, token, 'tasks.add', { title: `Task ${query} ${index}` })).ok, true);
  }
  const body = 'Earlier text '.repeat(25) + `before ${query} after`;
  assert.equal((await profiles.call(operations, token, 'notes.add', { title: 'Body match', body })).ok, true);
  assert.equal((await profiles.call(operations, token, 'notes.add', { title: 'Near miss', body: '%a\\' })).ok, true);
  const contributions = [
    { id: 'broken', search: () => { throw new Error('Unavailable'); } },
    { id: 'notes', search: searchNotes },
    { id: 'tasks', search: (text, limit, database) => {
      assert.equal(text, query);
      assert.equal(limit, 20);
      return searchTasks(text, limit + 1, database); // Verify the core also enforces the cap.
    } },
  ];

  assert.deepEqual(await profiles.search(contributions, token, ' '.repeat(5)), { ok: false, code: 'INVALID_INPUT' });
  const result = await profiles.search(contributions, token, `  ${query}  `);
  assert.equal(result.ok, true);
  assert.equal(result.value.incomplete, true);
  const taskMatches = result.value.hits.filter(hit => hit.moduleId === 'tasks');
  assert.equal(taskMatches.length, 20);
  assert.ok(taskMatches.every(hit => hit.title.includes(query)));
  const matches = result.value.hits.filter(hit => hit.moduleId === 'notes');
  assert.equal(matches.length, 1);
  assert.equal(matches[0].title, 'Body match');
  assert.ok(matches[0].excerpt.includes(`before ${query} after`));

  const unicodeTitle = 'Über';
  const prefix = '\u0130'.repeat(200);
  assert.equal((await profiles.call(operations, token, 'tasks.add', { title: unicodeTitle })).ok, true);
  assert.equal((await profiles.call(operations, token, 'notes.add', {
    title: 'Unicode body', body: prefix + unicodeTitle + ' after',
  })).ok, true);
  const unicode = await profiles.search([
    { id: 'notes', search: searchNotes }, { id: 'tasks', search: searchTasks },
  ], token, 'über');
  assert.equal(unicode.ok, true);
  assert.equal(unicode.value.hits.length, 2);
  assert.equal(unicode.value.hits.find(hit => hit.moduleId === 'tasks')?.title, unicodeTitle);
  assert.equal(unicode.value.hits.find(hit => hit.moduleId === 'notes')?.excerpt,
    prefix.slice(-45) + unicodeTitle + ' after');

  const delayed = Promise.withResolvers();
  const pending = profiles.search([{ id: 'notes', search: () => delayed.promise }], token, query);
  const second = await profiles.create(token, 'Work');
  assert.equal(second.ok, true);
  delayed.resolve([{ id: matches[0].id, title: matches[0].title, excerpt: matches[0].excerpt }]);
  assert.deepEqual(await pending, { ok: false, code: 'PROFILE_CHANGED' });
  assert.deepEqual(await profiles.search(contributions, token, query), { ok: false, code: 'PROFILE_CHANGED' });
  assert.deepEqual(await profiles.search(contributions, second.value.token, query),
    { ok: true, value: { hits: [], incomplete: true } });
});
