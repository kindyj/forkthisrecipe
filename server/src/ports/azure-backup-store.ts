import type { BackupStore } from './backup-store.ts';
import type { Identity } from './identity.ts';
import { failureName, type SendRequest } from './send-request.ts';

const STORAGE_RESOURCE = 'https://storage.azure.com/';
/** One request may carry 5,000 MiB in this version. */
const API_VERSION = '2026-04-06';
const TIMEOUT_MS = 10 * 60 * 1000;

interface AzureBackupStoreOptions {
  /** Such as https://account.blob.core.windows.net/container. */
  container_url: string;
  /** Must be allowed to write blobs in that container. */
  identity: Identity;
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
  sendRequest = fetch,
}: AzureBackupStoreOptions): BackupStore {
  return {
    async save(name, snapshot) {
      const token = await identity.accessToken(STORAGE_RESOURCE);
      let response: Response;
      try {
        // `fetch` sends the length, which Azure requires, because a Blob knows its size.
        response = await sendRequest(`${container_url}/${name}`, {
          method: 'PUT',
          headers: {
            authorization: `Bearer ${token}`,
            'content-type': 'application/vnd.sqlite3',
            // Never writes over a backup.
            'if-none-match': '*',
            'x-ms-blob-type': 'BlockBlob',
            'x-ms-version': API_VERSION,
          },
          body: snapshot,
          redirect: 'error',
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
      } catch (error) {
        const failure = failureName(error);
        throw new Error(
          `The backup was not saved: Azure Storage could not be reached (${failure}).`,
        );
      }
      await response.body?.cancel();
      if (response.status !== 201) {
        throw new Error(
          `The backup was not saved: Azure Storage answered ${response.status} (${refusalCode(response)}).`,
        );
      }
    },
  };
}

/** Such as `AuthorizationPermissionMismatch`. A proxy in between may answer with anything. */
function refusalCode(response: Response): string {
  const code = response.headers.get('x-ms-error-code') ?? '';
  return /^[A-Za-z]+$/.test(code) ? code : 'no reason given';
}
