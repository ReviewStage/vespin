/**
 * agent-sandboxes.ts -- when each cloud agent's sandbox was last used, written as it is opened and touched.
 *
 * An open writes the sandbox's row LIVE, for the agent it was opened for,
 * and a touch moves its `used_at` on; each writes only where the row was
 * last written before the cutoff its caller hands it, so a sandbox touched
 * by many callers at once costs one write a cutoff's span, in one statement
 * whichever instance runs it. An open of a sandbox recorded RELEASING or
 * RELEASED writes it LIVE again whatever its cutoff, and a touch of a sandbox
 * no open recorded writes nothing (`../schemas/agent-sandbox.ts`).
 *
 * A release reads and writes here too (`@repo/service`'s
 * `agents/session-sandboxes.ts`): the sweep reads the LIVE sandboxes last
 * used by a cutoff and those RELEASING, the oldest first, and marks each due
 * one RELEASING; its consumer reads the row again with its agent and the
 * agent's conversation, and settles it LIVE, where it was
 * used since, or RELEASED, once deleted, each only where the row still
 * stands RELEASING, so an open between them wins.
 *
 * A launch records its boot here too (`@repo/service`'s
 * `machine/sandbox-machine.ts`): `booting_since` set as it opens the
 * sandbox, LIVE again where it stood released, and cleared once its runner
 * is handed its first lines, which is a use, or once the open failed; a
 * discard, which deletes the sandbox, marks it RELEASED. A stop the service
 * makes as nothing holds the sandbox (`@repo/service`'s
 * `sandboxStoppedIfUnheld`) moves its last use back to the instant its run
 * would have ended at, so the task list reads it off at once with no column
 * of its own, while it stays LIVE for the release sweep. A sweep leaves a
 * sandbox booting alone, since its boot keeps the last use it began from,
 * unless the boot began before the sweep's cutoff and never ended. The task
 * list reads the row of the agent's current session (`sandboxNamedFor`).
 * An automation run's own archive moves its agent's last use back the same
 * way, past the release sweep's bound (`@repo/service`'s
 * `automations/run-archive.ts`), so the next sweep releases it.
 *
 * Every write of `state` is guarded on the moves `AGENT_SANDBOX_TRANSITIONS`
 * declares into the state it writes.
 */

import {
  and,
  asc,
  eq,
  gt,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  or,
  type SQL,
  type SQLWrapper,
  sql,
} from "drizzle-orm";
import { Effect, type Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import { agentTable } from "../schemas/agent.js";
import {
  AGENT_SANDBOX_STATE,
  AGENT_SANDBOX_TRANSITIONS,
  type AgentSandboxState,
  agentSandboxTable,
} from "../schemas/agent-sandbox.js";
import { conversations } from "../schemas/storage.js";
import { forgetAgentSandboxHolds } from "./agent-sandbox-holds.js";
import { forgetTurnSnapshotsOfAgent, forgetTurnSnapshotsOfSandbox } from "./turn-state.js";

type SandboxUseEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

/** The states a row may move to `to` from, as `AGENT_SANDBOX_TRANSITIONS` declares them. */
function movesInto(to: AgentSandboxState): AgentSandboxState[] {
  return Object.values(AGENT_SANDBOX_STATE).filter((from) => {
    const moves: readonly AgentSandboxState[] = AGENT_SANDBOX_TRANSITIONS[from];

    return moves.includes(to);
  });
}

/** That the row may be written `to`: it stands in a state that moves there, or `to` itself where `stays`. */
function mayWrite(to: AgentSandboxState, stays: boolean) {
  return inArray(agentSandboxTable.state, stays ? [to, ...movesInto(to)] : movesInto(to));
}

/**
 * That no boot of the sandbox is under way as of `usedBy`: none recorded, or
 * one begun at or before it, whose launch never said how it ended.
 */
function notBootingSince(usedBy: Date) {
  return or(isNull(agentSandboxTable.bootingSince), lte(agentSandboxTable.bootingSince, usedBy));
}

/** One use of a sandbox to record: its name, when it was used, and the cutoff a row written since is left at. */
export interface AgentSandboxUse {
  readonly sandboxName: string;
  readonly at: Date;
  readonly writtenBefore: Date;
}

const UseSchema = Schema.Struct({
  sandboxName: Schema.String,
  at: Schema.Date,
  writtenBefore: Schema.Date,
});

const upsertOpen = SqlSchema.void({
  Request: Schema.Struct({ ...UseSchema.fields, agentId: Schema.String }),
  execute: ({ sandboxName, agentId, at, writtenBefore }) =>
    Database.use((db) =>
      db
        .insert(agentSandboxTable)
        .values({ sandboxName, agentId, usedAt: at, state: AGENT_SANDBOX_STATE.LIVE })
        .onConflictDoUpdate({
          target: agentSandboxTable.sandboxName,
          set: { agentId, usedAt: at, state: AGENT_SANDBOX_STATE.LIVE },
          setWhere: sql`${lt(agentSandboxTable.usedAt, writtenBefore)} or ${mayWrite(
            AGENT_SANDBOX_STATE.LIVE,
            false,
          )}`,
        }),
    ),
});

const updateUse = SqlSchema.void({
  Request: UseSchema,
  execute: ({ sandboxName, at, writtenBefore }) =>
    Database.use((db) =>
      db
        .update(agentSandboxTable)
        .set({ usedAt: at })
        .where(
          and(
            eq(agentSandboxTable.sandboxName, sandboxName),
            lt(agentSandboxTable.usedAt, writtenBefore),
          ),
        ),
    ),
});

const StateSchema = Schema.Literals([
  AGENT_SANDBOX_STATE.LIVE,
  AGENT_SANDBOX_STATE.RELEASING,
  AGENT_SANDBOX_STATE.RELEASED,
]);

/** A sandbox a release names: its name, its agent and the agent's starter, the agent's conversation, when it was last used, and its state. */
const ReleaseRowSchema = Schema.Struct({
  sandboxName: Schema.String,
  agentId: Schema.String,
  userId: Schema.String,
  conversationId: Schema.String,
  usedAt: Schema.Date,
  state: StateSchema,
});

export type AgentSandboxRelease = typeof ReleaseRowSchema.Type;

const findReleasable = SqlSchema.findAll({
  Request: Schema.Struct({ usedBy: Schema.Date, limit: Schema.Int, releasing: Schema.Boolean }),
  Result: Schema.Struct({ sandboxName: Schema.String, state: StateSchema }),
  execute: ({ usedBy, limit, releasing }) =>
    Database.use((db) =>
      db
        .select({ sandboxName: agentSandboxTable.sandboxName, state: agentSandboxTable.state })
        .from(agentSandboxTable)
        .where(
          releasing
            ? eq(agentSandboxTable.state, AGENT_SANDBOX_STATE.RELEASING)
            : and(
                eq(agentSandboxTable.state, AGENT_SANDBOX_STATE.LIVE),
                lte(agentSandboxTable.usedAt, usedBy),
                notBootingSince(usedBy),
              ),
        )
        .orderBy(asc(agentSandboxTable.usedAt))
        .limit(limit),
    ),
});

const markReleasing = SqlSchema.findAll({
  Request: Schema.Struct({ sandboxName: Schema.String, usedBy: Schema.Date }),
  Result: Schema.Struct({ sandboxName: Schema.String }),
  execute: ({ sandboxName, usedBy }) =>
    Database.use((db) =>
      db
        .update(agentSandboxTable)
        .set({ state: AGENT_SANDBOX_STATE.RELEASING })
        .where(
          and(
            eq(agentSandboxTable.sandboxName, sandboxName),
            mayWrite(AGENT_SANDBOX_STATE.RELEASING, false),
            lte(agentSandboxTable.usedAt, usedBy),
            // Note that a boot keeps the last use it began from, so one under way reads unused.
            notBootingSince(usedBy),
          ),
        )
        .returning({ sandboxName: agentSandboxTable.sandboxName }),
    ),
});

const findRelease = SqlSchema.findOneOption({
  Request: Schema.Struct({ sandboxName: Schema.String }),
  Result: ReleaseRowSchema,
  execute: ({ sandboxName }) =>
    Database.use((db) =>
      db
        .select({
          sandboxName: agentSandboxTable.sandboxName,
          agentId: agentSandboxTable.agentId,
          userId: agentTable.userId,
          conversationId: agentTable.conversationId,
          usedAt: agentSandboxTable.usedAt,
          state: agentSandboxTable.state,
        })
        .from(agentSandboxTable)
        .innerJoin(agentTable, eq(agentTable.id, agentSandboxTable.agentId))
        .where(eq(agentSandboxTable.sandboxName, sandboxName)),
    ),
});

const RunningSandboxSchema = Schema.Struct({
  agentId: Schema.String,
  userId: Schema.String,
  conversationId: Schema.String,
  sessionId: Schema.String,
});

/** A workspace's agent whose current session's sandbox may be running, as a stop for a new size names it. */
export type RunningAgentSandbox = typeof RunningSandboxSchema.Type;

const findRunningOfWorkspace = SqlSchema.findAll({
  Request: Schema.Struct({ organizationId: Schema.String, usedSince: Schema.Date }),
  Result: RunningSandboxSchema,
  execute: ({ organizationId, usedSince }) =>
    Database.use((db) =>
      db
        .select({
          agentId: agentTable.id,
          userId: agentTable.userId,
          conversationId: agentTable.conversationId,
          sessionId: sql<string>`${conversations.runtimeSessionId}`,
        })
        .from(agentTable)
        .innerJoin(conversations, eq(conversations.id, agentTable.conversationId))
        .innerJoin(
          agentSandboxTable,
          and(
            eq(agentSandboxTable.sandboxName, sandboxNamedFor(conversations.runtimeSessionId)),
            eq(agentSandboxTable.agentId, agentTable.id),
          ),
        )
        .where(
          and(
            eq(agentTable.organizationId, organizationId),
            isNotNull(conversations.runtimeSessionId),
            eq(agentSandboxTable.state, AGENT_SANDBOX_STATE.LIVE),
            // Note that a sandbox booting is its delivery's, which opens it at the size standing.
            isNull(agentSandboxTable.bootingSince),
            gt(agentSandboxTable.usedAt, usedSince),
          ),
        ),
    ),
});

const settleReleasing = SqlSchema.void({
  Request: Schema.Struct({ sandboxName: Schema.String, state: StateSchema }),
  execute: ({ sandboxName, state }) =>
    Database.use((db) =>
      db
        .update(agentSandboxTable)
        .set({ state })
        .where(
          and(
            eq(agentSandboxTable.sandboxName, sandboxName),
            eq(agentSandboxTable.state, AGENT_SANDBOX_STATE.RELEASING),
          ),
        ),
    ),
});

const upsertBooting = SqlSchema.void({
  Request: Schema.Struct({ sandboxName: Schema.String, agentId: Schema.String, at: Schema.Date }),
  execute: ({ sandboxName, agentId, at }) =>
    Database.use((db) =>
      db
        .insert(agentSandboxTable)
        .values({
          sandboxName,
          agentId,
          usedAt: at,
          state: AGENT_SANDBOX_STATE.LIVE,
          bootingSince: at,
        })
        // Note that its last use stays, so a resume that fails reads off rather than running.
        .onConflictDoUpdate({
          target: agentSandboxTable.sandboxName,
          set: { agentId, state: AGENT_SANDBOX_STATE.LIVE, bootingSince: at },
          setWhere: mayWrite(AGENT_SANDBOX_STATE.LIVE, true),
        }),
    ),
});

const clearBooting = SqlSchema.void({
  Request: Schema.Struct({ sandboxName: Schema.String, usedAt: Schema.NullOr(Schema.Date) }),
  execute: ({ sandboxName, usedAt }) =>
    Database.use((db) =>
      db
        .update(agentSandboxTable)
        .set(usedAt === null ? { bootingSince: null } : { bootingSince: null, usedAt })
        .where(
          and(
            eq(agentSandboxTable.sandboxName, sandboxName),
            isNotNull(agentSandboxTable.bootingSince),
          ),
        ),
    ),
});

const markReleased = SqlSchema.void({
  Request: Schema.Struct({ sandboxName: Schema.String }),
  execute: ({ sandboxName }) =>
    Database.use((db) =>
      db
        .update(agentSandboxTable)
        .set({ state: AGENT_SANDBOX_STATE.RELEASED, bootingSince: null })
        .where(
          and(
            eq(agentSandboxTable.sandboxName, sandboxName),
            mayWrite(AGENT_SANDBOX_STATE.RELEASED, false),
          ),
        ),
    ),
});

const markStopped = SqlSchema.void({
  Request: Schema.Struct({ sandboxName: Schema.String, usedAt: Schema.Date }),
  execute: ({ sandboxName, usedAt }) =>
    Database.use((db) =>
      db
        .update(agentSandboxTable)
        // Note that the last use moves back, never on, so a stop never reads a sandbox in use later than it was.
        .set({
          usedAt: sql`least(${agentSandboxTable.usedAt}, ${usedAt.toISOString()}::timestamptz)`,
        })
        .where(
          and(
            eq(agentSandboxTable.sandboxName, sandboxName),
            eq(agentSandboxTable.state, AGENT_SANDBOX_STATE.LIVE),
            isNull(agentSandboxTable.bootingSince),
          ),
        ),
    ),
});

const markAgentUnused = SqlSchema.void({
  Request: Schema.Struct({ agentId: Schema.String, usedBy: Schema.Date, usedAt: Schema.Date }),
  execute: ({ agentId, usedBy, usedAt }) =>
    Database.use((db) =>
      db
        .update(agentSandboxTable)
        // Note that the last use moves back, never on, as a stop moves it.
        .set({
          usedAt: sql`least(${agentSandboxTable.usedAt}, ${usedAt.toISOString()}::timestamptz)`,
        })
        .where(
          and(
            eq(agentSandboxTable.agentId, agentId),
            eq(agentSandboxTable.state, AGENT_SANDBOX_STATE.LIVE),
            // Note that a use after `usedBy` is a reopen the caller never saw, so it stands.
            lte(agentSandboxTable.usedAt, usedBy),
            isNull(agentSandboxTable.bootingSince),
          ),
        ),
    ),
});

/**
 * The name of the sandbox opened for the session the expression gives, as
 * `@repo/service`'s `agentSandboxName` names it: the prefix and the first
 * 32 hex digits of the SHA-256 of the session's id, cast to its bytes
 * rather than converted, since a live read may call only immutable
 * functions; a minted id holds no backslash, so the cast's escapes never
 * apply; null for no session.
 */
export function sandboxNamedFor(session: SQLWrapper): SQL<string | null> {
  return sql<string | null>`'agent-sandbox-' || left(encode(sha256(${session}::bytea), 'hex'), 32)`;
}

/** A boot of the agent's sandbox begun at `at`: its row LIVE, booting since then. */
export function recordAgentSandboxBooting(
  agentId: string,
  sandboxName: string,
  at: Date,
): SandboxUseEffect<void> {
  return upsertBooting({ sandboxName, agentId, at });
}

/** The sandbox's boot done, its runner handed its first lines at `at`, which is a use of it; nothing where no boot was under way. */
export function recordAgentSandboxBooted(sandboxName: string, at: Date): SandboxUseEffect<void> {
  return clearBooting({ sandboxName, usedAt: at });
}

/** The sandbox's boot ended without its runner: its open or launch failed; nothing where no boot was under way. */
export function recordAgentSandboxBootFailed(sandboxName: string): SandboxUseEffect<void> {
  return clearBooting({ sandboxName, usedAt: null });
}

/** The sandbox deleted by its session's discard, its row RELEASED. */
export function recordAgentSandboxDiscarded(sandboxName: string): SandboxUseEffect<void> {
  // The snapshots its agent's turns hold went with its disk, and every hold on it with its run.
  return Effect.andThen(
    Effect.andThen(forgetTurnSnapshotsOfSandbox(sandboxName), forgetAgentSandboxHolds(sandboxName)),
    markReleased({ sandboxName }),
  );
}

/**
 * The agent's sandbox recorded LIVE and used at `at`, where its row was
 * written before the cutoff or stood RELEASED. Where the open created the
 * sandbox on a `fresh` checkout, under a name whose earlier sandbox was
 * released, discarded, or lapsed, the snapshots the agent's turns hold are
 * forgotten first, since they stood on the disk that is gone. Note that a
 * sandbox created on the agent's own drive as it stood is not fresh, because
 * the checkout those snapshots' refs live in is on that drive.
 */
export function recordAgentSandboxOpen(
  agentId: string,
  use: AgentSandboxUse,
  fresh = false,
): SandboxUseEffect<void> {
  return Effect.andThen(
    fresh ? forgetTurnSnapshotsOfAgent(agentId) : Effect.void,
    upsertOpen({ ...use, agentId }),
  );
}

/** The sandbox's row used at `at`, where an open recorded one and it was written before the cutoff. */
export function recordAgentSandboxUse(use: AgentSandboxUse): SandboxUseEffect<void> {
  return updateUse(use);
}

/**
 * The LIVE sandbox stopped as nothing held it, its disk kept: its last use
 * moved back to `usedAt`, the instant its caller reckons its run would have
 * begun its idle window at to end now, so the task list, which reads a
 * sandbox running until its idle window past its last use, reads it off at
 * once, and the next open, boot, or use writes it again past the write
 * cutoff; every hold on it let go, since its shells ended with its run.
 */
export function recordAgentSandboxStopped(
  sandboxName: string,
  usedAt: Date,
): SandboxUseEffect<void> {
  return Effect.andThen(forgetAgentSandboxHolds(sandboxName), markStopped({ sandboxName, usedAt }));
}

/**
 * Every LIVE sandbox of the agent not booting and last used at or before
 * `usedBy`, its last use moved back to `usedAt`, so a release sweep whose
 * cutoff that is past reads it due; one used after `usedBy` is left as it
 * stands, and one the agent opens or uses again writes its last use on as
 * ever, and stays.
 */
export function recordAgentSandboxesUnused(
  agentId: string,
  use: { readonly usedBy: Date; readonly usedAt: Date },
): SandboxUseEffect<void> {
  return markAgentUnused({ agentId, ...use });
}

/**
 * The sandboxes a release sweep acts on, the oldest used first: at most
 * `limit` LIVE ones last used at or before `usedBy`, and beside them at most
 * `limit` RELEASING, whose release may have been lost on its way to the
 * queue. Note that the two are read apart, so releases that keep failing
 * never hold back the sandboxes newly due.
 */
export function releasableAgentSandboxes(
  usedBy: Date,
  limit: number,
): SandboxUseEffect<
  ReadonlyArray<{ readonly sandboxName: string; readonly state: AgentSandboxState }>
> {
  return Effect.map(
    Effect.all([
      findReleasable({ usedBy, limit, releasing: false }),
      findReleasable({ usedBy, limit, releasing: true }),
    ]),
    ([due, releasing]) => [...due, ...releasing],
  );
}

/** The sandbox marked RELEASING, where it stands LIVE and was last used at or before `usedBy`; answers whether this write marked it. */
export function markAgentSandboxReleasing(
  sandboxName: string,
  usedBy: Date,
): SandboxUseEffect<boolean> {
  return Effect.map(markReleasing({ sandboxName, usedBy }), (rows) => rows.length > 0);
}

/** The sandbox's row as a release or a stop reads it again, with its agent, the agent's starter, and the agent's conversation; none where the row or its agent is gone. */
export function agentSandboxRelease(
  sandboxName: string,
): SandboxUseEffect<Option.Option<AgentSandboxRelease>> {
  return findRelease({ sandboxName });
}

/** A release settled: the row written LIVE, where it was skipped, or RELEASED, once deleted, only where it still stands RELEASING. */
export function settleAgentSandboxRelease(
  sandboxName: string,
  state: typeof AGENT_SANDBOX_STATE.LIVE | typeof AGENT_SANDBOX_STATE.RELEASED,
): SandboxUseEffect<void> {
  // A sandbox deleted took the snapshots its agent's turns hold with it, and every hold on it.
  return Effect.andThen(
    state === AGENT_SANDBOX_STATE.RELEASED
      ? Effect.andThen(
          forgetTurnSnapshotsOfSandbox(sandboxName),
          forgetAgentSandboxHolds(sandboxName),
        )
      : Effect.void,
    settleReleasing({ sandboxName, state }),
  );
}

/**
 * The workspace's agents whose current session's sandbox stands LIVE, not
 * booting, and was used after `usedSince`, so may still be running: the ones
 * a change of the workspace's sandbox size stops where nothing keeps them up
 * (`@repo/service`'s `workspace-sandbox-size.ts`). A sandbox past that is
 * stopped already, and resizes as it next opens.
 */
export function runningAgentSandboxesOf(
  organizationId: string,
  usedSince: Date,
): SandboxUseEffect<readonly RunningAgentSandbox[]> {
  return findRunningOfWorkspace({ organizationId, usedSince });
}
