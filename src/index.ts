#!/usr/bin/env node
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { createApiClient } from './api-client.js';
import { ConfigError, loadConfig, type Config } from './config.js';
import { createLogger, redact } from './log.js';
import { createServer } from './server.js';
import { NAME, VERSION } from './version.js';

let config: Config;
try {
  config = loadConfig(process.env);
} catch (err) {
  if (err instanceof ConfigError) {
    // Messages never quote setting values, and the token is redacted in case one is quoted anyway.
    process.stderr.write(`${NAME}: ${redact(err.message, [process.env.API_TOKEN?.trim()])}\n`);
    process.exit(1);
  }
  throw err;
}

const log = createLogger([config.token]);
const api = createApiClient(config, { log });

serveStdio(() => createServer({ api, log }), {
  onerror: (error) => log(`transport error: ${error.message}`),
});
log(`${NAME} ${VERSION} running on stdio for ${config.baseUrl.origin}${config.baseUrl.pathname}`);
