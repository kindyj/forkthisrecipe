import { randomUUID } from 'node:crypto';

import type {
  Ingredient,
  Mistake,
  Recipe,
  reportMistakeRequestSchema,
  ReportMistakeReply,
  ReportOutcome,
  Source,
} from '@forkthisrecipe/shared';
import type { z } from 'zod';

import { useAi } from '../allowance/index.ts';
import type { SignedInMember } from '../auth/index.ts';
import { checkStillInHousehold } from '../households/index.ts';
import type { Database } from '../ports/index.ts';
import { addCurrentVersion, getRecipe, type RecipeKey } from '../recipes/index.ts';
import { ReplyError } from '../reply-error.ts';
import {
  correctSource,
  findSource,
  rereadSource,
  type RereadOutcome,
  type SourceReaderOptions,
} from '../sources/index.ts';
import {
  correctedCopy,
  correctedSource,
  findBorneOut,
  findMisfit,
  mistakeKey,
  reportedLine,
} from './mistakes.ts';
import {
  confirmReports,
  findOutcome,
  findReport,
  insertReport,
  isReportedElsewhere,
  setNotConfirmed,
  type Report,
} from './reports.ts';

type SentReport = z.output<typeof reportMistakeRequestSchema>;

/** One report on its way: whose it is, what it says, and what is there already. */
interface Reporting {
  member: SignedInMember;
  key: RecipeKey;
  /** The kept report's id, where the household has reported this before. */
  id: string;
  mistake: Mistake;
  mistake_key: string;
  source: Source;
  kept: Report | undefined;
}

/** How far a report got in the transaction that took it. */
interface Taken {
  reporting: Reporting;
  is_copy_fine: boolean;
  /** Set if the same mistake is being kept for somebody, and has to be waited for. */
  being_kept?: Promise<void>;
  is_reading_needed: boolean;
}

export interface Reported {
  reply: ReportMistakeReply;
  is_new: boolean;
}

export type ReportMistake = (
  member: SignedInMember,
  key: RecipeKey,
  sent: SentReport,
) => Promise<Reported>;

/**
 * Takes a member's report that a source was read wrong. Their household's recipe is put right at
 * once. The source is put right only if a new reading bears the report out, or a second member has
 * reported the same. The same report sent again while the AI works waits for that answer.
 *
 * A report that needs a reading is kept a turn after it is sent. Whoever sends the same mistake in
 * the same source meanwhile, of any household, waits until it is kept and only then looks for it.
 */
export function mistakeReporter(options: SourceReaderOptions): ReportMistake {
  const { database, clock } = options;
  const readings = new Map<string, Promise<boolean>>();
  /** For each mistake in a source whose report is not kept yet: settles once it is, or cannot be. */
  const keeping = new Map<string, Promise<void>>();

  /** Keeps the report and puts the household's own recipe right. Call it inside a transaction. */
  function keepReport({ member, key, id, mistake, mistake_key, kept }: Reporting): void {
    if (kept) return;
    const now_ms = clock.now().getTime();
    insertReport(database, key, { id, mistake_key, member_id: member.id, now_ms });
    const { current_version } = getRecipe(database, key);
    const content = correctedCopy(current_version.content, mistake);
    if (!content) return;
    addCurrentVersion(database, key, {
      ...{ id: randomUUID(), content, change_summary: summaryOf(mistake), made_by: 'member' },
      ...{ made_from_version_id: current_version.id, member_id: member.id, now_ms },
    });
  }

  /** Has the source read again, and does what the answer says. Gives whether it bore the report out. */
  async function readAgain(reporting: Reporting, onKept: () => void): Promise<boolean> {
    const { member, key, id, mistake, source } = reporting;
    const findLine = (outcome: RereadOutcome) =>
      outcome.kind === 'recipe'
        ? findBorneOut(mistake, source.content, outcome.content)
        : undefined;
    let is_kept = false;
    const use = {
      ...{ member, kind: 'report' as const },
      writeFirst() {
        // The use is taken a turn after the report was read about, so it is read about again.
        keepReport(prepare(database, member, key, { id, mistake }).reporting);
      },
      isSiteOnly: (outcome: RereadOutcome) => findLine(outcome) !== undefined,
    };
    let outcome: RereadOutcome;
    try {
      outcome = await useAi(options, use, () => {
        // Asked only once the transaction that keeps the report has ended.
        is_kept = true;
        onKept();
        return rereadSource(options, source);
      });
    } catch (error) {
      // The report stays, as one whose source could not be read again.
      if (is_kept && error instanceof ReplyError) return false;
      throw error;
    }
    // The words were read, and the video that may hold the recipe could not be.
    if (outcome.kind === 'unwatched') return false;
    const line = findLine(outcome);
    if (line) putRight(database, reporting, line);
    else setNotConfirmed(database, key.household_id, id);
    return line !== undefined;
  }

  /** Starts a reading, and lets those who sent the same wait until its report is kept. */
  function startReading(reading_key: string, reporting: Reporting): Promise<boolean> {
    const { promise, resolve } = Promise.withResolvers<void>();
    const keeping_key = keepingKey(reporting);
    keeping.set(keeping_key, promise);
    const onKept = () => {
      // By the end of this reading, another one may be keeping its report.
      if (keeping.get(keeping_key) === promise) keeping.delete(keeping_key);
      resolve();
    };
    const reading = readAgain(reporting, onKept).finally(() => {
      readings.delete(reading_key);
      onKept();
    });
    readings.set(reading_key, reading);
    return reading;
  }

  /**
   * Reads what a report is about and whether it needs a reading. One that a second member has sent
   * needs none: it is kept, and the source is put right. Call it inside a transaction, since whoever
   * sends it may have waited for another report.
   */
  function takeReport(
    { member, key, reading_key }: { member: SignedInMember; key: RecipeKey; reading_key: string },
    sent: SentReport,
  ): Taken {
    checkStillInHousehold(database, member);
    const { source, reporting, is_copy_fine } = prepare(database, member, key, sent);
    const { kept, mistake, mistake_key } = reporting;
    const taken = { reporting, is_copy_fine, is_reading_needed: false };
    const being_kept = keeping.get(keepingKey(reporting));
    if (being_kept) return { ...taken, being_kept };
    if (readings.has(reading_key) || (kept && kept.outcome !== 'not_read')) return taken;
    const misfit = findMisfit(mistake, source.content);
    if (misfit) throw misfit;
    if (!isReportedElsewhere(database, { source_id: source.source_id, mistake_key }, member)) {
      return { ...taken, is_reading_needed: true };
    }
    keepReport(reporting);
    writeRight(database, reporting, reportedLine(mistake));
    return taken;
  }

  return async function reportMistake(member, key, sent) {
    const reading_key = `${key.household_id} ${key.recipe_id} ${mistakeKey(sent.mistake)}`;
    const { reporting, is_copy_fine, being_kept, is_reading_needed } = database.transaction(() =>
      takeReport({ member, key, reading_key }, sent),
    );
    if (being_kept) {
      await being_kept;
      return reportMistake(member, key, sent);
    }
    const { id, kept } = reporting;
    const is_borne_out = await (is_reading_needed
      ? startReading(reading_key, reporting)
      : readings.get(reading_key));
    checkStillInHousehold(database, member);
    const recipe = getRecipe(database, key);
    const outcome = findOutcome(database, key.household_id, id) ?? 'not_read';
    const words = is_borne_out && outcome === 'not_read' ? NOT_TAKEN : OUTCOME_WORDS[outcome];
    const message = `${copyWords(kept !== undefined, is_copy_fine)} ${words}`;
    return { reply: { outcome, message, recipe }, is_new: !kept };
  };
}

/** The same for everybody who reports the same mistake in a source. */
function keepingKey({ source: { source_id }, mistake_key }: Reporting): string {
  return `${source_id} ${mistake_key}`;
}

/** Reads what a report is about, or refuses it. */
function prepare(
  database: Database,
  member: SignedInMember,
  key: RecipeKey,
  { id, mistake }: SentReport,
): { source: Source; reporting: Reporting; is_copy_fine: boolean } {
  const recipe = getRecipe(database, key);
  const source = findReportable(database, recipe);
  const mistake_key = mistakeKey(mistake);
  const kept = findReport(database, key, { id, mistake_key });
  if (kept && (kept.recipe_id !== key.recipe_id || kept.mistake_key !== mistake_key)) {
    throw new ReplyError(409, 'That id belongs to another report.');
  }
  const reporting = { member, key, id: kept?.id ?? id, mistake, mistake_key, source, kept };
  const is_copy_fine = !correctedCopy(recipe.current_version.content, mistake);
  return { source, reporting, is_copy_fine };
}

function findReportable(database: Database, recipe: Recipe): Source {
  const source = recipe.source && findSource(database, recipe.source.source_id);
  if (!source) {
    throw new ReplyError(409, 'This recipe did not come from a link. Fork it to change it.');
  }
  if (source.is_hidden) {
    const words = 'The shared recipe was taken off the site on request. Fork yours to change it.';
    throw new ReplyError(410, words);
  }
  return source;
}

function putRight(database: Database, reporting: Reporting, line: Ingredient): void {
  database.transaction(() => writeRight(database, reporting, line));
}

/**
 * Corrects the source and closes every report of the mistake. The source's limits, and whether the
 * report fits it, are checked again as it is now. One that cannot take the line, or is hidden by
 * now, stays as it is, and so does the report. Call it inside a transaction.
 */
function writeRight(
  database: Database,
  { source: { source_id }, mistake, mistake_key }: Reporting,
  line: Ingredient,
): void {
  const source = findSource(database, source_id);
  if (!source || source.is_hidden || findMisfit(mistake, source.content)) return;
  const content = correctedSource(source.content, mistake, line);
  if (!content) return;
  correctSource(database, source_id, content);
  confirmReports(database, { source_id, mistake_key });
}

function summaryOf({ kind, ingredient_name }: Mistake): string {
  return kind === 'missed_ingredient'
    ? `Added ${ingredient_name}, which the import missed`
    : `Corrected the amount of ${ingredient_name}`;
}

function copyWords(is_reported_before: boolean, is_copy_fine: boolean): string {
  if (is_reported_before) return 'Your household has reported this before.';
  return is_copy_fine ? 'Your own recipe needed no change.' : 'Your own recipe is corrected.';
}

const OUTCOME_WORDS: Record<ReportOutcome, string> = {
  confirmed: 'The shared recipe is corrected too.',
  not_confirmed:
    'The original was read again and did not bear this out, so the shared recipe stays as it was.',
  not_read:
    'The original could not be read again just now, so the shared recipe stays as it was. Send the report again later to have it read.',
};

/** For a report that a reading bore out, where the source could not take the line by then. */
const NOT_TAKEN =
  'The original was read again and bears this out, but the shared recipe could not take the correction.';
