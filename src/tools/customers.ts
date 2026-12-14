import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import { ApiError } from '../api-client.js';
import { Customer, CustomerList } from './schemas.js';
import { READ_ONLY, fail, idSchema, ok, toolError, type ToolDeps } from './shared.js';

export function registerCustomerTools(server: McpServer, { api, log }: ToolDeps): void {
  server.registerTool(
    'get_customer',
    {
      title: 'Get customer',
      description:
        'Look up one customer by id or by email: name, email, when they signed up, order count and lifetime value. ' +
        'Give exactly one of customer_id or email. Phone numbers and addresses are not included.',
      inputSchema: z.object({
        customer_id: idSchema('customer_id').optional().describe('The customer id, for example cus_001.'),
        email: z.email().max(254).optional().describe('The email address the customer signed up with.'),
      }),
      outputSchema: z.object({ customer: Customer }),
      annotations: READ_ONLY,
    },
    async ({ customer_id, email }) => {
      if ((customer_id === undefined) === (email === undefined)) {
        return fail('Give exactly one of customer_id or email.');
      }
      const notFound = customer_id
        ? `No customer with id "${customer_id}". Try get_customer with their email instead.`
        : 'No customer with that email. Check the spelling, or find their orders with search_orders.';
      try {
        if (customer_id) {
          const customer = Customer.parse(await api.getJson(['customers', customer_id]));
          return ok({ customer });
        }
        const list = CustomerList.parse(await api.getJson(['customers'], { email }));
        const customer = list.data[0];
        if (!customer) throw new ApiError('not_found', 'Not found.');
        return ok({ customer });
      } catch (err) {
        return toolError(err, log, notFound);
      }
    },
  );
}
