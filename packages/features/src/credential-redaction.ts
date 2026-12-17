const NAMED_CREDENTIAL_PATTERN = /\w{0,64}(?:key|token|secret)"?\s*[=:]\s*"?[^\s&"']+/gi;

const CREDENTIAL_PATTERN =
  /sk-[A-Za-z0-9_-]{8,}|Bearer\s+\S+|eyJ[A-Za-z0-9_.-]{16,}|(?:AKIA|ASIA)[0-9A-Z]{16}|[A-Za-z0-9+/=_-]{32,}/gi;

const KEPT_PATH = /^(?:\/[A-Za-z0-9/_-]*|[a-z0-9_-]*\/[a-z0-9/_-]*)$/u;

const RANDOM_SEGMENT = /^(?=[A-Za-z0-9]*[A-Za-z])(?=[A-Za-z0-9]*\d)[A-Za-z0-9]{16,}$/u;

const PATH_SEPARATOR = "/";

const REDACTED = "[redacted]";

export function redactCredentials(message: string): string {
  return message.replace(NAMED_CREDENTIAL_PATTERN, REDACTED).replace(CREDENTIAL_PATTERN, REDACTED);
}

function redactedRun(run: string): string {
  if (!KEPT_PATH.test(run)) return REDACTED;
  const segments = run.split(PATH_SEPARATOR);

  if (segments.some((segment) => RANDOM_SEGMENT.test(segment))) return REDACTED;

  return segments
    .map((segment) => segment.replace(CREDENTIAL_PATTERN, REDACTED))
    .join(PATH_SEPARATOR);
}

export function redactCredentialsKeepingPaths(line: string): string {
  return line.replace(NAMED_CREDENTIAL_PATTERN, REDACTED).replace(CREDENTIAL_PATTERN, redactedRun);
}
