import { reportMistakeRequestSchema } from '@forkthisrecipe/shared';
import { Router } from 'express';

import { signedIn, type CountAttempt } from '../auth/index.ts';
import { parseBody } from '../reply-error.ts';
import type { SourceReaderOptions } from '../sources/index.ts';
import { mistakeReporter } from './reporting.ts';

interface MistakeReportOptions extends SourceReaderOptions {
  countAttempt: CountAttempt;
}

export function mistakeReportRoutes(options: MistakeReportOptions): Router {
  const reportMistake = mistakeReporter(options);
  const router = Router();

  router.post(
    '/recipes/:recipe_id/mistake-reports',
    signedIn(options, async (member, request, response) => {
      const sent = parseBody(reportMistakeRequestSchema, request.body);
      options.countAttempt('mistake_report', request);
      const key = {
        household_id: member.household_id,
        recipe_id: String(request.params.recipe_id),
      };
      const { reply, is_new } = await reportMistake(member, key, sent);
      response.status(is_new ? 201 : 200).json(reply);
    }),
  );

  return router;
}
