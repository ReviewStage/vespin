/**
 * workspace-members-read.ts -- each workspace's people the windows draw, followed by the host over the service's held poll into the sync engine's pool and told on app state, and a member write drawn over them the moment it is asked.
 *
 * A window holds a workspace's people while it draws them (`heldSlice`),
 * and the host keeps the few let go latest followed, so a surface drawn
 * again draws them from where they stand; every held workspace is told on
 * the one slice the windows draw (`LIVE_READ.WORKSPACE_MEMBERS`). Each
 * member is a row of the pool (`@repo/sync`) by their membership, which
 * names one account in one workspace, and each who the workspace's work
 * names but left a row by their account, whose name and picture are the
 * same in every workspace; the workspace's people are built from both as
 * the held read built them (`workspaceMembersOfLiveRows`), told only where
 * they moved. The pool holds the rows from the read's start, before its
 * first answer, and through each seal again.
 *
 * With Instant surfaces on in the workspace (`instant`) the read is
 * followed by sync id, so a change to one member moves that member's row
 * alone, and the follow starts past the sync id its kept rows were read at;
 * off, every answer is whole, as before. Kept rows that do not read as
 * today's rows are neither drawn nor read past: the read is asked whole,
 * as it is again every `WHOLE_EVERY`, since some writes that move who left
 * reach no delta.
 *
 * A role change and a removal are writes the pool draws over the member at
 * once (`write`); a handover's and a leave's are drawn once the service
 * answers them (`moved`), since each changes what the account reaches.
 * None answers a transaction, since they go through the service's accounts
 * rather than a statement of its own, so each stands until the read's own
 * rows carry what the service answered (`Written.carried`), and a poll read
 * before the write and answered after it never puts back what the write
 * changed. A refused write is taken back.
 */

import { type LIVE_READ, LIVE_SIGNED_OUT } from "@repo/features/live-wire";
import {
  WORKSPACE_MEMBERS_READ,
  type WorkspaceMembersLiveAnswer,
  workspaceMembersOfLiveRows,
} from "@repo/features/workspace-live";
import {
  roleOf,
  type WorkspaceMembersAnswer,
  type WorkspaceRole,
} from "@repo/features/workspace-wire";
import {
  type Answered,
  type EntityPool,
  ephemeral,
  type FieldChange,
  fieldKind,
  type HeldRows,
  NOT_KEPT,
  type Refused,
  ROW_GONE,
  type RowKind,
  type WriteDeclaration,
  type Written,
} from "@repo/sync";
import { Clock, Duration, Effect, Equal, MutableHashMap, Option, Schema, type Scope } from "effect";
import { type AppWorkspaceMembers, NO_KEYS_HELD } from "./app-state.js";
import { KEPT_LIST } from "./kept-lists.js";
import {
  type CarriedWaits,
  carriedWaits,
  type HeldAnswers,
  type HeldSlice,
  heldSlice,
} from "./live-collection.js";
import {
  followTakingRows,
  type LiveFailure,
  restarting,
  type SyncStanding,
  syncIdOf,
} from "./live-follow.js";

/** The people's rows as the read's statement answers them: each member's, the plugin's role text among it, and who left. */
type PeopleRows = typeof WORKSPACE_MEMBERS_READ.rows.Type;

/** A member's row as the read's statement answers it, keyed by their membership. */
type MemberRow = PeopleRows["members"][number];

/** One who left's row as the read's statement answers it, keyed by their account. */
type FormerRow = PeopleRows["former"][number];

/** A workspace's member as the pool holds them, by their membership, every member write a change of them. */
const WORKSPACE_MEMBER = fieldKind((row: MemberRow) => row.id);

/**
 * One a workspace's work names but who left, as the pool holds them, by
 * their account: a kind of its own for each workspace (`formerKind`), since
 * the same account may have left two, and a snapshot of one read before a
 * rename must never land over the other's newer row.
 */
function formerKind(): RowKind<FormerRow, FieldChange<FormerRow>> {
  return fieldKind((row: FormerRow) => row.userId);
}

/** What is kept beside a workspace's people: the sync id they were read at, which a follow by sync id reads past. */
const peopleKeptSchema = Schema.Struct({ at: Schema.String });

const decodeKept = Schema.decodeUnknownOption(peopleKeptSchema);

/**
 * How long a follow by sync id reads past its ids before it asks the
 * people whole again. Note that a write to the workspace's work (a task,
 * an agent, an automation, an answer, a description's revision) can take a
 * former member's last work away, and a former member can rename
 * themselves, and none of it names the people's topic, so no delta carries
 * it: a whole answer at most this often bounds how long who left can stand
 * stale, as the snapshot's hold's end bounded it before, at a fraction of
 * its reads.
 */
const WHOLE_EVERY = Duration.minutes(5);

/** What one member write makes of one member: the role they now hold, or that they are gone from the workspace. */
export type MemberMoved =
  | { readonly userId: string; readonly role: WorkspaceRole }
  | { readonly userId: string; readonly gone: true };

/** What a member write's service answered: the caller's answer and what it says of the members the write names, or the caller's answer for a refusal. */
export type MemberWritten<Answer> =
  | { readonly answer: Answer; readonly moved: readonly MemberMoved[] }
  | { readonly refused: Answer };

/** One kind of member write, as its client declares it: the workspace it writes, what it makes of the members, and how it is sent. */
interface MemberWrite<Input, Answer> {
  readonly workspaceId: (input: Input) => string;
  readonly moves: (input: Input) => readonly MemberMoved[];
  readonly send: (input: Input) => Effect.Effect<MemberWritten<Answer>>;
}

export interface WorkspaceMembersDependencies {
  /** Whether the account gate stands open, so a follow may read. */
  readonly gate: () => boolean;
  /**
   * One workspace's people sealed for following, or polled past `after`, for
   * the account one follow starts for, past `sync` where it names one, or
   * whole with the sync id to read past next where it names `""`; why not,
   * `gone` where the account no longer reaches them.
   */
  readonly seal: (
    workspaceId: string,
  ) => (
    poll: boolean,
    after?: string,
    sync?: string,
  ) => Effect.Effect<WorkspaceMembersLiveAnswer | LiveFailure>;
  readonly tell: (held: AppWorkspaceMembers) => void;
  /** The sync engine's pool, which each held workspace's people stand in while it is followed. */
  readonly pool: EntityPool;
  /** Whether Instant surfaces stand on in the workspace, so its people are followed by sync id. */
  readonly instant: (workspaceId: string) => boolean;
}

/** The workspaces' people the windows hold, and the member writes drawn over them. */
export interface WorkspaceMembersReads {
  readonly held: HeldSlice<string>;
  /** `declared` as a write the pool draws over the workspace's members at once, standing until the read carries what the service answered. */
  readonly write: <Input, Answer>(
    declared: MemberWrite<Input, Answer>,
  ) => WriteDeclaration<MemberRow, FieldChange<MemberRow>, Input, Answer>;
  /** Draws what a write the service answered says of each member over the workspace's people, until the read carries every one; answers once it is drawn. */
  readonly moved: (workspaceId: string, moves: readonly MemberMoved[]) => Effect.Effect<void>;
}

/** A held workspace's follow as a write reads it: its members' rows, and its waits on what its read carries. */
interface StandingPeople {
  readonly members: HeldRows<MemberRow>;
  readonly waits: CarriedWaits<MemberRow>;
}

/** Whether `members` carry what `move` says of its member. */
function carries(members: readonly MemberRow[], move: MemberMoved): boolean {
  const row = members.find((each) => each.userId === move.userId);

  return "gone" in move ? row === undefined : row !== undefined && roleOf(row.role) === move.role;
}

/**
 * A member as `moves` leave them: gone where a move takes them out, and a
 * role drawn as its own name, which `roleOf` reads back as that role, as it
 * reads the plugin's list of roles. Note that a member already carrying a
 * move is left as the read answered them, so a change the read carries
 * moves nothing.
 */
function movedMember(moves: readonly MemberMoved[]): FieldChange<MemberRow> {
  return (row) => {
    const move = moves.find((each) => each.userId === row.userId);

    if (move === undefined || carries([row], move)) return {};

    return "gone" in move ? ROW_GONE : { role: move.role };
  };
}

/** Where the kept people stand: whether they are drawn, and the sync id a follow reads past. */
interface KeptPeople {
  readonly drawn: boolean;
  readonly at: string | undefined;
}

/**
 * Where the kept people stand, as a follow starts on them: drawn only where
 * both lists were kept and every row of them read as today's (`row`), and
 * read past the sync id both were kept at, where they were kept at one;
 * none where they were not.
 */
function keptStanding(members: HeldRows<MemberRow>, former: HeldRows<FormerRow>): KeptPeople {
  const drawn = members.loaded && former.loaded;

  const membersAt = Option.getOrUndefined(decodeKept(members.stored))?.at;
  const formerAt = Option.getOrUndefined(decodeKept(former.stored))?.at;

  return { drawn, at: drawn && membersAt === formerAt ? membersAt : undefined };
}

/** How an answer stands for the pool: past a sync id, the keys the part lets go, every other it held standing; whole otherwise; with the sync id it was read at, kept as its cursor. */
function answeredAs(
  standing: SyncStanding | undefined,
  gone: readonly string[] | undefined,
): Answered {
  const at = syncIdOf(standing);

  const sinceAt = {
    ...(at === undefined ? undefined : { at }),
    cursor: standing === undefined ? undefined : { at: standing.next },
  };

  return standing?.past === undefined ? sinceAt : { gone: gone ?? [], ...sinceAt };
}

/**
 * One workspace's people followed until let go, standing in the pool from
 * the start, each change told through `answers` once its first rows land,
 * and its members and waits on what the read carries handed to `stand`
 * while it stands. One the account does not reach is told unanswered and
 * followed no longer; a seal the service did not answer is told unanswered,
 * and it, or a follow that stopped, is sealed again after `LIVE_RESTART`.
 */
function followPeople(
  workspaceId: string,
  answers: HeldAnswers<WorkspaceMembersAnswer>,
  dependencies: Pick<WorkspaceMembersDependencies, "seal" | "pool" | "instant"> & {
    readonly stand: (people: StandingPeople) => Effect.Effect<void, never, Scope.Scope>;
    /** The workspace's own kind its former members stand on. */
    readonly former: RowKind<FormerRow, FieldChange<FormerRow>>;
  },
): Effect.Effect<void> {
  return Effect.scoped(
    Effect.gen(function* () {
      // Note that nothing is told before the read first answers, nor once the scope closes, so a write let go with the follow puts nothing back.
      let answered = false;
      let open = true;
      let told: WorkspaceMembersAnswer | undefined;

      const drawn = Effect.sync(() => {
        if (!answered || !open) return;

        const shown = workspaceMembersOfLiveRows({
          members: members.rows(),
          former: former.rows(),
        });

        if (told !== undefined && Equal.equals(told, shown)) return;
        told = shown;
        answers.answered(shown);
      });

      const members: HeldRows<MemberRow> = yield* dependencies.pool.stand(WORKSPACE_MEMBER, {
        redraw: () => drawn,
        // Note that no member write answers a transaction, so the read hands no wait and each write waits on its rows (`carried`).
        confirmation: () => undefined,
        kept: {
          ...KEPT_LIST.MEMBERS,
          workspace: workspaceId,
          row: WORKSPACE_MEMBERS_READ.parts.members.row,
        },
      });

      const former: HeldRows<FormerRow> = yield* dependencies.pool.stand(dependencies.former, {
        redraw: () => drawn,
        confirmation: () => undefined,
        kept: {
          ...KEPT_LIST.FORMER,
          workspace: workspaceId,
          row: WORKSPACE_MEMBERS_READ.parts.former.row,
        },
      });

      const waits = yield* carriedWaits(() => members.synced());
      yield* dependencies.stand({ members, waits });
      const kept = keptStanding(members, former);
      // Note that the people the local database held are drawn as the service last answered them, until the read answers anew.
      answered = kept.drawn;
      yield* drawn;

      yield* Effect.addFinalizer(() =>
        Effect.sync(() => {
          open = false;
        }),
      );
      const seal = dependencies.seal(workspaceId);
      /** When the people are next asked whole by a follow by sync id: `WHOLE_EVERY` past its start or its last whole answer. */
      let wholeAt = 0;
      /** Whether the people were ever read past a sync id, this follow or the one their kept copy was read at: what a delta withholds from a reader who left is then let go here, whatever the experiment reads once the workspace has left the account's list. */
      let byDelta = kept.at !== undefined;

      const attempt = Effect.gen(function* () {
        wholeAt = (yield* Clock.currentTimeMillis) + Duration.toMillis(WHOLE_EVERY);

        // Note that a follow by sync id starts past the id the kept rows were read at, and whole where none stands; off, it names none, so each answer is whole as before.
        const sync = dependencies.instant(workspaceId) ? (kept.at ?? "") : undefined;

        if (sync !== undefined) byDelta = true;
        const first = yield* seal(false, undefined, sync);

        if ("failure" in first) {
          // Note that a workspace the account no longer reaches lets the people a follow by sync id drew go, kept copy and sync id too, as a snapshot answered with none of them did, since a delta withholds what moved from a reader who left (`withheldUnreached`); a sign-out keeps them for the account's next session, and a follow that never read by sync id stands on a refusal as before.
          if (
            answered &&
            byDelta &&
            first.gone === true &&
            first.failure !== LIVE_SIGNED_OUT.failure
          ) {
            yield* members.answer([], {});
            yield* former.answer([], {});
            answered = true;
            yield* waits.answered;
            yield* drawn;
          }

          answers.unanswered(first.cause);

          return first.gone !== true;
        }

        yield* followTakingRows(
          {
            // Note that a sync id asked past once `WHOLE_EVERY` has run is asked whole instead, with the id to read past next, and none is named once Instant surfaces goes off, so each answer is whole as before.
            poll: (after, _cursor, sync) =>
              Effect.flatMap(Clock.currentTimeMillis, (now) => {
                if (sync === undefined || !dependencies.instant(workspaceId))
                  return seal(true, after, undefined);

                return seal(true, after, now >= wholeAt ? "" : sync);
              }),
          },
          first,
          WORKSPACE_MEMBERS_READ.rows,
          (rows, standing, read) =>
            Effect.gen(function* () {
              if (standing?.past === undefined) {
                wholeAt = (yield* Clock.currentTimeMillis) + Duration.toMillis(WHOLE_EVERY);
              }

              yield* members.answer(rows.members, answeredAs(standing, read.queries.members.gone));
              yield* former.answer(rows.former, answeredAs(standing, read.queries.former.gone));
              answered = true;
              yield* waits.answered;
              yield* drawn;
            }),
        ).pipe(Effect.ignore);

        return true;
      });

      yield* restarting(attempt);
    }),
  );
}

/**
 * The held lifetime over every workspace's people (`heldSlice`), told on
 * the members' slice as each read moves, and the writes drawn over them.
 */
export function workspaceMembersReads(
  dependencies: WorkspaceMembersDependencies,
): Effect.Effect<WorkspaceMembersReads, never, Scope.Scope> {
  return Effect.gen(function* () {
    /** Each held workspace's members and waits on what its read carries, while its follow stands. */
    const standing = MutableHashMap.empty<string, StandingPeople>();

    const stand = (workspaceId: string) => (people: StandingPeople) =>
      Effect.acquireRelease(
        Effect.sync(() => MutableHashMap.set(standing, workspaceId, people)),
        () =>
          Effect.sync(() => {
            if (Option.getOrUndefined(MutableHashMap.get(standing, workspaceId)) === people) {
              MutableHashMap.remove(standing, workspaceId);
            }
          }),
      );

    /** Each workspace's kind its former members stand on, made as it is first followed, for as long as the reads stand. */
    const formerKinds = MutableHashMap.empty<string, RowKind<FormerRow, FieldChange<FormerRow>>>();

    const formerOf = (workspaceId: string) =>
      Option.getOrElse(MutableHashMap.get(formerKinds, workspaceId), () => {
        const kind = formerKind();
        MutableHashMap.set(formerKinds, workspaceId, kind);

        return kind;
      });

    const held = yield* heldSlice<typeof LIVE_READ.WORKSPACE_MEMBERS, string>({
      kept: ephemeral(NOT_KEPT.POOL),
      empty: NO_KEYS_HELD,
      path: (workspaceId) => [workspaceId],
      gate: dependencies.gate,
      tell: dependencies.tell,
      follow: (workspaceId, answers) =>
        followPeople(workspaceId, answers, {
          seal: dependencies.seal,
          pool: dependencies.pool,
          instant: dependencies.instant,
          stand: stand(workspaceId),
          former: formerOf(workspaceId),
        }),
    });

    /** The memberships of the members `moves` names in the workspace, as its read shows them; none where no read stands for it. */
    const memberships = (workspaceId: string, moves: readonly MemberMoved[]) => {
      const people = Option.getOrUndefined(MutableHashMap.get(standing, workspaceId));

      return (people?.members.rows() ?? []).flatMap((row) =>
        moves.some((move) => move.userId === row.userId) ? [row.id] : [],
      );
    };

    /** Waits until the workspace's read carries every one of `moves`, at once where no read stands for it. */
    const carried = (workspaceId: string, moves: readonly MemberMoved[]) =>
      Effect.suspend(() => {
        const people = Option.getOrUndefined(MutableHashMap.get(standing, workspaceId));

        if (people === undefined) return Effect.void;

        return people.waits.carried((rows) => moves.every((move) => carries(rows, move)));
      });

    const write = <Input, Answer>(
      declared: MemberWrite<Input, Answer>,
    ): WriteDeclaration<MemberRow, FieldChange<MemberRow>, Input, Answer> => ({
      kind: WORKSPACE_MEMBER,
      keys: (input) => memberships(declared.workspaceId(input), declared.moves(input)),
      change: (input) => movedMember(declared.moves(input)),
      send: (input) =>
        Effect.map(
          declared.send(input),
          (sent): Written<FieldChange<MemberRow>, Answer> | Refused<Answer> =>
            "refused" in sent
              ? sent
              : {
                  answer: sent.answer,
                  txid: undefined,
                  taken: movedMember(sent.moved),
                  carried: carried(declared.workspaceId(input), sent.moved),
                },
        ),
    });

    const moved = (workspaceId: string, moves: readonly MemberMoved[]) =>
      dependencies.pool.write(
        write<undefined, undefined>({
          workspaceId: () => workspaceId,
          moves: () => moves,
          send: () => Effect.succeed({ answer: undefined, moved: moves }),
        }),
        undefined,
      );

    return { held, write, moved };
  });
}
