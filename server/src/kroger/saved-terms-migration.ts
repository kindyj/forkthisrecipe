/**
 * Which shorter term found products at Kroger for a whole name's term. It is the site's, and says
 * neither who searched nor at which store.
 */
export const KROGER_SAVED_TERMS = `
  CREATE TABLE kroger_saved_terms (
    whole_term TEXT PRIMARY KEY,
    found_term TEXT NOT NULL,
    expires_at_ms INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX kroger_saved_terms_by_expiry ON kroger_saved_terms (expires_at_ms);
`;
