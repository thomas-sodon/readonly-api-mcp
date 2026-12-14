/**
 * The only way this server talks to the API. It can send GET requests and
 * nothing else, to paths under the configured base URL only. It never
 * follows redirects (a redirect could carry the token to another host),
 * stops waiting after a timeout, and refuses bodies over a size limit.
 * Error messages are written for the model to read: they never include the
 * token or the API's raw response.
 */
import type { Config } from './config.js';
import { silentLogger, type Logger } from './log.js';
import { NAME, VERSION } from './version.js';

export type ApiErrorKind =
  | 'bad_request'
  | 'unauthorized'
  | 'forbidden'
  | 'not_found'
  | 'rate_limited'
  | 'upstream_error'
  | 'redirect'
  | 'timeout'
  | 'network'
  | 'too_large'
  | 'invalid_response';

export class ApiError extends Error {
  override name = 'ApiError';
  constructor(
    readonly kind: ApiErrorKind,
    message: string,
    readonly status?: number,
    readonly retryAfterSeconds?: number,
  ) {
    super(message);
  }
}

export type QueryValue = string | number | boolean | undefined;
export type Query = Readonly<Record<string, QueryValue>>;

export interface ApiClient {
  /** GET {baseUrl}/{segments...}?{query} and return the parsed JSON body. */
  getJson(segments: readonly string[], query?: Query): Promise<unknown>;
}

export interface ApiClientOptions {
  fetch?: typeof fetch;
  log?: Logger;
}

export function buildUrl(base: URL, segments: readonly string[], query: Query = {}): URL {
  for (const segment of segments) {
    if (segment === '' || segment === '.' || segment === '..') {
      throw new ApiError('bad_request', `Invalid path segment "${segment}".`);
    }
  }
  const basePath = base.pathname.replace(/\/+$/, '');
  const url = new URL(base.origin);
  url.pathname = `${basePath}/${segments.map((s) => encodeURIComponent(s)).join('/')}`;
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined) url.searchParams.set(key, String(value));
  }
  if (url.origin !== base.origin || !url.pathname.startsWith(`${basePath}/`)) {
    throw new ApiError('bad_request', 'The request would leave the configured API.');
  }
  return url;
}

function isAbort(err: unknown): boolean {
  const name = (err as { name?: unknown } | null)?.name;
  return name === 'TimeoutError' || name === 'AbortError';
}

function parseRetryAfter(value: string | null): number | undefined {
  if (!value) return undefined;
  if (/^\d+$/.test(value.trim())) return Number(value.trim());
  const date = Date.parse(value);
  if (Number.isNaN(date)) return undefined;
  return Math.max(0, Math.ceil((date - Date.now()) / 1000));
}

function errorForStatus(res: Response): ApiError {
  const status = res.status;
  switch (status) {
    case 400:
    case 422:
      return new ApiError('bad_request', `The API rejected the request (HTTP ${status}).`, status);
    case 401:
      return new ApiError(
        'unauthorized',
        'The API did not accept the credentials (HTTP 401). The person running this server should check API_TOKEN.',
        status,
      );
    case 403:
      return new ApiError('forbidden', 'The token is not allowed to read this (HTTP 403).', status);
    case 404:
      return new ApiError('not_found', 'Not found (HTTP 404).', status);
    case 429: {
      const retryAfter = parseRetryAfter(res.headers.get('retry-after'));
      const wait = retryAfter === undefined ? '' : ` Try again in ${retryAfter} s.`;
      return new ApiError('rate_limited', `The API is rate limiting requests (HTTP 429).${wait}`, status, retryAfter);
    }
    default:
      return new ApiError(
        'upstream_error',
        status >= 500
          ? `The API had an error (HTTP ${status}). Try again later.`
          : `The API answered with HTTP ${status}.`,
        status,
      );
  }
}

const JSON_CONTENT_TYPE = /^application\/(?:[\w.-]+\+)?json\s*(?:;|$)/i;

async function readCapped(res: Response, maxBytes: number): Promise<string> {
  const tooLarge = () =>
    new ApiError(
      'too_large',
      `The API response is larger than ${maxBytes} bytes, so it was not read. Narrow the request (for example a smaller limit).`,
    );
  const declared = Number(res.headers.get('content-length') ?? '');
  if (Number.isFinite(declared) && declared > maxBytes) {
    await res.body?.cancel().catch(() => {});
    throw tooLarge();
  }
  if (!res.body) return '';
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      throw tooLarge();
    }
    chunks.push(value);
  }
  return new TextDecoder().decode(Buffer.concat(chunks));
}

export function createApiClient(config: Config, options: ApiClientOptions = {}): ApiClient {
  const fetchImpl = options.fetch ?? fetch;
  const log = options.log ?? silentLogger;

  return {
    async getJson(segments, query) {
      const url = buildUrl(config.baseUrl, segments, query);
      const headers: Record<string, string> = {
        accept: 'application/json',
        'user-agent': `${NAME}/${VERSION}`,
      };
      if (config.token) {
        headers[config.authHeader] = config.authScheme ? `${config.authScheme} ${config.token}` : config.token;
      }

      const started = performance.now();
      const signal = AbortSignal.timeout(config.timeoutMs);
      const timeout = () => new ApiError('timeout', `The API did not answer within ${config.timeoutMs} ms.`);

      let res: Response;
      try {
        res = await fetchImpl(url, { method: 'GET', headers, redirect: 'manual', signal });
      } catch (err) {
        if (isAbort(err)) throw timeout();
        log(`GET ${url.pathname} failed: ${(err as Error)?.message ?? String(err)}`);
        throw new ApiError('network', 'Could not reach the API. The person running this server should check API_BASE_URL and the network.');
      }

      // Query strings can hold personal data such as email addresses, so only the path is logged.
      log(`GET ${url.pathname} -> ${res.status} in ${Math.round(performance.now() - started)} ms`);

      if (res.type === 'opaqueredirect' || (res.status >= 300 && res.status < 400)) {
        await res.body?.cancel().catch(() => {});
        throw new ApiError(
          'redirect',
          'The API answered with a redirect, which this server does not follow. Check API_BASE_URL (https vs http, trailing path).',
          res.status || undefined,
        );
      }
      if (!res.ok) {
        await res.body?.cancel().catch(() => {});
        throw errorForStatus(res);
      }

      const contentType = res.headers.get('content-type') ?? '';
      if (!JSON_CONTENT_TYPE.test(contentType)) {
        await res.body?.cancel().catch(() => {});
        throw new ApiError('invalid_response', `Expected JSON from the API but got "${contentType || 'no content type'}".`);
      }

      let text: string;
      try {
        text = await readCapped(res, config.maxResponseBytes);
      } catch (err) {
        if (err instanceof ApiError) throw err;
        if (isAbort(err)) throw timeout();
        throw new ApiError('network', 'The connection to the API broke while reading the response.');
      }
      try {
        return JSON.parse(text) as unknown;
      } catch {
        throw new ApiError('invalid_response', 'The API returned JSON that could not be parsed.');
      }
    },
  };
}
