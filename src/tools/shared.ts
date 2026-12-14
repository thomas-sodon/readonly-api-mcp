import * as z from 'zod/v4';
import type { ApiClient } from '../api-client.js';
import { ApiError } from '../api-client.js';
import type { Logger } from '../log.js';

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

export const limitSchema = z.number().int().min(1).max(25).default(10).describe('How many to return, 1 to 25. Default 10.');
export const cursorSchema = z.string().min(1).max(200).optional().describe('next_cursor from the previous call, to get the next page.');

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
