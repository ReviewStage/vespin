import { cutText } from "@repo/wire";

const REDACTED = "[redacted]";

const SECRET_LEAST = 8;

const DETAIL_CHARS = 300;

const TOKEN_LIKE = /[A-Za-z0-9._~+-]{20,}=*/gu;

const START_REASONS: ReadonlySet<string> = new Set([
  "supervisor-did-not-start",
  "cannot-create-job-root",
]);

const KNOWN_CREDENTIALS: readonly RegExp[] = [
  /\b(?:sk|pk|rk)-[A-Za-z0-9_-]{16,}/gu,
  /\bgh[opsur]_[A-Za-z0-9]{20,}/gu,
  /\bgithub_pat_[A-Za-z0-9_]{20,}/gu,
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/gu,
  /\bAKIA[0-9A-Z]{16}\b/gu,
  /\bxox[abposr]-[A-Za-z0-9-]{10,}/gu,
];

const SCHEMED_CREDENTIAL = /\b(bearer|basic)\s+[A-Za-z0-9._~+/=-]{8,}/giu;

const NAMED_CREDENTIAL =
  /([\w-]*(?:authorization|token|secret|password|passwd|api[_-]?key|access[_-]?key|private[_-]?key|credentials?)["']?\s*[:=]\s*["']?)[^\s"',;]+/giu;

const URL_USER_INFO = /(\/\/)[^\s/:@]+:[^\s/@]+@/gu;

const LONG_RUN = /[A-Za-z0-9+/_=-]{32,}/gu;

function looksRandom(run: string): boolean {
  return /[A-Z]/u.test(run) && /[a-z]/u.test(run) && /[0-9]/u.test(run);
}

function withoutSecrets(text: string, secrets: readonly string[]): string {
  return secrets
    .filter((secret) => secret.length >= SECRET_LEAST)
    .toSorted((left, right) => right.length - left.length)
    .reduce((scrubbed, secret) => scrubbed.split(secret).join(REDACTED), text);
}

export function scrubbedOutput(text: string, secrets: readonly string[] = []): string {
  const known = KNOWN_CREDENTIALS.reduce(
    (scrubbed, credential) => scrubbed.replace(credential, REDACTED),
    withoutSecrets(text, secrets).replace(URL_USER_INFO, `$1${REDACTED}@`),
  );

  return known
    .replace(SCHEMED_CREDENTIAL, `$1 ${REDACTED}`)
    .replace(NAMED_CREDENTIAL, `$1${REDACTED}`)
    .replace(LONG_RUN, (run) => (looksRandom(run) ? REDACTED : run));
}

function withoutTokens(text: string): string {
  return text
    .replace(TOKEN_LIKE, (run) => (START_REASONS.has(run) ? run : REDACTED))
    .replace(/\s+/gu, " ")
    .trim();
}

export function redactedDetail(text: string): string {
  return cutText(withoutTokens(text), DETAIL_CHARS);
}

export function redactedTail(text: string, secrets: readonly string[], chars: number): string {
  const named = secrets
    .filter((secret) => secret.length > 0)
    .reduce((written, secret) => written.split(secret).join(REDACTED), text);

  const tail = withoutTokens(scrubbedOutput(named));

  return tail.length > chars ? `…${tail.slice(-chars)}` : tail;
}
