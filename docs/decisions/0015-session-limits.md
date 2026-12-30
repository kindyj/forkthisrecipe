# How long a session lasts

Issue #136. The code is in `server/src/auth/sessions.ts`.

## Decided by the owner

As issue #136 records it:

> The owner set one standard for every app on 2026-12-29, and this app is brought into line with it ahead of new features.
>
> - A session ends when it has not been used for 30 days, and 180 days after it began whatever its use.
> - Using a session moves its unused limit forward. Write that at most once a day for a session, so a busy client does not write on every request.

Its source is NIST SP 800-63B-4, session management: https://pages.nist.gov/800-63-4/sp800-63b/session/

## How it was built, and open to change

- **`sessions.expires_at_ms` is the 180-day limit,** set when the session starts and never moved. It is what signing in answers.
- **`sessions.last_used_at_ms` is the last use on record.** The session ends 30 days after it. A use is recorded only when the one on record is a day old or more, so a session can end up to a day before it has been unused for 30 days, and never later.
- **A session that has ended is answered as an unknown token is:** 401, in the same words.
- **The row of a session that has ended is removed when anybody next signs in.**
- **A session from before this was kept has no last use on record,** because its row does not say when it was used. It keeps its 180-day limit, and its first use from then on starts its 30 days.
