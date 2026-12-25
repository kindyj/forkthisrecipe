import { join, resolve } from 'node:path';

import { createApp } from './app.ts';
import { migrate } from './migrations.ts';
import { chooseMail } from './ports/choose-mail.ts';
import { chooseRecipeAi } from './ports/choose-recipe-ai.ts';
import { googleHttp } from './ports/google-http.ts';
import { httpsPageReader } from './ports/https-page-reader.ts';
import { openSqliteDatabase } from './ports/sqlite-database.ts';
import { systemClock } from './ports/system-clock.ts';
import { youtubeVideoFacts } from './ports/youtube-video-facts.ts';
import { parseSettings } from './settings.ts';

const repository_root = join(import.meta.dirname, '..', '..');
const settings = parseSettings(process.env);
const { host, port, data_dir, database_path, public_url, visitor_header, google } = settings;
const { allowance_limits } = settings;

const database = openSqliteDatabase(resolve(repository_root, database_path));
migrate(database);
const { mail, description } = chooseMail({
  ...settings,
  mail_folder: resolve(repository_root, data_dir, 'outbox-mail'),
  clock: systemClock,
});
console.log(description);
const { recipe_ai, description: ai_description } = chooseRecipeAi(settings);
console.log(ai_description);

const app = createApp({
  ports: {
    database,
    clock: systemClock,
    mail,
    google: google && googleHttp(google),
    recipe_ai,
    page_reader: httpsPageReader(),
    video_facts: youtubeVideoFacts(),
  },
  web_dir: join(repository_root, 'client', 'dist'),
  public_url,
  visitor_header,
  allowance_limits,
  log_error: console.error,
});

const server = app.listen(port, host, (error) => {
  if (error) throw error;
  console.log('Fork This Recipe is listening on', server.address());
});
