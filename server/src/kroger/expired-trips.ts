import type { Ports, Snapshots } from '../ports/index.ts';

interface ClearingOptions extends Pick<Ports, 'database' | 'clock'> {
  log_error: (error: unknown) => void;
}

/**
 * Deletes the trips nobody came back from in time, which hold what a member chose. A failure is only
 * logged: an expired trip that is still there serves nobody, and is no reason to stop the server or a
 * backup.
 */
export function clearExpiredTrips({ database, clock, log_error }: ClearingOptions): void {
  try {
    database.run('DELETE FROM kroger_trips WHERE expires_at_ms <= ?', clock.now().getTime());
  } catch (error) {
    log_error(error);
  }
}

/** The same snapshots, each taken once the expired trips are gone, so that no backup holds one. */
export function snapshotsWithoutExpiredTrips(
  snapshots: Snapshots,
  options: ClearingOptions,
): Snapshots {
  return {
    async take() {
      clearExpiredTrips(options);
      return snapshots.take();
    },
    remove: () => snapshots.remove(),
  };
}
