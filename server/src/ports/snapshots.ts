/** The database as it was at one moment, while it stays in use. There is one snapshot at a time. */
export interface Snapshots {
  /** What it gives can be read until `remove`. */
  take(): Promise<Snapshot>;
  /** Does nothing when there is none. */
  remove(): Promise<void>;
}

export interface Snapshot {
  size_bytes: number;
  /** Starts from the beginning each time. */
  read(): ReadableStream<Uint8Array>;
}
