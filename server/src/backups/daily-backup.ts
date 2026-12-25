import type { BackupStore, Clock, LastBackup, Snapshots } from '../ports/index.ts';

/** A failed backup is tried again this much later. Longer than one attempt can take. */
const CHECK_INTERVAL_MS = 60 * 60 * 1000;

export interface BackupOptions {
  clock: Clock;
  snapshots: Snapshots;
  backup_store: BackupStore;
  last_backup: LastBackup;
  log_line: (line: string) => void;
  log_error: (error: unknown) => void;
}

/** Checks now and every hour, for as long as the server runs, whether a backup is due. */
export function startBackups(options: BackupOptions): void {
  void backUpIfDue(options);
  setInterval(() => void backUpIfDue(options), CHECK_INTERVAL_MS);
}

/**
 * Makes a backup unless one was made this UTC day. The day of the last one is kept outside the
 * running server, so a restart neither skips a day nor makes a second. Never rejects: what goes
 * wrong is logged, and the backup stays due.
 */
export async function backUpIfDue({
  clock,
  snapshots,
  backup_store,
  last_backup,
  log_line,
  log_error,
}: BackupOptions): Promise<void> {
  try {
    const now = clock.now();
    const last_made_at = await last_backup.read();
    if (last_made_at && utcDay(last_made_at) === utcDay(now)) return;

    const name = `forkthisrecipe-${now.toISOString().replaceAll(/[:.]/g, '-')}.db`;
    try {
      await backup_store.save(name, await snapshots.take());
    } finally {
      await snapshots.remove();
    }
    await last_backup.write(now);
    log_line(`The database was backed up as ${name}.`);
  } catch (error) {
    log_error(error);
  }
}

/** Such as 2026-01-02. */
function utcDay(instant: Date): string {
  return instant.toISOString().slice(0, 10);
}
