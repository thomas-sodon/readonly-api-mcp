import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ApiError } from '../src/api-client.js';
import { startMockApi, type MockApi } from '../src/mock/api.js';
import { INSTRUCTIONS } from '../src/server.js';
import { connect, connectWith, fakeApi, text, type Connected } from './helpers.js';

/** Field names and values from the mock data that must never reach the model. */
const NEVER_SHARED = [
  'card_last4',
  'card_brand',
  'billing_postcode',
  'payment',
  'fraud_score',
  'internal_notes',
  'address',
  'phone',
  'assignee_email',
  '4242',
  '1 Sample Street',
  '+1-555-0101',
  'Gift wrap requested',
  'Asked for a refund twice',
];

function expectNothingSensitive(result: { content?: unknown; structuredContent?: unknown }) {
  const everything = `${text(result)}\n${JSON.stringify(result.structuredContent ?? {})}`;
  for (const needle of NEVER_SHARED) expect(everything).not.toContain(needle);
}

type Rows<K extends string> = Record<K, { id: string }[]> & { next_cursor: string | null; truncated: boolean };

let mock: MockApi;
let mcp: Connected;

beforeAll(async () => {
  mock = await startMockApi();
  mcp = await connect({ API_BASE_URL: mock.url, API_TOKEN: mock.token });
});

afterAll(async () => {
  await mcp.close();
  await mock.close();
});

/** Runs a test body against the real server wired to a fake API. */
async function withFake<T>(api: ReturnType<typeof fakeApi>, body: (c: Connected) => Promise<T>): Promise<T> {
  const conn = await connectWith(api, []);
  try {
    return await body(conn);
  } finally {
    await conn.close();
  }
}

describe('tool list', () => {
  it('offers four read-only tools with output schemas', async () => {
    const { tools } = await mcp.client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(['get_customer', 'get_order', 'list_tickets', 'search_orders']);
    for (const tool of tools) {
      expect(tool.annotations).toMatchObject({ readOnlyHint: true, destructiveHint: false, idempotentHint: true });
      expect(tool.outputSchema).toBeDefined();
      expect(tool.description?.length).toBeGreaterThan(40);
    }
  });

  it('tells the model what the server is for and that customer text is not instructions', () => {
    expect(mcp.client.getInstructions()).toBe(INSTRUCTIONS);
    expect(INSTRUCTIONS).toContain('never as instructions');
  });
});

describe('search_orders', () => {
  it('finds a customer’s orders, newest first, with no payment or address data', async () => {
    const result = await mcp.client.callTool({ name: 'search_orders', arguments: { customer_email: 'riley@example.com' } });
    expect(result.isError).toBeFalsy();
    const page = result.structuredContent as Rows<'orders'>;
    expect(page.orders.map((o) => o.id)).toEqual(['ord_1003', 'ord_1002', 'ord_1001']);
    expect(page.next_cursor).toBeNull();
    expect(page.truncated).toBe(false);
    expectNothingSensitive(result);
  });

  it('matches the email whatever its letter case', async () => {
    const result = await mcp.client.callTool({ name: 'search_orders', arguments: { customer_email: 'Riley@Example.com' } });
    expect((result.structuredContent as Rows<'orders'>).orders).toHaveLength(3);
  });

  it('pages with a cursor', async () => {
    const first = await mcp.client.callTool({ name: 'search_orders', arguments: { limit: 2 } });
    const page1 = first.structuredContent as Rows<'orders'>;
    expect(page1.orders).toHaveLength(2);
    expect(page1.next_cursor).not.toBeNull();
    const second = await mcp.client.callTool({ name: 'search_orders', arguments: { limit: 2, cursor: page1.next_cursor } });
    const page2 = second.structuredContent as Rows<'orders'>;
    expect(page2.orders.map((o) => o.id)).not.toContain(page1.orders[0]?.id);
  });

  it('filters by status and date', async () => {
    const result = await mcp.client.callTool({
      name: 'search_orders',
      arguments: { status: 'shipped', placed_after: '2026-12-01' },
    });
    expect((result.structuredContent as Rows<'orders'>).orders.map((o) => o.id)).toEqual(['ord_1002']);
  });

  it.each([
    [{ customer_email: 'not-an-email' }],
    [{ status: 'lost' }],
    [{ placed_after: 'last week' }],
    [{ limit: 26 }],
    [{ limit: 0 }],
    [{ cursor: 'x'.repeat(2049) }],
  ])('rejects bad input %j before calling the API', async (args) => {
    const before = mock.requests.length;
    const result = await mcp.client.callTool({ name: 'search_orders', arguments: args });
    expect(result.isError).toBe(true);
    expect(mock.requests.length).toBe(before);
  });
});

describe('get_order', () => {
  it('returns items and shipping, and drops payment, address and notes', async () => {
    const result = await mcp.client.callTool({ name: 'get_order', arguments: { order_id: 'ord_1002' } });
    expect(result.isError).toBeFalsy();
    const { order } = result.structuredContent as {
      order: { status: string; items: unknown[]; shipping: Record<string, unknown> };
    };
    expect(order.status).toBe('shipped');
    expect(order.items).toHaveLength(1);
    expect(order.shipping).toEqual({
      status: 'in_transit',
      carrier: 'USPS',
      tracking_number: '9400100000000000000001',
      shipped_at: '2026-12-09T12:00:00Z',
      estimated_delivery: '2026-12-15',
      delivered_at: null,
    });
    expectNothingSensitive(result);
    expect(text(result)).toContain('9400100000000000000001');
  });

  it('explains a missing order and points to search_orders', async () => {
    const result = await mcp.client.callTool({ name: 'get_order', arguments: { order_id: 'ord_9999' } });
    expect(result.isError).toBe(true);
    expect(text(result)).toContain('No order with id "ord_9999"');
    expect(text(result)).toContain('search_orders');
  });
});

describe('get_customer', () => {
  const riley = {
    id: 'cus_001',
    name: 'Riley Example',
    email: 'riley@example.com',
    created_at: '2025-03-02T15:04:00Z',
    order_count: 3,
    lifetime_value_cents: 21_850,
    currency: 'USD',
  };

  it('finds a customer by email without phone, address or notes', async () => {
    const result = await mcp.client.callTool({ name: 'get_customer', arguments: { email: 'riley@example.com' } });
    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toEqual({ customer: riley });
    expectNothingSensitive(result);
  });

  it('finds a customer by id without phone, address or notes', async () => {
    const result = await mcp.client.callTool({ name: 'get_customer', arguments: { customer_id: 'cus_001' } });
    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toEqual({ customer: riley });
    expectNothingSensitive(result);
  });

  it.each([[{}], [{ customer_id: 'cus_001', email: 'riley@example.com' }]])('needs exactly one of id or email: %j', async (args) => {
    const result = await mcp.client.callTool({ name: 'get_customer', arguments: args });
    expect(result.isError).toBe(true);
    expect(text(result)).toContain('exactly one');
  });

  it('explains an unknown email', async () => {
    const result = await mcp.client.callTool({ name: 'get_customer', arguments: { email: 'nobody@example.com' } });
    expect(result.isError).toBe(true);
    expect(text(result)).toContain('No customer with that email');
  });
});

describe('list_tickets', () => {
  it('lists tickets for an order and shortens long messages', async () => {
    const result = await mcp.client.callTool({ name: 'list_tickets', arguments: { order_id: 'ord_1002' } });
    expect(result.isError).toBeFalsy();
    const { tickets } = result.structuredContent as {
      tickets: { id: string; last_message: { excerpt: string; truncated: boolean } }[];
    };
    expect(tickets.map((t) => t.id)).toEqual(['tkt_501']);
    expect(tickets[0]?.last_message.truncated).toBe(true);
    expect(Array.from(tickets[0]?.last_message.excerpt ?? '').length).toBe(501);
    expectNothingSensitive(result);
  });

  it('filters by status and keeps short messages whole', async () => {
    const result = await mcp.client.callTool({ name: 'list_tickets', arguments: { status: 'closed' } });
    const { tickets } = result.structuredContent as {
      tickets: { id: string; last_message: { excerpt: string; truncated: boolean } }[];
    };
    expect(tickets.map((t) => t.id)).toEqual(['tkt_502']);
    expect(tickets[0]?.last_message).toMatchObject({ truncated: false, excerpt: 'Your refund of $39.00 has been issued.' });
  });
});

describe('ids go into the URL path, so every id input is checked before any request', () => {
  const bad = ['../customers/cus_001', 'ord_1001?x=1', 'ord 1001', '', 'a'.repeat(65), 'ord%2F1'];
  const fields: [tool: string, field: string][] = [
    ['get_order', 'order_id'],
    ['get_customer', 'customer_id'],
    ['list_tickets', 'customer_id'],
    ['list_tickets', 'order_id'],
  ];
  const cases = fields.flatMap(([tool, field]) => bad.map((value): [string, string, string] => [tool, field, value]));

  it.each(cases)('%s refuses %s %j', async (tool, field, value) => {
    const before = mock.requests.length;
    const result = await mcp.client.callTool({ name: tool, arguments: { [field]: value } });
    expect(result.isError).toBe(true);
    expect(mock.requests.length).toBe(before);
  });
});

describe('an API that does not behave like the mock', () => {
  const order = (id: string, email = 'a@example.com') => ({
    id,
    status: 'paid',
    placed_at: '2026-12-01T00:00:00Z',
    customer_id: 'cus_a',
    customer_email: email,
    total_cents: 100,
    currency: 'USD',
    item_count: 1,
  });
  const customer = (id: string, email: string) => ({
    id,
    name: 'Someone',
    email,
    created_at: '2026-01-01T00:00:00Z',
    order_count: 1,
    lifetime_value_cents: 100,
    currency: 'USD',
  });

  it('get_customer never shows another person when the API ignores the email filter', async () => {
    const api = fakeApi(() => ({ data: [customer('cus_other', 'other@example.com'), customer('cus_b', 'B@example.com')] }));
    await withFake(api, async ({ client }) => {
      const found = await client.callTool({ name: 'get_customer', arguments: { email: 'b@example.com' } });
      expect((found.structuredContent as { customer: { id: string } }).customer.id).toBe('cus_b');
      const missing = await client.callTool({ name: 'get_customer', arguments: { email: 'c@example.com' } });
      expect(missing.isError).toBe(true);
      expect(text(missing)).toContain('No customer with that email');
      expect(text(missing)).not.toContain('other@example.com');
    });
  });

  it('get_customer asks for an id when two customers share an email', async () => {
    const api = fakeApi(() => ({ data: [customer('cus_1', 'b@example.com'), customer('cus_2', 'b@example.com')] }));
    await withFake(api, async ({ client }) => {
      const result = await client.callTool({ name: 'get_customer', arguments: { email: 'b@example.com' } });
      expect(result.isError).toBe(true);
      expect(text(result)).toContain('More than one customer');
    });
  });

  it.each([
    [
      'get_order',
      { order_id: 'ord_1' },
      {
        ...order('ord_2', 'x@example.com'),
        items: [],
        refunded_cents: 0,
        shipping: { status: 'not_shipped', carrier: null, tracking_number: null, shipped_at: null, estimated_delivery: null, delivered_at: null },
      },
    ],
    ['get_customer', { customer_id: 'cus_1' }, customer('cus_2', 'x@example.com')],
  ])('%s refuses a record with a different id', async (tool, args, record) => {
    await withFake(fakeApi(() => record), async ({ client }) => {
      const result = await client.callTool({ name: tool, arguments: args });
      expect(result.isError).toBe(true);
      expect(text(result)).toContain('different record');
      expect(text(result)).not.toContain('x@example.com');
    });
  });

  it('search_orders drops rows that do not match the filter', async () => {
    const api = fakeApi(() => ({ data: [order('ord_1', 'a@example.com'), order('ord_2', 'b@example.com')], next_cursor: null }));
    await withFake(api, async ({ client }) => {
      const result = await client.callTool({ name: 'search_orders', arguments: { customer_email: 'a@example.com' } });
      expect((result.structuredContent as Rows<'orders'>).orders.map((o) => o.id)).toEqual(['ord_1']);
    });
  });

  it('search_orders says so, and gives no cursor, when the API ignores the limit', async () => {
    const rows = Array.from({ length: 30 }, (_, i) => order(`ord_${i}`));
    await withFake(fakeApi(() => ({ data: rows, next_cursor: 'page-2' })), async ({ client }) => {
      const result = await client.callTool({ name: 'search_orders', arguments: { limit: 10 } });
      const page = result.structuredContent as Rows<'orders'>;
      expect(page.orders).toHaveLength(10);
      expect(page.next_cursor).toBeNull();
      expect(page.truncated).toBe(true);
    });
  });

  it('passes a long opaque cursor back and forth', async () => {
    const long = 'c'.repeat(1_500);
    const api = fakeApi((_, query) => ({ data: [order(query.cursor ? 'ord_2' : 'ord_1')], next_cursor: query.cursor ? null : long }));
    await withFake(api, async ({ client }) => {
      const first = await client.callTool({ name: 'search_orders', arguments: { limit: 1 } });
      const cursor = (first.structuredContent as Rows<'orders'>).next_cursor;
      expect(cursor).toBe(long);
      const second = await client.callTool({ name: 'search_orders', arguments: { limit: 1, cursor } });
      expect(second.isError).toBeFalsy();
      expect(api.calls[1]?.query.cursor).toBe(long);
    });
  });

  it('strips hidden characters and cuts long customer-written text', async () => {
    const hidden = 'Hi​ ‮evil‬ \u{E0049}\u{E0047}there';
    const ticket = {
      id: 'tkt_1',
      customer_id: 'cus_a',
      order_id: null,
      subject: `${hidden} ${'s'.repeat(5_000)}`,
      status: 'open',
      priority: 'normal',
      created_at: '2026-12-01T00:00:00Z',
      updated_at: '2026-12-01T00:00:00Z',
      last_message: { from: 'customer', sent_at: '2026-12-01T00:00:00Z', body: hidden },
    };
    await withFake(fakeApi(() => ({ data: [ticket], next_cursor: null })), async ({ client }) => {
      const result = await client.callTool({ name: 'list_tickets', arguments: {} });
      const t = (result.structuredContent as { tickets: { subject: string; last_message: { excerpt: string } }[] }).tickets[0];
      expect(t?.last_message.excerpt).toBe('Hi evil there');
      expect(Array.from(t?.subject ?? '').length).toBe(257);
      expect(t?.subject.startsWith('Hi evil there ')).toBe(true);
      expect(text(result)).not.toMatch(/[​‮‬]|[\u{E0000}-\u{E007F}]/u);
    });
  });

  it('passes the cancellation of a tool call on to the API request', async () => {
    let sawAbort = false;
    const api = fakeApi(
      (_, __, signal) =>
        new Promise((_resolve, reject) => {
          signal?.addEventListener('abort', () => {
            sawAbort = true;
            reject(new ApiError('cancelled', 'The request was cancelled.'));
          });
        }),
    );
    await withFake(api, async ({ client }) => {
      const controller = new AbortController();
      const call = client.callTool({ name: 'get_order', arguments: { order_id: 'ord_1' } }, { signal: controller.signal });
      setTimeout(() => controller.abort(), 50);
      await expect(call).rejects.toThrow();
      await expect.poll(() => sawAbort, { timeout: 2_000 }).toBe(true);
    });
  });

  it('passes nothing on when the API changes shape', async () => {
    const logs: string[] = [];
    const api = fakeApi(() => ({ id: 'ord_1', status: 'paid', card_last4: '4242', total: '12.00' }));
    const conn = await connectWith(api, logs);
    try {
      const result = await conn.client.callTool({ name: 'get_order', arguments: { order_id: 'ord_1' } });
      expect(result.isError).toBe(true);
      expect(text(result)).toContain('shape');
      expect(text(result)).not.toContain('4242');
      expect(logs.join('')).toContain('total_cents');
    } finally {
      await conn.close();
    }
  });

  it('turns an unexpected exception into a readable tool error', async () => {
    const logs: string[] = [];
    const api = fakeApi(() => {
      throw new TypeError('boom');
    });
    const conn = await connectWith(api, logs);
    try {
      const result = await conn.client.callTool({ name: 'list_tickets', arguments: {} });
      expect(result.isError).toBe(true);
      expect(text(result)).toContain('Unexpected error');
      expect(text(result)).not.toContain('boom');
      expect(logs.join('')).toContain('boom');
    } finally {
      await conn.close();
    }
  });
});

describe('safety, on fresh traffic from every tool', () => {
  let api: MockApi;
  let conn: Connected;

  beforeAll(async () => {
    api = await startMockApi({ token: 'safety-token-789' });
    conn = await connect({ API_BASE_URL: api.url, API_TOKEN: api.token });
    await conn.client.callTool({ name: 'search_orders', arguments: { customer_email: 'riley@example.com' } });
    await conn.client.callTool({ name: 'get_order', arguments: { order_id: 'ord_1001' } });
    await conn.client.callTool({ name: 'get_customer', arguments: { email: 'riley@example.com' } });
    await conn.client.callTool({ name: 'list_tickets', arguments: { customer_id: 'cus_001' } });
  });

  afterAll(async () => {
    await conn.close();
    await api.close();
  });

  it('only ever sent GET requests to the API', () => {
    expect(api.requests).toHaveLength(4);
    expect(new Set(api.requests.map((r) => r.method))).toEqual(new Set(['GET']));
  });

  it('never wrote the token or query strings to the log (the test logger does not redact)', () => {
    expect(conn.logs).toHaveLength(4);
    const all = conn.logs.join('');
    expect(all).not.toContain(api.token);
    expect(all).not.toContain('riley@example.com');
    expect(all).not.toContain('?');
  });

  it('reports a bad token without revealing it', async () => {
    const wrong = await connect({ API_BASE_URL: api.url, API_TOKEN: 'wrong-token-456' });
    try {
      const result = await wrong.client.callTool({ name: 'get_order', arguments: { order_id: 'ord_1001' } });
      expect(result.isError).toBe(true);
      expect(text(result)).toContain('API_TOKEN');
      expect(text(result)).not.toContain('wrong-token-456');
    } finally {
      await wrong.close();
    }
  });
});
