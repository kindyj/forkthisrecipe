import { isDeepStrictEqual } from 'node:util';

import type { Version, VersionFindings } from '@forkthisrecipe/shared';

import { AiFailedError, useAi, type AllowanceOptions } from '../allowance/index.ts';
import type { SignedInMember } from '../auth/index.ts';
import { checkStillInHousehold } from '../households/index.ts';
import { AiNotSetUpError, type Ports } from '../ports/index.ts';
import { ReplyError } from '../reply-error.ts';
import { saveCheck } from './checks.ts';
import { findEarlierContent, getVersion, versionNotFound, type RecipeKey } from './versions.ts';

interface CheckingOptions extends AllowanceOptions, Pick<Ports, 'recipe_ai'> {}

export type CheckVersion = (
  member: SignedInMember,
  key: RecipeKey,
  version_id: string,
) => Promise<Version>;

/**
 * Has the AI look for problems in a version, and keeps what it says with the version. Sent again by
 * the same member while the AI is still at work, it waits for that answer and does not ask twice.
 */
export function versionChecker(options: CheckingOptions): CheckVersion {
  const { database, clock } = options;
  const checks_under_way = new Map<string, Promise<Version>>();

  async function check(member: SignedInMember, key: RecipeKey, version: Version): Promise<Version> {
    const earlier = findEarlierContent(database, key, version);
    const findings = await askAi(options, member, () =>
      options.recipe_ai.check(version.content, earlier),
    );
    const checked_at_ms = clock.now().getTime();
    return database.transaction(() => {
      checkStillInHousehold(database, member);
      // The recipe may have been deleted meanwhile, and put back under the same ids.
      const { content } = getVersion(database, key, version.id);
      if (!isDeepStrictEqual(content, version.content)) throw versionNotFound();
      saveCheck(database, key, version.id, { ...findings, checked_at_ms });
      return getVersion(database, key, version.id);
    });
  }

  return async (member, key, version_id) => {
    const version = getVersion(database, key, version_id);
    const check_key = `${key.household_id} ${member.id} ${key.recipe_id} ${version_id}`;
    let checking = checks_under_way.get(check_key);
    if (!checking) {
      checking = check(member, key, version).finally(() => checks_under_way.delete(check_key));
      checks_under_way.set(check_key, checking);
    }
    return checking;
  };
}

/** The AI's answer, or a refusal in words that fit a check. */
async function askAi(
  options: AllowanceOptions,
  member: SignedInMember,
  ask: () => ReturnType<Ports['recipe_ai']['check']>,
): Promise<VersionFindings> {
  try {
    const { check } = await useAi(options, { member, kind: 'check' }, ask);
    return check;
  } catch (error) {
    if (error instanceof AiNotSetUpError) {
      throw new ReplyError(503, 'The version was not checked, because AI is not set up yet.');
    }
    if (error instanceof AiFailedError) {
      throw new ReplyError(503, 'The AI could not check this version just now. Try again later.');
    }
    throw error;
  }
}
