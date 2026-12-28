/** Stands in for `expo-file-system` under tsconfig.test.json: the files on the phone, by address. */
export const phone_files_stub = new Set<string>();

export class File {
  readonly uri: string;

  constructor(uri: string) {
    this.uri = uri;
  }

  /** As the real one, it throws for a file that is not there. */
  delete() {
    if (!phone_files_stub.delete(this.uri)) throw new Error(`No file at ${this.uri}`);
  }
}
