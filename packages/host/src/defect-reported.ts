import { Effect } from "effect";

export function defectReported<E, R>(
  effect: Effect.Effect<void, E, R>,
  what: string,
  report: (message: string) => void,
): Effect.Effect<void, E, R> {
  return Effect.catchDefect(Effect.withErrorReporting(effect, { defectsOnly: true }), (defect) =>
    Effect.sync(() =>
      report(`${what}: ${defect instanceof Error ? defect.message : String(defect)}`),
    ),
  );
}
