import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ApiClient } from '../src/api-client.js';
import { startMockApi, type MockApi } from '../src/mock/api.js';
import { INSTRUCTIONS } from '../src/server.js';
import { connect, connectWith, text, type Connected } from './helpers.js';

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
];

function expectNothingSensitive(result: { content?: unknown; structuredContent?: unknown }) {
  const everything = `${text(result)}\n${JSON.stringify(result.structuredContent ?? {})}`;
  for (const needle of NEVER_SHARED) expect(everything).not.toContain(needle);
}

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

  it('tells the model what the server is for', () => {
    expect(mcp.client.getInstructions()).toBe(INSTRUCTIONS);
  });
});

describe('search_orders', () => {
  it('finds a customer’s orders, newest first, with no payment or address data', async () => {
    const result = await mcp.client.callTool({ name: 'search_orders', arguments: { customer_email: 'riley@example.com' } });
    expect(result.isError).toBeFalsy();
    const { orders, next_cursor } = result.structuredContent as { orders: { id: string }[]; next_cursor: string | null };
    expect(orders.map((o) => o.id)).toEqual(['ord_1003', 'ord_1002', 'ord_1001']);
    expect(next_cursor).toBeNull();
    expectNothingSensitive(result);
  });

  it('pages with a cursor', async () => {
    const first = await mcp.client.callTool({ name: 'search_orders', arguments: { limit: 2 } });
    const page1 = first.structuredContent as { orders: { id: string }[]; next_cursor: string | null };
    expect(page1.orders).toHaveLength(2);
    expect(page1.next_cursor).not.toBeNull();
    const second = await mcp.client.callTool({ name: 'search_orders', arguments: { limit: 2, cursor: page1.next_cursor } });
    const page2 = second.structuredContent as { orders: { id: string }[] };
    expect(page2.orders.map((o) => o.id)).not.toContain(page1.orders[0]?.id);
  });

  it('filters by status and date', async () => {
    const result = await mcp.client.callTool({
      name: 'search_orders',
      arguments: { status: 'shipped', placed_after: '2026-12-01' },
    });
    const { orders } = result.structuredContent as { orders: { id: string }[] };
    expect(orders.map((o) => o.id)).toEqual(['ord_1002']);
  });

  it.each([
    [{ customer_email: 'not-an-email' }],
    [{ status: 'lost' }],
    [{ placed_after: 'last week' }],
    [{ limit: 26 }],
    [{ limit: 0 }],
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

  it.each(['../customers/cus_001', 'ord_1001?x=1', 'ord 1001', '', 'a'.repeat(65)])(
    'refuses the id %j without calling the API',
    async (order_id) => {
      const before = mock.requests.length;
      const result = await mcp.client.callTool({ name: 'get_order', arguments: { order_id } });
      expect(result.isError).toBe(true);
      expect(mock.requests.length).toBe(before);
    },
  );
});

describe('get_customer', () => {
  it('finds a customer by email without phone or address', async () => {
    const result = await mcp.client.callTool({ name: 'get_customer', arguments: { email: 'riley@example.com' } });
    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toEqual({
      customer: {
        id: 'cus_001',
        name: 'Riley Example',
        email: 'riley@example.com',
        created_at: '2025-03-02T15:04:00Z',
        order_count: 3,
        lifetime_value_cents: 21_850,
        currency: 'USD',
      },
    });
    expectNothingSensitive(result);
  });

  it('finds a customer by id', async () => {
    const result = await mcp.client.callTool({ name: 'get_customer', arguments: { customer_id: 'cus_002' } });
    expect((result.structuredContent as { customer: { email: string } }).customer.email).toBe('morgan@example.com');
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

describe('safety', () => {
  it('only ever sent GET requests to the API', () => {
    expect(mock.requests.length).toBeGreaterThan(5);
    expect(new Set(mock.requests.map((r) => r.method))).toEqual(new Set(['GET']));
  });

  it('never wrote the token or query strings to the log', () => {
    const all = mcp.logs.join('');
    expect(all).not.toContain(mock.token);
    expect(all).not.toContain('riley@example.com');
  });

  it('reports a bad token without revealing it', async () => {
    const wrong = await connect({ API_BASE_URL: mock.url, API_TOKEN: 'wrong-token-456' });
    try {
      const result = await wrong.client.callTool({ name: 'get_order', arguments: { order_id: 'ord_1001' } });
      expect(result.isError).toBe(true);
      expect(text(result)).toContain('API_TOKEN');
      expect(text(result)).not.toContain('wrong-token-456');
    } finally {
      await wrong.close();
    }
  });

  it('passes nothing on when the API changes shape', async () => {
    const changed: ApiClient = {
      getJson: async () => ({ id: 'ord_1', status: 'paid', card_last4: '4242', total: '12.00' }),
    };
    const logs: string[] = [];
    const conn = await connectWith(changed, logs);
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
    const broken: ApiClient = {
      getJson: async () => {
        throw new TypeError('boom');
      },
    };
    const logs: string[] = [];
    const conn = await connectWith(broken, logs);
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
