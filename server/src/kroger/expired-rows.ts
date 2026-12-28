import type { Ports, Snapshots } from '../ports/index.ts';
import { deleteExpiredTerms } from './saved-terms.ts';

interface ClearingOptions extends Pick<Ports, 'database' | 'clock'> {
  log_error: (error: unknown) => void;
}

/**
 * Deletes the trips nobody came back from in time, which hold what a member chose, and the expired
 * saved terms. A failure is only logged: an expired row that is still there serves nobody, and is no
 * reason to stop the server or a backup.
 */
export function clearExpiredRows({ database, clock, log_error }: ClearingOptions): void {
  try {
    database.run('DELETE FROM kroger_trips WHERE expires_at_ms <= ?', clock.now().getTime());
    deleteExpiredTerms({ database, clock });
  } catch (error) {
    log_error(error);
  }
}

/** The same snapshots, each taken once the expired rows are gone, so that no backup holds one. */
export function snapshotsWithoutExpiredRows(
  snapshots: Snapshots,
  options: ClearingOptions,
): Snapshots {
  return {
    async take() {
      clearExpiredRows(options);
      return snapshots.take();
    },
    remove: () => snapshots.remove(),
  };
}
