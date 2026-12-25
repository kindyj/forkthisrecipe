import { randomUUID } from 'node:crypto';

import type {
  logCookingRequestSchema,
  LogCookingReply,
  RecipeContent,
  VersionOutcome,
} from '@forkthisrecipe/shared';
import type { z } from 'zod';

import { OutOfAllowanceError, useAi, type AllowanceOptions } from '../allowance/index.ts';
import type { SignedInMember } from '../auth/index.ts';
import { checkStillInHousehold } from '../households/index.ts';
import { AiNotSetUpError, type Ports } from '../ports/index.ts';
import { addCurrentVersion, getVersion, type RecipeKey } from '../recipes/index.ts';
import { ReplyError } from '../reply-error.ts';
import { cookingNotFound, findCooking, getCooking, insertCooking } from './cookings.ts';

type SentCooking = z.output<typeof logCookingRequestSchema>;

interface LoggingOptions extends Ports, AllowanceOptions {
  /** Counts a question to the AI, or throws a 429 when there were too many. */
  countRewrite: () => void;
}

const NO_CHANGE_FOUND =
  'The cooking is saved. Your note does not say what to change in the recipe, so no new version was made.';
const NOT_SET_UP =
  'The cooking is saved with your notes. No new version was made, because AI is not set up yet.';
const AI_FAILED =
  'The cooking is saved with your notes. No new version was made, because the AI could not be used just now.';
const TOO_MANY_ATTEMPTS =
  'The cooking is saved with your notes. No new version was made, because too many were asked for in the last hour.';
const ALREADY_LOGGED = 'This cooking was saved before. No new version has been made from it.';

/**
 * Saves a cooking, then has the AI make a version of its change note. The cooking is saved first and
 * on its own, so that nothing that goes wrong with the AI can lose it.
 */
export async function logCooking(
  options: LoggingOptions,
  { member, recipe_id, sent }: { member: SignedInMember; recipe_id: string; sent: SentCooking },
): Promise<{ reply: LogCookingReply; is_new: boolean }> {
  const { database } = options;
  const key = { household_id: member.household_id, recipe_id };

  const saved = database.transaction(() => {
    const kept = findCooking(database, member.household_id, sent.id);
    if (kept && kept.recipe_id !== recipe_id) {
      throw new ReplyError(409, 'That id belongs to a cooking of another recipe.');
    }
    if (kept) return { is_new: false as const, cooking: kept };
    const { content } = getVersion(database, key, sent.version_id);
    const cooking = { ...sent, recipe_id, logged_by_member_id: member.id };
    insertCooking(database, member.household_id, cooking);
    return { is_new: true as const, content };
  });
  if (!saved.is_new) return { reply: replyToRepeat(saved.cooking), is_new: false };

  const { version_outcome, message } =
    sent.change_note === null
      ? { version_outcome: 'no_change_note' as const, message: null }
      : await makeVersion(options, member, {
          key,
          cooking_id: sent.id,
          version_id: sent.version_id,
          content: saved.content,
          change_note: sent.change_note,
        });
  const cooking = getCooking(database, member.household_id, sent.id);
  return { reply: { cooking, version_outcome, message }, is_new: true };
}

function replyToRepeat(cooking: LogCookingReply['cooking']): LogCookingReply {
  if (cooking.new_version_id !== null) return { cooking, version_outcome: 'made', message: null };
  if (cooking.change_note === null) {
    return { cooking, version_outcome: 'no_change_note', message: null };
  }
  return { cooking, version_outcome: 'already_logged', message: ALREADY_LOGGED };
}

interface Rewriting {
  key: RecipeKey;
  cooking_id: string;
  /** The version that was cooked, and what it says. */
  version_id: string;
  content: RecipeContent;
  change_note: string;
}

async function makeVersion(
  options: LoggingOptions,
  member: SignedInMember,
  { key, cooking_id, version_id, content, change_note }: Rewriting,
): Promise<{ version_outcome: VersionOutcome; message: string | null }> {
  const { database, clock, recipe_ai, countRewrite } = options;
  try {
    countRewrite();
  } catch (error) {
    if (!(error instanceof ReplyError)) throw error;
    return { version_outcome: 'too_many_attempts', message: TOO_MANY_ATTEMPTS };
  }
  let outcome;
  try {
    outcome = await useAi(options, { member, kind: 'cooking' }, () =>
      recipe_ai.rewrite(content, change_note),
    );
  } catch (error) {
    if (error instanceof OutOfAllowanceError) {
      const message = `The cooking is saved with your notes, but no new version was made. ${error.message}`;
      return { version_outcome: 'out_of_allowance', message };
    }
    if (error instanceof AiNotSetUpError) {
      return { version_outcome: 'ai_not_set_up', message: NOT_SET_UP };
    }
    if (error instanceof ReplyError) return { version_outcome: 'ai_failed', message: AI_FAILED };
    throw error;
  }
  if (outcome.kind === 'no_change') {
    return { version_outcome: 'no_change_found', message: NO_CHANGE_FOUND };
  }

  const { change_summary, content: new_content } = outcome;
  const now_ms = clock.now().getTime();
  database.transaction(() => {
    checkStillInHousehold(database, member);
    // It may have been deleted meanwhile, and put back as a cooking of another version.
    const cooking = findCooking(database, key.household_id, cooking_id);
    if (cooking?.version_id !== version_id) throw cookingNotFound();
    const id = randomUUID();
    addCurrentVersion(database, key, {
      id,
      ...{ content: new_content, change_summary, made_by: 'ai', made_from_version_id: version_id },
      ...{ member_id: member.id, now_ms },
    });
    database.run(
      'UPDATE cookings SET new_version_id = ? WHERE household_id = ? AND id = ?',
      ...[id, key.household_id, cooking_id],
    );
  });
  return { version_outcome: 'made', message: null };
}
