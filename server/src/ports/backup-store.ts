/** Where backups are kept, away from the server. */
export interface BackupStore {
  save(name: string, snapshot: Blob): Promise<void>;
}
