import { readFileSync } from 'node:fs';
import { basename, join } from 'node:path';

import express, { Router } from 'express';

import { ReplyError } from './reply-error.ts';

/**
 * Files that tell a browser which build is the newest. Nothing between it and the server may keep
 * the worker: Cloudflare keeps a script otherwise, and tells browsers to as well.
 */
const CACHE_RULES = new Map([
  ['app-shell-worker.js', 'no-store'],
  ['manifest.webmanifest', 'no-cache'],
]);

interface WebExportOptions {
  /** The folder holding the client's web export. */
  web_dir: string;
  /** Its page, as `readPage` gave it. */
  page: string;
}

/** The one page of the web export, which is the same for every screen. */
export const readPage = (web_dir: string) => readFileSync(join(web_dir, 'index.html'), 'utf8');

/** The client's web export: its files, and its page for every screen. */
export function webExportRoutes({ web_dir, page }: WebExportOptions): Router {
  const routes = Router();

  routes.use(
    express.static(web_dir, {
      index: false,
      // Its own answer to the name of a folder replaces the content policy.
      redirect: false,
      setHeaders(response, file_path) {
        const rule = CACHE_RULES.get(basename(file_path));
        if (rule !== undefined) response.set('Cache-Control', rule);
      },
    }),
  );
  // The export is a single page that reads the path itself.
  routes.get('/{*path}', (request, response) => {
    // No screen has a dot in the last part of its path, so this is a file the build does not have.
    // The page in its place would be taken for a script, a manifest or a picture.
    if (/\.[^/]*$/.test(request.path)) {
      response.set('Cache-Control', 'no-store');
      throw new ReplyError(404, 'Not found.');
    }
    response.set('Cache-Control', 'no-cache').type('html').send(page);
  });
  return routes;
}
