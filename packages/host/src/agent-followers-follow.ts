import {
  AGENT_FOLLOWERS_READ,
  type AgentFollowersLiveAnswer,
} from "@repo/features/agent-followers-live";
import {
  AGENT_FOLLOWER_FAILURE,
  type AgentFollowersAnswerView,
} from "@repo/features/agent-followers-view";
import type { AgentFollowerWire } from "@repo/features/agent-followers-wire";
import { type LIVE_READ, LIVE_SIGNED_OUT } from "@repo/features/live-wire";
import {
  type EntityPool,
  ephemeral,
  type FieldChange,
  fieldKind,
  type HeldRows,
  NOT_KEPT,
  type Refused,
  type WriteDeclaration,
  type Written,
} from "@repo/sync";
import { Data, Deferred, Effect, Schema, SchemaTransformation, type Scope } from "effect";
import { type AppAgentFollowers, NO_KEYS_HELD } from "./app-state.js";
import { gatedKept, type HeldKept, type HeldKeptStore, keptHeld, NOT_STORED } from "./held-kept.js";
import { type HeldAnswers, type HeldSlice, heldSlice } from "./live-collection.js";
import {
  confirmWrite,
  followTakingRows,
  LIVE_GONE,
  restarting,
  type TxWait,
} from "./live-follow.js";
import type { LiveReadUnanswered } from "./live-read-follow.js";

/**
 * agent-followers-follow.ts -- each Manager's followers the windows hold, followed over the service's held poll into the sync engine's pool, kept across a launch under Instant surfaces, and a follow, an unfollow, a machines switch, an add, or a removal drawn over them the moment it is asked.
 *
 * A Manager's Settings › People holds its followers by its workspace and
 * the Manager's id, and the host follows them while any window holds them and a while after
 * (`heldSlice`), so a member following it from another device draws on
 * every open page within the service's coalesce window. The read answers
 * the owner and the rest as two parts; the host stands them as one row of
 * the pool (`@repo/sync`) by the Manager, since a follower's row names them
 * by their account alone, as a workspace's people stand
 * (`workspace-members-read.ts`). Each write is drawn over that row at once,
 * stands until the read carries the transaction the service wrote it in,
 * and is taken back where the service refused it. With Instant surfaces on
 * in the Manager's workspace, each Manager's followers last read are kept on
 * the account's disk (`held-kept.ts`), so the section draws them at once on
 * a launch while the read asks again; and the pool row stands on them from
 * the start, before the service first answers, so a write asked meanwhile
 * draws over what the section shows. A Manager the account no longer
 * reaches is told refused and its kept copy let go.
 */

/** A follower as the pool holds them, the owner among them marked so. */
const followerRowSchema = Schema.Struct({
  userId: Schema.String,
  owner: Schema.Boolean,
  machines: Schema.Boolean,
  followedAt: Schema.Number,
});

type FollowerRow = typeof followerRowSchema.Type;

/** One Manager's followers as the pool holds them, by the Manager. */
interface FollowersRow {
  readonly agentId: string;
  readonly followers: readonly FollowerRow[];
}

/** A Manager's followers as the pool holds them, one row by the Manager, every write a change of its list. */
const AGENT_FOLLOWERS = fieldKind((row: FollowersRow) => row.agentId);

/** One Manager's followers as the pool holds them, under the part the read's followers stand in. */
const heldFollowersSchema = Schema.Struct({
  followers: Schema.Array(
    Schema.Struct({ agentId: Schema.String, followers: Schema.Array(followerRowSchema) }),
  ),
});

type ReadRows = typeof AGENT_FOLLOWERS_READ.rows.Type;

/** The read's two parts as one row of `agentId`'s, its owner first; the way back keeps its owner apart again. */
function followersRows(agentId: string) {
  return AGENT_FOLLOWERS_READ.rows.pipe(
    Schema.decodeTo(
      Schema.toType(heldFollowersSchema),
      SchemaTransformation.transform({
        decode: ({ owner, followers }: ReadRows): typeof heldFollowersSchema.Type => ({
          followers: [
            {
              agentId,
              followers: [
                ...owner.map(({ userId, startedAt }) => ({
                  userId,
                  owner: true,
                  machines: true,
                  followedAt: startedAt,
                })),
                ...followers.map((each) => ({ ...each, owner: false })),
              ],
            },
          ],
        }),
        encode: ({ followers: [row] }: typeof heldFollowersSchema.Type): ReadRows => ({
          owner: (row?.followers ?? [])
            .filter((each) => each.owner)
            .map(({ userId, followedAt }) => ({ userId, startedAt: followedAt })),
          followers: (row?.followers ?? [])
            .filter((each) => !each.owner)
            .map(({ userId, machines, followedAt }) => ({ userId, machines, followedAt })),
        }),
      }),
    ),
  );
}

/** The followers as a Manager's Settings draws them: its owner first, then the rest in the order they followed it. */
function followersOf(rows: readonly FollowersRow[]): readonly AgentFollowerWire[] {
  return (rows[0]?.followers ?? [])
    .toSorted(
      (a, b) =>
        Number(b.owner) - Number(a.owner) ||
        a.followedAt - b.followedAt ||
        a.userId.localeCompare(b.userId),
    )
    .map(({ userId, owner, machines }) => ({ userId, owner, machines }));
}

/** Whose followers one held read is: a Manager's, in the workspace it stands in, whose Instant surfaces gates keeping them and drawing writes at once. */
export class AgentFollowersKey extends Data.Class<{
  readonly workspaceId: string;
  readonly agentId: string;
}> {}

/** How many Managers keep their followers across a launch, the oldest kept let go first. */
const KEPT_MANAGERS = 20;

/** Each Manager's followers last read, kept by the Manager: a few short lines each. */
function keptFollowers(
  store: HeldKeptStore,
): HeldKept<AgentFollowersKey, readonly AgentFollowerWire[]> {
  return keptHeld(store, {
    read: "agent-followers",
    version: 1,
    entries: KEPT_MANAGERS,
    keyOf: (key: AgentFollowersKey) => key.agentId,
    schema: Schema.Array(
      Schema.Struct({ userId: Schema.String, owner: Schema.Boolean, machines: Schema.Boolean }),
    ),
    keptOf: (followers: readonly AgentFollowerWire[]) => followers,
    rowsOf: (followers): readonly AgentFollowerWire[] => followers,
  });
}

/** The followers a window draws as the pool's one row of `agentId`'s, in the order drawn. */
function rowOf(agentId: string, followers: readonly AgentFollowerWire[]): FollowersRow {
  return { agentId, followers: followers.map((each, at) => ({ ...each, followedAt: at })) };
}

export interface AgentFollowersDependencies {
  /** One Manager's followers sealed for `userId`, their rows inline at the poll address where it polls, held past `after` where it names one. */
  readonly seal: (
    agentId: string,
    userId: string,
    poll: boolean,
    after?: string,
  ) => Effect.Effect<AgentFollowersLiveAnswer | LiveReadUnanswered>;
  /** The account signed in, which every seal names; none while nobody is. */
  readonly accountId: () => string | undefined;
  /** Whether the account gate stands open, so a follow may read. */
  readonly gate: () => boolean;
  /** The sync engine's pool, which each held Manager's followers stand in while it is followed. */
  readonly pool: EntityPool;
  readonly tell: (held: AppAgentFollowers) => void;
  /** Where the account keeps each Manager's followers last read across a launch; none keeps nothing past the session. */
  readonly held?: HeldKeptStore | undefined;
  /** Whether Instant surfaces is on in the workspace named, behind which the kept followers are drawn and written; none keeps none. */
  readonly instantIn?: ((workspaceId: string) => boolean) | undefined;
}

/**
 * One Manager's followers followed until let go, told through `answers`.
 * Note that the pool row stands before the first seal, on what the slice
 * already draws, a kept answer or one from an earlier follow, laid back as
 * drawn rather than answered, so a write asked before the service answers
 * draws over it; the service's first answer then replaces it. A seal the
 * service did not answer is told unanswered and sealed again after
 * `LIVE_RESTART`; one refused for good lets go of what it held, its kept copy
 * among it; one under another account's session ends unsaid.
 */
function followFollowers(
  dependencies: Pick<AgentFollowersDependencies, "seal" | "accountId" | "pool">,
  { agentId }: AgentFollowersKey,
  answers: HeldAnswers<readonly AgentFollowerWire[]>,
): Effect.Effect<void> {
  // The account the follow starts for, which every seal names, so one under another's session is refused as signed out.
  const userId = dependencies.accountId();

  const seal = (
    poll: boolean,
    after?: string,
  ): Effect.Effect<AgentFollowersLiveAnswer | LiveReadUnanswered> =>
    userId === undefined || userId !== dependencies.accountId()
      ? Effect.succeed(LIVE_SIGNED_OUT)
      : dependencies.seal(agentId, userId, poll, after);

  const endsFollow = (failure: string) =>
    failure === LIVE_SIGNED_OUT.failure || failure === AGENT_FOLLOWER_FAILURE.NOT_FOUND;

  return Effect.scoped(
    Effect.gen(function* () {
      let wait: TxWait | undefined;
      /** The read's wait as it is next handed, which a write the service answered before any was handed waits for; none as the follow ends. */
      let handing = Deferred.makeUnsafe<TxWait | undefined>();
      let answered = false;
      let seeded = false;

      const drawn = Effect.sync(() => {
        if (answered) {
          answers.answered(followersOf(held.rows()), () => followersOf(held.synced()));
        } else if (seeded) {
          answers.redrawn(followersOf(held.rows()));
        }
      });

      // Note that the row stands for the whole follow, through every read sealed again, so a write asked while the service does not answer still draws over it.
      const held: HeldRows<FollowersRow> = yield* dependencies.pool.stand(AGENT_FOLLOWERS, {
        kept: ephemeral(NOT_KEPT.HOLDER),
        redraw: () => drawn,
        // Note that a write the service took before the read handed a wait, as one asked while its first answer is out or while the service does not answer, goes on standing until a wait is handed and a read carries it, so neither a snapshot read before it nor a read that is down draws the row back; the follow ending lets it stand down.
        confirmation: () => (txid) =>
          Effect.suspend(() => {
            const handed = wait;

            if (handed !== undefined) return confirmWrite(handed, txid);

            return Effect.flatMap(Deferred.await(handing), (next) => confirmWrite(next, txid));
          }),
      });

      yield* Effect.addFinalizer(() =>
        Effect.sync(() => Deferred.doneUnsafe(handing, Effect.succeed(undefined))),
      );

      const standing = answers.rows();

      if (standing !== undefined) {
        seeded = true;
        yield* held.answer([rowOf(agentId, standing)]);
      }

      const attempt = Effect.gen(function* () {
        let endedBy: LiveReadUnanswered | undefined;
        const first = yield* seal(false);

        if ("failure" in first) {
          if (first.failure === LIVE_SIGNED_OUT.failure) return false;

          // Note that a Manager the account no longer reaches lets go of what it held, the device's kept copy among it, so it is never drawn again.
          if (endsFollow(first.failure)) {
            answers.refused(first.cause);

            return false;
          }

          answers.unanswered(first.cause);

          return true;
        }

        const gone = yield* followTakingRows(
          {
            poll: (after) =>
              Effect.map(seal(true, after), (sealed) => {
                if (!("failure" in sealed)) return sealed;
                const ended = endsFollow(sealed.failure);

                if (ended && endedBy === undefined) endedBy = sealed;

                return { failure: sealed.failure, gone: ended };
              }),
            onTxWait: (handed) => {
              wait = handed;

              if (handed !== undefined) {
                Deferred.doneUnsafe(handing, Effect.succeed(handed));
                handing = Deferred.makeUnsafe<TxWait | undefined>();
              }
            },
          },
          first,
          followersRows(agentId),
          (rows) =>
            Effect.andThen(
              held.answer(rows.followers),
              Effect.suspend(() => {
                answered = true;

                return drawn;
              }),
            ),
        ).pipe(
          Effect.as(false),
          Effect.catch((broken) => Effect.succeed(broken.reason === LIVE_GONE)),
          Effect.ensuring(
            Effect.sync(() => {
              wait = undefined;
            }),
          ),
        );

        if (!gone) return true;

        // Note that a Manager a poll finds refused for good lets go of what it held, its kept copy among it, as one refused on its first read does.
        if (endedBy !== undefined && endedBy.failure !== LIVE_SIGNED_OUT.failure) {
          answers.refused(endedBy.cause);
        }

        return false;
      });

      yield* restarting(attempt);
    }),
  );
}

/**
 * The held lifetime over every Manager's followers the windows hold
 * (`heldSlice`), keyed by its workspace and the Manager, told whole on their
 * slice: each read as its follow last told it, kept where a later read does
 * not answer, failed where it never answered, and refused for good where the
 * account does not reach the Manager.
 */
export function heldAgentFollowers(
  dependencies: AgentFollowersDependencies,
): Effect.Effect<HeldAgentFollowers, never, Scope.Scope> {
  return Effect.gen(function* () {
    /** The workspace each Manager's followers are followed in now, by the Manager. */
    const following = new Map<string, string>();

    const slice = yield* heldSlice<typeof LIVE_READ.AGENT_FOLLOWERS, AgentFollowersKey>({
      empty: NO_KEYS_HELD,
      path: (key) => [key.workspaceId, key.agentId],
      gate: dependencies.gate,
      follow: (key, answers) =>
        Effect.acquireUseRelease(
          Effect.sync(() => following.set(key.agentId, key.workspaceId)),
          () => followFollowers(dependencies, key, answers),
          () =>
            Effect.sync(() => {
              if (following.get(key.agentId) === key.workspaceId) following.delete(key.agentId);
            }),
        ),
      tell: dependencies.tell,
      kept: gatedKept(
        dependencies.held === undefined ? NOT_STORED : keptFollowers(dependencies.held),
        (key) => dependencies.instantIn?.(key.workspaceId) === true,
      ),
    });

    return { ...slice, workspaceOf: (agentId) => following.get(agentId) };
  });
}

/** Every Manager's followers the windows hold, and where each is followed now. */
export interface HeldAgentFollowers extends HeldSlice<AgentFollowersKey> {
  /** The workspace `agentId`'s followers are followed in now, whose pool row a write draws over; none where they are not followed. */
  readonly workspaceOf: (agentId: string) => string | undefined;
}

/** What one follower write asks of the follower it names, on the Manager it names: that they follow it, its machines switch set, or that they follow it no longer. */
export interface FollowerMove {
  readonly agentId: string;
  readonly userId: string;
  readonly to:
    | { readonly follows: true }
    | { readonly machines: boolean }
    | { readonly gone: true };
}

/**
 * The followers as `move` leaves them: its follower added at `at` where they
 * did not follow it, switched where they do, or gone. Note that a switch of
 * someone who follows it no longer leaves them out, since the service
 * refuses it, and that the owner never moves, since the service refuses
 * that too.
 */
function moved(move: FollowerMove, at: number): FieldChange<FollowersRow> {
  return (row) => {
    const was = row.followers.find((each) => each.userId === move.userId);

    if (was?.owner === true) return {};

    if ("gone" in move.to) {
      return was === undefined
        ? {}
        : { followers: row.followers.filter((each) => each.userId !== move.userId) };
    }

    if ("machines" in move.to) {
      const { machines } = move.to;

      return was === undefined
        ? {}
        : {
            followers: row.followers.map((each) =>
              each.userId === move.userId ? { ...each, machines } : each,
            ),
          };
    }

    return was === undefined
      ? {
          followers: [
            ...row.followers,
            { userId: move.userId, owner: false, machines: false, followedAt: at },
          ],
        }
      : {};
  };
}

/**
 * A follower write drawn over its Manager's followers at once (`moved`),
 * sent as `send` asks: a write the service took answers the transaction
 * it was written in, which the read is waited on; a refusal takes it back.
 */
export function followerWrite<Input>(
  move: (input: Input) => FollowerMove,
  send: (input: Input) => Effect.Effect<AgentFollowersAnswerView>,
  now: () => number,
): WriteDeclaration<FollowersRow, FieldChange<FollowersRow>, Input, AgentFollowersAnswerView> {
  return {
    kind: AGENT_FOLLOWERS,
    keys: (input) => [move(input).agentId],
    change: (input) => moved(move(input), now()),
    send: (input) =>
      Effect.map(
        send(input),
        (
          answer,
        ):
          | Written<FieldChange<FollowersRow>, AgentFollowersAnswerView>
          | Refused<AgentFollowersAnswerView> =>
          "failure" in answer ? { refused: answer } : { answer, txid: answer.txid },
      ),
  };
}
