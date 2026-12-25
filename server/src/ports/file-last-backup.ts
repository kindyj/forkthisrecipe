import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

import type { LastBackup } from './last-backup.ts';

/** A file beside the database and not a table in it, so that restoring a backup leaves it alone. */
export function fileLastBackup(path: string): LastBackup {
  return {
    async read() {
      let text: string;
      try {
        text = await readFile(path, 'utf8');
      } catch (error) {
        if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return undefined;
        throw error;
      }
      const made_at = new Date(text.trim());
      // A server stopped while writing leaves part of a time. One backup too many does no harm.
      return Number.isNaN(made_at.getTime()) ? undefined : made_at;
    },
    async write(made_at) {
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, `${made_at.toISOString()}\n`);
    },
  };
}
