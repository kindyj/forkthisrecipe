import { z } from 'zod';

import { optionalText } from './recipe-content.ts';

/** How many pictures one recipe may be read from. */
export const MAX_PICTURES = 4;
export const MAX_PICTURE_BYTES = 5_000_000;
/**
 * All the pictures of one recipe together. As text they are a third larger, which is 16 MB: below the
 * 20 MB that Google's page on pictures gives for a whole question.
 */
export const MAX_PICTURES_BYTES = 12_000_000;

/** How long what a member says of where a recipe is from may be. */
export const MAX_WHERE_FROM_LENGTH = 200;

/** How many bytes a Base64 text stands for. */
export function base64ByteCount(text: string): number {
  const padding = text.endsWith('==') ? 2 : text.endsWith('=') ? 1 : 0;
  return (text.length / 4) * 3 - padding;
}

/**
 * Not `z.base64()`: its pattern overflows the stack on a text of several million characters
 * (zod 4 on Node 22).
 */
const base64Schema = z
  .string()
  .min(4)
  .refine((text) => text.length % 4 === 0 && !/[^A-Za-z0-9+/=]/.test(text), 'Send it as Base64.');

/** `POST /api/recipes/from-pictures`. Each picture is a JPEG as Base64, in the order to be read. */
export const readPicturesRequestSchema = z.object({
  id: z.uuid(),
  pictures: z.array(base64Schema).min(1).max(MAX_PICTURES),
  /** What the member says of where the recipe is from, such as a book or a person. */
  where_from: optionalText(MAX_WHERE_FROM_LENGTH),
  /** Whether a dish that they show, with no recipe written, is to be recreated for everybody. */
  may_recreate_dish: z.boolean().default(false),
});

export type ReadPicturesRequest = z.input<typeof readPicturesRequestSchema>;
