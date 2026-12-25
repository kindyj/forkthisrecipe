import { createReadStream, type ReadStream } from 'node:fs';
import { mkdir, rm, stat } from 'node:fs/promises';
import { dirname } from 'node:path';
import { Readable } from 'node:stream';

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
  const open_files = new Set<ReadStream>();

  async function remove() {
    // `fetch` leaves the file open when it cannot connect.
    for (const file of open_files) file.destroy();
    await rm(path, { force: true });
  }

  function read() {
    const file = createReadStream(path);
    open_files.add(file);
    file.once('close', () => open_files.delete(file));
    return Readable.toWeb(file);
  }

  return {
    async take() {
      // SQLite refuses to write over a file, such as one left by a server stopped halfway.
      await remove();
      await mkdir(dirname(path), { recursive: true });
      database.run('VACUUM INTO ?', path);
      const { size } = await stat(path);
      return {
        size_bytes: size,
        // Not a Blob from `openAsBlob`: that cannot be read once the file's modified time changes, and
        // a network disk can change it after the file is written.
        read,
      };
    },
    remove,
  };
}
