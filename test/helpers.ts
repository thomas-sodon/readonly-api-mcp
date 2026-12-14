import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { createMcpHandler } from '@modelcontextprotocol/server';
import { createApiClient, type ApiClient } from '../src/api-client.js';
import { loadConfig } from '../src/config.js';
import { createLogger } from '../src/log.js';
import { createServer } from '../src/server.js';

export interface Connected {
  client: Client;
  logs: string[];
  close(): Promise<void>;
}

/** Serves the real server factory in-process and connects a real MCP client to it. */
export async function connectWith(api: ApiClient, logs: string[] = [], secrets: string[] = []): Promise<Connected> {
  const log = createLogger(secrets, (line) => logs.push(line));
  const handler = createMcpHandler(() => createServer({ api, log }));
  const transport = new StreamableHTTPClientTransport(new URL('http://test.local/mcp'), {
    fetch: (url, init) => handler.fetch(new Request(url, init)),
  });
  const client = new Client({ name: 'test-harness', version: '1.0.0' }, { versionNegotiation: { mode: 'auto' } });
  await client.connect(transport);
  return {
    client,
    logs,
    close: async () => {
      await client.close();
      await handler.close();
    },
  };
}

/**
 * Connects to the real server against a real HTTP API. The test logger does
 * not redact, so a test that finds no token in the logs proves the code never
 * wrote it (redaction has its own test in log.test.ts).
 */
export async function connect(env: Record<string, string>): Promise<Connected> {
  const config = loadConfig(env);
  const logs: string[] = [];
  const log = createLogger([], (line) => logs.push(line));
  return connectWith(createApiClient(config, { log }), logs);
}

/** An API stand-in for shapes the mock never produces. */
export function fakeApi(
  answer: (segments: readonly string[], query: Record<string, unknown>, signal?: AbortSignal) => unknown,
): ApiClient & { calls: { segments: readonly string[]; query: Record<string, unknown> }[] } {
  const calls: { segments: readonly string[]; query: Record<string, unknown> }[] = [];
  return {
    calls,
    getJson: async (segments, query = {}, signal) => {
      calls.push({ segments, query });
      return answer(segments, query, signal);
    },
  };
}

export function text(result: { content?: unknown }): string {
  const content = (result.content ?? []) as { type: string; text?: string }[];
  return content.map((c) => c.text ?? '').join('\n');
}
