import { randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { copyFile, lstat, mkdir, open, readdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { backup, DatabaseSync } from 'node:sqlite';

type Paths = { file: string; backups: string };
type UpgradeOptions = Paths & {
  needed: boolean;
  upgrade: (file: string) => void | Promise<void>;
  check?: (file: string) => void | Promise<void>;
  keep?: number;
};

const backupName = /^upgrade-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}\.\d{3}Z-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\.sqlite(?![\s\S])/;
const markerPath = (file: string) => `${file}.upgrade-pending`;

function isMissing(error: unknown) {
  return (error as NodeJS.ErrnoException | undefined)?.code === 'ENOENT';
}

async function statIfPresent(path: string) {
  return lstat(path).catch(error => {
    if (!isMissing(error)) throw error;
    return undefined;
  });
}

async function removeIfPresent(path: string) {
  await unlink(path).catch(error => {
    if (!isMissing(error)) throw error;
  });
}

async function flush(path: string, directory = false) {
  // Node cannot open directory handles for fsync on Windows.
  if (directory && process.platform === 'win32') return;
  const handle = await open(path, directory ? 'r' : 'r+');
  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
}

function checkIntegrity(db: DatabaseSync) {
  const rows = db.prepare('PRAGMA integrity_check').all();
  if (rows.length !== 1 || rows[0].integrity_check !== 'ok') {
    throw new Error('SQLite integrity check failed');
  }
}

function verify(file: string, foreignKeys = false) {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    checkIntegrity(db);
    if (foreignKeys && db.prepare('PRAGMA foreign_key_check').get()) {
      throw new Error('SQLite foreign key check failed');
    }
  } finally {
    db.close();
  }
}

function codedError(code: string, message: string, cause: unknown) {
  return Object.assign(new Error(message, { cause }), { code });
}

async function makeBackup(file: string, path: string) {
  let source: DatabaseSync;
  try {
    // Not read-only: SQLite may first have to finish or undo a write that a crash interrupted.
    source = new DatabaseSync(file);
    try {
      checkIntegrity(source);
    } catch (error) {
      source.close();
      throw error;
    }
  } catch (error) {
    throw codedError('DAMAGED_DATA', 'Cannot verify the profile database', error);
  }

  const temp = `${path}.tmp`;
  try {
    try {
      await mkdir(dirname(path), { recursive: true });
      await flush(dirname(dirname(path)), true);
      await backup(source, temp);
    } finally {
      source.close();
    }
    verify(temp);
    await flush(temp);
    await rename(temp, path);
    await flush(dirname(path), true);
  } catch (error) {
    await removeIfPresent(temp).catch(() => {}); // a partial copy only wastes disk space
    throw codedError('BACKUP_FAILED', 'Cannot back up the profile database', error);
  }
}

async function clearMarker(file: string) {
  await unlink(markerPath(file));
  await flush(dirname(file), true);
}

async function restore(file: string, name: string, backupPath: string | undefined) {
  let temp: string | undefined;
  try {
    if (backupPath) {
      if (!(await lstat(backupPath)).isFile()) throw new Error('Backup is not a regular file');
      temp = `${file}.restore-${randomUUID()}.tmp`;
      await copyFile(backupPath, temp, constants.COPYFILE_EXCL);
      verify(temp);
      await flush(temp);
    }

    const failed = `${file}.failed-${name}`;
    // Once the failed file is aside, any live file was installed by an earlier restore.
    if (!(await statIfPresent(failed)) && await statIfPresent(file)) {
      // The WAL can hold the newest changes, so it goes first and stays with its file.
      if (await statIfPresent(file + '-wal')) await rename(file + '-wal', failed + '-wal');
      await rename(file, failed);
      await flush(dirname(file), true);
    }
    for (const suffix of ['-wal', '-shm', '-journal']) {
      await removeIfPresent(file + suffix);
    }
    await flush(dirname(file), true);

    if (temp) {
      await rename(temp, file);
      await flush(dirname(file), true);
      verify(file);
    }
    await clearMarker(file);
  } catch (error) {
    if (temp) await removeIfPresent(temp).catch(() => {});
    throw Object.assign(codedError('RESTORE_FAILED', 'Cannot restore the profile database', error), {
      backupPath,
    });
  }
}

export async function recoverInterrupted({ file, backups }: Paths) {
  const marker = await statIfPresent(markerPath(file));
  if (!marker) return;
  if (!marker.isFile()) throw codedError('RESTORE_FAILED', 'Invalid upgrade marker', undefined);
  const value = await readFile(markerPath(file), 'utf8');
  const newFile = value.startsWith('new:');
  const name = newFile ? value.slice(4) : value;
  if (!backupName.test(name)) throw codedError('RESTORE_FAILED', 'Invalid upgrade marker', undefined);
  await restore(file, name, newFile ? undefined : join(backups, name));
}

async function prune(backups: string, keep: number, used: string) {
  const names = (await readdir(backups, { withFileTypes: true }))
    .filter(entry => entry.isFile() && backupName.test(entry.name))
    .map(entry => entry.name)
    .sort()
    .reverse();
  for (const name of names.slice(keep)) {
    if (name !== used) await removeIfPresent(join(backups, name));
  }
}

export async function upgradeSafely({ file, backups, needed, upgrade, check, keep = 5 }: UpgradeOptions) {
  if (!needed) return;
  if (await statIfPresent(markerPath(file))) throw new Error('Recover the previous upgrade first');

  const name = `upgrade-${new Date().toISOString().replaceAll(':', '-')}-${randomUUID()}.sqlite`;
  const backupPath = await statIfPresent(file) ? join(backups, name) : undefined;
  if (backupPath) await makeBackup(file, backupPath);

  try {
    const temp = `${markerPath(file)}.${name}.tmp`;
    await writeFile(temp, backupPath ? name : `new:${name}`, { flag: 'wx', flush: true });
    await rename(temp, markerPath(file));
    await flush(dirname(file), true);
  } catch (error) {
    throw codedError('BACKUP_FAILED', 'Cannot record the pending upgrade', error);
  }

  try {
    await upgrade(file);
    verify(file, true);
    await check?.(file);
    await flush(file);
    if (await statIfPresent(file + '-wal')) await flush(file + '-wal');
    await flush(dirname(file), true);
  } catch (error) {
    await restore(file, name, backupPath);
    throw codedError('UPGRADE_FAILED', 'The profile upgrade failed', error);
  }

  await clearMarker(file);
  // A retention failure cannot undo a completed upgrade.
  if (backupPath) await prune(backups, keep, name).catch(() => {});
}
