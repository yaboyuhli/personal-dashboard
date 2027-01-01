import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { newerVersion, updates } from '../src/core/updates.ts';

test('only a higher version counts as an update', () => {
  for (const [next, now, newer] of [
    ['v0.2.0', '0.1.0', true], ['0.1.10', '0.1.9', true], ['1.0.0', '0.9.9', true],
    ['0.1.0', '0.1.0', false], ['0.1.9', '0.2.0', false], ['0.2.0-beta', '0.1.0', false], ['', '0.1.0', false],
  ]) assert.equal(newerVersion(next, now), newer, next + ' after ' + now);
});

test('GitHub is asked only by a click, or once a day after the user turned it on', async t => {
  const root = mkdtempSync(join(tmpdir(), 'dashboard-updates-'));
  const requests = [];
  let answer = [200, { tag_name: 'v0.2.0', html_url: 'https://example.com/elsewhere' }];
  const server = createServer((request, response) => {
    requests.push(request);
    response.writeHead(answer[0], answer[2]);
    response.end(JSON.stringify(answer[1]));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => {
    server.close();
    rmSync(root, { recursive: true, force: true });
  });
  let now = Date.now();
  const opened = [];
  const file = join(root, 'updates.json');
  const create = () => updates({
    file, version: '0.1.0', origin: `http://127.0.0.1:${server.address().port}`, now: () => now, open: async url => { opened.push(url); },
  });
  let service = create();
  await service.checkIfDue();
  assert.equal(requests.length, 0);
  assert.equal((await service.check()).available, '0.2.0');
  assert.equal(requests[0].url, '/repos/yaboyuhli/personal-dashboard/releases/latest');
  assert.equal(requests[0].headers['user-agent'], 'Personal-Dashboard');
  await service.openPage();
  assert.deepEqual(opened, ['https://github.com/yaboyuhli/personal-dashboard/releases/tag/v0.2.0']);

  service.setAutomatic(true);
  service = create();
  assert.equal((await service.checkIfDue()).available, '0.2.0');
  await create().checkIfDue();
  assert.equal(requests.length, 2);
  now += 25 * 60 * 60 * 1000;
  await create().checkIfDue();
  assert.equal(requests.length, 3);

  // A failed check does not use up the day, and the page is the release's own.
  now += 25 * 60 * 60 * 1000;
  answer = [500, {}];
  await create().checkIfDue();
  answer = [200, { tag_name: '0.3.0' }];
  const retried = create();
  assert.equal((await retried.checkIfDue()).available, '0.3.0');
  assert.equal(requests.length, 5);
  await retried.openPage();
  assert.ok(opened.at(-1).endsWith('/releases/tag/0.3.0'));

  answer = [404, {}];
  assert.deepEqual(await service.check(), { version: '0.1.0', automatic: true, available: null, checked: true });
  for (answer of [[500, {}], [200, { tag_name: '../evil' }], [302, {}, { Location: 'http://127.0.0.1:1/' }]]) {
    assert.equal(await service.check(), null);
  }
  writeFileSync(file, '{broken');
  assert.equal(create().status().automatic, false);
});
