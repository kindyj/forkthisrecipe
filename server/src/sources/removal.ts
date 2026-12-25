import { randomUUID } from 'node:crypto';

import type { RemovalRequest, Source } from '@forkthisrecipe/shared';

import type { Database, Ports } from '../ports/index.ts';
import { ReplyError } from '../reply-error.ts';
import { readLink } from './links.ts';
import { findSource, findSourceByUrl } from './sources.ts';

/** Records the request and hides the source at once. Households that saved it keep their copies. */
export function requestRemoval(
  { database, clock, public_url }: Pick<Ports, 'database' | 'clock'> & { public_url: string },
  { address, reason, contact_email = null }: RemovalRequest,
): void {
  const source = findByAddress(database, address, public_url);
  if (!source) throw new ReplyError(404, 'No recipe on this site comes from that address.');
  const now_ms = clock.now().getTime();
  database.transaction(() => {
    database.run(
      `INSERT INTO removal_requests (id, source_id, reason, contact_email, requested_at_ms)
       VALUES (?, ?, ?, ?, ?)`,
      ...[randomUUID(), source.source_id, reason, contact_email, now_ms],
    );
    database.run('UPDATE sources SET is_hidden = 1 WHERE id = ?', source.source_id);
  });
}

/** Takes the address of the original or of its page here. */
function findByAddress(
  database: Database,
  address: string,
  public_url: string,
): Source | undefined {
  const page_start = `${public_url}/r/`;
  if (address.startsWith(page_start)) {
    const [source_id = ''] = address.slice(page_start.length).split(/[/?#]/);
    return findSource(database, source_id);
  }
  const link = readLink(address);
  return 'refusal' in link ? undefined : findSourceByUrl(database, link.canonical_url);
}
