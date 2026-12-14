/**
 * Logging for a stdio MCP server. Standard output carries the JSON-RPC
 * messages, so every log line goes to standard error. Known secrets are
 * replaced before anything is written.
 */
export type Logger = (message: string) => void;

export function redact(text: string, secrets: readonly (string | undefined)[]): string {
  let out = text;
  for (const secret of secrets) {
    if (secret && secret.length >= 4) {
      out = out.split(secret).join('[redacted]');
    }
  }
  return out;
}

export function createLogger(
  secrets: readonly (string | undefined)[] = [],
  write: (line: string) => void = (line) => process.stderr.write(line),
): Logger {
  return (message) => write(`${redact(message, secrets)}\n`);
}

export const silentLogger: Logger = () => {};
