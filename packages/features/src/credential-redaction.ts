const NAMED_CREDENTIAL_PATTERN = /\w{0,64}(?:key|token|secret)"?\s*[=:]\s*"?[^\s&"']+/gi;

const CREDENTIAL_PATTERN =
  /sk-[A-Za-z0-9_-]{8,}|Bearer\s+\S+|eyJ[A-Za-z0-9_.-]{16,}|(?:AKIA|ASIA)[0-9A-Z]{16}|[A-Za-z0-9+/=_-]{32,}/gi;

const ABSOLUTE_PATH = /^\/[A-Za-z0-9/_-]*$/u;

const RELATIVE_PATH = /^[a-z0-9_-]*\/[A-Za-z0-9/_-]*$/u;

const WORD_SEGMENT = /^(?:[A-Za-z_-]*|[a-z0-9_-]*)$/u;

const OPAQUE_SEGMENT = /^[A-Za-z0-9]{16,}$/u;

const CANONICAL_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;

const PATH_SEPARATOR = "/";

const REDACTED = "[redacted]";

export function redactCredentials(message: string): string {
  return message.replace(NAMED_CREDENTIAL_PATTERN, REDACTED).replace(CREDENTIAL_PATTERN, REDACTED);
}

function keptSegment(segment: string): boolean {
  return WORD_SEGMENT.test(segment) || CANONICAL_UUID.test(segment);
}

function keptRun(run: string): boolean {
  return (
    ABSOLUTE_PATH.test(run) ||
    (RELATIVE_PATH.test(run) && run.split(PATH_SEPARATOR).every(keptSegment))
  );
}

function redactedRun(run: string): string {
  if (CANONICAL_UUID.test(run)) return run;

  if (!keptRun(run)) return REDACTED;
  const segments = run.split(PATH_SEPARATOR);

  if (segments.some((segment) => OPAQUE_SEGMENT.test(segment))) return REDACTED;

  return segments
    .map((segment) =>
      CANONICAL_UUID.test(segment) ? segment : segment.replace(CREDENTIAL_PATTERN, REDACTED),
    )
    .join(PATH_SEPARATOR);
}

export function redactCredentialsKeepingPaths(line: string): string {
  return line.replace(NAMED_CREDENTIAL_PATTERN, REDACTED).replace(CREDENTIAL_PATTERN, redactedRun);
}
