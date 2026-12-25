import { z } from 'zod';

import { optionalText } from './recipe-content.ts';

/** What a finding is about. `proportion`: amounts that no longer fit each other. */
export const findingKindSchema = z.enum([
  'proportion',
  'missing_ingredient',
  'unused_ingredient',
  'timing',
  'temperature',
  'food_safety',
  'other',
]);

/** One problem the AI sees in a version. */
export const findingSchema = z.object({
  kind: findingKindSchema,
  text: z.string().trim().min(1).max(500),
  /** The step it is about, counted from 1. Null when it is about none in particular. */
  step_number: z.int().positive().nullable(),
  /** The ingredient it is about, which the recipe may not list. */
  ingredient_name: optionalText(200),
});

export const MAX_FINDINGS = 30;

/** What the AI says of a version. No findings means that it found nothing. */
export const versionFindingsSchema = z.object({
  /** One line on the whole recipe. */
  summary: z.string().trim().min(1).max(300),
  findings: z.array(findingSchema).max(MAX_FINDINGS),
});

/** The latest check of a version, kept with it. */
export const versionCheckSchema = versionFindingsSchema.extend({ checked_at_ms: z.int() });

export type FindingKind = z.infer<typeof findingKindSchema>;
export type Finding = z.infer<typeof findingSchema>;
export type VersionFindings = z.infer<typeof versionFindingsSchema>;
export type VersionCheck = z.infer<typeof versionCheckSchema>;
