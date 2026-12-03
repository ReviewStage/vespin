/**
 * workspace-invitations-read.ts -- each workspace's pending invitations an owner's or an admin's windows draw, followed by the host over the service's held poll into the sync engine's pool and told on app state, built again as each expires, and a cancel drawn over them the moment it is asked.
 *
 * A window holds a workspace's invitations while it draws them
 * (`heldSlice`), and the host keeps the few let go latest followed, so a
 * surface drawn again draws them from where they stand; every held
 * workspace is told on the one slice the windows draw
 * (`LIVE_READ.WORKSPACE_INVITATIONS`). Each invitation is one row of the
 * pool (`@repo/sync`), by its id, as the service answers it, expired ones
 * among them, since the live statement cannot bound them by the clock; the
 * list is built from them as the held read built it
 * (`workspaceInvitationsOfLiveRows`), at the host's own instant, and built
 * again at the instant the soonest of them expires (`drawnAtEdges`), so one
 * leaves the list at its expiry with no row moving. It is told only where
 * it moved. The pool holds the rows from the read's start, before its first
 * answer, and through each seal again.
 *
 * A cancel is a write the pool draws gone over its invitation at once
 * (`cancel`); an invite's invitation is drawn once the service answers it,
 * since the service mints it and sends its mail (`made`). Neither answers a
 * transaction, since they go through the service's accounts rather than a
 * statement of its own, so each stands until the read's own rows carry it
 * (`Written.carried`), and a poll read before the write and answered after
 * it never puts back what the write changed. A refused cancel is taken
 * back.
 */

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
  WORKSPACE_INVITATIONS_READ,
  type WorkspaceInvitationsLiveAnswer,
  workspaceInvitationsOfLiveRows,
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
import { followTakingRows, type LiveFailure, restarting } from "./live-follow.js";

/** An invitation's row as the read's statement answers it: the plugin's role text, and when it expires in epoch milliseconds. */
type InvitationRow = (typeof WORKSPACE_INVITATIONS_READ.rows.Type)["invitations"][number];

/** An invitation as the pool holds it, by its id, with the workspace it invites to; `sending` while an invite drawn at once waits on the service. */
interface PooledInvitation extends InvitationRow {
  readonly workspaceId: string;
  readonly sending?: true;
}

/** A pending invitation as the pool holds it, by its id, a cancel its deletion and an invite its making. */
const WORKSPACE_INVITATION = fieldKind((row: PooledInvitation) => row.id);

/** What the local database keeps beside a workspace's invitations, as the read's cursor: the service's own origin each accept link is built on. */
const keptInvitationsSchema = Schema.Struct({ origin: Schema.String });

type KeptInvitations = typeof keptInvitationsSchema.Type;

const decodeKept = Schema.decodeUnknownOption(keptInvitationsSchema);

/** A seal the service did not answer, `gone` where the read names nothing the account reaches any more. */

/** What a cancel's service answered: the caller's answer, or the caller's answer for a refusal. */
type InvitationCanceled<Answer> = { readonly answer: Answer } | { readonly refused: Answer };

export interface WorkspaceInvitationsDependencies {
  /** Whether the account gate stands open, so a follow may read. */
  readonly gate: () => boolean;
  /**
   * One workspace's invitations sealed for following, or polled past
   * `after`, for the account one follow starts for; why not, `gone` where
   * the account no longer reaches them as an owner or an admin.
   */
  readonly seal: (
    workspaceId: string,
  ) => (
    poll: boolean,
    after?: string,
  ) => Effect.Effect<WorkspaceInvitationsLiveAnswer | LiveFailure>;
  readonly tell: (held: AppWorkspaceInvitations) => void;
  /** The sync engine's pool, which each held workspace's invitations stand in while it is followed. */
  readonly pool: EntityPool;
}

/** The workspaces' invitations the windows hold, and the invitation writes drawn over them. */
export interface WorkspaceInvitationsReads {
  readonly held: HeldSlice<string>;
  /** A cancel sent as `send` asks, its invitation drawn gone at once and standing until the read no longer carries it. */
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
  /** Draws the invitation an invite's service answered over the workspace's invitations, until the read carries it; answers once it is drawn. */
  readonly made: (workspaceId: string, made: WorkspaceInvitation) => Effect.Effect<void>;
  /**
   * An invite drawn at once as a pending invitation still sending, under the
   * id it was asked with, sent as `send` asks; the invitation the service
   * made takes its place as it answers, and a refusal takes it back.
   */
  readonly invite: <Answer>(
    send: (invite: TasksWorkspaceInviteParams) => Effect.Effect<InvitationMade<Answer>>,
  ) => WriteDeclaration<PooledInvitation, FieldChange<PooledInvitation>, InvitationAsked, Answer>;
}

/** An invite as it is drawn at once: what was asked, the id its pending row is drawn under, and when it was asked. */
interface InvitationAsked extends TasksWorkspaceInviteParams {
  readonly drawnId: string;
  readonly askedAt: number;
}

/** What an invite's service answered: the caller's answer and the invitation it made, or the caller's answer for a refusal. */
type InvitationMade<Answer> =
  | { readonly answer: Answer; readonly made: WorkspaceInvitation }
  | { readonly refused: Answer };

/** The invitation an invite answered, as the pool holds the read's row of it. */
function rowOfInvitation(workspaceId: string, made: WorkspaceInvitation): PooledInvitation {
  return {
    workspaceId,
    id: made.id,
    email: made.email,
    role: made.role,
    expiresAt: Date.parse(made.expiresAt),
  };
}

/** `pending` with each an invite drawn at once still sends marked so, by the rows it was built from. */
function sendingMarked(
  pending: readonly WorkspaceInvitation[],
  rows: readonly PooledInvitation[],
): readonly AppWorkspaceInvitation[] {
  const sending = new Set(rows.flatMap((row) => (row.sending === true ? [row.id] : [])));

  return sending.size === 0
    ? pending
    : pending.map((one) => (sending.has(one.id) ? { ...one, sending: true } : one));
}

/**
 * One workspace's invitations followed until let go, standing in the pool
 * from the start, each change told through `answers` once its first rows
 * land, and again as the soonest expires, and its waits on what the read
 * carries handed to `stand` while it stands. One the account does not reach
 * as an owner or an admin is told unanswered and followed no longer; a seal
 * the service did not answer is told unanswered, and it, or a follow that
 * stopped, is sealed again after `LIVE_RESTART`.
 */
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
      // Note that nothing is told before the read first answers, nor once the scope closes, so a write let go with the follow puts nothing back.
      let open = true;
      /** The service's own origin the last seal answered, which each accept link is built on; none before one answered. */
      let origin: string | undefined;
      let told: readonly AppWorkspaceInvitation[] | undefined;

      const drawn = yield* drawnAtEdges((now) => {
        if (origin === undefined || !open) return undefined;
        const rows = { invitations: invitations.rows() };

        const pending = sendingMarked(
          workspaceInvitationsOfLiveRows(rows, origin, now),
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
          // Note that no invitation write answers a transaction, so the read hands no wait and each write waits on its rows (`carried`).
          confirmation: () => undefined,
          adopts: (row) => row.workspaceId === workspaceId,
          kept: { ...KEPT_LIST.INVITATIONS, workspace: workspaceId },
        },
      );

      const waits = yield* carriedWaits(() => invitations.synced());
      yield* dependencies.stand(waits);
      // Note that the invitations the local database held are drawn as the service last answered them, on the origin it answered, kept as the read's cursor, until the read answers anew.
      origin = Option.getOrUndefined(decodeKept(invitations.stored))?.origin;
      yield* drawn;

      yield* Effect.addFinalizer(() =>
        Effect.sync(() => {
          open = false;
        }),
      );
      const seal = dependencies.seal(workspaceId);

      const attempt = Effect.gen(function* () {
        const first = yield* seal(false);

        if ("failure" in first) {
          answers.unanswered(first.cause);

          return first.gone !== true;
        }

        yield* followTakingRows(
          { poll: (after) => seal(true, after) },
          first,
          WORKSPACE_INVITATIONS_READ.rows,
          (rows) =>
            Effect.gen(function* () {
              yield* invitations.answer(
                rows.invitations.map((row) => ({ workspaceId, ...row })),
                { cursor: { origin: first.origin } satisfies KeptInvitations },
              );
              origin = first.origin;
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
 * The held lifetime over every workspace's invitations (`heldSlice`), told
 * on the invitations' slice as each read moves or one expires, and the
 * writes drawn over them.
 */
export function workspaceInvitationsReads(
  dependencies: WorkspaceInvitationsDependencies,
): Effect.Effect<WorkspaceInvitationsReads, never, Scope.Scope> {
  return Effect.gen(function* () {
    /** Each held workspace's waits on what its read carries, while its follow stands. */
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

    /** Waits until the workspace's read carries what `until` asks of its rows, at once where no read stands for it. */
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
          // Note that the invitation the service made is drawn before the pending one stands down, so the list never draws neither.
          yield* made(workspaceId, sent.made);

          return {
            answer: sent.answer,
            txid: undefined,
            // Note that the pending row was never the read's, so it goes with its write and nothing is taken in its place.
            taken: () => ROW_GONE,
          };
        }),
    });

    return { held, cancel, made, invite };
  });
}
