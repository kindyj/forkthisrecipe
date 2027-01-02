import { join, resolve } from 'node:path';

import { createApp } from './app.ts';
import { startBackups } from './backups/daily-backup.ts';
import { clearExpiredRows, snapshotsWithoutExpiredRows } from './kroger/expired-rows.ts';
import { migrate } from './migrations.ts';
import { azureBackupStore } from './ports/azure-backup-store.ts';
import { chooseMail } from './ports/choose-mail.ts';
import { chooseRecipeAi } from './ports/choose-recipe-ai.ts';
import { fileLastBackup } from './ports/file-last-backup.ts';
import { fileSnapshots } from './ports/file-snapshots.ts';
import { googleHttp } from './ports/google-http.ts';
import { httpsPageReader } from './ports/https-page-reader.ts';
import { httpsVideoFiles } from './ports/https-video-files.ts';
import { krogerHttp } from './ports/kroger-http.ts';
import { managedIdentity } from './ports/managed-identity.ts';
import { openSqliteDatabases } from './ports/sqlite-database.ts';
import { systemClock } from './ports/system-clock.ts';
import { youtubeVideoFacts } from './ports/youtube-video-facts.ts';
import { parseSettings } from './settings.ts';

const repository_root = join(import.meta.dirname, '..', '..');
const settings = parseSettings(process.env);
const { host, port, data_dir, database_path, public_url, visitor_header } = settings;
const { google, kroger, kroger_missing_setting, allowance_limits, backup_container_url } = settings;

const { database, async_database } = openSqliteDatabases(resolve(repository_root, database_path));
migrate(database);
await clearExpiredRows({ async_database, clock: systemClock, log_error: console.error });
const { mail, description } = chooseMail({
  ...settings,
  mail_folder: resolve(repository_root, data_dir, 'outbox-mail'),
  clock: systemClock,
});
console.log(description);
const { recipe_ai, description: ai_description } = chooseRecipeAi(settings);
console.log(ai_description);
if (kroger_missing_setting) {
  console.log(`Adding to a Kroger cart is hidden: ${kroger_missing_setting} is not set.`);
}

const app = createApp({
  ports: {
    database,
    async_database,
    clock: systemClock,
    mail,
    google: google && googleHttp(google),
    kroger: kroger && krogerHttp({ ...kroger, clock: systemClock }),
    recipe_ai,
    page_reader: httpsPageReader(),
    video_facts: youtubeVideoFacts(),
    video_files: httpsVideoFiles(),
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
  if (backup_container_url === undefined) {
    console.log('The database is not backed up: BACKUP_CONTAINER_URL is not set.');
    return;
  }
  console.log(`The database is backed up once a day to ${backup_container_url}.`);
  const data_folder = resolve(repository_root, data_dir);
  const snapshots = fileSnapshots({ database, path: join(data_folder, 'backup-snapshot.db') });
  startBackups({
    clock: systemClock,
    snapshots: snapshotsWithoutExpiredRows(snapshots, {
      ...{ async_database, clock: systemClock, log_error: console.error },
    }),
    backup_store: azureBackupStore({
      container_url: backup_container_url,
      clock: systemClock,
      identity: managedIdentity(settings),
    }),
    last_backup: fileLastBackup(join(data_folder, 'last-backup.txt')),
    log_line: console.log,
    log_error: console.error,
  });
});
