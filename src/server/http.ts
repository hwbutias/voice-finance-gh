/**
 * A very small HTTP layer on Node's built-in http module (no framework).
 * Handlers receive a parsed request and return a status and JSON body, so they
 * can be tested without a network, and served for real with serve().
 */

import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";

export type ApiRequest = {
  method: string;
  path: string;
  query: Record<string, string>;
  headers: Record<string, string | undefined>;
  body: unknown;
};

export type ApiResponse = { status: number; body: unknown };
export type Handler = (request: ApiRequest) => Promise<ApiResponse>;

export const MAX_BODY_BYTES = 16 * 1024;
/** Voice recordings (POST /speech/transcribe): about 30 seconds of 16 kHz mono WAV. */
export const MAX_AUDIO_BYTES = 1024 * 1024;
const AUDIO_PATH = "/speech/transcribe";

export const json = (status: number, body: unknown): ApiResponse => ({ status, body });
export const problem = (status: number, error: string, message: string, extra: Record<string, unknown> = {}): ApiResponse =>
  json(status, { error, message, ...extra });

export type Authenticate = (request: ApiRequest) => string | null;
type RouteHandler = (request: ApiRequest, params: Record<string, string>) => Promise<ApiResponse>;

/** Wrap a route so it only runs for a signed-in user. */
export const signedIn =
  (authenticate: Authenticate) =>
  (handle: (request: ApiRequest, params: Record<string, string>, userId: string) => Promise<ApiResponse>): RouteHandler =>
  async (request, params) => {
    const userId = authenticate(request);
    if (!userId) return problem(401, "unauthenticated", "Sign in first.");
    return handle(request, params, userId);
  };

/** Zod issues as short messages for a 400 response. */
export const badRequest = (issues: ReadonlyArray<{ message: string; path: ReadonlyArray<PropertyKey> }>) =>
  problem(400, "invalid_request", "The request is not valid.", { issues: issues.map((i) => (i.path.length ? `${i.path.join(".")}: ${i.message}` : i.message)) });

type Route = { method: string; pattern: RegExp; keys: string[]; handle: (request: ApiRequest, params: Record<string, string>) => Promise<ApiResponse> };

/** Routes like "/transactions/:id/confirm". Unknown paths get 404, known paths with the wrong method 405. */
export class Router {
  private readonly routes: Route[] = [];

  add(method: string, path: string, handle: Route["handle"]): this {
    const keys: string[] = [];
    const pattern = new RegExp(
      "^" + path.replace(/:([a-z_]+)/g, (_, key: string) => (keys.push(key), "([A-Za-z0-9_-]{1,100})")) + "$",
    );
    this.routes.push({ method, pattern, keys, handle });
    return this;
  }

  handler(): Handler {
    return async (request) => {
      let pathMatched = false;
      for (const route of this.routes) {
        const match = route.pattern.exec(request.path);
        if (!match) continue;
        pathMatched = true;
        if (route.method !== request.method) continue;
        const params = Object.fromEntries(route.keys.map((key, i) => [key, match[i + 1] ?? ""]));
        return route.handle(request, params);
      }
      return pathMatched ? problem(405, "method_not_allowed", "Method not allowed.") : problem(404, "not_found", "Not found.");
    };
  }
}

/** Serve a handler over HTTP. Port 0 picks a free port (for tests). */
export function serve(handler: Handler, port: number, host = "127.0.0.1"): Promise<Server> {
  const server = createServer((req, res) => void respond(handler, req, res));
  return new Promise((resolve) => server.listen(port, host, () => resolve(server)));
}

/**
 * Answer one Node request with the API handler. `prefix` (e.g. "/api") is removed from the path
 * first, for a server that also serves the app's pages.
 */
export async function respond(handler: Handler, req: IncomingMessage, res: ServerResponse, prefix = ""): Promise<void> {
  let response: ApiResponse;
  try {
    const url = new URL(req.url ?? "/", "http://localhost");
    const path = prefix && url.pathname.startsWith(prefix) ? url.pathname.slice(prefix.length) || "/" : url.pathname;
    // Only the speech endpoint takes a raw recording; everything else is small JSON.
    const audio = path === AUDIO_PATH && (req.headers["content-type"] ?? "").toLowerCase().startsWith("audio/");
    const body = await readBody(req, audio);
    if (body === TOO_LARGE) response = problem(413, "body_too_large", `Requests are limited to ${audio ? MAX_AUDIO_BYTES : MAX_BODY_BYTES} bytes.`);
    else if (body === NOT_JSON) response = problem(400, "invalid_json", "The request body must be JSON (Content-Type: application/json).");
    else {
      const headers = Object.fromEntries(Object.entries(req.headers).map(([k, v]) => [k.toLowerCase(), Array.isArray(v) ? v[0] : v]));
      response = await handler({ method: req.method ?? "GET", path, query: Object.fromEntries(url.searchParams), headers, body });
    }
  } catch (error) {
    // Never leak internals to the client; log for operators.
    console.error("Unhandled API error:", error);
    response = problem(500, "internal_error", "Something went wrong on our side. Nothing new was sent.");
  }
  const text = JSON.stringify(response.body);
  res.writeHead(response.status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(text),
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  res.end(text);
}

const TOO_LARGE = Symbol("too_large");
const NOT_JSON = Symbol("not_json");

async function readBody(req: IncomingMessage, audio = false): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  const limit = audio ? MAX_AUDIO_BYTES : MAX_BODY_BYTES;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > limit) return TOO_LARGE;
    chunks.push(chunk as Buffer);
  }
  if (audio) return new Uint8Array(Buffer.concat(chunks));
  if (size === 0) return undefined;
  if (!(req.headers["content-type"] ?? "").toLowerCase().startsWith("application/json")) return NOT_JSON;
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
  } catch {
    return NOT_JSON;
  }
}
