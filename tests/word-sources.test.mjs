import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { Readable } from 'node:stream';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { gateway } from '../src/core/gateway.ts';
import { isPublicIP, publicJSON } from '../src/core/public-json.ts';
import { extractWord, wordSourceMigration, wordSources } from '../src/core/word-sources.ts';
import { connectionSchema, displayWord, readyWordChoices, thaqalayn, zenQuotes } from '../src/shared/word-sources.ts';

const signal = () => new AbortController().signal;
const publicAddress = { address: '8.8.8.8', family: 4 };

function service(replies, addresses = [[publicAddress]]) {
  let hop = 0;
  return {
    resolve: async () => addresses[Math.min(hop, addresses.length - 1)],
    connect(url, options, respond) {
      assert.equal(options.agent, false);
      assert.equal(options.method, 'GET');
      assert.equal(options.headers['Accept-Encoding'], 'identity');
      const outgoing = new EventEmitter();
      outgoing.end = () => {
        const abort = () => outgoing.emit('error', options.signal.reason);
        options.signal.addEventListener('abort', abort, { once: true });
        options.lookup(url.hostname, {}, (error, address) => {
          if (options.signal.aborted) return;
          if (error) {
            options.signal.removeEventListener('abort', abort);
            outgoing.emit('error', error);
            return;
          }
          assert.equal(address, publicAddress.address);
          const reply = replies[hop++];
          if (!reply) return;
          options.signal.removeEventListener('abort', abort);
          const response = Readable.from([Buffer.from(reply.body ?? '{}')]);
          response.statusCode = reply.status ?? 200;
          response.headers = { 'content-type': 'application/json', ...reply.headers };
          respond(response);
        });
      };
      return outgoing;
    },
  };
}

test('checks literals and every resolved address, including on each redirect', async () => {
  for (const ip of ['0.0.0.0', '10.0.0.1', '100.64.0.1', '127.0.0.1', '169.254.1.1', '192.0.2.1',
    '198.18.0.1', '239.1.1.1', '255.255.255.255', '::', '::1', 'fc00::1', 'fe80::1', 'ff00::1',
    '2001:db8::1', '::ffff:127.0.0.1', '64:ff9b::a00:1', '2002:7f00:1::']) assert.equal(isPublicIP(ip), false, ip);
  assert.equal(isPublicIP('2606:4700::1111'), true);
  for (const host of ['0x7f000001', '2130706433', '127.1', '[::ffff:127.0.0.1]']) {
    await assert.rejects(publicJSON('https://' + host, signal(), {
      connect() { assert.fail('private literal reached the transport'); },
    }), /outside the public internet/);
  }
  const privateAddress = { address: '127.0.0.1', family: 4 };
  const address = 'https://example.com';
  await assert.rejects(publicJSON(address, signal(), service([], [[publicAddress, privateAddress]])), /resolve exclusively/);
  await assert.rejects(publicJSON(address, signal(), service([
    { status: 302, headers: { location: '/second' } },
  ], [[publicAddress], [privateAddress]])), /resolve exclusively/);
  await assert.rejects(publicJSON(address, signal(), service([
    { status: 302, headers: { location: 'https://127.0.0.1/' } },
  ])), /different host/);
});

test('bounds response size, time and format', async () => {
  const address = 'https://example.com';
  await assert.rejects(publicJSON(address, signal(), service([{ body: 'x'.repeat(513 * 1024) }])), /512 KB/);
  await assert.rejects(publicJSON(address, signal(), service([{ body: '<html>' }])), /valid JSON/);
  await assert.rejects(publicJSON(address, signal(), service([{ headers: { 'content-encoding': 'gzip' } }])), /uncompressed JSON/);
  const keepAlive = setTimeout(() => {}, 100);
  try {
    await assert.rejects(publicJSON(address, signal(), { ...service([]), timeout: 10 }), { name: 'TimeoutError' });
  } finally { clearTimeout(keepAlive); }
});

test('approval precedes network access and only the window can activate a checked draft', async () => {
  const first = new DatabaseSync(':memory:');
  const second = new DatabaseSync(':memory:');
  first.exec(wordSourceMigration);
  second.exec(wordSourceMigration);
  const controller = new AbortController();
  let requests = 0;
  const data = [{ q: '  <em>Literal text</em>  ', a: 'Example Author' }];
  const get = async () => { requests++; return { status: 200, data }; };
  const source = wordSources(first, controller.signal, () => {}, get);
  const other = wordSources(second, controller.signal, () => {}, get);
  const tools = gateway({
    operations: source.operations, profile: controller,
    permissions: { isGranted: () => true, set() {} },
  });
  try {
    assert.throws(() => extractWord(zenQuotes, [{ missing: 'text' }], new Date()), /text path/);
    const trying = tools.call('words_try', { address: zenQuotes.address }, signal());
    const rejected = assert.rejects(trying, { code: 'APPROVAL_DENIED' });
    await new Promise(setImmediate);
    assert.equal(requests, 0);
    tools.decide(tools.pending().id, false);
    await rejected;
    const drafting = tools.call('words_draft', { connection: zenQuotes }, signal());
    await new Promise(setImmediate);
    assert.equal(requests, 0);
    tools.decide(tools.pending().id, true);
    assert.equal((await drafting).works, true);
    assert.deepEqual((await source.windowAction({ type: 'read' })).words, []);
    await assert.rejects(tools.call('words_use', {}, signal()), { code: 'UNKNOWN_TOOL' });
    const { draft } = await source.windowAction({ type: 'read' });
    assert.equal(draft.example.text, '<em>Literal text</em>');
    await source.windowAction({ type: 'use', id: draft.id });
    assert.equal((await source.windowAction({ type: 'read' })).words[0].text, '<em>Literal text</em>');
    assert.deepEqual((await other.windowAction({ type: 'read' })).words, []);
    const stored = first.prepare('SELECT id, data FROM core_word_sources').get();
    const previous = JSON.parse(stored.data);
    previous.attempted = '2000-01-01';
    first.prepare('UPDATE core_word_sources SET data = ? WHERE id = ?').run(JSON.stringify(previous), stored.id);
    const offline = wordSources(first, controller.signal, () => {}, async () => { throw new Error('offline'); });
    offline.refresh();
    await new Promise(setImmediate);
    assert.equal((await offline.windowAction({ type: 'read' })).words[0].text, '<em>Literal text</em>');
    assert.equal((await offline.windowAction({ type: 'read' })).rows[0].error, 'offline');
  } finally { controller.abort(); first.close(); second.close(); }
});

test('1. optional fields that are missing, null or empty are left out; empty source parts are skipped', () => {
  const conn = thaqalayn('Nahj-al-Balagha-Radi', { min: 1, max: 619 });
  const word = extractWord(conn, {
    englishText: 'Be mindful of God.',
    arabicText: '',
    book: 'Nahj al-Balagha',
    volume: null,
    translator: '   ',
    author: null,
    majlisiGrading: '',
  }, new Date());
  assert.equal(word.text, 'Be mindful of God.');
  assert.equal(word.source, 'Nahj al-Balagha');
  assert.equal(word.original, undefined);
  assert.equal(word.author, undefined);
  assert.equal(word.grading, undefined);
  assert.equal(word.link, undefined);

  assert.throws(() => extractWord(conn, {
    englishText: 'No source here.',
    book: '',
    volume: null,
  }, new Date()), /requires a source/);
});

test('2. numbers range requires one {n} in path and substitutes random integer on request', async () => {
  for (const choice of readyWordChoices) {
    assert.equal(connectionSchema.safeParse(choice.connection).success, true, choice.id);
  }
  const base = thaqalayn('Nahj-al-Balagha-Radi', { min: 10, max: 20 });
  assert.equal(connectionSchema.safeParse({ ...base, numbers: undefined }).success, false);
  assert.equal(connectionSchema.safeParse({ ...base, address: 'https://www.thaqalayn-api.net/api/v2/book/1' }).success, false);
  assert.equal(connectionSchema.safeParse({ ...base, address: 'https://{n}.example.org/api' }).success, false);
  assert.equal(connectionSchema.safeParse({ ...base, numbers: { min: 20, max: 10 } }).success, false);

  const db = new DatabaseSync(':memory:');
  db.exec(wordSourceMigration);
  const controller = new AbortController();
  const seenUrls = [];
  const source = wordSources(db, controller.signal, () => {}, async url => {
    seenUrls.push(url);
    return { status: 200, data: { englishText: 'Wisdom', book: 'Nahj al-Balagha' } };
  });
  const tools = gateway({
    operations: source.operations, profile: controller,
    permissions: { isGranted: () => true, set() {} },
  });
  try {
    const trying = tools.call('words_try', { address: base.address, numbers: base.numbers }, signal());
    await new Promise(setImmediate);
    tools.decide(tools.pending().id, true);
    const res = await trying;
    assert.equal(res.status, 200);
    assert.equal(seenUrls.length, 1);
    const num = Number(seenUrls[0].split('/').pop());
    assert.ok(Number.isInteger(num) && num >= 10 && num <= 20);
  } finally { controller.abort(); db.close(); }
});

test('3. retries up to 4 more times on over-maxText, empty, or seen history for random sources', async () => {
  const db = new DatabaseSync(':memory:');
  db.exec(wordSourceMigration);
  const controller = new AbortController();
  const conn = { ...thaqalayn('Test-Book', { min: 1, max: 100 }), maxText: 20 };
  let calls = 0;
  const replies = [
    { englishText: 'x'.repeat(50), book: 'Book' },
    { englishText: '', book: 'Book' },
    { englishText: 'Already seen', book: 'Book' },
    { englishText: 'Fresh short text', book: 'Book' },
  ];
  const source = wordSources(db, controller.signal, () => {}, async () => {
    const data = replies[Math.min(calls++, replies.length - 1)];
    return { status: 200, data };
  });
  try {
    const sample1 = await source.windowAction({ type: 'sample', connection: { ...conn, maxText: 200 } });
    // First call returns 'x'.repeat(50) which fits maxText 200
    assert.equal(sample1.sample.example.text, 'x'.repeat(50));
    calls = 0;
    // Now test with maxText 20 and 'Already seen' in history:
    const seed = await source.windowAction({ type: 'sample', connection: { ...conn, maxText: 200 } });
    // Put 'Already seen' into history via direct save
    await source.windowAction({ type: 'use', id: seed.sample.id });
    const row = JSON.parse(db.prepare('SELECT data FROM core_word_sources').get().data);
    row.connection.maxText = 20;
    row.history = [{ word: { text: 'Already seen', credit: conn.credit, creditLink: conn.creditLink, source: 'Book' }, at: new Date().toISOString() }];
    db.prepare('UPDATE core_word_sources SET data = ? WHERE id = ?').run(JSON.stringify(row), row.id);
    calls = 0;
    const refreshed = await source.windowAction({ type: 'refreshNow', id: row.id });
    assert.equal(calls, 4);
    assert.equal(refreshed.words[0].text, 'Fresh short text');
  } finally { controller.abort(); db.close(); }
});

test('4. failed fetch does not mark day done and retries on schedule', async () => {
  const db = new DatabaseSync(':memory:');
  db.exec(wordSourceMigration);
  const controller = new AbortController();
  let calls = 0;
  const source = wordSources(db, controller.signal, () => {}, async () => {
    calls++;
    if (calls === 1) throw new Error('offline');
    return { status: 200, data: [{ q: 'Back online', a: 'Author' }] };
  }, { retryDelays: [15, 30] });
  try {
    const seed = await source.windowAction({ type: 'sample', connection: zenQuotes });
    // First call failed, so sample fails; let's seed a row with yesterday's attempted
    assert.equal(seed.problem, 'offline');
    calls = 0;
    const id = '11111111-1111-4111-8111-111111111111';
    db.prepare('INSERT INTO core_word_sources VALUES (?, ?)').run(id, JSON.stringify({
      id, connection: zenQuotes, enabled: true, attempted: '2000-01-01', history: [],
    }));
    source.refresh();
    await new Promise(resolve => setTimeout(resolve, 60));
    assert.ok(calls >= 2);
    const state = await source.windowAction({ type: 'read' });
    assert.equal(state.words[0].text, 'Back online');
    assert.equal(state.rows[0].error, undefined);
  } finally { controller.abort(); db.close(); }
});

test('5. damaged DB rows are skipped and refresh never throws', async () => {
  const db = new DatabaseSync(':memory:');
  db.exec(wordSourceMigration);
  db.prepare('INSERT INTO core_word_sources VALUES (?, ?)').run('bad-1', '{not json');
  db.prepare('INSERT INTO core_word_sources VALUES (?, ?)').run('bad-2', JSON.stringify({ id: 'not-a-uuid' }));
  const controller = new AbortController();
  const source = wordSources(db, controller.signal, () => {}, async () => ({ status: 200, data: [] }));
  try {
    assert.doesNotThrow(() => source.refresh());
    const state = await source.windowAction({ type: 'read' });
    assert.deepEqual(state.rows, []);
    assert.deepEqual(state.words, []);
  } finally { controller.abort(); db.close(); }
});

test('6 & 7. multiple sources return words in order, offline picks by day, delete removes unused agreed address', async () => {
  const db = new DatabaseSync(':memory:');
  db.exec(wordSourceMigration);
  const controller = new AbortController();
  const day = new Date(2026, 4, 10, 12, 0, 0);
  const source = wordSources(db, controller.signal, () => {}, async url => {
    if (url.includes('one')) return { status: 200, data: [{ q: 'First today', a: 'A' }] };
    return { status: 200, data: [{ q: 'Second today', a: 'B' }] };
  }, { now: () => day });
  try {
    const conn1 = { ...zenQuotes, name: 'One', address: 'https://one.example.org/q' };
    const conn2 = { ...zenQuotes, name: 'Two', address: 'https://two.example.org/q' };
    const s1 = await source.windowAction({ type: 'sample', connection: conn1 });
    await source.windowAction({ type: 'use', id: s1.sample.id });
    const s2 = await source.windowAction({ type: 'sample', connection: conn2 });
    await source.windowAction({ type: 'use', id: s2.sample.id });

    const state = await source.windowAction({ type: 'read' });
    assert.deepEqual(state.words.map(w => w.text), ['First today', 'Second today']);

    // Simulate offline source 1 with two older texts
    const row1 = JSON.parse(db.prepare('SELECT data FROM core_word_sources WHERE id = ?').get(state.rows[0].id).data);
    row1.history = [
      { word: { text: 'Old A', credit: conn1.credit, creditLink: conn1.creditLink }, at: '2026-05-01T08:00:00Z' },
      { word: { text: 'Old B', credit: conn1.credit, creditLink: conn1.creditLink }, at: '2026-05-02T08:00:00Z' },
    ];
    db.prepare('UPDATE core_word_sources SET data = ? WHERE id = ?').run(JSON.stringify(row1), row1.id);
    const offlineState = await source.windowAction({ type: 'read' });
    assert.ok(['Old A', 'Old B'].includes(offlineState.words[0].text));

    // Delete source 1 -> its agreed address is removed
    await source.windowAction({ type: 'delete', id: state.rows[0].id });
    assert.equal(db.prepare('SELECT 1 FROM core_word_addresses WHERE address = ?').get(conn1.address), undefined);
    assert.ok(db.prepare('SELECT 1 FROM core_word_addresses WHERE address = ?').get(conn2.address));
  } finally { controller.abort(); db.close(); }
});

test('review 1-5: shared fetch slot with generation, edit drops old address, midnight/new-day retry, mismatched row id, stale use id', async () => {
  const db = new DatabaseSync(':memory:');
  db.exec(wordSourceMigration);
  const controller = new AbortController();
  let currentTime = new Date('2026-05-10T23:59:59.950Z').getTime();
  const pending = [];
  const source = wordSources(db, controller.signal, () => {}, async url => {
    return await new Promise((resolve, reject) => pending.push({ url, resolve, reject }));
  }, { retryDelays: [1000, 2000], now: () => new Date(currentTime) });

  try {
    // 5. 'use' with unknown id returns problem
    const badUse = await source.windowAction({ type: 'use', id: '22222222-2222-4222-8222-222222222222' });
    assert.equal(badUse.problem, 'This example is no longer available. Try again.');

    // 4. rows() skips row whose data.id !== row.id
    const goodId = '33333333-3333-4333-8333-333333333333';
    db.prepare('INSERT INTO core_word_sources VALUES (?, ?)').run('44444444-4444-4444-8444-444444444444', JSON.stringify({
      id: goodId, connection: zenQuotes, enabled: true, history: [],
    }));
    assert.deepEqual((await source.windowAction({ type: 'read' })).rows, []);
    db.prepare('DELETE FROM core_word_sources').run();

    // Seed a due source and start scheduled fetch
    const connA = { ...zenQuotes, name: 'A', address: 'https://a.example.org/q' };
    const connB = { ...zenQuotes, name: 'B', address: 'https://b.example.org/q' };
    db.prepare('INSERT INTO core_word_sources VALUES (?, ?)').run(goodId, JSON.stringify({
      id: goodId, connection: connA, enabled: true, attempted: '2026-05-09', history: [],
    }));
    db.prepare('INSERT OR IGNORE INTO core_word_addresses VALUES (?)').run(connA.address);

    // 1. Scheduled fetch + refreshNow share one slot
    source.refresh();
    assert.equal(pending.length, 1);
    const manualWait = source.windowAction({ type: 'refreshNow', id: goodId });
    assert.equal(pending.length, 1);
    pending.shift().resolve({ status: 200, data: [{ q: 'Shared answer', a: 'Author' }] });
    const afterManual = await manualWait;
    assert.equal(afterManual.words[0].text, 'Shared answer');

    // 1. Generation bump discards stale in-flight answer and re-fetches due source
    currentTime = new Date(2026, 4, 11, 8, 0, 0).getTime();
    source.refresh();
    assert.equal(pending.length, 1);
    const staleReq = pending.shift();
    await source.windowAction({ type: 'update', id: goodId, name: 'A renamed', frequency: 'one a day' });
    // update bumped generation and called refresh(), starting a fresh fetch
    assert.equal(pending.length, 1);
    staleReq.resolve({ status: 200, data: [{ q: 'Stale answer', a: 'Old' }] });
    await new Promise(setImmediate);
    assert.equal((await source.windowAction({ type: 'read' })).words[0].text, 'Shared answer');
    pending.shift().resolve({ status: 200, data: [{ q: 'Fresh answer', a: 'New' }] });
    await new Promise(setImmediate);
    assert.equal((await source.windowAction({ type: 'read' })).words[0].text, 'Fresh answer');

    // 2. Edit replacing address drops old agreed address
    const previewP = source.windowAction({ type: 'preview', connection: connB, editing: goodId });
    assert.equal(pending.length, 1);
    pending.shift().resolve({ status: 200, data: [{ q: 'From B', a: 'B' }] });
    const previewed = await previewP;
    await source.windowAction({ type: 'use', id: previewed.draft.id });
    assert.equal(db.prepare('SELECT 1 FROM core_word_addresses WHERE address = ?').get(connA.address), undefined);
    assert.ok(db.prepare('SELECT 1 FROM core_word_addresses WHERE address = ?').get(connB.address));

    // 3. Failed once-a-day source starts new day with clean retry count (no waiting for long retry)
    currentTime = new Date(2026, 4, 12, 23, 59, 59).getTime();
    source.refresh();
    assert.equal(pending.length, 1);
    pending.shift().reject(new Error('offline'));
    await new Promise(setImmediate);
    // Advance across midnight to next day: refresh() should fetch immediately with clean retry count
    currentTime = new Date(2026, 4, 13, 0, 0, 1).getTime();
    source.refresh();
    assert.equal(pending.length, 1);
    pending.shift().resolve({ status: 200, data: [{ q: 'New day text', a: 'B' }] });
    await new Promise(setImmediate);
    assert.equal((await source.windowAction({ type: 'read' })).words[0].text, 'New day text');
  } finally { controller.abort(); db.close(); }
});

test('show mode: displayWord, update without request, and maxText on shown text', async () => {
  const entry = { text: 'English text', original: 'النص العربي', originalLang: 'ar' };
  assert.deepEqual(displayWord(entry, 'both'), { text: 'English text', original: 'النص العربي', originalLang: 'ar' });
  assert.deepEqual(displayWord(entry, 'original'), { original: 'النص العربي', originalLang: 'ar' });
  assert.deepEqual(displayWord(entry, 'translation'), { text: 'English text' });
  assert.deepEqual(displayWord({ text: 'Only English' }, 'original'), { text: 'Only English' });

  const db = new DatabaseSync(':memory:');
  db.exec(wordSourceMigration);
  const controller = new AbortController();
  let calls = 0;
  const replies = [
    { englishText: 'Short', arabicText: 'ا'.repeat(50), book: 'Nahj al-Balagha' },
    { englishText: 'E'.repeat(50), arabicText: 'الصبر صبران', book: 'Nahj al-Balagha' },
  ];
  const source = wordSources(db, controller.signal, () => {}, async () => {
    const data = replies[Math.min(calls++, replies.length - 1)];
    return { status: 200, data };
  });
  try {
    const conn = { ...thaqalayn('Nahj-al-Balagha-Radi', { min: 1, max: 619 }, 'Sayings'), maxText: 20, show: 'original' };
    const sampled = await source.windowAction({ type: 'sample', connection: conn });
    // First reply had Arabic length 50 > maxText 20 so it retried; second had English length 50 > 20 but Arabic length 11 <= 20 so it succeeded
    assert.equal(calls, 2);
    assert.equal(sampled.sample.example.original, 'الصبر صبران');
    assert.equal(sampled.sample.example.text, 'E'.repeat(50));

    await source.windowAction({ type: 'use', id: sampled.sample.id });
    const rowId = (await source.windowAction({ type: 'read' })).rows[0].id;
    calls = 0;
    const updated = await source.windowAction({ type: 'update', id: rowId, name: 'Sayings', frequency: 'one a day', show: 'both' });
    assert.equal(calls, 0);
    assert.equal(updated.words[0].show, 'both');
    assert.equal(updated.words[0].originalLang, 'ar');
  } finally { controller.abort(); db.close(); }
});
