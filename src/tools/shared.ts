import * as z from 'zod/v4';
import type { ApiClient } from '../api-client.js';
import { ApiError } from '../api-client.js';
import type { Logger } from '../log.js';
import { CURSOR_MAX } from './schemas.js';

export interface ToolDeps {
  api: ApiClient;
  log: Logger;
}

/** Every tool here only reads. Hosts can use these hints to skip confirmations. */
export const READ_ONLY = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
} as const;

/** IDs go into the URL path, so they are limited to characters that need no escaping. */
export function idSchema(what: string) {
  return z
    .string()
    .regex(/^[A-Za-z0-9_-]{1,64}$/, `${what} uses only letters, digits, - and _ (at most 64 characters)`);
}

export const MAX_LIMIT = 25;
export const limitSchema = z
  .number()
  .int()
  .min(1)
  .max(MAX_LIMIT)
  .default(10)
  .describe(`How many to return, 1 to ${MAX_LIMIT}. Default 10.`);
export const cursorSchema = z
  .string()
  .min(1)
  .max(CURSOR_MAX)
  .optional()
  .describe('next_cursor from the previous call, to get the next page.');
export const truncatedSchema = z
  .boolean()
  .describe(
    'True if the API sent more rows than asked for. The extra rows were left out and there is no next page, so narrow the filters to see them.',
  );

/** Longest string passed on from the API, after invisible characters are removed. */
export const TEXT_MAX = 256;

// Control and format characters (zero-width, bidirectional overrides, Unicode tag
// characters) can hide text from a person reading the result. Newlines and tabs stay.
const INVISIBLE = /(?![\n\t])[\p{Cc}\p{Cf}]/gu;

/** Removes invisible characters and cuts the text to `max` characters, ending with "…" if cut. */
export function cleanText(text: string, max = TEXT_MAX): { text: string; cut: boolean } {
  const chars = Array.from(text.replace(INVISIBLE, ''));
  if (chars.length <= max) return { text: chars.join(''), cut: false };
  return { text: `${chars.slice(0, max).join('')}…`, cut: true };
}

/**
 * Applies cleanText to every string in a record from the API. Names, subjects
 * and other fields people type can be long or carry hidden characters.
 */
export function clean<T>(value: T): T {
  if (typeof value === 'string') return cleanText(value).text as T;
  if (Array.isArray(value)) return value.map((item) => clean(item)) as T;
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, clean(item)])) as T;
  }
  return value;
}

export const sameText = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/**
 * Keeps only rows that match the filters the model asked for. An API that
 * ignores a filter (for example because the parameter has another name)
 * would otherwise hand back other people's records as if they matched.
 */
export function keepMatching<T>(rows: T[], matches: (row: T) => boolean, log: Logger, tool: string): T[] {
  const kept = rows.filter(matches);
  if (kept.length < rows.length) {
    log(`${tool}: dropped ${rows.length - kept.length} rows that did not match the filters. Check the API's filter parameter names.`);
  }
  return kept;
}

/**
 * Some APIs ignore the page size they are sent. Rather than skip rows by
 * cutting the page and passing the API's cursor on, return what was asked
 * for, no cursor, and truncated: true.
 */
export function takePage<T>(rows: T[], limit: number, nextCursor: string | null, log: Logger, tool: string) {
  if (rows.length <= limit) return { rows, next_cursor: nextCursor, truncated: false };
  log(`${tool}: the API returned ${rows.length} rows for limit ${limit}. Returned ${limit} and no cursor.`);
  return { rows: rows.slice(0, limit), next_cursor: null, truncated: true };
}

export function ok<T extends Record<string, unknown>>(data: T) {
  return {
    content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }],
    structuredContent: data,
  };
}

export function fail(message: string) {
  return { content: [{ type: 'text' as const, text: message }], isError: true as const };
}

/**
 * Turns any failure into a tool error the model can read and act on.
 * Details that might hold data the model should not see go to the log only.
 */
export function toolError(err: unknown, log: Logger, notFound?: string) {
  if (err instanceof ApiError) {
    if (err.kind === 'not_found' && notFound) return fail(notFound);
    return fail(err.message);
  }
  if (err instanceof z.ZodError) {
    const paths = err.issues.map((issue) => issue.path.join('.') || '(root)').join(', ');
    log(`API response did not match the expected shape at: ${paths}`);
    return fail(
      'The API returned data in a shape this server does not expect, so nothing was passed on. ' +
        'The person running this server can see which fields in its log.',
    );
  }
  log(`Unexpected error: ${err instanceof Error ? (err.stack ?? err.message) : String(err)}`);
  return fail('Unexpected error in the MCP server. The person running it can see the details in its log.');
}

/** The API answered a lookup by id with a different record. Pass nothing on. */
export function wrongRecord(log: Logger, tool: string) {
  log(`${tool}: the API returned a record with a different id than the one asked for.`);
  return fail('The API returned a different record than the one asked for, so nothing was passed on.');
}
