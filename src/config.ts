/**
 * Configuration comes from environment variables, so the MCP host
 * (Claude Desktop, Claude Code, Cursor...) passes it in its server entry
 * and no secret is written to this repository.
 */
export interface Config {
  /** Base URL of the API, for example https://api.example.com/v1 */
  baseUrl: URL;
  /** Token or API key sent with every request, if the API needs one. */
  token: string | undefined;
  /** Header that carries the token. Default: Authorization. */
  authHeader: string;
  /** Word before the token, such as Bearer. Empty sends the token alone. */
  authScheme: string;
  /** Milliseconds to wait for the API before giving up. */
  timeoutMs: number;
  /** Largest response body the server will read, in bytes. */
  maxResponseBytes: number;
}

export class ConfigError extends Error {
  override name = 'ConfigError';
}

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);
const HEADER_NAME = /^[A-Za-z0-9-]{1,64}$/;
const SCHEME = /^[A-Za-z0-9-]{0,32}$/;

function intFromEnv(
  env: NodeJS.ProcessEnv,
  name: string,
  fallback: number,
  min: number,
  max: number,
): number {
  const raw = env[name]?.trim();
  if (!raw) return fallback;
  if (!/^\d+$/.test(raw)) {
    throw new ConfigError(`${name} must be a whole number, got "${raw}".`);
  }
  const value = Number(raw);
  if (value < min || value > max) {
    throw new ConfigError(`${name} must be between ${min} and ${max}, got ${value}.`);
  }
  return value;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const rawUrl = env.API_BASE_URL?.trim();
  if (!rawUrl) {
    throw new ConfigError('API_BASE_URL is required, for example https://api.example.com/v1');
  }

  let baseUrl: URL;
  try {
    baseUrl = new URL(rawUrl);
  } catch {
    throw new ConfigError(`API_BASE_URL is not a valid URL: "${rawUrl}".`);
  }
  if (baseUrl.protocol !== 'https:' && baseUrl.protocol !== 'http:') {
    throw new ConfigError('API_BASE_URL must start with https:// (or http:// for a local API).');
  }
  if (baseUrl.username || baseUrl.password) {
    throw new ConfigError('Put credentials in API_TOKEN, not in API_BASE_URL.');
  }
  if (baseUrl.search || baseUrl.hash) {
    throw new ConfigError('API_BASE_URL must not contain a query string or a fragment.');
  }
  const isLocal = LOCAL_HOSTS.has(baseUrl.hostname);
  if (baseUrl.protocol === 'http:' && !isLocal && env.API_ALLOW_HTTP !== 'true') {
    throw new ConfigError(
      'API_BASE_URL uses http:// for a host that is not local, so the token would travel unencrypted. ' +
        'Use https://, or set API_ALLOW_HTTP=true to accept that.',
    );
  }

  const token = env.API_TOKEN?.trim() || undefined;
  if (token && /[\r\n]/.test(token)) {
    throw new ConfigError('API_TOKEN must be a single line.');
  }

  const authHeader = env.API_AUTH_HEADER?.trim() || 'Authorization';
  if (!HEADER_NAME.test(authHeader)) {
    throw new ConfigError(`API_AUTH_HEADER is not a valid header name: "${authHeader}".`);
  }

  const rawScheme = env.API_AUTH_SCHEME;
  const authScheme = rawScheme === undefined ? 'Bearer' : rawScheme.trim();
  if (!SCHEME.test(authScheme)) {
    throw new ConfigError(`API_AUTH_SCHEME must be one word, such as Bearer, or empty. Got "${authScheme}".`);
  }

  return {
    baseUrl,
    token,
    authHeader,
    authScheme,
    timeoutMs: intFromEnv(env, 'API_TIMEOUT_MS', 10_000, 100, 120_000),
    maxResponseBytes: intFromEnv(env, 'API_MAX_RESPONSE_BYTES', 1_000_000, 1_000, 20_000_000),
  };
}
