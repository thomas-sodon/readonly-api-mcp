/**
 * A small stand-in for a store's back-office REST API, so the MCP server
 * can be tried and tested with no real system. It needs a bearer token,
 * answers GET only, and pages lists with an opaque cursor.
 */
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { customers, orders, tickets } from './data.js';

export interface MockApiOptions {
  port?: number;
  host?: string;
  token?: string;
  basePath?: string;
}

export interface MockApi {
  /** Base URL to give the MCP server as API_BASE_URL. */
  url: string;
  token: string;
  /** Every request the mock received: method, path, query and auth header. */
  requests: { method: string; path: string; query: string; authorization: string | undefined }[];
  close(): Promise<void>;
}

function send(res: ServerResponse, status: number, body: unknown): void {
  const text = JSON.stringify(body);
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'content-length': Buffer.byteLength(text) });
  res.end(text);
}

function page<T>(items: T[], params: URLSearchParams): { data: T[]; next_cursor: string | null } {
  const limit = Math.min(Math.max(Number(params.get('limit') ?? 10) || 10, 1), 100);
  const start = Number(params.get('cursor') ?? 0) || 0;
  const data = items.slice(start, start + limit);
  const next = start + limit < items.length ? String(start + limit) : null;
  return { data, next_cursor: next };
}

const newestFirst = <T>(key: keyof T) => (a: T, b: T) => String(b[key]).localeCompare(String(a[key]));

export async function startMockApi(options: MockApiOptions = {}): Promise<MockApi> {
  const token = options.token ?? 'demo-token';
  const basePath = (options.basePath ?? '/api/v1').replace(/\/+$/, '');
  const requests: MockApi['requests'] = [];

  const handle = (req: IncomingMessage, res: ServerResponse) => {
    const url = new URL(req.url ?? '/', 'http://mock.local');
    requests.push({
      method: req.method ?? '',
      path: url.pathname,
      query: url.search,
      authorization: req.headers.authorization,
    });

    if (req.method !== 'GET') return send(res, 405, { error: 'method_not_allowed' });
    if (req.headers.authorization !== `Bearer ${token}`) return send(res, 401, { error: 'unauthorized' });
    if (!url.pathname.startsWith(`${basePath}/`)) return send(res, 404, { error: 'not_found' });

    let parts: string[];
    try {
      parts = url.pathname.slice(basePath.length + 1).split('/').map(decodeURIComponent);
    } catch {
      return send(res, 400, { error: 'bad_path' });
    }
    const q = url.searchParams;

    if (parts[0] === 'orders' && parts.length === 1) {
      const found = orders
        .filter((o) => !q.get('customer_email') || o.customer_email.toLowerCase() === q.get('customer_email')?.toLowerCase())
        .filter((o) => !q.get('status') || o.status === q.get('status'))
        .filter((o) => !q.get('placed_after') || o.placed_at.slice(0, 10) >= (q.get('placed_after') ?? ''))
        .sort(newestFirst('placed_at'));
      return send(res, 200, page(found, q));
    }
    if (parts[0] === 'orders' && parts.length === 2) {
      const order = orders.find((o) => o.id === parts[1]);
      return order ? send(res, 200, order) : send(res, 404, { error: 'not_found' });
    }
    if (parts[0] === 'customers' && parts.length === 1) {
      const email = q.get('email')?.toLowerCase();
      return send(res, 200, { data: customers.filter((c) => !email || c.email.toLowerCase() === email) });
    }
    if (parts[0] === 'customers' && parts.length === 2) {
      const customer = customers.find((c) => c.id === parts[1]);
      return customer ? send(res, 200, customer) : send(res, 404, { error: 'not_found' });
    }
    if (parts[0] === 'tickets' && parts.length === 1) {
      const found = tickets
        .filter((t) => !q.get('customer_id') || t.customer_id === q.get('customer_id'))
        .filter((t) => !q.get('order_id') || t.order_id === q.get('order_id'))
        .filter((t) => !q.get('status') || t.status === q.get('status'))
        .sort(newestFirst('updated_at'));
      return send(res, 200, page(found, q));
    }
    return send(res, 404, { error: 'not_found' });
  };

  const server = createServer(handle);
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(options.port ?? 0, options.host ?? '127.0.0.1', () => resolve());
  });
  const { port } = server.address() as AddressInfo;
  const host = options.host ?? '127.0.0.1';
  const hostForUrl = host.includes(':') ? `[${host}]` : host;

  return {
    url: `http://${hostForUrl}:${port}${basePath}`,
    token,
    requests,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.closeAllConnections();
        server.close((err) => (err ? reject(err) : resolve()));
      }),
  };
}
