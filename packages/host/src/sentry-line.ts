import type { ReportAttributes } from "./effect/seams.js";

const ESCALATES_AT = 5;

const FAILING = /could not|couldn't|failed|refused/i;

const LINE_LEVEL = { ERROR: "error", WARNING: "warning", INFO: "info" } as const;

type LineLevel = (typeof LINE_LEVEL)[keyof typeof LINE_LEVEL];

export interface SentryLineSink {
  readonly captureMessage: (
    message: string,
    context: { readonly level: "error"; readonly extra: ReportAttributes },
  ) => string;
  readonly logger: {
    readonly info: (message: string, attributes: ReportAttributes) => void;
    readonly warn: (message: string, attributes: ReportAttributes) => void;
  };
}

function ownWords(message: string): string {
  return message.split(": ").slice(0, 2).join(": ");
}

function levelOf(ours: string, attempt: number | undefined): LineLevel {
  if (attempt !== undefined)
    return attempt === ESCALATES_AT ? LINE_LEVEL.ERROR : LINE_LEVEL.WARNING;

  return FAILING.test(ours) ? LINE_LEVEL.ERROR : LINE_LEVEL.INFO;
}

function sentLevelOf(ours: string, attributes: ReportAttributes | undefined): LineLevel {
  const level = levelOf(ours, attributes?.attempt);

  return level === LINE_LEVEL.ERROR && attributes?.updateNeeded === true
    ? LINE_LEVEL.WARNING
    : level;
}

export function sendLineToSentry(
  sentry: SentryLineSink,
  message: string,
  attributes?: ReportAttributes,
): void {
  const ours = ownWords(message);
  const data = { ...attributes };
  const level = sentLevelOf(ours, attributes);

  if (level === LINE_LEVEL.ERROR) sentry.captureMessage(ours, { level: "error", extra: data });
  else if (level === LINE_LEVEL.WARNING) sentry.logger.warn(ours, data);
  else sentry.logger.info(ours, data);
}
