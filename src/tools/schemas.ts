/**
 * What the server passes on from the API, field by field.
 *
 * Each schema is an allowlist. zod's z.object() drops every field it does
 * not name, so card details, street addresses, phone numbers and internal
 * notes in the API's responses never reach the model. To share another
 * field, add it here on purpose.
 */
import * as z from 'zod/v4';

/** Opaque page tokens from the API. The same limit applies when the model sends one back. */
export const CURSOR_MAX = 2048;
export const NextCursor = z.string().max(CURSOR_MAX).nullable();

export const ORDER_STATUSES = ['pending', 'paid', 'shipped', 'delivered', 'cancelled', 'refunded'] as const;
export const TICKET_STATUSES = ['open', 'pending', 'closed'] as const;

export const OrderSummary = z.object({
  id: z.string(),
  status: z.string(),
  placed_at: z.string(),
  customer_id: z.string(),
  customer_email: z.string(),
  total_cents: z.number().int(),
  currency: z.string(),
  item_count: z.number().int(),
});

export const OrderItem = z.object({
  sku: z.string(),
  name: z.string(),
  quantity: z.number().int(),
  unit_price_cents: z.number().int(),
});

export const Shipping = z.object({
  status: z.string(),
  carrier: z.string().nullable(),
  tracking_number: z.string().nullable(),
  shipped_at: z.string().nullable(),
  estimated_delivery: z.string().nullable(),
  delivered_at: z.string().nullable(),
});

export const OrderDetail = OrderSummary.extend({
  items: z.array(OrderItem),
  shipping: Shipping,
  refunded_cents: z.number().int(),
});

export const OrderPage = z.object({
  data: z.array(OrderSummary),
  next_cursor: NextCursor,
});

export const Customer = z.object({
  id: z.string(),
  name: z.string(),
  email: z.string(),
  created_at: z.string(),
  order_count: z.number().int(),
  lifetime_value_cents: z.number().int(),
  currency: z.string(),
});

export const CustomerList = z.object({
  data: z.array(Customer),
});

const TicketBase = z.object({
  id: z.string(),
  customer_id: z.string(),
  order_id: z.string().nullable(),
  subject: z.string(),
  status: z.string(),
  priority: z.string(),
  created_at: z.string(),
  updated_at: z.string(),
});

/** A ticket as the API sends it. The full message body is cut down below. */
export const UpstreamTicket = TicketBase.extend({
  last_message: z.object({
    from: z.string(),
    sent_at: z.string(),
    body: z.string(),
  }),
});

export const TicketPage = z.object({
  data: z.array(UpstreamTicket),
  next_cursor: NextCursor,
});

/** A ticket as the model sees it: the last message shortened to an excerpt. */
export const Ticket = TicketBase.extend({
  last_message: z.object({
    from: z.string(),
    sent_at: z.string(),
    excerpt: z.string(),
    truncated: z.boolean(),
  }),
});

export const EXCERPT_CHARS = 500;
