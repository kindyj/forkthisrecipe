# Examples

**Copy the cookings slice:** `shared/src/cookings.ts` and `server/src/cookings/`, with its tests beside it. `cookings.ts` there holds the queries, `routes.ts` the routes, and `logging.ts` the one thing that waits for the AI. For the screens, copy `client/src/cookings/`: `log-cooking-screen.tsx` is a form that keeps what was typed, `cooking-list-screen.tsx` a list read a page at a time, and the tests beside them run against the small server in `client/src/testing/`.

These are the places a new feature touches.

| Step                                                            | File                                                |
| --------------------------------------------------------------- | --------------------------------------------------- |
| The schemas and types, imported by both sides                   | `shared/src/`, exported from `shared/src/index.ts`  |
| The table, added to the end of `MIGRATIONS`                     | `server/src/migrations.ts`                          |
| The queries, each filtered by household, and the routes         | a folder of its own in `server/src/`                |
| A page of a list, and its cursor                                | `server/src/pages.ts`                               |
| Where the routes join the app                                   | `server/src/app.ts`                                 |
| A row in `SEEDS` for each table and in `ROUTES` for each route  | `server/src/households/isolation.test.ts`           |
| A case for each request that makes several writes               | `server/src/households/unfinished-writes.test.ts`   |
| The calls, which parse the replies                              | `client/src/api/recipe-calls.ts`                    |
| The same routes on the small server that screen tests use       | `client/src/testing/small-recipe-box.ts`            |
| Something new asked of the device, behind an interface          | `client/src/services.ts`, as `client/src/pictures/` |
| The screens and their tests                                     | a folder of its own in `client/src/`                |
| The address of a screen, which holds no other code              | `client/src/app/`                                   |
| A step that opens the new screen in a real browser              | `server/src/testing/website.browser.ts`             |
| Naming a screen that needs a member, or it is open to everybody | `client/src/app/_layout.tsx`                        |

Every colour comes from `useTheme` in `client/src/theme/`. The app is dark until the member chooses light in Settings, whatever the device is set to.
