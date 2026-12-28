/**
 * A household's report that a source was read wrong, one for each mistake, kept with its recipe.
 * `mistake_key` is the same for two reports of the same mistake. `ai_uses` is made again, as it
 * was but for one more kind and a column that says which uses count for the site and not for the
 * member who asked.
 */
export const MISTAKE_REPORTS = `
  CREATE TABLE mistake_reports (
    household_id TEXT NOT NULL,
    id TEXT NOT NULL,
    recipe_id TEXT NOT NULL,
    mistake_key TEXT NOT NULL,
    outcome TEXT NOT NULL CHECK (outcome IN ('confirmed', 'not_confirmed', 'not_read')),
    reported_at_ms INTEGER NOT NULL,
    reported_by_member_id TEXT REFERENCES members (id) ON DELETE SET NULL,
    PRIMARY KEY (household_id, id),
    UNIQUE (household_id, recipe_id, mistake_key),
    FOREIGN KEY (household_id, recipe_id) REFERENCES recipes (household_id, id) ON DELETE CASCADE
  ) STRICT;
  CREATE INDEX mistake_reports_by_mistake ON mistake_reports (mistake_key);
  CREATE INDEX mistake_reports_by_member ON mistake_reports (reported_by_member_id);

  CREATE TABLE new_ai_uses (
    id TEXT PRIMARY KEY,
    member_id TEXT REFERENCES members (id) ON DELETE SET NULL,
    tier TEXT NOT NULL CHECK (tier IN ('admin', 'beta', 'free')),
    kind TEXT NOT NULL CHECK (kind IN ('link', 'text', 'pictures', 'recreation', 'cooking', 'check',
      'report')),
    used_at_ms INTEGER NOT NULL,
    model_id TEXT,
    input_tokens INTEGER,
    output_tokens INTEGER,
    is_free INTEGER NOT NULL DEFAULT 0 CHECK (is_free IN (0, 1)),
    is_given_back INTEGER NOT NULL DEFAULT 0 CHECK (is_given_back IN (0, 1)),
    is_site_only INTEGER NOT NULL DEFAULT 0 CHECK (is_site_only IN (0, 1))
  ) STRICT;
  INSERT INTO new_ai_uses (id, member_id, tier, kind, used_at_ms, model_id, input_tokens,
      output_tokens, is_free, is_given_back)
    SELECT id, member_id, tier, kind, used_at_ms, model_id, input_tokens, output_tokens, is_free,
      is_given_back
    FROM ai_uses;
  DROP TABLE ai_uses;
  ALTER TABLE new_ai_uses RENAME TO ai_uses;
  CREATE INDEX ai_uses_by_member ON ai_uses (member_id, used_at_ms);
  CREATE INDEX ai_uses_by_time ON ai_uses (used_at_ms);
`;
