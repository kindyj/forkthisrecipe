/** When the last backup was made, remembered while the server is stopped. */
export interface LastBackup {
  read(): Promise<Date | undefined>;
  write(made_at: Date): Promise<void>;
}
