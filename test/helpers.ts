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

export async function connect(env: Record<string, string>): Promise<Connected> {
  const config = loadConfig(env);
  const logs: string[] = [];
  const log = createLogger([config.token], (line) => logs.push(line));
  return connectWith(createApiClient(config, { log }), logs, config.token ? [config.token] : []);
}

export function text(result: { content?: unknown }): string {
  const content = (result.content ?? []) as { type: string; text?: string }[];
  return content.map((c) => c.text ?? '').join('\n');
}
