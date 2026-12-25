/** The database as it was at one moment, while it stays in use. There is one snapshot at a time. */
export interface Snapshots {
  /** What it gives can be read until `remove`. */
  take(): Promise<Blob>;
  /** Does nothing when there is none. */
  remove(): Promise<void>;
}
