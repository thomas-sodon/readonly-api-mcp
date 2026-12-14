# readonly-api-mcp

A small [MCP](https://modelcontextprotocol.io) server that lets Claude, or any other MCP host, look up records in a back-office REST API. It can only read.

It comes with a mock store API (orders, customers, support tickets), so you can try it in a few minutes without a real system. To use it with your own API, point it at your base URL, change the tools to match your endpoints, and keep the safety rules.

## What Claude can do with it

| Tool | What it does |
|---|---|
| `search_orders` | Find orders by customer email, status or date, newest first. Pages with a cursor. |
| `get_order` | One order: status, items, totals, refunds, carrier and tracking number. |
| `get_customer` | One customer by id or email: name, sign-up date, order count, lifetime value. |
| `list_tickets` | Support tickets for a customer or an order, with an excerpt of the last message. |

Questions it can answer against the mock API:

- "Where is Riley's latest order, and when should it arrive?"
- "Are there open tickets about order ord_1002? What did the customer say?"
- "How many orders has morgan@example.com placed, and were any refunded?"

## Why it is safe to connect

- **Read-only by construction.** The only HTTP client in the code sends `GET` and nothing else, to paths under `API_BASE_URL`. No tool can create, change or delete anything. Every tool is marked `readOnlyHint: true` so hosts can show that.
- **Only named fields reach the model.** Each API response goes through a [zod](https://zod.dev) schema in [`src/tools/schemas.ts`](src/tools/schemas.ts) that lists the fields to pass on. Everything else is dropped. The mock API returns card details, street addresses, phone numbers, fraud scores and internal notes, and the tests check that none of them comes through. If the API changes shape, the tool passes nothing on and the log names the fields that did not match.
- **Inputs are checked before any request.** IDs may hold only letters, digits, `-` and `_`, so they cannot change the URL path. Emails, dates and statuses are validated. Lists return at most 25 records.
- **The token stays on your machine.** It is read from an environment variable and sent only to the API host. It never appears in tool results or the log. Redirects are not followed, because a redirect could carry the token to another host. Plain `http://` is refused for anything but `localhost` unless you opt in.
- **Bounded.** Each request times out (10 s by default) and responses over a size limit (1 MB by default) are not read. Ticket messages are cut to 500 characters.
- **Errors the model can act on.** For example: `No order with id "ord_9999". Use search_orders to find orders by customer email, status or date.` Upstream error bodies are not passed on.
- **The log stays off the wire.** On stdio, standard output carries the protocol, so the log goes to standard error. It records the path, status and time of each request, never query strings (they can hold email addresses) or the token.

One risk this cannot remove: ticket text is written by customers and could contain instructions aimed at the model. The `list_tickets` description tells the model to treat it as information, and every tool here is read-only. But if the same Claude session also has tools that can send data out, such as email or web requests, keep confirmations on for those.

## Try it with the mock API

You need Node.js 20 or newer (22.12 or newer to run the tests).

```sh
git clone https://github.com/thomas-sodon/readonly-api-mcp.git
cd readonly-api-mcp
npm install
npm run build
npm run mock
```

Leave the mock running. It serves `http://127.0.0.1:4010/api/v1` and expects the token `demo-token`. Then connect a host in another terminal.

### Claude Code

From the `readonly-api-mcp` folder:

```sh
claude mcp add store-api \
  -e API_BASE_URL=http://127.0.0.1:4010/api/v1 \
  -e API_TOKEN=demo-token \
  -- node "$(pwd)/dist/index.js"
```

`claude mcp list` should show `store-api` as connected. Start `claude` and ask "What's the status of order ord_1002?"

### Claude Desktop

Open the config file (in Claude Desktop: Settings, Developer, Edit Config) and add the server, using the absolute path to `dist/index.js` on your machine. [`examples/claude_desktop_config.json`](examples/claude_desktop_config.json) has the full entry:

```json
{
  "mcpServers": {
    "store-api": {
      "command": "node",
      "args": ["/absolute/path/to/readonly-api-mcp/dist/index.js"],
      "env": {
        "API_BASE_URL": "http://127.0.0.1:4010/api/v1",
        "API_TOKEN": "demo-token"
      }
    }
  }
}
```

Restart Claude Desktop. If it cannot start the server, replace `node` with the full path that `which node` prints.

### MCP Inspector

To call the tools by hand:

```sh
npx @modelcontextprotocol/inspector \
  -e API_BASE_URL=http://127.0.0.1:4010/api/v1 -e API_TOKEN=demo-token \
  node dist/index.js
```

## Settings

All settings are environment variables, set in the host's server entry.

| Variable | Default | Meaning |
|---|---|---|
| `API_BASE_URL` | (required) | Base URL of the API, such as `https://api.example.com/v1`. No credentials, query string or fragment. |
| `API_TOKEN` | none | Token or API key sent with every request. |
| `API_AUTH_HEADER` | `Authorization` | Header that carries the token, such as `X-Api-Key`. |
| `API_AUTH_SCHEME` | `Bearer` | Word before the token. Set it to an empty string to send the token alone. |
| `API_TIMEOUT_MS` | `10000` | How long to wait for the API, 100 to 120000. |
| `API_MAX_RESPONSE_BYTES` | `1000000` | Largest response body to read. |
| `API_ALLOW_HTTP` | `false` | Set to `true` to allow `http://` to a host that is not local. The token then travels unencrypted. |

Give the server a token that can only read, and only what the model needs. Everyone who uses the server sees what that token can see.

## Point it at your own API

The mock API's endpoints, which the tools call:

| Request | Answer |
|---|---|
| `GET /orders?customer_email=&status=&placed_after=&limit=&cursor=` | `{ "data": [order summary], "next_cursor": string or null }` |
| `GET /orders/{id}` | one order |
| `GET /customers?email=` | `{ "data": [customer] }` |
| `GET /customers/{id}` | one customer |
| `GET /tickets?customer_id=&order_id=&status=&limit=&cursor=` | `{ "data": [ticket], "next_cursor": string or null }` |

To fit a real API:

1. In [`src/tools/schemas.ts`](src/tools/schemas.ts), describe what your API returns, naming only the fields the model should see.
2. In [`src/tools/`](src/tools), change each tool's path, query and input schema, or add a tool with `server.registerTool`. Keep the `READ_ONLY` annotations and the `toolError` handling.
3. Add matching records to [`src/mock/data.ts`](src/mock/data.ts) and endpoints to [`src/mock/api.ts`](src/mock/api.ts), including any sensitive fields, and a test in [`test/tools.test.ts`](test/tools.test.ts) that proves they are dropped.
4. Run `npm test`.

[`src/api-client.ts`](src/api-client.ts) holds the GET-only client, the timeout, the size limit and the redirect rule. Change it only with care.

## Development

```sh
npm test          # build, then run every test
npm run typecheck # type-check the source and the tests
npm run mock      # start the mock API on port 4010
```

The tests cover the settings, the API client against real local HTTP servers (timeouts, stalled bodies, size limits, redirects, error codes, non-JSON answers), every tool through a real MCP client, and the built server over stdio. CI runs them on Node.js 22 and 24.

Built on the [MCP TypeScript SDK](https://github.com/modelcontextprotocol/typescript-sdk) v2 (`@modelcontextprotocol/server`).

## Limits

- It runs over stdio, on the same machine as the host. A remote deployment over HTTP needs authentication in front of it, which this does not include.
- One token for everyone who uses it. Per-user access needs per-user tokens.
- No retries and no caching. A failed call returns an error the model can read, and it can try again.

## License

MIT. Made by [Thomas Sodon](https://thomassodon.com).
