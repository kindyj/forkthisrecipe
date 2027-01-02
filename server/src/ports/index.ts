import type { BackupStore } from './backup-store.ts';
import type { Clock } from './clock.ts';
import type { Database, Row } from './database.ts';
import type { Google, GoogleKey } from './google.ts';
import type { Identity } from './identity.ts';
import type { Kroger } from './kroger.ts';
import type { LastBackup } from './last-backup.ts';
import type { Mail } from './mail.ts';
import type { Page, PageReader, PageVideo } from './page-reader.ts';
import type { Database as AsyncDatabase, Reader, Transaction } from './postgres/database.ts';
import type {
  AiSpend,
  CheckOutcome,
  DishOutcome,
  PicturesOutcome,
  ReadOutcome,
  RecipeAi,
  RecreationOutcome,
  SeenInstead,
} from './recipe-ai.ts';
import type { Snapshot, Snapshots } from './snapshots.ts';
import type { VideoFacts, VideoFactsReader } from './video-facts.ts';
import type { VideoFile, VideoFiles } from './video-files.ts';

/** Everything a request can make the server reach outside itself for. `index.ts` picks the real ones, a test its own. */
export interface Ports {
  database: Database;
  /** The same database, for the features that have moved to the interface of the PostgreSQL layer. */
  async_database: AsyncDatabase;
  clock: Clock;
  mail: Mail;
  /** Absent while signing in with Google is not set up. */
  google?: Google | undefined;
  /** Absent while adding to a Kroger cart is not set up. */
  kroger?: Kroger | undefined;
  recipe_ai: RecipeAi;
  page_reader: PageReader;
  video_facts: VideoFactsReader;
  video_files: VideoFiles;
}

export { FACEBOOK_HOSTS, findReelId } from './facebook-page.ts';
export { isWithinAny } from './host-names.ts';
export { INSTAGRAM_HOSTS } from './instagram-page.ts';
export { KrogerRefusedError } from './kroger.ts';
export { PageError } from './page-reader.ts';
export { addSpend, AiNotSetUpError, AiSentError, NOTHING_ASKED } from './recipe-ai.ts';
export { VideoTooLargeError } from './video-files.ts';
export type {
  AiSpend,
  AsyncDatabase,
  BackupStore,
  CheckOutcome,
  DishOutcome,
  Clock,
  Database,
  Google,
  GoogleKey,
  Identity,
  Kroger,
  LastBackup,
  Mail,
  Page,
  PageReader,
  PageVideo,
  PicturesOutcome,
  Reader,
  ReadOutcome,
  RecipeAi,
  RecreationOutcome,
  Row,
  SeenInstead,
  Snapshot,
  Snapshots,
  Transaction,
  VideoFacts,
  VideoFactsReader,
  VideoFile,
  VideoFiles,
};
