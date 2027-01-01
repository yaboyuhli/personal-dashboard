import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test, type TestContext } from 'node:test';
import { recoverInterrupted, upgradeSafely } from './upgrade.ts';

async function profile(t: TestContext) {
  const dir = await mkdtemp(join(process.cwd(), '.upgrade-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, 'profile.sqlite');
  return { file, backups: join(dir, 'backups'), marker: file + '.upgrade-pending' };
}

function sql(file: string, statements: string) {
  const db = new DatabaseSync(file);
  try {
    db.exec(statements);
  } finally {
    db.close();
  }
}

function values(file: string) {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    return db.prepare('SELECT value FROM items ORDER BY rowid').all().map(row => row.value);
  } finally {
    db.close();
  }
}

function seed(file: string) {
  sql(file, "CREATE TABLE items (value TEXT); INSERT INTO items VALUES ('old')");
}

test('upgrades old data, keeps readable backups, and only prunes its own backups', async t => {
  const paths = await profile(t);
  const upgrade = (file: string) => sql(file, "INSERT INTO items VALUES ('new')");
  await upgradeSafely({ ...paths, needed: false, upgrade });
  await assert.rejects(stat(paths.file), { code: 'ENOENT' });
  await assert.rejects(upgradeSafely({
    ...paths,
    needed: true,
    upgrade(file) {
      seed(file);
      throw new Error('initialization stopped');
    },
  }), { code: 'UPGRADE_FAILED' });
  await assert.rejects(stat(paths.file), { code: 'ENOENT' });
  await assert.rejects(stat(paths.marker), { code: 'ENOENT' });
  await upgradeSafely({ ...paths, needed: true, upgrade: seed });
  await assert.rejects(stat(paths.backups), { code: 'ENOENT' });

  await upgradeSafely({ ...paths, needed: true, upgrade });
  const [first] = await readdir(paths.backups);
  assert.deepEqual(values(join(paths.backups, first)), ['old']);
  assert.deepEqual(values(paths.file), ['old', 'new']);
  await rename(join(paths.backups, first), join(paths.backups, first.replace(/^upgrade-\d{4}/, 'upgrade-2000')));
  await writeFile(join(paths.backups, 'personal.sqlite'), 'keep');
  await writeFile(join(paths.backups, first + '.tmp'), 'keep');

  await upgradeSafely({ ...paths, needed: true, upgrade, keep: 1 });
  const names = await readdir(paths.backups);
  assert.equal(names.length, 3);
  assert.equal(await readFile(join(paths.backups, 'personal.sqlite'), 'utf8'), 'keep');
  assert.equal(await readFile(join(paths.backups, first + '.tmp'), 'utf8'), 'keep');
  assert.deepEqual(values(join(paths.backups, names.find(name => name.startsWith('upgrade-') && name.endsWith('.sqlite'))!)), ['old', 'new']);
  await assert.rejects(stat(paths.marker), { code: 'ENOENT' });
});

test('throwing migrations, bad data and failed custom checks restore committed WAL rows', async t => {
  for (const failure of ['throw', 'foreign key', 'corrupt', 'check']) {
    await t.test(failure, async t => {
      const paths = await profile(t);
      seed(paths.file);
      const child = spawnSync(process.execPath, ['-e', `
        const { DatabaseSync } = require('node:sqlite');
        const db = new DatabaseSync(process.argv[1]);
        db.exec("PRAGMA journal_mode=WAL; INSERT INTO items VALUES ('from WAL')");
        process.exit(0);
      `, paths.file], { encoding: 'utf8' });
      assert.equal(child.status, 0, child.stderr);
      assert.ok((await stat(paths.file + '-wal')).size > 32);

      const original = new Error('migration stopped');
      await assert.rejects(upgradeSafely({
        ...paths,
        needed: true,
        async upgrade(file) {
          sql(file, "INSERT INTO items VALUES ('failed')");
          if (failure === 'throw') {
            // Leave the last change only in the WAL, as a crashed migration would.
            spawnSync(process.execPath, ['-e', `
              const db = new (require('node:sqlite').DatabaseSync)(process.argv[1]);
              db.exec("INSERT INTO items VALUES ('only in WAL')");
              process.exit(0);
            `, file]);
            throw original;
          }
          if (failure === 'corrupt') await writeFile(file, 'invalid SQLite data');
          if (failure === 'foreign key') {
            sql(file, 'PRAGMA foreign_keys=OFF; CREATE TABLE child (parent INTEGER REFERENCES other(id)); CREATE TABLE other (id INTEGER PRIMARY KEY); INSERT INTO child VALUES (1)');
          }
        },
        check() {
          if (failure === 'check') throw original;
        },
      }), (error: Error & { code: string }) => {
        assert.equal(error.code, 'UPGRADE_FAILED');
        if (failure === 'throw' || failure === 'check') assert.equal(error.cause, original);
        return true;
      });

      const [name] = await readdir(paths.backups);
      const failed = paths.file + '.failed-' + name;
      assert.deepEqual(await readFile(paths.file), await readFile(join(paths.backups, name)));
      assert.deepEqual(values(paths.file), ['old', 'from WAL']);
      if (failure === 'corrupt') assert.equal(await readFile(failed, 'utf8'), 'invalid SQLite data');
      else assert.deepEqual(values(failed), ['old', 'from WAL', 'failed', ...failure === 'throw' ? ['only in WAL'] : []]);
      await assert.rejects(stat(paths.marker), { code: 'ENOENT' });
    });
  }
});

test('recovers and can reopen after interruptions at each restore step', async t => {
  for (const stage of ['marked', 'migration ran', 'copy started', 'failed moved', 'sidecars removed', 'installed']) {
    await t.test(stage, async t => {
      const paths = await profile(t);
      const name = 'upgrade-2026-12-31T12-00-00.000Z-12345678-1234-1234-1234-123456789abc.sqlite';
      await mkdir(paths.backups);
      const backup = join(paths.backups, name);
      const failed = paths.file + '.failed-' + name;
      seed(backup);
      seed(paths.file);
      await writeFile(paths.marker, name);
      if (stage !== 'marked') sql(paths.file, "INSERT INTO items VALUES ('failed')");
      if (stage === 'copy started') await writeFile(paths.file + '.restore-abandoned.tmp', 'partial copy');
      if (['failed moved', 'sidecars removed', 'installed'].includes(stage)) await rename(paths.file, failed);
      if (stage === 'failed moved') {
        for (const suffix of ['-wal', '-shm', '-journal']) await writeFile(paths.file + suffix, 'stale');
      }
      if (stage === 'installed') await copyFile(backup, paths.file);

      await recoverInterrupted(paths);
      await recoverInterrupted(paths);
      assert.deepEqual(values(paths.file), ['old']);
      assert.deepEqual(values(failed), stage === 'marked' ? ['old'] : ['old', 'failed']);
      await assert.rejects(stat(paths.marker), { code: 'ENOENT' });
    });
  }
});

test('a write interrupted by a crash is undone, not reported as damage', async t => {
  const paths = await profile(t);
  seed(paths.file);
  spawnSync(process.execPath, ['-e', `
    const db = new (require('node:sqlite').DatabaseSync)(process.argv[1]);
    db.exec(\`PRAGMA cache_size=1; BEGIN; WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 50000)
      INSERT INTO items SELECT printf('%.100c', 'x') FROM n\`);
    process.kill(process.pid, 'SIGKILL');
  `, paths.file]);
  assert.ok((await stat(paths.file + '-journal')).size > 0);
  await upgradeSafely({ ...paths, needed: true, upgrade: file => sql(file, "INSERT INTO items VALUES ('new')") });
  assert.deepEqual(values(paths.file), ['old', 'new']);
});

test('refuses damaged sources, unavailable backups, and unsafe or missing recovery backups', async t => {
  const paths = await profile(t);
  const upgrade = () => assert.fail('upgrade must not run');
  await writeFile(paths.file, 'damaged');
  await assert.rejects(upgradeSafely({ ...paths, needed: true, upgrade }), { code: 'DAMAGED_DATA' });
  assert.equal(await readFile(paths.file, 'utf8'), 'damaged');
  await rm(paths.file);
  seed(paths.file);
  await writeFile(paths.backups, 'blocks directory creation');
  await assert.rejects(upgradeSafely({ ...paths, needed: true, upgrade }), { code: 'BACKUP_FAILED' });
  assert.deepEqual(values(paths.file), ['old']);

  const name = 'upgrade-2026-12-31T12-00-00.000Z-12345678-1234-1234-1234-123456789abc.sqlite';
  await rm(paths.backups);
  await mkdir(paths.backups);
  seed(join(paths.backups, '..', name));
  for (const marker of ['../' + name, '..\\' + name, name + '\n']) {
    await writeFile(paths.marker, marker);
    await assert.rejects(recoverInterrupted(paths), { code: 'RESTORE_FAILED', message: 'Invalid upgrade marker' });
    assert.equal(await readFile(paths.marker, 'utf8'), marker);
  }
  await writeFile(paths.marker, name);
  await assert.rejects(recoverInterrupted(paths), { code: 'RESTORE_FAILED', backupPath: join(paths.backups, name) });
  assert.equal(await readFile(paths.marker, 'utf8'), name);
  assert.deepEqual(values(paths.file), ['old']);
});
