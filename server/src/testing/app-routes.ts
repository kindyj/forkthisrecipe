import type { Express } from 'express';
import { z } from 'zod';

/** What Express keeps for each route: its path, and each method it answers with true. */
const routeSchema = z.object({ path: z.string(), methods: z.record(z.string(), z.boolean()) });

type Layers = Express['router']['stack'];

/** Every route of the app's features by its path below `/api`, where they are all mounted. */
export function apiRoutes(app: Express): { method: string; path: string }[] {
  return app.router.stack.flatMap(({ handle: mounted }) => {
    const layers = mounted instanceof Function && 'stack' in mounted ? mounted.stack : [];
    return (layers as Layers).flatMap(({ route }) => {
      if (route === undefined) return [];
      const { path, methods } = routeSchema.parse(route);
      return Object.keys(methods).map((method) => ({ method: method.toUpperCase(), path }));
    });
  });
}
