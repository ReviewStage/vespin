import { orderedLiveParts } from "@repo/features/live-read";
import type { LIVE_READ } from "@repo/features/live-wire";
import type {
  TasksWorkspaceInvitationCancelParams,
  TasksWorkspaceInviteParams,
} from "@repo/features/tasks-view";
import {
  INVITATION_EXPIRES_IN_MS,
  type WorkspaceInvitation,
} from "@repo/features/workspace-invitation-wire";
import {
  nextInvitationExpiry,
  pendingInvitationsOf,
  WORKSPACE_INVITATIONS_READ,
  type WorkspaceInvitationsLiveAnswer,
} from "@repo/features/workspace-live";
import {
  type EntityPool,
  ephemeral,
  type FieldChange,
  fieldKind,
  type HeldRows,
  NOT_KEPT,
  type Refused,
  ROW_GONE,
  type WriteDeclaration,
  type Written,
} from "@repo/sync";
import { Effect, Equal, MutableHashMap, Option, Schema, type Scope } from "effect";
import {
  type AppWorkspaceInvitation,
  type AppWorkspaceInvitations,
  NO_KEYS_HELD,
} from "./app-state.js";
import { KEPT_LIST } from "./kept-lists.js";
import {
  type CarriedWaits,
  carriedWaits,
  drawnAtEdges,
  type HeldAnswers,
  type HeldSlice,
  heldSlice,
} from "./live-collection.js";
import { firstRead, followTakingRows, type LiveFailure, restarting } from "./live-follow.js";

type InvitationRow = (typeof WORKSPACE_INVITATIONS_READ.rows.Type)["invitations"][number];

interface PooledInvitation extends InvitationRow {
  readonly workspaceId: string;
  readonly sending?: true;
}

const WORKSPACE_INVITATION = fieldKind((row: PooledInvitation) => row.id);

const keptInvitationsSchema = Schema.Struct({ origin: Schema.String });

type KeptInvitations = typeof keptInvitationsSchema.Type;

const decodeKept = Schema.decodeUnknownOption(keptInvitationsSchema);

type InvitationCanceled<Answer> = { readonly answer: Answer } | { readonly refused: Answer };

export interface WorkspaceInvitationsDependencies {
  readonly gate: () => boolean;
  readonly seal: (
    workspaceId: string,
  ) => (
    poll: boolean,
    after?: string,
  ) => Effect.Effect<WorkspaceInvitationsLiveAnswer | LiveFailure>;
  readonly tell: (held: AppWorkspaceInvitations) => void;
  readonly pool: EntityPool;
}

export interface WorkspaceInvitationsReads {
  readonly held: HeldSlice<string>;
  readonly cancel: <Answer>(
    send: (
      cancel: TasksWorkspaceInvitationCancelParams,
    ) => Effect.Effect<InvitationCanceled<Answer>>,
  ) => WriteDeclaration<
    PooledInvitation,
    FieldChange<PooledInvitation>,
    TasksWorkspaceInvitationCancelParams,
    Answer
  >;
  readonly made: (workspaceId: string, made: WorkspaceInvitation) => Effect.Effect<void>;
  readonly invite: <Answer>(
    send: (invite: TasksWorkspaceInviteParams) => Effect.Effect<InvitationMade<Answer>>,
  ) => WriteDeclaration<PooledInvitation, FieldChange<PooledInvitation>, InvitationAsked, Answer>;
}

interface InvitationAsked extends TasksWorkspaceInviteParams {
  readonly drawnId: string;
  readonly askedAt: number;
}

type InvitationMade<Answer> =
  | { readonly answer: Answer; readonly made: WorkspaceInvitation }
  | { readonly refused: Answer };

function rowOfInvitation(workspaceId: string, made: WorkspaceInvitation): PooledInvitation {
  return {
    workspaceId,
    id: made.id,
    email: made.email,
    role: made.role,
    expiresAt: Date.parse(made.expiresAt),
  };
}

function sendingMarked(
  pending: readonly WorkspaceInvitation[],
  rows: readonly PooledInvitation[],
): readonly AppWorkspaceInvitation[] {
  const sending = new Set(rows.flatMap((row) => (row.sending === true ? [row.id] : [])));

  return sending.size === 0
    ? pending
    : pending.map((one) => (sending.has(one.id) ? { ...one, sending: true } : one));
}

function followInvitations(
  workspaceId: string,
  answers: HeldAnswers<readonly AppWorkspaceInvitation[]>,
  dependencies: Pick<WorkspaceInvitationsDependencies, "seal" | "pool"> & {
    readonly stand: (
      waits: CarriedWaits<PooledInvitation>,
    ) => Effect.Effect<void, never, Scope.Scope>;
  },
): Effect.Effect<void> {
  return Effect.scoped(
    Effect.gen(function* () {
      let open = true;
      let origin: string | undefined;
      let told: readonly AppWorkspaceInvitation[] | undefined;

      const drawn = yield* drawnAtEdges((now) => {
        if (origin === undefined || !open) return undefined;
        const rows = { invitations: invitations.rows() };

        const pending = sendingMarked(
          pendingInvitationsOf(orderedLiveParts(WORKSPACE_INVITATIONS_READ, rows), origin, now),
          rows.invitations,
        );

        if (told === undefined || !Equal.equals(told, pending)) {
          told = pending;
          answers.answered(pending);
        }

        return nextInvitationExpiry(rows, now);
      });

      const invitations: HeldRows<PooledInvitation> = yield* dependencies.pool.stand(
        WORKSPACE_INVITATION,
        {
          redraw: () => drawn,
          confirmation: () => undefined,
          adopts: (row) => row.workspaceId === workspaceId,
          kept: { ...KEPT_LIST.INVITATIONS, workspace: workspaceId },
        },
      );

      const waits = yield* carriedWaits(() => invitations.synced());
      yield* dependencies.stand(waits);
      origin = Option.getOrUndefined(decodeKept(invitations.stored))?.origin;
      yield* drawn;

      yield* Effect.addFinalizer(() =>
        Effect.sync(() => {
          open = false;
        }),
      );
      const seal = dependencies.seal(workspaceId);

      const attempt = Effect.gen(function* () {
        const first = yield* firstRead(seal(false));

        if ("failure" in first) {
          answers.unanswered(first.cause);

          return first.gone !== true;
        }

        const firstOrigin = first.peek().origin;

        yield* followTakingRows(
          { poll: (after) => seal(true, after) },
          first,
          WORKSPACE_INVITATIONS_READ.rows,
          (rows) =>
            Effect.gen(function* () {
              yield* invitations.answer(
                rows.invitations.map((row) => ({ workspaceId, ...row })),
                { cursor: { origin: firstOrigin } satisfies KeptInvitations },
              );
              origin = firstOrigin;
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

export function workspaceInvitationsReads(
  dependencies: WorkspaceInvitationsDependencies,
): Effect.Effect<WorkspaceInvitationsReads, never, Scope.Scope> {
  return Effect.gen(function* () {
    const standing = MutableHashMap.empty<string, CarriedWaits<PooledInvitation>>();

    const stand = (workspaceId: string) => (waits: CarriedWaits<PooledInvitation>) =>
      Effect.acquireRelease(
        Effect.sync(() => MutableHashMap.set(standing, workspaceId, waits)),
        () =>
          Effect.sync(() => {
            if (Option.getOrUndefined(MutableHashMap.get(standing, workspaceId)) === waits) {
              MutableHashMap.remove(standing, workspaceId);
            }
          }),
      );

    const held = yield* heldSlice<typeof LIVE_READ.WORKSPACE_INVITATIONS, string>({
      kept: ephemeral(NOT_KEPT.POOL),
      empty: NO_KEYS_HELD,
      path: (workspaceId) => [workspaceId],
      gate: dependencies.gate,
      tell: dependencies.tell,
      follow: (workspaceId, answers) =>
        followInvitations(workspaceId, answers, {
          seal: dependencies.seal,
          pool: dependencies.pool,
          stand: stand(workspaceId),
        }),
    });

    const carried = (workspaceId: string, until: (rows: readonly PooledInvitation[]) => boolean) =>
      Effect.suspend(() => {
        const waits = Option.getOrUndefined(MutableHashMap.get(standing, workspaceId));

        return waits === undefined ? Effect.void : waits.carried(until);
      });

    const cancel = <Answer>(
      send: (
        cancel: TasksWorkspaceInvitationCancelParams,
      ) => Effect.Effect<InvitationCanceled<Answer>>,
    ): WriteDeclaration<
      PooledInvitation,
      FieldChange<PooledInvitation>,
      TasksWorkspaceInvitationCancelParams,
      Answer
    > => ({
      kind: WORKSPACE_INVITATION,
      keys: ({ invitationId }) => [invitationId],
      change: () => () => ROW_GONE,
      send: (input) =>
        Effect.map(
          send(input),
          (sent): Written<FieldChange<PooledInvitation>, Answer> | Refused<Answer> =>
            "refused" in sent
              ? sent
              : {
                  answer: sent.answer,
                  txid: undefined,
                  carried: carried(input.workspaceId, (rows) =>
                    rows.every((row) => row.id !== input.invitationId),
                  ),
                },
        ),
    });

    const made = (workspaceId: string, invitation: WorkspaceInvitation) =>
      dependencies.pool.write(
        {
          kind: WORKSPACE_INVITATION,
          keys: () => [invitation.id],
          change: () => ({ made: rowOfInvitation(workspaceId, invitation) }),
          send: () =>
            Effect.succeed({
              answer: undefined,
              txid: undefined,
              carried: carried(workspaceId, (rows) => rows.some((row) => row.id === invitation.id)),
            }),
        },
        undefined,
      );

    const invite = <Answer>(
      send: (invite: TasksWorkspaceInviteParams) => Effect.Effect<InvitationMade<Answer>>,
    ): WriteDeclaration<
      PooledInvitation,
      FieldChange<PooledInvitation>,
      InvitationAsked,
      Answer
    > => ({
      kind: WORKSPACE_INVITATION,
      keys: ({ drawnId }) => [drawnId],
      change: ({ workspaceId, drawnId, email, role, askedAt }) => ({
        made: {
          workspaceId,
          id: drawnId,
          email,
          role,
          expiresAt: askedAt + INVITATION_EXPIRES_IN_MS,
          sending: true,
        },
      }),
      send: ({ workspaceId, email, role }) =>
        Effect.gen(function* () {
          const sent = yield* send({ workspaceId, email, role });

          if ("refused" in sent) return sent;
          yield* made(workspaceId, sent.made);

          return {
            answer: sent.answer,
            txid: undefined,
            taken: () => ROW_GONE,
          };
        }),
    });

    return { held, cancel, made, invite };
  });
}
