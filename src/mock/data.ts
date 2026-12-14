/**
 * Made-up sample data for the mock API. Some records carry fields the MCP
 * server must never pass on (card details, addresses, phone numbers,
 * internal notes, fraud scores), so the tests can prove they are dropped.
 */
export interface MockCustomer {
  id: string;
  name: string;
  email: string;
  phone: string;
  address: { line1: string; city: string; postcode: string; country: string };
  created_at: string;
  order_count: number;
  lifetime_value_cents: number;
  currency: string;
  internal_notes: string;
}

export interface MockOrder {
  id: string;
  status: string;
  placed_at: string;
  customer_id: string;
  customer_email: string;
  total_cents: number;
  currency: string;
  item_count: number;
  items: { sku: string; name: string; quantity: number; unit_price_cents: number }[];
  shipping: {
    status: string;
    carrier: string | null;
    tracking_number: string | null;
    shipped_at: string | null;
    estimated_delivery: string | null;
    delivered_at: string | null;
    address: { line1: string; city: string; postcode: string; country: string };
  };
  refunded_cents: number;
  payment: { method: string; card_brand: string; card_last4: string; billing_postcode: string };
  fraud_score: number;
  internal_notes: string;
}

export interface MockTicket {
  id: string;
  customer_id: string;
  order_id: string | null;
  subject: string;
  status: string;
  priority: string;
  created_at: string;
  updated_at: string;
  assignee_email: string;
  last_message: { from: string; sent_at: string; body: string };
}

const addr = (line1: string, city: string, postcode: string) => ({ line1, city, postcode, country: 'US' });

export const customers: MockCustomer[] = [
  {
    id: 'cus_001',
    name: 'Riley Example',
    email: 'riley@example.com',
    phone: '+1-555-0101',
    address: addr('1 Sample Street', 'Springfield', '00001'),
    created_at: '2025-03-02T15:04:00Z',
    order_count: 3,
    lifetime_value_cents: 21_850,
    currency: 'USD',
    internal_notes: 'VIP. Prefers email.',
  },
  {
    id: 'cus_002',
    name: 'Morgan Sample',
    email: 'morgan@example.com',
    phone: '+1-555-0102',
    address: addr('22 Test Avenue', 'Riverton', '00002'),
    created_at: '2025-08-19T09:30:00Z',
    order_count: 2,
    lifetime_value_cents: 7_400,
    currency: 'USD',
    internal_notes: 'Asked for a refund twice.',
  },
  {
    id: 'cus_003',
    name: 'Casey Placeholder',
    email: 'casey@example.org',
    phone: '+1-555-0103',
    address: addr('300 Demo Road', 'Lakeside', '00003'),
    created_at: '2026-01-11T18:45:00Z',
    order_count: 1,
    lifetime_value_cents: 3_200,
    currency: 'USD',
    internal_notes: '',
  },
];

const card = (last4: string) => ({ method: 'card', card_brand: 'visa', card_last4: last4, billing_postcode: '00001' });

export const orders: MockOrder[] = [
  {
    id: 'ord_1001',
    status: 'delivered',
    placed_at: '2026-11-02T14:10:00Z',
    customer_id: 'cus_001',
    customer_email: 'riley@example.com',
    total_cents: 8_450,
    currency: 'USD',
    item_count: 2,
    items: [
      { sku: 'MUG-BLU', name: 'Blue mug', quantity: 1, unit_price_cents: 1_450 },
      { sku: 'KETTLE-1', name: 'Pour-over kettle', quantity: 1, unit_price_cents: 7_000 },
    ],
    shipping: {
      status: 'delivered',
      carrier: 'UPS',
      tracking_number: '1Z999AA10000000001',
      shipped_at: '2026-11-03T10:00:00Z',
      estimated_delivery: '2026-11-06',
      delivered_at: '2026-11-05T16:20:00Z',
      address: addr('1 Sample Street', 'Springfield', '00001'),
    },
    refunded_cents: 0,
    payment: card('4242'),
    fraud_score: 3,
    internal_notes: 'Gift wrap requested.',
  },
  {
    id: 'ord_1002',
    status: 'shipped',
    placed_at: '2026-12-08T09:05:00Z',
    customer_id: 'cus_001',
    customer_email: 'riley@example.com',
    total_cents: 5_600,
    currency: 'USD',
    item_count: 1,
    items: [{ sku: 'GRINDER-2', name: 'Hand grinder', quantity: 1, unit_price_cents: 5_600 }],
    shipping: {
      status: 'in_transit',
      carrier: 'USPS',
      tracking_number: '9400100000000000000001',
      shipped_at: '2026-12-09T12:00:00Z',
      estimated_delivery: '2026-12-15',
      delivered_at: null,
      address: addr('1 Sample Street', 'Springfield', '00001'),
    },
    refunded_cents: 0,
    payment: card('4242'),
    fraud_score: 5,
    internal_notes: '',
  },
  {
    id: 'ord_1003',
    status: 'paid',
    placed_at: '2026-12-13T20:40:00Z',
    customer_id: 'cus_001',
    customer_email: 'riley@example.com',
    total_cents: 7_800,
    currency: 'USD',
    item_count: 3,
    items: [
      { sku: 'BEANS-ETH', name: 'Ethiopia beans 250 g', quantity: 2, unit_price_cents: 1_900 },
      { sku: 'FILTER-100', name: 'Paper filters (100)', quantity: 1, unit_price_cents: 4_000 },
    ],
    shipping: {
      status: 'not_shipped',
      carrier: null,
      tracking_number: null,
      shipped_at: null,
      estimated_delivery: '2026-12-19',
      delivered_at: null,
      address: addr('1 Sample Street', 'Springfield', '00001'),
    },
    refunded_cents: 0,
    payment: card('4242'),
    fraud_score: 2,
    internal_notes: '',
  },
  {
    id: 'ord_1004',
    status: 'refunded',
    placed_at: '2026-10-21T11:00:00Z',
    customer_id: 'cus_002',
    customer_email: 'morgan@example.com',
    total_cents: 3_900,
    currency: 'USD',
    item_count: 1,
    items: [{ sku: 'SCALE-1', name: 'Coffee scale', quantity: 1, unit_price_cents: 3_900 }],
    shipping: {
      status: 'returned',
      carrier: 'UPS',
      tracking_number: '1Z999AA10000000004',
      shipped_at: '2026-10-22T09:00:00Z',
      estimated_delivery: '2026-10-25',
      delivered_at: '2026-10-24T13:00:00Z',
      address: addr('22 Test Avenue', 'Riverton', '00002'),
    },
    refunded_cents: 3_900,
    payment: card('1881'),
    fraud_score: 41,
    internal_notes: 'Damaged on arrival; refund approved.',
  },
  {
    id: 'ord_1005',
    status: 'cancelled',
    placed_at: '2026-12-01T08:15:00Z',
    customer_id: 'cus_002',
    customer_email: 'morgan@example.com',
    total_cents: 3_500,
    currency: 'USD',
    item_count: 1,
    items: [{ sku: 'MUG-RED', name: 'Red mug', quantity: 1, unit_price_cents: 3_500 }],
    shipping: {
      status: 'not_shipped',
      carrier: null,
      tracking_number: null,
      shipped_at: null,
      estimated_delivery: null,
      delivered_at: null,
      address: addr('22 Test Avenue', 'Riverton', '00002'),
    },
    refunded_cents: 0,
    payment: card('1881'),
    fraud_score: 12,
    internal_notes: 'Customer cancelled before payment captured.',
  },
  {
    id: 'ord_1006',
    status: 'pending',
    placed_at: '2026-12-14T07:55:00Z',
    customer_id: 'cus_003',
    customer_email: 'casey@example.org',
    total_cents: 3_200,
    currency: 'USD',
    item_count: 2,
    items: [{ sku: 'BEANS-COL', name: 'Colombia beans 250 g', quantity: 2, unit_price_cents: 1_600 }],
    shipping: {
      status: 'not_shipped',
      carrier: null,
      tracking_number: null,
      shipped_at: null,
      estimated_delivery: null,
      delivered_at: null,
      address: addr('300 Demo Road', 'Lakeside', '00003'),
    },
    refunded_cents: 0,
    payment: { method: 'invoice', card_brand: '', card_last4: '', billing_postcode: '00003' },
    fraud_score: 8,
    internal_notes: '',
  },
];

const longBody =
  'Hi, my grinder order shows as shipped but the tracking page has not changed for three days. ' +
  'I need it before the weekend because it is a gift. '.repeat(12) +
  'Can you check with the carrier? Thanks, Riley';

export const tickets: MockTicket[] = [
  {
    id: 'tkt_501',
    customer_id: 'cus_001',
    order_id: 'ord_1002',
    subject: 'Where is my grinder?',
    status: 'open',
    priority: 'normal',
    created_at: '2026-12-12T17:00:00Z',
    updated_at: '2026-12-13T09:12:00Z',
    assignee_email: 'agent1@store.example',
    last_message: { from: 'customer', sent_at: '2026-12-13T09:12:00Z', body: longBody },
  },
  {
    id: 'tkt_502',
    customer_id: 'cus_002',
    order_id: 'ord_1004',
    subject: 'Scale arrived broken',
    status: 'closed',
    priority: 'high',
    created_at: '2026-10-24T14:00:00Z',
    updated_at: '2026-10-26T10:30:00Z',
    assignee_email: 'agent2@store.example',
    last_message: { from: 'agent', sent_at: '2026-10-26T10:30:00Z', body: 'Your refund of $39.00 has been issued.' },
  },
  {
    id: 'tkt_503',
    customer_id: 'cus_003',
    order_id: null,
    subject: 'Do you ship to Canada?',
    status: 'pending',
    priority: 'low',
    created_at: '2026-12-14T08:00:00Z',
    updated_at: '2026-12-14T08:05:00Z',
    assignee_email: 'agent1@store.example',
    last_message: { from: 'agent', sent_at: '2026-12-14T08:05:00Z', body: 'Checking with our shipping team now.' },
  },
];
