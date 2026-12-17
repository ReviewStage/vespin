const NAMED_CREDENTIAL_PATTERN = /\w{0,64}(?:key|token|secret)"?\s*[=:]\s*"?[^\s&"']+/gi;

const CREDENTIAL_PATTERN =
  /sk-[A-Za-z0-9_-]{8,}|Bearer\s+\S+|eyJ[A-Za-z0-9_.-]{16,}|(?:AKIA|ASIA)[0-9A-Z]{16}|[A-Za-z0-9+/=_-]{32,}/gi;

const KEPT_PATH = /^(?:\/[A-Za-z0-9/_-]*|[a-z0-9_-]*\/[a-z0-9/_-]*)$/u;

const URL_PATH = /^[A-Za-z0-9/_-]*$/u;

const URL_PATH_LEAD = /https?:\/\/[^\s()<>"'`?#=&]*$/iu;

const WORD_SEGMENT = /^(?:[A-Za-z_-]*|[a-z0-9_-]*)$/u;

const URL_LOOKBACK = 2048;

const OPAQUE_SEGMENT = /^[A-Za-z0-9]{16,}$/u;

const PATH_SEPARATOR = "/";

const REDACTED = "[redacted]";

export function redactCredentials(message: string): string {
  return message.replace(NAMED_CREDENTIAL_PATTERN, REDACTED).replace(CREDENTIAL_PATTERN, REDACTED);
}

function inUrlPath(text: string, offset: number): boolean {
  return URL_PATH_LEAD.test(text.slice(Math.max(0, offset - URL_LOOKBACK), offset));
}

function keptUrlPath(run: string, offset: number, text: string): boolean {
  return (
    URL_PATH.test(run) &&
    run.split(PATH_SEPARATOR).every((segment) => WORD_SEGMENT.test(segment)) &&
    inUrlPath(text, offset)
  );
}

function keptRun(run: string, offset: number, text: string): boolean {
  return KEPT_PATH.test(run) || keptUrlPath(run, offset, text);
}

function redactedRun(run: string, offset: number, text: string): string {
  if (!keptRun(run, offset, text)) return REDACTED;
  const segments = run.split(PATH_SEPARATOR);

  if (segments.some((segment) => OPAQUE_SEGMENT.test(segment))) return REDACTED;

  return segments
    .map((segment) => segment.replace(CREDENTIAL_PATTERN, REDACTED))
    .join(PATH_SEPARATOR);
}

export function redactCredentialsKeepingPaths(line: string): string {
  return line.replace(NAMED_CREDENTIAL_PATTERN, REDACTED).replace(CREDENTIAL_PATTERN, redactedRun);
}
