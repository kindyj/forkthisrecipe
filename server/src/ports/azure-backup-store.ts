import type { BackupStore } from './backup-store.ts';
import type { Clock } from './clock.ts';
import type { Identity } from './identity.ts';
import { failureName, type SendRequest } from './send-request.ts';

const STORAGE_RESOURCE = 'https://storage.azure.com/';
/** One request may carry 5,000 MiB in this version. */
const API_VERSION = '2026-04-06';
const CHECK_TIMEOUT_MS = 10_000;
const UPLOAD_TIMEOUT_MS = 10 * 60 * 1000;

interface AzureBackupStoreOptions {
  /** Such as https://account.blob.core.windows.net/container. */
  container_url: string;
  /** Must be allowed to read and write blobs in that container. */
  identity: Identity;
  clock: Clock;
  sendRequest?: SendRequest;
}

/**
 * Keeps each backup as a blob in an Azure Storage container.
 * https://learn.microsoft.com/en-us/rest/api/storageservices/put-blob
 *
 * What it throws ends up in the server's log: an error from `fetch` can quote a header, so only the
 * kind of failure is named.
 */
export function azureBackupStore({
  container_url,
  identity,
  clock,
  sendRequest = fetch,
}: AzureBackupStoreOptions): BackupStore {
  async function send(url: string, token: string, request: RequestInit, timeout_ms: number) {
    let response: Response;
    try {
      response = await sendRequest(url, {
        ...request,
        headers: {
          ...request.headers,
          authorization: `Bearer ${token}`,
          'x-ms-date': clock.now().toUTCString(),
          'x-ms-version': API_VERSION,
        },
        redirect: 'error',
        signal: AbortSignal.timeout(timeout_ms),
      });
    } catch (error) {
      throw notSaved(`could not be reached (${failureName(error)})`);
    }
    await response.body?.cancel();
    return { status: response.status, code: errorCode(response) };
  }

  return {
    async open(name) {
      const url = `${container_url}/${name}`;
      const token = await identity.accessToken(STORAGE_RESOURCE);
      // Asks after the blob to be written. Only a server with a role there is told that it is absent.
      const { status, code } = await send(url, token, { method: 'HEAD' }, CHECK_TIMEOUT_MS);
      if (status !== 404 || code !== 'BlobNotFound') {
        throw notSaved(`answered ${status} (${code})`);
      }

      return {
        async save(snapshot) {
          const upload: RequestInit = {
            method: 'PUT',
            headers: {
              // Azure requires it. `fetch` fails if the snapshot turns out shorter or longer.
              'content-length': String(snapshot.size_bytes),
              'content-type': 'application/vnd.sqlite3',
              // Never writes over a backup.
              'if-none-match': '*',
              'x-ms-blob-type': 'BlockBlob',
            },
            body: snapshot.read(),
            duplex: 'half',
          };
          const { status, code } = await send(url, token, upload, UPLOAD_TIMEOUT_MS);
          if (status !== 201) throw notSaved(`answered ${status} (${code})`);
        },
      };
    },
  };
}

function notSaved(reason: string): Error {
  return new Error(`The backup was not saved: Azure Storage ${reason}.`);
}

/** Such as `AuthorizationPermissionMismatch`. A proxy in between may answer with anything. */
function errorCode(response: Response): string {
  const code = response.headers.get('x-ms-error-code') ?? '';
  return /^[A-Za-z]+$/.test(code) ? code : 'no reason given';
}
