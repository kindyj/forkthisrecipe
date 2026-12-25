# Examples

The slice to copy for a new feature will be named here once the first recipe feature lands. Until then, these are the places a new feature touches.

| Step                                                            | File                                               |
| --------------------------------------------------------------- | -------------------------------------------------- |
| The schemas and types, imported by both sides                   | `shared/src/`, exported from `shared/src/index.ts` |
| The table, added to the end of `MIGRATIONS`                     | `server/src/migrations.ts`                         |
| The queries, each filtered by household, and the routes         | a folder of its own in `server/src/`               |
| Where the routes join the app                                   | `server/src/app.ts`                                |
| A row in `SEEDS` for each table and in `ROUTES` for each route  | `server/src/households/isolation.test.ts`          |
| A case for each request that makes several writes               | `server/src/households/unfinished-writes.test.ts`  |
| The calls, which parse the replies                              | `client/src/api/request.ts`                        |
| The screens and their tests                                     | a folder of its own in `client/src/`               |
| The address of a screen, which holds no other code              | `client/src/app/`                                  |
| Naming a screen that needs a member, or it is open to everybody | `client/src/app/_layout.tsx`                       |

Every colour comes from `useTheme` in `client/src/theme/`. The app is dark until the member chooses light in Settings, whatever the device is set to.
