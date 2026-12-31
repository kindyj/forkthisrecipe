import type { Writable } from 'node:stream';

/**
 * Writes a piece again and again, each in a turn of the event loop of its own, until the other side
 * ends the connection. Pieces written all at once do not arrive as many: Node 26 sends as one what is
 * written to a response in one turn, and hands over as one what arrives in one read.
 */
export function writeUntilClosed(to: Writable, piece: string): void {
  if (to.destroyed) return;
  to.write(piece, (error) => {
    if (!error) setImmediate(writeUntilClosed, to, piece);
  });
}
