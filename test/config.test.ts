import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig } from '../src/config.js';

const base = { API_BASE_URL: 'https://api.example.com/v1' };

describe('loadConfig', () => {
  it('uses safe defaults', () => {
    const config = loadConfig(base);
    expect(config.baseUrl.href).toBe('https://api.example.com/v1');
    expect(config.token).toBeUndefined();
    expect(config.authHeader).toBe('Authorization');
    expect(config.authScheme).toBe('Bearer');
    expect(config.timeoutMs).toBe(10_000);
    expect(config.maxResponseBytes).toBe(1_000_000);
  });

  it('requires API_BASE_URL', () => {
    expect(() => loadConfig({})).toThrow(ConfigError);
    expect(() => loadConfig({ API_BASE_URL: '  ' })).toThrow(/required/);
  });

  it.each([
    ['not a url', /not a valid URL/],
    ['ftp://files.example.com', /https:\/\//],
    ['https://user:pass@api.example.com', /API_TOKEN/],
    ['https://api.example.com/v1?key=abc', /query string/],
    ['https://api.example.com/v1#x', /fragment/],
  ])('rejects API_BASE_URL %s', (url, message) => {
    expect(() => loadConfig({ API_BASE_URL: url })).toThrow(message);
  });

  it('refuses plain http to a remote host unless allowed', () => {
    expect(() => loadConfig({ API_BASE_URL: 'http://api.example.com' })).toThrow(/unencrypted/);
    expect(loadConfig({ API_BASE_URL: 'http://api.example.com', API_ALLOW_HTTP: 'true' }).baseUrl.protocol).toBe('http:');
  });

  it.each(['false', '0', '', 'TRUE', 'yes', '1'])('only the exact value true allows plain http (not %j)', (value) => {
    expect(() => loadConfig({ API_BASE_URL: 'http://api.example.com', API_ALLOW_HTTP: value })).toThrow(/unencrypted/);
  });

  it.each(['http://localhost.example.com', 'http://127.0.0.1.example.com', 'http://10.0.0.5'])(
    'treats %s as remote',
    (url) => {
      expect(() => loadConfig({ API_BASE_URL: url })).toThrow(/unencrypted/);
    },
  );

  it.each(['http://localhost:4010/api/v1', 'http://127.0.0.1:4010', 'http://[::1]:4010'])('allows http for local %s', (url) => {
    expect(loadConfig({ API_BASE_URL: url }).baseUrl.protocol).toBe('http:');
  });

  it('reads token and auth settings', () => {
    const config = loadConfig({ ...base, API_TOKEN: ' abc123 ', API_AUTH_HEADER: 'X-Api-Key', API_AUTH_SCHEME: '' });
    expect(config.token).toBe('abc123');
    expect(config.authHeader).toBe('X-Api-Key');
    expect(config.authScheme).toBe('');
  });

  it.each(['a\nb', 'two words', 'smart\u201cquote\u201d', 'euro\u20ac', 'nul\u0000'])('rejects the token %j', (token) => {
    expect(() => loadConfig({ ...base, API_TOKEN: token })).toThrow(/plain text/);
  });

  it('rejects bad auth settings', () => {
    expect(() => loadConfig({ ...base, API_AUTH_HEADER: 'X Api: Key' })).toThrow(/header name/);
    expect(() => loadConfig({ ...base, API_AUTH_SCHEME: 'Bearer token' })).toThrow(/one word/);
  });

  it.each([
    { API_AUTH_SCHEME: 'Bearer sk-live-123456' },
    { API_AUTH_HEADER: 'Authorization: Bearer sk-live-123456' },
    { API_BASE_URL: 'api.example.com?key=sk-live-123456' },
    { API_TIMEOUT_MS: 'sk-live-123456' },
  ])('never repeats a setting value in its error: %j', (bad) => {
    let message = '';
    try {
      loadConfig({ ...base, ...bad });
    } catch (err) {
      message = (err as Error).message;
    }
    expect(message).not.toBe('');
    expect(message).not.toContain('sk-live-123456');
  });

  it('checks numeric limits', () => {
    expect(loadConfig({ ...base, API_TIMEOUT_MS: '2500' }).timeoutMs).toBe(2500);
    expect(() => loadConfig({ ...base, API_TIMEOUT_MS: 'soon' })).toThrow(/whole number/);
    expect(() => loadConfig({ ...base, API_TIMEOUT_MS: '50' })).toThrow(/between/);
    expect(() => loadConfig({ ...base, API_MAX_RESPONSE_BYTES: '999999999999' })).toThrow(/between/);
  });
});
