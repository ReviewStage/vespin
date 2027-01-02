import { Array as Arr, Context, Effect, Option } from "effect";
import { SqlClient } from "effect/sql";
import type { SqlError } from "effect/sql/SqlError";
import type { DatabaseServices } from "../core/query.js";

export const DUE_CHECK_KIND = {
  TURN_DEADLINE: "turn-deadline",
  AGENT_BOOT: "agent-boot",
  AGENT_WAKEUP: "agent-wakeup",
  WAITED_TURN: "waited-turn",
  HOST_AWAY: "host-away",
  COMMANDS_AWAY: "commands-away",
  LIVE_ACTIVITY: "live-activity",
  HELD_PUSH: "held-push",
  ATTACHMENT_BLOB_PURGE: "attachment-blob-purge",
  LATER_REMINDER: "later-reminder",
  INBOX_CLOSE_NOTICE: "inbox-close-notice",
  QUIET_TASK: "quiet-task",
  HOST_VM_IDLE: "host-vm-idle",
  UNQUEUED_PULL_REQUEST: "unqueued-pull-request",
  CHIEF_OF_STAFF_ROUND: "chief-of-staff-round",
  SANDBOX_IDLE: "sandbox-idle",
  SANDBOX_SNAPSHOT: "sandbox-snapshot",
  SANDBOX_SAVE: "sandbox-save",
  SANDBOX_DELETE: "sandbox-delete",
} as const;

export type DueCheckKind = (typeof DUE_CHECK_KIND)[keyof typeof DUE_CHECK_KIND];

export interface DueCheck<Kind extends string = DueCheckKind> {
  readonly kind: Kind;
  readonly id: string;
  readonly dueAt: number;
}

export class DueCheckListener extends Context.Service<
  DueCheckListener,
  { readonly heard: (check: DueCheck) => Effect.Effect<void, never, DatabaseServices> }
>()("DueCheckListener") {}

type AfterCommit = Effect.Effect<void, never, DatabaseServices>;

class ArmedInTransaction extends Context.Service<
  ArmedInTransaction,
  { readonly checks: DueCheck[]; readonly afterCommit: AfterCommit[] }
>()("@repo/database/ArmedInTransaction") {}

const outsideBareTransaction = (caller: string) =>
  Effect.gen(function* () {
    const client = yield* SqlClient.SqlClient;

    if (Option.isSome(yield* Effect.serviceOption(client.transactionService))) {
      return yield* Effect.die(
        new Error(
          `${caller} failed: work can only wait for a commit inside transactionArmingDueChecks, not another open transaction`,
        ),
      );
    }

    return client;
  });

function told(checks: readonly DueCheck[]): Effect.Effect<void, never, DatabaseServices> {
  if (checks.length === 0) return Effect.void;

  return Effect.flatMap(Effect.serviceOption(DueCheckListener), (listener) =>
    Option.isNone(listener)
      ? Effect.void
      : Effect.forEach(checks, listener.value.heard, { discard: true }),
  );
}

export const armDueCheck = (check: DueCheck): Effect.Effect<void, never, DatabaseServices> =>
  Effect.gen(function* () {
    const armed = yield* Effect.serviceOption(ArmedInTransaction);

    if (Option.isSome(armed)) return void armed.value.checks.push(check);
    yield* outsideBareTransaction("armDueCheck");
    yield* told([check]);
  });

export const afterCommit = (work: AfterCommit): AfterCommit =>
  Effect.gen(function* () {
    const armed = yield* Effect.serviceOption(ArmedInTransaction);

    if (Option.isSome(armed)) return void armed.value.afterCommit.push(work);
    yield* outsideBareTransaction("afterCommit");
    yield* work;
  });

export const transactionArmingDueChecks = <A, E, R>(
  write: Effect.Effect<A, E, R>,
): Effect.Effect<A, E | SqlError, R | DatabaseServices> =>
  Effect.gen(function* () {
    if (Option.isSome(yield* Effect.serviceOption(ArmedInTransaction))) return yield* write;
    const client = yield* outsideBareTransaction("transactionArmingDueChecks");
    const armed: ArmedInTransaction["Service"] = { checks: [], afterCommit: [] };

    const written = yield* client.withTransaction(
      Effect.provideService(write, ArmedInTransaction, armed),
    );

    yield* told(
      Arr.dedupeWith(
        armed.checks,
        (one, other) => one.kind === other.kind && one.id === other.id && one.dueAt === other.dueAt,
      ),
    );
    yield* Effect.all(armed.afterCommit, { discard: true });

    return written;
  });
