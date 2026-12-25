import { parsedUrl } from "@repo/features/parsed-url";
import {
  RECORDING_LIMITS,
  RECORDING_MARK_KIND,
  type RecordingMark,
} from "@repo/features/recording-wire";

export interface RecordingNavigation {
  readonly timeMs: number;
  readonly url: string;
}

const HTTP_PROTOCOLS: ReadonlySet<string> = new Set(["http:", "https:"]);
const LOCAL_HOSTS: ReadonlySet<string> = new Set(["localhost", "127.0.0.1", "[::1]"]);

const SECRET_SEGMENT =
  /^(?:[A-Za-z0-9_-]{24,}|(?:sk|pk|ghp|gho|ghs|glpat|xoxb|xoxp|eyJ)[A-Za-z0-9_.-]+)$/u;

function sanitizePathname(pathname: string): string {
  if (pathname === "" || pathname === "/") return "/";

  return pathname
    .split("/")
    .map((segment) => (SECRET_SEGMENT.test(segment) ? ":id" : segment))
    .join("/");
}

function truncateMarkText(text: string): string {
  const singleLine = text.replace(/[\r\n]+/gu, " ").trim();

  if (singleLine.length <= RECORDING_LIMITS.MARK_TEXT_MAX_CHARS) return singleLine;

  return `${singleLine.slice(0, RECORDING_LIMITS.MARK_TEXT_MAX_CHARS - 1)}…`;
}

export function navigationStepText(rawUrl: string): string | undefined {
  const parsed = parsedUrl(rawUrl);

  if (parsed === undefined || !HTTP_PROTOCOLS.has(parsed.protocol)) return undefined;

  const pathname = sanitizePathname(parsed.pathname);

  const target = pathname === "/" && !LOCAL_HOSTS.has(parsed.hostname) ? parsed.hostname : pathname;

  const text = truncateMarkText(`Open ${target}`);

  return text === "" ? undefined : text;
}

function clampTimeMs(timeMs: number, durationMs: number): number {
  const rounded = Math.round(timeMs);

  return Math.max(0, Math.min(Math.max(0, Math.round(durationMs)), rounded));
}

export function clampRecordingMarks(
  marks: readonly RecordingMark[],
  durationMs: number,
): readonly RecordingMark[] {
  return marks
    .slice(0, RECORDING_LIMITS.MAX_MARKS)
    .map((mark) => ({ ...mark, timeMs: clampTimeMs(mark.timeMs, durationMs) }))
    .toSorted((left, right) => left.timeMs - right.timeMs);
}

export function navigationFallbackMarks(
  navigations: readonly RecordingNavigation[],
  durationMs: number,
): readonly RecordingMark[] {
  const result: RecordingMark[] = [];

  for (const nav of navigations) {
    if (result.length >= RECORDING_LIMITS.MAX_MARKS) break;
    const text = navigationStepText(nav.url);

    if (text === undefined) continue;
    const previous = result.at(-1);

    if (previous !== undefined && previous.text === text) continue;

    result.push({
      kind: RECORDING_MARK_KIND.STEP,
      timeMs: clampTimeMs(nav.timeMs, durationMs),
      text,
    });
  }

  return result.toSorted((left, right) => left.timeMs - right.timeMs);
}

export function resolveRecordingMarks(
  explicitMarks: readonly RecordingMark[],
  navigations: readonly RecordingNavigation[],
  durationMs: number,
): readonly RecordingMark[] {
  if (explicitMarks.length > 0) return clampRecordingMarks(explicitMarks, durationMs);

  return navigationFallbackMarks(navigations, durationMs);
}
