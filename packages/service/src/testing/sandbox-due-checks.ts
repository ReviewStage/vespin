import { DUE_CHECK_KIND } from "@repo/database/models/due-checks";
import { noNetwork } from "@repo/wire/testing";
import { Clock, Effect } from "effect";
import { DUE_CHECK_OUTCOME } from "../due-checks/due-check-handler.js";
import { DUE_CHECK_HANDLERS } from "../due-checks/due-check-handlers.js";

const SANDBOX_CHECKS = [
  DUE_CHECK_KIND.SANDBOX_IDLE,
  DUE_CHECK_KIND.SANDBOX_SAVE,
  DUE_CHECK_KIND.SANDBOX_DELETE,
  DUE_CHECK_KIND.SANDBOX_SNAPSHOT,
] as const;

const LIMIT = 50;

export const sandboxChecksDue = Effect.gen(function* () {
  const now = yield* Clock.currentTimeMillis;

  const due = yield* Effect.forEach(SANDBOX_CHECKS, (kind) =>
    Effect.map(DUE_CHECK_HANDLERS[kind].overdue(now, 0, LIMIT), (checks) =>
      checks.map((check) => ({ kind, ...check })),
    ),
  );

  return due.flat();
}).pipe(Effect.provide(noNetwork));

export const sandboxChecksRun = (due: Effect.Success<typeof sandboxChecksDue>) =>
  Effect.map(
    Effect.forEach(
      due,
      ({ kind, id, dueAt }) =>
        Effect.option(
          Effect.map(
            DUE_CHECK_HANDLERS[kind].handle(id, dueAt),
            ({ outcome }) => outcome === DUE_CHECK_OUTCOME.ACTED,
          ),
        ),
      { concurrency: "unbounded" },
    ),
    (answers) => answers.length,
  ).pipe(Effect.provide(noNetwork));

export const dueSandboxesChecked = Effect.flatMap(sandboxChecksDue, sandboxChecksRun);
