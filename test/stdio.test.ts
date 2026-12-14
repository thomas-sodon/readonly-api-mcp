import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startMockApi, type MockApi } from '../src/mock/api.js';

const entry = fileURLToPath(new URL('../dist/index.js', import.meta.url));
const baseEnv = { PATH: process.env.PATH ?? '' };

describe('the built server over stdio, as a host runs it', () => {
  let mock: MockApi;

  beforeAll(async () => {
    // npm test builds first. Fail rather than skip, so a broken build can't pass CI.
    expect(existsSync(entry), `${entry} is missing: run npm run build`).toBe(true);
    mock = await startMockApi({ token: 'stdio-token-321' });
  });
  afterAll(async () => {
    await mock?.close();
  });

  it('answers a tool call and keeps its log on standard error', async () => {
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [entry],
      env: { ...baseEnv, API_BASE_URL: mock.url, API_TOKEN: mock.token },
      stderr: 'pipe',
    });
    let stderr = '';
    transport.stderr?.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8');
    });
    const client = new Client({ name: 'stdio-test', version: '1.0.0' });
    await client.connect(transport);
    try {
      const { tools } = await client.listTools();
      expect(tools).toHaveLength(4);
      const result = await client.callTool({ name: 'get_order', arguments: { order_id: 'ord_1001' } });
      expect(result.isError).toBeFalsy();
      expect((result.structuredContent as { order: { id: string } }).order.id).toBe('ord_1001');
    } finally {
      await client.close();
    }
    // These lines reach stderr only if the logger writes there; on stdout they would be
    // dropped by the client as non-JSON and this test would fail.
    expect(stderr).toContain('running on stdio');
    expect(stderr).toMatch(/GET \/api\/v1\/orders\/ord_1001 -> 200 in \d+ ms/);
    expect(stderr).not.toContain(mock.token);
  });

  it('exits with a clear message when API_BASE_URL is missing', () => {
    const run = spawnSync(process.execPath, [entry], { env: baseEnv, input: '', encoding: 'utf8', timeout: 10_000 });
    expect(run.status).toBe(1);
    expect(run.stderr).toContain('API_BASE_URL is required');
    expect(run.stdout).toBe('');
  });

  it('never prints the token when a setting is wrong', () => {
    const run = spawnSync(process.execPath, [entry], {
      env: { ...baseEnv, API_BASE_URL: 'https://api.example.com', API_TOKEN: 'tok-abcdef', API_AUTH_SCHEME: 'Bearer tok-abcdef' },
      input: '',
      encoding: 'utf8',
      timeout: 10_000,
    });
    expect(run.status).toBe(1);
    expect(run.stderr).toContain('API_AUTH_SCHEME');
    expect(run.stderr).not.toContain('tok-abcdef');
  });
});
