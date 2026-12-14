import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import { ORDER_STATUSES, OrderDetail, OrderPage, OrderSummary } from './schemas.js';
import { READ_ONLY, cursorSchema, idSchema, limitSchema, ok, toolError, type ToolDeps } from './shared.js';

export function registerOrderTools(server: McpServer, { api, log }: ToolDeps): void {
  server.registerTool(
    'search_orders',
    {
      title: 'Search orders',
      description:
        'Find orders by customer email, status or date, newest first. Returns summaries; ' +
        'call get_order for the items and shipping of one order.',
      inputSchema: z.object({
        customer_email: z.email().max(254).optional().describe('Only orders placed with this email address.'),
        status: z.enum(ORDER_STATUSES).optional().describe('Only orders in this status.'),
        placed_after: z.iso.date().optional().describe('Only orders placed on or after this date, YYYY-MM-DD.'),
        limit: limitSchema,
        cursor: cursorSchema,
      }),
      outputSchema: z.object({
        orders: z.array(OrderSummary),
        next_cursor: z.string().nullable(),
      }),
      annotations: READ_ONLY,
    },
    async ({ customer_email, status, placed_after, limit, cursor }) => {
      try {
        const page = OrderPage.parse(
          await api.getJson(['orders'], { customer_email, status, placed_after, limit, cursor }),
        );
        return ok({ orders: page.data.slice(0, limit), next_cursor: page.next_cursor });
      } catch (err) {
        return toolError(err, log);
      }
    },
  );

  server.registerTool(
    'get_order',
    {
      title: 'Get order',
      description:
        'Get one order by its id: status, items, totals, refunds and shipping (carrier, tracking number, dates). ' +
        'Payment details and the shipping address are not included.',
      inputSchema: z.object({
        order_id: idSchema('order_id').describe('The order id, for example ord_1001.'),
      }),
      outputSchema: z.object({ order: OrderDetail }),
      annotations: READ_ONLY,
    },
    async ({ order_id }) => {
      try {
        const order = OrderDetail.parse(await api.getJson(['orders', order_id]));
        return ok({ order });
      } catch (err) {
        return toolError(
          err,
          log,
          `No order with id "${order_id}". Use search_orders to find orders by customer email, status or date.`,
        );
      }
    },
  );
}
