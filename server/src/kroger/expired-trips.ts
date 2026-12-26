import type { Clock, Database, Ports, Snapshots } from '../ports/index.ts';

/** Deletes the trips nobody came back from in time, which hold what a member chose. */
export function clearExpiredTrips(database: Database, clock: Clock): void {
  const now_ms = clock.now().getTime();
  database.run('DELETE FROM kroger_trips WHERE expires_at_ms <= ?', now_ms);
}

interface ClearingOptions extends Pick<Ports, 'database' | 'clock'> {
  log_error: (error: unknown) => void;
}

/** The same snapshots, each taken once the expired trips are gone, so that no backup holds one. */
export function snapshotsWithoutExpiredTrips(
  snapshots: Snapshots,
  { database, clock, log_error }: ClearingOptions,
): Snapshots {
  return {
    async take() {
      try {
        clearExpiredTrips(database, clock);
      } catch (error) {
        // A backup with an expired trip in it is better than no backup.
        log_error(error);
      }
      return snapshots.take();
    },
    remove: () => snapshots.remove(),
  };
}
