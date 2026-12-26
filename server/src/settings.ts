import { posix } from 'node:path';

import { emailSchema } from '@forkthisrecipe/shared';
import { z } from 'zod';

const PORT_RULE = 'PORT must be a whole number, 0 to 65535';
const PUBLIC_URL_RULE = 'PUBLIC_URL must be an http or https address, such as https://example.com';
const VISITOR_HEADER_RULE = 'VISITOR_HEADER must be the name of one request header';
const RESEND_API_KEY_RULE = 'RESEND_API_KEY must be a Resend key, which starts with re_';
const MAIL_FROM_RULE =
  'MAIL_FROM must be an email address, alone or as Name <address>, such as Fork This Recipe <no-reply@example.com>';
const GOOGLE_CLIENT_ID_RULE =
  'GOOGLE_CLIENT_ID must be a Google client id, which ends with .apps.googleusercontent.com';
const GOOGLE_CLIENT_SECRET_RULE =
  'GOOGLE_CLIENT_SECRET must be a Google client secret: 20 or more letters, digits, - and _';
const KROGER_CLIENT_ID_RULE =
  'KROGER_CLIENT_ID must be a Kroger client id: letters, digits, -, _ and .';
const KROGER_CLIENT_SECRET_RULE =
  'KROGER_CLIENT_SECRET must be a Kroger client secret: 20 or more letters, digits, -, _ and .';
const GEMINI_API_KEY_RULE =
  'GEMINI_API_KEY must be a Gemini API key: 20 or more letters, digits, -, _ and .';
const GEMINI_MODEL_RULE = 'GEMINI_MODEL must be the id of a Gemini model';
const ADMIN_EMAILS_RULE = 'ADMIN_EMAILS must be email addresses with commas between them';
const BACKUP_CONTAINER_URL_RULE =
  'BACKUP_CONTAINER_URL must be the address of an Azure Storage container, such as https://account.blob.core.windows.net/backups';
const GOOGLE_PAIR_RULE = 'GOOGLE_CLIENT_SECRET must be set before GOOGLE_CLIENT_ID is';

/** A limit on uses of the AI, as a whole number. 0 allows none. */
function usesSetting(name: string, default_uses: number) {
  return z
    .string()
    .regex(/^\d{1,6}$/, `${name} must be a whole number, 0 to 999999`)
    .transform(Number)
    .default(default_uses);
}

const settingsSchema = z.object({
  HOST: z.string().min(1).default('127.0.0.1'),
  // Checked as text first: Number('') is 0, which would listen on a random port.
  PORT: z
    .string()
    .regex(/^\d+$/, PORT_RULE)
    .transform(Number)
    .pipe(z.number().max(65535, PORT_RULE))
    .default(3000),
  /** The folder for everything the server writes. A relative path is from the repository root. */
  DATA_DIR: z.string().min(1).default('data'),
  DATABASE_PATH: z.string().min(1).optional(),
  /** Where people open the site. Links in mail start with it. */
  PUBLIC_URL: z
    .string()
    .regex(/^https?:\/\/[^\s?#]+$/, PUBLIC_URL_RULE)
    .transform((address) => address.replace(/\/$/, ''))
    .default('http://127.0.0.1:3000'),
  /** The header in which the proxy in front of the server names the visitor's address. */
  VISITOR_HEADER: z
    .string()
    .regex(/^[A-Za-z0-9-]+$/, VISITOR_HEADER_RULE)
    .optional(),
  /** Secret. With it mail is sent through Resend; without it mail is written to files. */
  RESEND_API_KEY: z
    .string()
    .regex(/^re_\w+$/, RESEND_API_KEY_RULE)
    .optional(),
  /** Who mail is from. Its domain must be verified at Resend. */
  MAIL_FROM: z
    .string()
    .regex(
      /^(?:[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+|[^<>\r\n]+ <[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+>)$/,
      MAIL_FROM_RULE,
    )
    .default('Fork This Recipe <no-reply@mail.forkthisrecipe.com>'),
  /** The website's client id at Google, a public value. With it people can sign in with Google. */
  GOOGLE_CLIENT_ID: z
    .string()
    .regex(/^\d+-[a-z0-9]+\.apps\.googleusercontent\.com$/, GOOGLE_CLIENT_ID_RULE)
    .optional(),
  /** Secret. Belongs to that client id. Google documents no form for it, so only its letters count. */
  GOOGLE_CLIENT_SECRET: z
    .string()
    .regex(/^[\w-]{20,}$/, GOOGLE_CLIENT_SECRET_RULE)
    .optional(),
  /** The site's client id at Kroger. With it and its secret, ingredients can go in a Kroger cart. */
  KROGER_CLIENT_ID: z
    .string()
    .regex(/^[\w.-]+$/, KROGER_CLIENT_ID_RULE)
    .optional(),
  /** Secret. Belongs to that client id. */
  KROGER_CLIENT_SECRET: z
    .string()
    .regex(/^[\w.-]{20,}$/, KROGER_CLIENT_SECRET_RULE)
    .optional(),
  /** Secret. With it recipes are read by AI, which is paid for by use. */
  GEMINI_API_KEY: z
    .string()
    .regex(/^[\w.-]{20,}$/, GEMINI_API_KEY_RULE)
    .optional(),
  GEMINI_MODEL: z
    .string()
    .regex(/^[a-z0-9][a-z0-9.-]*$/, GEMINI_MODEL_RULE)
    .default('gemini-3.1-flash-lite'),
  /** Members with these addresses use the AI without limit and choose the beta testers. */
  ADMIN_EMAILS: z
    .string()
    .transform((list) => list.split(',').filter((email) => email.trim()))
    .refine((list) => z.array(emailSchema).safeParse(list).success, ADMIN_EMAILS_RULE)
    .pipe(z.array(emailSchema))
    .default([]),
  BETA_USES_PER_DAY: usesSetting('BETA_USES_PER_DAY', 20),
  FREE_USES_PER_MONTH: usesSetting('FREE_USES_PER_MONTH', 5),
  /** For everybody but admins together. */
  SITE_USES_PER_DAY: usesSetting('SITE_USES_PER_DAY', 300),
  /** Where a copy of the database goes once a day. Without it there are no backups. */
  BACKUP_CONTAINER_URL: z
    .string()
    .regex(
      /^https:\/\/[a-z0-9]{3,24}\.blob\.core\.windows\.net\/[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/,
      BACKUP_CONTAINER_URL_RULE,
    )
    .optional(),
  /** Azure sets these two itself for a web app with a managed identity. The header is secret. */
  IDENTITY_ENDPOINT: z.string().optional(),
  IDENTITY_HEADER: z.string().optional(),
});

/** Reads the settings `.env.example` lists, and throws naming any that is not usable. */
export function parseSettings(environment: Record<string, string | undefined>) {
  const parsed = settingsSchema
    .refine(
      ({ GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET }) => !GOOGLE_CLIENT_ID || GOOGLE_CLIENT_SECRET,
      {
        error: GOOGLE_PAIR_RULE,
      },
    )
    .safeParse(environment);
  if (!parsed.success) throw new Error(`Settings: ${z.prettifyError(parsed.error)}`);
  const {
    HOST,
    PORT,
    DATA_DIR,
    DATABASE_PATH,
    PUBLIC_URL,
    VISITOR_HEADER,
    RESEND_API_KEY,
    MAIL_FROM,
    GOOGLE_CLIENT_ID,
    GOOGLE_CLIENT_SECRET,
    KROGER_CLIENT_ID,
    KROGER_CLIENT_SECRET,
    GEMINI_API_KEY,
    GEMINI_MODEL,
    ADMIN_EMAILS,
    BETA_USES_PER_DAY,
    FREE_USES_PER_MONTH,
    SITE_USES_PER_DAY,
    BACKUP_CONTAINER_URL,
    IDENTITY_ENDPOINT,
    IDENTITY_HEADER,
  } = parsed.data;
  return {
    host: HOST,
    port: PORT,
    data_dir: DATA_DIR,
    database_path: DATABASE_PATH ?? posix.join(DATA_DIR, 'forkthisrecipe.db'),
    public_url: PUBLIC_URL,
    visitor_header: VISITOR_HEADER,
    resend_api_key: RESEND_API_KEY,
    mail_from: MAIL_FROM,
    google:
      GOOGLE_CLIENT_ID && GOOGLE_CLIENT_SECRET
        ? { client_id: GOOGLE_CLIENT_ID, client_secret: GOOGLE_CLIENT_SECRET }
        : undefined,
    kroger:
      KROGER_CLIENT_ID && KROGER_CLIENT_SECRET
        ? { client_id: KROGER_CLIENT_ID, client_secret: KROGER_CLIENT_SECRET }
        : undefined,
    /** The one that is not there, when the other is. */
    kroger_missing_setting: missingOfPair({ KROGER_CLIENT_ID, KROGER_CLIENT_SECRET }),
    gemini_api_key: GEMINI_API_KEY,
    gemini_model: GEMINI_MODEL,
    allowance_limits: {
      admin_emails: ADMIN_EMAILS,
      beta_uses_per_day: BETA_USES_PER_DAY,
      free_uses_per_month: FREE_USES_PER_MONTH,
      site_uses_per_day: SITE_USES_PER_DAY,
    },
    backup_container_url: BACKUP_CONTAINER_URL,
    identity_endpoint: IDENTITY_ENDPOINT,
    identity_header: IDENTITY_HEADER,
  };
}

/** The name of the only setting without a value, or undefined when none or all are without. */
function missingOfPair(pair: Record<string, string | undefined>): string | undefined {
  const missing = Object.keys(pair).filter((name) => pair[name] === undefined);
  return missing.length === 1 ? missing[0] : undefined;
}
