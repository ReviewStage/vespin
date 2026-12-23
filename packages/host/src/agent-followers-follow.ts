import {
  AGENT_FOLLOWERS_READ,
  type AgentFollowersLiveAnswer,
} from "@repo/features/agent-followers-live";
import {
  AGENT_FOLLOWER_FAILURE,
  type AgentFollowersAnswerView,
} from "@repo/features/agent-followers-view";
import type { AgentFollowerWire } from "@repo/features/agent-followers-wire";
import { refusedFacts } from "@repo/features/failure-facts";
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
import { type HeldKept, type HeldKeptStore, keptHeld, keptWhile, NOT_STORED } from "./held-kept.js";
import { type HeldAnswers, type HeldSlice, heldSlice } from "./live-collection.js";
import {
  confirmWrite,
  firstRead,
  followTakingRows,
  LIVE_GONE,
  restarting,
  type TxWait,
} from "./live-follow.js";
import type { LiveReadUnanswered } from "./live-read-follow.js";

const followerRowSchema = Schema.Struct({
  userId: Schema.String,
  owner: Schema.Boolean,
  machines: Schema.Boolean,
  followedAt: Schema.Number,
});

type FollowerRow = typeof followerRowSchema.Type;

interface FollowersRow {
  readonly agentId: string;
  readonly followers: readonly FollowerRow[];
}

const AGENT_FOLLOWERS = fieldKind((row: FollowersRow) => row.agentId);

const heldFollowersSchema = Schema.Struct({
  followers: Schema.Array(
    Schema.Struct({ agentId: Schema.String, followers: Schema.Array(followerRowSchema) }),
  ),
});

type ReadRows = typeof AGENT_FOLLOWERS_READ.rows.Type;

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
    Schema.annotate({ title: AGENT_FOLLOWERS_READ.name }),
  );
}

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

export class AgentFollowersKey extends Data.Class<{
  readonly workspaceId: string;
  readonly agentId: string;
}> {}

const KEPT_MANAGERS = 20;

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

function rowOf(agentId: string, followers: readonly AgentFollowerWire[]): FollowersRow {
  return { agentId, followers: followers.map((each, at) => ({ ...each, followedAt: at })) };
}

export interface AgentFollowersDependencies {
  readonly seal: (
    agentId: string,
    userId: string,
    poll: boolean,
    after?: string,
  ) => Effect.Effect<AgentFollowersLiveAnswer | LiveReadUnanswered>;
  readonly accountId: () => string | undefined;
  readonly gate: () => boolean;
  readonly pool: EntityPool;
  readonly tell: (held: AppAgentFollowers) => void;
  readonly held?: HeldKeptStore | undefined;
  readonly reachesWorkspace: (workspaceId: string) => boolean;
}

function followFollowers(
  dependencies: Pick<AgentFollowersDependencies, "seal" | "accountId" | "pool">,
  { agentId }: AgentFollowersKey,
  answers: HeldAnswers<readonly AgentFollowerWire[]>,
): Effect.Effect<void> {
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

      const held: HeldRows<FollowersRow> = yield* dependencies.pool.stand(AGENT_FOLLOWERS, {
        kept: ephemeral(NOT_KEPT.HOLDER),
        redraw: () => drawn,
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
        const first = yield* firstRead(seal(false));

        if ("failure" in first) {
          if (first.failure === LIVE_SIGNED_OUT.failure) return false;

          if (endsFollow(first.failure)) {
            answers.refused(refusedFacts(first.failure, first.cause));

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

        if (endedBy !== undefined && endedBy.failure !== LIVE_SIGNED_OUT.failure) {
          answers.refused(refusedFacts(endedBy.failure, endedBy.cause));
        }

        return false;
      });

      yield* restarting(attempt);
    }),
  );
}

export function heldAgentFollowers(
  dependencies: AgentFollowersDependencies,
): Effect.Effect<HeldAgentFollowers, never, Scope.Scope> {
  return Effect.gen(function* () {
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
      kept:
        dependencies.held === undefined
          ? NOT_STORED
          : keptWhile(keptFollowers(dependencies.held), (key) =>
              dependencies.reachesWorkspace(key.workspaceId),
            ),
    });

    return { ...slice, workspaceOf: (agentId) => following.get(agentId) };
  });
}

export interface HeldAgentFollowers extends HeldSlice<AgentFollowersKey> {
  readonly workspaceOf: (agentId: string) => string | undefined;
}

export interface FollowerMove {
  readonly agentId: string;
  readonly userId: string;
  readonly to:
    | { readonly follows: true }
    | { readonly machines: boolean }
    | { readonly gone: true };
}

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
