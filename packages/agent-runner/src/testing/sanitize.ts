const LEAK_PATTERNS = {
  jwt: /eyJ[\w-]{4,}\.[\w-]{4,}\.[\w-]{4,}/u,
  "api-key": /\bsk-[\w-]{16,}/u,
  "github-token": /\bgh[pousr]_[A-Za-z0-9]{20,}/u,
  "issued-client-id": /\boaiapp_[\w-]+/u,
  email: /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/u,
} as const;

export function findLeaks(text: string): readonly string[] {
  const read = text.replaceAll("user@example.com", "");

  return Object.entries(LEAK_PATTERNS).flatMap(([name, pattern]) =>
    pattern.test(read) ? [name] : [],
  );
}
