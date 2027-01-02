// Express ships no types. This declares the part of it the server uses.
declare module 'express' {
  import type { Server } from 'node:http';
  import type { Readable } from 'node:stream';

  /** The body as it comes, for a route before the reader of JSON. */
  export interface Request extends Readable {
    readonly path: string;
    /** The parsed JSON, or undefined when the request carried none. */
    readonly body: unknown;
    /** A `:name` in the path gives a string, a `*name` an array of its segments. */
    readonly params: Record<string, string | string[]>;
    /** What follows the `?`. A name given twice has an array of its values. */
    readonly query: Record<string, string | string[] | undefined>;
    readonly socket: { readonly remoteAddress?: string | undefined };
    /** The value of a header, by its name in any case. */
    get(header: string): string | undefined;
  }

  export interface Response {
    readonly headersSent: boolean;
    status(code: number): this;
    set(header: string, value: string): this;
    json(body: unknown): this;
    type(content_type: string): this;
    send(body: string): this;
    end(): this;
  }

  export type NextFunction = (error?: unknown) => void;
  /** Express passes a rejected promise to the error handler. */
  export type RequestHandler = (
    request: Request,
    response: Response,
    next: NextFunction,
  ) => void | Promise<void>;
  export type ErrorRequestHandler = (
    error: unknown,
    request: Request,
    response: Response,
    next: NextFunction,
  ) => void;

  export interface Router extends RequestHandler {
    get(path: string, ...handlers: RequestHandler[]): this;
    post(path: string, ...handlers: RequestHandler[]): this;
    put(path: string, ...handlers: RequestHandler[]): this;
    patch(path: string, ...handlers: RequestHandler[]): this;
    delete(path: string, ...handlers: RequestHandler[]): this;
    use(...handlers: (RequestHandler | ErrorRequestHandler)[]): this;
    use(path: string, ...handlers: RequestHandler[]): this;
  }

  export interface Express extends Router {
    /** What the app has been given to use, in order. A router in it has a `stack` too. */
    readonly router: { readonly stack: readonly Record<string, unknown>[] };
    disable(setting: string): this;
    listen(port: number, host: string, callback?: (error?: Error) => void): Server;
  }

  export function Router(): Router;

  interface CreateExpress {
    (): Express;
    json(): RequestHandler;
    static(
      root: string,
      options?: {
        index?: boolean;
        /** Whether the name of a folder is answered with its address and a slash. */
        redirect?: boolean;
        /** Called with the full path of a file that is about to be sent. */
        setHeaders?: (response: Response, file_path: string) => void;
      },
    ): RequestHandler;
  }
  const express: CreateExpress;
  export default express;
}
