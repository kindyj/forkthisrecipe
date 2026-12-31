/**
 * When a session was last used, written at most once a day. Null is a session from before this was
 * kept, until its next use.
 */
export const SESSION_LAST_USED = 'ALTER TABLE sessions ADD COLUMN last_used_at_ms INTEGER';
