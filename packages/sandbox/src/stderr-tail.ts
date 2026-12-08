export const TOKEN_LIKE = /[A-Za-z0-9._~+-]{20,}=*/gu;

export const REDACTED_DETAIL = "[redacted]";

export const STDERR_TAIL_CHARS = 600;

export function redactedStderrTail(stderr: string, secrets: readonly string[]): string {
  const named = secrets
    .filter((secret) => secret.length > 0)
    .reduce((said, secret) => said.split(secret).join(REDACTED_DETAIL), stderr);

  const said = named.replace(TOKEN_LIKE, REDACTED_DETAIL).replace(/\s+/gu, " ").trim();

  return said.length > STDERR_TAIL_CHARS ? `…${said.slice(-STDERR_TAIL_CHARS)}` : said;
}
