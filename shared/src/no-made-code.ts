import { z } from 'zod';

// Zod writes JavaScript as it runs, to check objects faster, and tries out whether it may. The
// website's content policy allows no such code, and a browser reports the attempt. A schema decides
// this as it is made, so this file is the first that `index.ts` imports.
z.config({ jitless: true });
