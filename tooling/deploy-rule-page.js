// Reads docs/hosting.md, "Unattended deploys", and the commands an agent copies from it.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const page = readFileSync(join(import.meta.dirname, '..', 'docs', 'hosting.md'), 'utf8');
const [, after_heading] = page.replaceAll('\r\n', '\n').split('\n### Unattended deploys\n');
export const [section] = after_heading.split(/\n##+ /);
const blocks = [...section.matchAll(/^ *```\w+\n([\s\S]*?)^ *```$/gm)].map(([, block]) => block);

/** The one block of the section that holds this text. */
export function blockWith(text) {
  const found = blocks.filter((block) => block.includes(text));
  assert.equal(found.length, 1, `blocks with ${text}`);
  return found[0];
}
