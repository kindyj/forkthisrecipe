import { openAsBlob } from 'node:fs';
import { mkdir, rm } from 'node:fs/promises';
import { dirname } from 'node:path';

import type { Database } from './database.ts';
import type { Snapshots } from './snapshots.ts';

interface FileSnapshotOptions {
  database: Database;
  /** The file a snapshot is written to. Whatever is there is replaced. */
  path: string;
}

/**
 * Snapshots written by SQLite's `VACUUM INTO`, which is consistent and works with any journal mode.
 * https://www.sqlite.org/lang_vacuum.html#vacuuminto
 *
 * The server answers nothing while SQLite writes the file. `backup` in node:sqlite would let it, but
 * came in Node 22.16, and package.json allows older ones.
 */
export function fileSnapshots({ database, path }: FileSnapshotOptions): Snapshots {
  const remove = () => rm(path, { force: true });
  return {
    async take() {
      // SQLite refuses to write over a file, such as one left by a server stopped halfway.
      await remove();
      await mkdir(dirname(path), { recursive: true });
      database.run('VACUUM INTO ?', path);
      // Backed by the file, so a large database is not held in memory.
      return openAsBlob(path);
    },
    remove,
  };
}
