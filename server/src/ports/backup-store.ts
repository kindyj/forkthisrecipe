import type { Snapshot } from './snapshots.ts';

/** Where backups are kept, away from the server. */
export interface BackupStore {
  /** Throws if the store cannot be reached or refuses the server, before there is anything to send. */
  open(name: string): Promise<OpenBackup>;
}

export interface OpenBackup {
  save(snapshot: Snapshot): Promise<void>;
}
