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
  firstRead,
  followTakingRows,
  type LiveFailure,
  restarting,
  type SyncStanding,
  syncIdOf,
} from "./live-follow.js";

type PeopleRows = typeof WORKSPACE_MEMBERS_READ.rows.Type;

type MemberRow = PeopleRows["members"][number];

type FormerRow = PeopleRows["former"][number];

const WORKSPACE_MEMBER = fieldKind((row: MemberRow) => row.id);

function formerKind(): RowKind<FormerRow, FieldChange<FormerRow>> {
  return fieldKind((row: FormerRow) => row.userId);
}

const peopleKeptSchema = Schema.Struct({ at: Schema.String });

const decodeKept = Schema.decodeUnknownOption(peopleKeptSchema);

const WHOLE_EVERY = Duration.minutes(5);

export type MemberMoved =
  | { readonly userId: string; readonly role: WorkspaceRole }
  | { readonly userId: string; readonly gone: true };

export type MemberWritten<Answer> =
  | { readonly answer: Answer; readonly moved: readonly MemberMoved[] }
  | { readonly refused: Answer };

interface MemberWrite<Input, Answer> {
  readonly workspaceId: (input: Input) => string;
  readonly moves: (input: Input) => readonly MemberMoved[];
  readonly send: (input: Input) => Effect.Effect<MemberWritten<Answer>>;
}

export interface WorkspaceMembersDependencies {
  readonly gate: () => boolean;
  readonly seal: (
    workspaceId: string,
  ) => (
    poll: boolean,
    after?: string,
    sync?: string,
  ) => Effect.Effect<WorkspaceMembersLiveAnswer | LiveFailure>;
  readonly tell: (held: AppWorkspaceMembers) => void;
  readonly pool: EntityPool;
}

export interface WorkspaceMembersReads {
  readonly held: HeldSlice<string>;
  readonly write: <Input, Answer>(
    declared: MemberWrite<Input, Answer>,
  ) => WriteDeclaration<MemberRow, FieldChange<MemberRow>, Input, Answer>;
  readonly moved: (workspaceId: string, moves: readonly MemberMoved[]) => Effect.Effect<void>;
}

interface StandingPeople {
  readonly members: HeldRows<MemberRow>;
  readonly waits: CarriedWaits<MemberRow>;
}

function carries(members: readonly MemberRow[], move: MemberMoved): boolean {
  const row = members.find((each) => each.userId === move.userId);

  return "gone" in move ? row === undefined : row !== undefined && roleOf(row.role) === move.role;
}

function movedMember(moves: readonly MemberMoved[]): FieldChange<MemberRow> {
  return (row) => {
    const move = moves.find((each) => each.userId === row.userId);

    if (move === undefined || carries([row], move)) return {};

    return "gone" in move ? ROW_GONE : { role: move.role };
  };
}

interface KeptPeople {
  readonly drawn: boolean;
  readonly at: string | undefined;
}

function keptStanding(members: HeldRows<MemberRow>, former: HeldRows<FormerRow>): KeptPeople {
  const drawn = members.loaded && former.loaded;

  const membersAt = Option.getOrUndefined(decodeKept(members.stored))?.at;
  const formerAt = Option.getOrUndefined(decodeKept(former.stored))?.at;

  return { drawn, at: drawn && membersAt === formerAt ? membersAt : undefined };
}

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

function followPeople(
  workspaceId: string,
  answers: HeldAnswers<WorkspaceMembersAnswer>,
  dependencies: Pick<WorkspaceMembersDependencies, "seal" | "pool"> & {
    readonly stand: (people: StandingPeople) => Effect.Effect<void, never, Scope.Scope>;
    readonly former: RowKind<FormerRow, FieldChange<FormerRow>>;
  },
): Effect.Effect<void> {
  return Effect.scoped(
    Effect.gen(function* () {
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
      answered = kept.drawn;
      yield* drawn;

      yield* Effect.addFinalizer(() =>
        Effect.sync(() => {
          open = false;
        }),
      );
      const seal = dependencies.seal(workspaceId);
      let wholeAt = 0;

      const attempt = Effect.gen(function* () {
        wholeAt = (yield* Clock.currentTimeMillis) + Duration.toMillis(WHOLE_EVERY);

        const sync = kept.at ?? "";
        const first = yield* firstRead(seal(false, undefined, sync));

        if ("failure" in first) {
          if (answered && first.gone === true && first.failure !== LIVE_SIGNED_OUT.failure) {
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
            poll: (after, _cursor, sync) =>
              Effect.flatMap(Clock.currentTimeMillis, (now) => {
                if (sync === undefined) return seal(true, after, undefined);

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

export function workspaceMembersReads(
  dependencies: WorkspaceMembersDependencies,
): Effect.Effect<WorkspaceMembersReads, never, Scope.Scope> {
  return Effect.gen(function* () {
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
          stand: stand(workspaceId),
          former: formerOf(workspaceId),
        }),
    });

    const memberships = (workspaceId: string, moves: readonly MemberMoved[]) => {
      const people = Option.getOrUndefined(MutableHashMap.get(standing, workspaceId));

      return (people?.members.rows() ?? []).flatMap((row) =>
        moves.some((move) => move.userId === row.userId) ? [row.id] : [],
      );
    };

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
