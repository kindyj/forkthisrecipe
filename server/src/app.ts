import express, { type ErrorRequestHandler, type Express, type RequestHandler } from 'express';

import type { AllowanceLimits } from './allowance/index.ts';
import { allowanceRoutes } from './allowance/routes.ts';
import { attemptCounter } from './auth/index.ts';
import { authRoutes } from './auth/routes.ts';
import { contentPolicy } from './content-policy.ts';
import { cookingRoutes } from './cookings/routes.ts';
import { healthRoutes } from './health/routes.ts';
import { householdRoutes } from './households/routes.ts';
import { krogerRoutes } from './kroger/routes.ts';
import { writeLandingPage } from './landing/page.ts';
import { landingRoutes } from './landing/routes.ts';
import type { Ports } from './ports/index.ts';
import { mistakeReportRoutes } from './mistake-reports/routes.ts';
import { pictureRoutes } from './recipes/picture-routes.ts';
import { recreationRecipeRoutes } from './recipes/recreation-routes.ts';
import { recipeRoutes } from './recipes/routes.ts';
import { recreationPlaces } from './recreations/index.ts';
import { recreationRoutes } from './recreations/routes.ts';
import { ReplyError } from './reply-error.ts';
import { videoSlots } from './sources/index.ts';
import { sourceRoutes } from './sources/routes.ts';
import { readPage, webExportRoutes } from './web-export.ts';

interface AppOptions {
  ports: Ports;
  /** The folder holding the client's web export. Its page is read as the app is made. */
  web_dir: string;
  /** Where people open the site, with no slash at the end. Links in mail start with it. */
  public_url: string;
  /** The header holding the visitor's address. Without one it is the connection's. */
  visitor_header?: string | undefined;
  allowance_limits: AllowanceLimits;
  log_error: (error: unknown) => void;
}

export function createApp({
  ports,
  web_dir,
  public_url,
  visitor_header,
  allowance_limits,
  log_error,
}: AppOptions): Express {
  const app = express();
  app.disable('x-powered-by');

  const countAttempt = attemptCounter({ clock: ports.clock, visitor_header });
  const page = readPage(web_dir);
  const landing_page = writeLandingPage(page, public_url);
  // These two first, so that a refusal or an error from anything below carries them too.
  app.use(securityHeaders(public_url, contentPolicy([page, landing_page])));
  app.use('/api', (_request, response, next) => {
    response.set('Cache-Control', 'no-store');
    next();
  });
  const recipe_options = {
    ...{ ...ports, public_url, countAttempt, allowance_limits, log_error },
    takeRecreationPlace: recreationPlaces(),
    video_slots: videoSlots(),
  };
  // Before the reader of JSON, which would refuse pictures for their size.
  app.use('/api', pictureRoutes(recipe_options));
  app.use('/api', express.json());
  app.use('/api', healthRoutes(ports));
  app.use('/api', authRoutes({ ...ports, public_url, countAttempt, log_error }));
  app.use('/api', householdRoutes({ ...ports, public_url, countAttempt }));
  app.use('/api', allowanceRoutes(recipe_options));
  app.use('/api', sourceRoutes(recipe_options));
  app.use('/api', recreationRoutes(recipe_options));
  app.use('/api', recreationRecipeRoutes(recipe_options));
  app.use('/api', recipeRoutes(recipe_options));
  app.use('/api', cookingRoutes(recipe_options));
  app.use('/api', mistakeReportRoutes(recipe_options));
  app.use('/api', krogerRoutes(recipe_options));
  app.use('/api', (_request, response) => {
    response.status(404).json({ error: 'Not found.' });
  });

  app.use(landingRoutes({ page: landing_page, public_url }));
  app.use(webExportRoutes({ web_dir, page }));
  // What is left asks to change a page. Express would answer it with a content policy of its own.
  app.use(() => {
    throw new ReplyError(404, 'Not found.');
  });

  app.use(replyToError(log_error));
  return app;
}

/** What tells a browser to be strict with every answer, the same for each of them. */
function securityHeaders(public_url: string, content_policy: string): RequestHandler {
  const has_https = public_url.startsWith('https://');
  return (_request, response, next) => {
    response.set('Content-Security-Policy', content_policy);
    response.set('X-Content-Type-Options', 'nosniff');
    response.set('X-Frame-Options', 'DENY');
    // An address here can hold a sign-in, such as the one Google sends the browser back to. It is
    // for no other request to name.
    response.set('Referrer-Policy', 'no-referrer');
    // A browser that was told this refuses to open the site, or one below it, without HTTPS.
    if (has_https) {
      response.set('Strict-Transport-Security', 'max-age=63072000; includeSubDomains');
    }
    next();
  };
}

/** Express finds an error handler by its four parameters, and its own one shows the stack. */
function replyToError(log_error: AppOptions['log_error']): ErrorRequestHandler {
  return (error, _request, response, next) => {
    if (response.headersSent) {
      next(error);
      return;
    }
    if (error instanceof ReplyError) {
      const { status, message, retry_after_secs } = error;
      if (retry_after_secs !== undefined) response.set('Retry-After', String(retry_after_secs));
      response.status(status).json({ error: message });
      return;
    }
    const status = clientErrorStatus(error);
    if (status === undefined) log_error(error);
    response
      .status(status ?? 500)
      .json({ error: CLIENT_ERRORS.get(status) ?? 'Something went wrong. Try again.' });
  };
}

const CLIENT_ERRORS = new Map<number | undefined, string>([
  [404, 'Not found.'],
  [413, 'That is too long to save.'],
]);

/** The 4xx express puts on an error the request caused, such as a malformed path. */
function clientErrorStatus(error: unknown): number | undefined {
  if (!(error instanceof Error) || !('status' in error)) return undefined;
  const { status } = error;
  return typeof status === 'number' && status >= 400 && status < 500 ? status : undefined;
}
