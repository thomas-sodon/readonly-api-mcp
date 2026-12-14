import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startMockApi, type MockApi } from '../src/mock/api.js';

const entry = fileURLToPath(new URL('../dist/index.js', import.meta.url));
const baseEnv = { PATH: process.env.PATH ?? '' };

describe.skipIf(!existsSync(entry))('built server over stdio (run npm run build first)', () => {
  let mock: MockApi;

  beforeAll(async () => {
    mock = await startMockApi();
  });
  afterAll(async () => {
    await mock.close();
  });

  it('answers a tool call as a host would run it', async () => {
    const client = new Client({ name: 'stdio-test', version: '1.0.0' });
    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: [entry],
        env: { ...baseEnv, API_BASE_URL: mock.url, API_TOKEN: mock.token },
        stderr: 'pipe',
      }),
    );
    try {
      const { tools } = await client.listTools();
      expect(tools).toHaveLength(4);
      const result = await client.callTool({ name: 'get_order', arguments: { order_id: 'ord_1001' } });
      expect(result.isError).toBeFalsy();
      expect((result.structuredContent as { order: { id: string } }).order.id).toBe('ord_1001');
    } finally {
      await client.close();
    }
  });

  it('exits with a clear message when API_BASE_URL is missing', () => {
    const run = spawnSync(process.execPath, [entry], { env: baseEnv, input: '', encoding: 'utf8', timeout: 10_000 });
    expect(run.status).toBe(1);
    expect(run.stderr).toContain('API_BASE_URL is required');
    expect(run.stdout).toBe('');
  });
});
