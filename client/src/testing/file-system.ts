/** Stands in for `expo-file-system` under tsconfig.test.json: the files on the phone, by address. */
export const phone_files_stub = new Set<string>();

export class Directory {
  readonly uri: string;

  constructor(...parts: (string | Directory)[]) {
    const addresses = parts.map((part) => (typeof part === 'string' ? part : part.uri));
    this.uri = addresses.map((address) => address.replace(/\/$/, '')).join('/');
  }

  /** Deletes all that is in it. As the real one, it throws where there is none. */
  delete() {
    const inside = [...phone_files_stub].filter((uri) => uri.startsWith(`${this.uri}/`));
    if (inside.length === 0) throw new Error(`Nothing at ${this.uri}`);
    for (const uri of inside) phone_files_stub.delete(uri);
  }
}

export const Paths = { cache: new Directory('file:///Caches/') };
