import { describe, expect, it } from 'vitest';
import { createLogger, redact } from '../src/log.js';

describe('redact', () => {
  it('replaces every copy of each secret and keeps the rest', () => {
    expect(redact('a tok-12345 b tok-12345 c', ['tok-12345'])).toBe('a [redacted] b [redacted] c');
  });

  it('ignores missing and very short secrets', () => {
    expect(redact('abc def', [undefined, '', 'abc'])).toBe('abc def');
  });
});

describe('createLogger', () => {
  it('writes one redacted line per message', () => {
    const lines: string[] = [];
    const log = createLogger(['tok-12345'], (line) => lines.push(line));
    log('sent tok-12345');
    expect(lines).toEqual(['sent [redacted]\n']);
  });
});
