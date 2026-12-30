import { Cause, Data, type Effect, ErrorReporter, type LogLevel } from "effect";

export type ReportedAttributes = Readonly<Record<string, string | number | undefined>>;

class UnexpectedFailure extends Data.TaggedError("UnexpectedFailure")<{
  readonly message: string;
  readonly details: ReportedAttributes;
  readonly severity: LogLevel.Severity;
}> {
  override readonly [ErrorReporter.attributes] = this.details;
  override readonly [ErrorReporter.severity] = this.severity;
}

const CAUSES_READ = 8;

export function severityOf(cause: unknown): LogLevel.Severity {
  let each = cause;

  for (let read = 0; read < CAUSES_READ && each instanceof Error; read += 1) {
    if (each[ErrorReporter.severity] !== undefined) return each[ErrorReporter.severity];
    each = each.cause;
  }

  return "Info";
}

export function reportUnexpected(
  kind: string,
  attributes: ReportedAttributes,
  cause?: unknown,
): Effect.Effect<void> {
  return ErrorReporter.report(
    Cause.fail(
      new UnexpectedFailure({
        message: kind,
        details: { ...attributes, reason: kind },
        severity: severityOf(cause),
      }),
    ),
  );
}
