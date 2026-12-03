import { type LIVE_READ, LIVE_SIGNED_OUT } from "@repo/features/live-wire";
import {
  WORKSPACE_ENVIRONMENT_READ,
  type WorkspaceEnvironmentLiveAnswer,
  workspaceVariablesOfLive,
} from "@repo/features/workspace-environment-live";
import type {
  WorkspaceEnvironmentAnswer,
  WorkspaceVariable,
  WorkspaceVariablesSaveRequest,
} from "@repo/features/workspace-environment-wire";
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
import { Effect, MutableHashMap, Option, Schema, type Scope, type Types } from "effect";
import {
  type AppWorkspaceEnvironment,
  type AppWorkspaceVariable,
  NO_KEYS_HELD,
} from "./app-state.js";
import {
  type ExperimentOn,
  gatedKept,
  type HeldKept,
  type HeldKeptStore,
  keptHeld,
  NOT_STORED,
} from "./held-kept.js";
import {
  type CarriedWaits,
  carriedWaits,
  type HeldAnswers,
  type HeldSlice,
  heldSlice,
} from "./live-collection.js";
import { followTakingRows, LIVE_GONE, type LiveFailure, restarting } from "./live-follow.js";

/**
 * workspace-environment-follow.ts -- each workspace's environment variables the windows hold, followed over the service's held poll into the sync engine's pool, told whole on their app-state slice, kept behind Instant surfaces with no value at all, and each save and delete drawn the moment it is asked.
 *
 * Settings › Cloud environment holds a workspace's variables, and the host
 * follows them while any window holds them and a while after
 * (`heldSlice`), so a variable a teammate adds, sets, makes secret, or
 * deletes draws on every open page within the service's coalesce window.
 * The workspace's variables are one row of the pool, by the workspace, as
 * the Slack bot's channels are folded into its row, since a variable is
 * named by its workspace and its name together and a pool key is one
 * string. Each config's value rides beside the read's rows
 * (`WORKSPACE_ENVIRONMENT_READ`) and is folded into its variable; a
 * secret's value is never answered, so it is never held.
 *
 * Behind Instant surfaces in the workspace, the variables last read are
 * kept on the account's disk (`keptHeld`), so the page draws them at once
 * on the next launch, until the service answers. Note that only their
 * shape is kept: each name, whether it is a secret, and when and by whom
 * it was added and last changed. No value is ever kept, a config's
 * neither, so a kept config draws masked until the service answers.
 *
 * A save and a delete are each a write the pool draws over the
 * workspace's row at once (`variablesSaved`, `variableDeleted`): a save's
 * variables marked sending with the instant it was asked, a secret's
 * with no value whatever was typed, and a delete's gone. Neither answers a
 * transaction, so each stands until the read's own rows carry it
 * (`Written.carried`), and a poll read before the write and answered
 * after it never puts back what the write changed; a refused one is taken
 * back. No write is ever kept to wait for the service, so a value typed
 * never reaches the disk. Where the kept copy stands and the service has
 * not answered yet, the workspace's row is seeded with the kept rows, so a
 * write draws over them at once there too, and stands until the read's own
 * rows carry it.
 *
 * A read the service did not answer is told unanswered and asked for again
 * after `LIVE_RESTART`, as a follow that stops is. One of a workspace the
 * account is no member of is told refused, its kept copy let go, and ends;
 * one refused because the session is no longer the account the follow
 * started for ends unsaid, and the next sign-in follows it again.
 */

/** A workspace's variables as the pool holds them, by the workspace. */
interface EnvironmentRow {
  readonly workspaceId: string;
  readonly variables: readonly AppWorkspaceVariable[];
}

/** A held workspace's follow as its writes read it: its waits on what its read carries, the rows the read last answered, and how many answers it has taken, which orders an answer after a write's own. */
interface Standing {
  readonly waits: CarriedWaits<EnvironmentRow>;
  readonly synced: () => readonly EnvironmentRow[];
  readonly answers: () => number;
}

/** A workspace's variables as the pool holds them, by the workspace, every write a change of its variables. */
const WORKSPACE_ENVIRONMENT = fieldKind((row: EnvironmentRow) => row.workspaceId);

export interface WorkspaceEnvironmentDependencies {
  /**
   * One workspace's variables sealed for following, or polled past `after`,
   * for the account one follow starts for; why not, `gone` where the
   * account no longer reaches them or the session is not that account.
   */
  readonly seal: (
    workspaceId: string,
  ) => (
    poll: boolean,
    after?: string,
  ) => Effect.Effect<WorkspaceEnvironmentLiveAnswer | LiveFailure>;
  /** Whether the account gate stands open, so a follow may read. */
  readonly gate: () => boolean;
  /** The sync engine's pool, which each held workspace's variables stand in while it is followed. */
  readonly pool: EntityPool;
  readonly tell: (held: AppWorkspaceEnvironment) => void;
  /** Where the account keeps each workspace's variables last read across a launch; none keeps nothing past the session. */
  readonly held?: HeldKeptStore | undefined;
  /** Whether Instant surfaces is on in a workspace, behind which its kept variables are drawn and written; none keeps none. */
  readonly instant?: ExperimentOn | undefined;
}

/** The workspaces whose variables a device keeps, the most recently read first. */
const KEPT_WORKSPACES = 16;

/** A variable as a device keeps it: its shape alone, never a value. */
const keptVariableSchema = Schema.Struct({
  name: Schema.String,
  secret: Schema.Boolean,
  updatedAt: Schema.Number,
  createdAt: Schema.optionalKey(Schema.Number),
  createdBy: Schema.optionalKey(Schema.Struct({ userId: Schema.String, name: Schema.String })),
  updatedBy: Schema.optionalKey(Schema.Struct({ userId: Schema.String, name: Schema.String })),
});

type KeptVariable = typeof keptVariableSchema.Type;

/** A variable as it is kept: every field but its value, and only as the service answered it. */
function keptVariable({
  value: _value,
  sending: _sending,
  ...named
}: AppWorkspaceVariable): KeptVariable {
  return { ...named, secret: named.secret !== false };
}

/** Each workspace's variables last read kept in `store`, under the workspace: their names and who changed them, never a value. */
function keptEnvironment(store: HeldKeptStore): HeldKept<string, readonly AppWorkspaceVariable[]> {
  return keptHeld(store, {
    read: "workspaceEnvironment",
    version: 1,
    entries: KEPT_WORKSPACES,
    keyOf: (workspaceId: string) => workspaceId,
    schema: Schema.Array(keptVariableSchema),
    keptOf: (variables: readonly AppWorkspaceVariable[]) => variables.map(keptVariable),
    rowsOf: (variables): readonly AppWorkspaceVariable[] => variables,
  });
}

/** The variables a row holds, none where no row stands. */
function variablesOf(rows: readonly EnvironmentRow[]): readonly AppWorkspaceVariable[] {
  return rows[0]?.variables ?? [];
}

/** A workspace's row standing in the pool for a follow: each answer of its read taken into it, every write standing drawn over it. */
interface StoodRow {
  /** Takes the variables the read answered, then draws them, every write standing over them. */
  readonly answer: (variables: readonly AppWorkspaceVariable[]) => Effect.Effect<void>;
}

/**
 * Stands the workspace's row in the pool for the caller's scope, its waits
 * among the follow's (`stand`). What it draws is told through `answers`: as
 * answered once the read answers, and before that, where `seed` lays the
 * kept copy in the row, as the kept rows redrawn, so a write over them
 * draws at once and one refused is taken back. With neither, nothing is
 * told, since a write drawn on no rows shows nothing of the workspace.
 */
function standRow(
  dependencies: WorkspaceEnvironmentDependencies,
  workspaceId: string,
  answers: HeldAnswers<readonly AppWorkspaceVariable[]>,
  stand: (standing: Standing) => Effect.Effect<void, never, Scope.Scope>,
  seed: readonly AppWorkspaceVariable[] | undefined,
): Effect.Effect<StoodRow, never, Scope.Scope> {
  return Effect.gen(function* () {
    let answered = false;

    const drawn: Effect.Effect<void> = Effect.sync(() => {
      if (answered) {
        answers.answered(variablesOf(environment.rows()), () => variablesOf(environment.synced()));
      } else if (seed !== undefined) {
        answers.redrawn(variablesOf(environment.rows()));
      }
    });

    const environment: HeldRows<EnvironmentRow> = yield* dependencies.pool.stand(
      WORKSPACE_ENVIRONMENT,
      {
        kept: ephemeral(NOT_KEPT.HOLDER),
        redraw: () => drawn,
        // Note that no variable write answers a transaction, so the read hands no wait and each write waits on its rows (`carried`).
        confirmation: () => undefined,
      },
    );

    const waits = yield* carriedWaits(() => environment.synced());
    /** How many answers the follow has taken. */
    let taken = 0;
    yield* stand({ waits, synced: () => environment.synced(), answers: () => taken });

    // Note that the kept copy stands in the row as the read's rows until the service answers, so a write's `carried` never takes it for the service's answer: no read answer has moved `waits` yet.
    if (seed !== undefined) yield* environment.answer([{ workspaceId, variables: seed }]);

    return {
      answer: (variables) =>
        Effect.gen(function* () {
          yield* environment.answer([{ workspaceId, variables }]);
          taken += 1;
          answered = true;
          yield* waits.answered;
          yield* drawn;
        }),
    };
  });
}

/**
 * Follows one workspace's variables until let go, each change told through
 * `answers`: the variables as the read last answered them, every write
 * standing drawn over them. Nothing is told before the read first answers,
 * since a write drawn on no rows shows nothing of the workspace, except
 * where the follow starts on the kept copy, which only Instant surfaces in
 * the workspace lays (`gatedKept`): then the row stands for the whole
 * follow, seeded with the kept rows, so a save or a delete asked before the
 * service answers draws over them at once, and through every read sealed
 * again. `stand` hears the follow's waits on what its read carries while it
 * stands.
 */
function followEnvironment(
  dependencies: WorkspaceEnvironmentDependencies,
  workspaceId: string,
  answers: HeldAnswers<readonly AppWorkspaceVariable[]>,
  stand: (standing: Standing) => Effect.Effect<void, never, Scope.Scope>,
): Effect.Effect<void> {
  // Note that the seal is made once a follow starts, so every poll names the account it started for.
  const seal = dependencies.seal(workspaceId);

  const attempt = (kept: StoodRow | undefined) =>
    Effect.scoped(
      Effect.gen(function* () {
        const first = yield* seal(false);

        if ("failure" in first) {
          if (first.gone !== true) {
            answers.unanswered(first.cause);

            return true;
          }

          // Note that a workspace the account no longer reaches lets go of what it held, its kept copy among it, so it is never drawn again.
          if (first.failure !== LIVE_SIGNED_OUT.failure) answers.refused(first.cause);

          return false;
        }

        /** Why a poll ended the follow for good, so one the account no longer reaches is told refused, as a first read refused is. */
        let endedBy: LiveFailure | undefined;
        const row = kept ?? (yield* standRow(dependencies, workspaceId, answers, stand, undefined));

        const gone = yield* followTakingRows(
          {
            poll: (after) =>
              Effect.map(seal(true, after), (sealed) => {
                if ("failure" in sealed && sealed.gone === true && endedBy === undefined) {
                  endedBy = sealed;
                }

                return sealed;
              }),
          },
          first,
          WORKSPACE_ENVIRONMENT_READ.rows,
          (rows, _standing, read) =>
            // Note that each config's value comes beside the very answer its rows came in, so a value is never drawn under another answer's row.
            row.answer(workspaceVariablesOfLive(rows.variables, read.configs)),
        ).pipe(
          Effect.as(false),
          Effect.catch((broken) => Effect.succeed(broken.reason === LIVE_GONE)),
        );

        if (!gone) return true;

        if (endedBy !== undefined && endedBy.failure !== LIVE_SIGNED_OUT.failure) {
          answers.refused(endedBy.cause);
        }

        return false;
      }),
    );

  return Effect.scoped(
    Effect.gen(function* () {
      const seed = answers.kept() ? answers.rows() : undefined;

      const kept =
        seed === undefined
          ? undefined
          : yield* standRow(dependencies, workspaceId, answers, stand, seed);

      yield* restarting(attempt(kept));
    }),
  );
}

/** The workspaces' variables the windows hold, and the writes drawn over them. */
export interface WorkspaceEnvironmentReads {
  readonly held: HeldSlice<string>;
  /** A save sent as `send` asks, its variables drawn sending at once, standing until the read carries each as the service answered it. */
  readonly saved: <Answer>(
    send: (request: WorkspaceVariablesSaveRequest) => Effect.Effect<EnvironmentWritten<Answer>>,
  ) => WriteDeclaration<EnvironmentRow, FieldChange<EnvironmentRow>, VariablesSaveAsked, Answer>;
  /** A delete sent as `send` asks, its variable drawn gone at once, standing until the read no longer carries it. */
  readonly deleted: <Answer>(
    send: (asked: VariableDeleteAsked) => Effect.Effect<EnvironmentWritten<Answer>>,
  ) => WriteDeclaration<EnvironmentRow, FieldChange<EnvironmentRow>, VariableDeleteAsked, Answer>;
}

/** What a write's service answered: the caller's answer and the variables as the service then held them, or the caller's answer for a refusal. */
export type EnvironmentWritten<Answer> =
  | { readonly answer: Answer; readonly environment: WorkspaceEnvironmentAnswer }
  | { readonly refused: Answer };

/** A save as it is drawn at once: what was asked, the instant it was asked, and who asked it, where the account names them. */
interface VariablesSaveAsked extends WorkspaceVariablesSaveRequest {
  readonly askedAt: number;
  readonly by: { readonly userId: string; readonly name: string } | undefined;
}

/** A delete as it is asked. */
interface VariableDeleteAsked {
  readonly workspaceId: string;
  readonly name: string;
}

/**
 * The variables as a save leaves them, drawn at once: each one it names set
 * by `by` at `askedAt` and marked sending, a new one added in name order.
 * Note that a variable that stands keeps being a secret whatever the save
 * says, as the service keeps it, and that a secret is drawn with no value,
 * so what was typed for one is never held past the send.
 */
function savedOver(
  variables: readonly AppWorkspaceVariable[],
  { secret, variables: saved, askedAt, by }: VariablesSaveAsked,
): readonly AppWorkspaceVariable[] {
  const byName = new Map(variables.map((variable) => [variable.name, variable]));

  for (const { name, value } of saved) {
    const standing = byName.get(name);
    const hidden = secret || (standing !== undefined && standing.secret !== false);

    const next: Types.Mutable<AppWorkspaceVariable> = {
      name,
      secret: hidden,
      createdAt: standing === undefined ? askedAt : (standing.createdAt ?? askedAt),
      updatedAt: askedAt,
      sending: true,
    };

    if (!hidden) next.value = value;

    const createdBy = standing === undefined ? by : standing.createdBy;
    const updatedBy = standing === undefined ? undefined : by;

    if (createdBy !== undefined) next.createdBy = createdBy;

    if (updatedBy !== undefined) next.updatedBy = updatedBy;
    byName.set(name, next);
  }

  return [...byName.values()].sort((one, other) => one.name.localeCompare(other.name));
}

/** Whether `rows` carry every variable a save's answer names, each changed at least as late as the answer says. */
function carriesSaved(
  rows: readonly EnvironmentRow[],
  names: readonly string[],
  answered: readonly WorkspaceVariable[],
): boolean {
  const held = new Map(variablesOf(rows).map((variable) => [variable.name, variable]));
  const answer = new Map(answered.map((variable) => [variable.name, variable]));

  return names.every((name) => {
    const want = answer.get(name);
    const got = held.get(name);

    return want === undefined || (got !== undefined && got.updatedAt >= want.updatedAt);
  });
}

/**
 * The held lifetime over every workspace's variables the windows hold
 * (`heldSlice`), keyed by the workspace, told whole on their slice, kept
 * behind Instant surfaces, and the writes drawn over them.
 */
export function workspaceEnvironmentReads(
  dependencies: WorkspaceEnvironmentDependencies,
): Effect.Effect<WorkspaceEnvironmentReads, never, Scope.Scope> {
  return Effect.gen(function* () {
    /** Each held workspace's follow, while it stands. */
    const standing = MutableHashMap.empty<string, Standing>();

    const stand = (workspaceId: string) => (follow: Standing) =>
      Effect.acquireRelease(
        Effect.sync(() => MutableHashMap.set(standing, workspaceId, follow)),
        () =>
          Effect.sync(() => {
            if (Option.getOrUndefined(MutableHashMap.get(standing, workspaceId)) === follow) {
              MutableHashMap.remove(standing, workspaceId);
            }
          }),
      );

    /** The variable of `name` as the workspace's read last answered it; none where it holds none, or no read stands. */
    const answeredNow = (workspaceId: string, name: string) =>
      Effect.sync(() => {
        const follow = Option.getOrUndefined(MutableHashMap.get(standing, workspaceId));

        return variablesOf(follow?.synced() ?? []).find((variable) => variable.name === name);
      });

    /** How many answers the workspace's read has taken; none where no read stands. */
    const answersNow = (workspaceId: string) =>
      Option.getOrUndefined(MutableHashMap.get(standing, workspaceId))?.answers() ?? 0;

    const held = yield* heldSlice<typeof LIVE_READ.WORKSPACE_ENVIRONMENT, string>({
      empty: NO_KEYS_HELD,
      path: (workspaceId) => [workspaceId],
      gate: dependencies.gate,
      tell: dependencies.tell,
      follow: (workspaceId, answers) =>
        followEnvironment(dependencies, workspaceId, answers, stand(workspaceId)),
      kept: gatedKept(
        dependencies.held === undefined ? NOT_STORED : keptEnvironment(dependencies.held),
        (workspaceId) => dependencies.instant?.(workspaceId) === true,
      ),
    });

    /** Waits until the workspace's read carries what `until` asks of its rows, at once where no read stands for it. */
    // Note that rows the service has not answered yet, the kept copy seeded in their place, carry nothing, so a write over them waits for the read's first answer, as a delete of a variable a save still out drew does.
    const carried = (workspaceId: string, until: (rows: readonly EnvironmentRow[]) => boolean) =>
      Effect.suspend(() => {
        const follow = Option.getOrUndefined(MutableHashMap.get(standing, workspaceId));

        return follow === undefined
          ? Effect.void
          : follow.waits.carried((rows) => follow.answers() > 0 && until(rows));
      });

    /** A write's answer as the pool reads it: standing until `until` holds of the read, then leaving the rows as the read answered them; or refused, which takes back what it drew. */
    const written = <Answer>(
      sent: EnvironmentWritten<Answer>,
      workspaceId: string,
      until: (rows: readonly EnvironmentRow[], answered: WorkspaceEnvironmentAnswer) => boolean,
    ): Written<FieldChange<EnvironmentRow>, Answer> | Refused<Answer> =>
      "refused" in sent
        ? sent
        : {
            answer: sent.answer,
            txid: undefined,
            carried: carried(workspaceId, (rows) => until(rows, sent.environment)),
            // Note that the read carries the write by the time it stands down, so nothing of the write is taken in the read's place.
            taken: () => ({}),
          };

    const saved: WorkspaceEnvironmentReads["saved"] = (send) => ({
      kind: WORKSPACE_ENVIRONMENT,
      keys: ({ workspaceId }) => [workspaceId],
      change: (asked) => (row) => ({ variables: savedOver(row.variables, asked) }),
      send: ({ askedAt: _askedAt, by: _by, ...request }) =>
        Effect.map(send(request), (sent) =>
          written(sent, request.workspaceId, (rows, answered) =>
            carriesSaved(
              rows,
              request.variables.map((variable) => variable.name),
              answered.variables,
            ),
          ),
        ),
    });

    const deleted: WorkspaceEnvironmentReads["deleted"] = (send) => ({
      kind: WORKSPACE_ENVIRONMENT,
      keys: ({ workspaceId }) => [workspaceId],
      change:
        ({ name }) =>
        (row) => ({ variables: row.variables.filter((variable) => variable.name !== name) }),
      // Note that a delete is carried once the read holds no variable of its name, or, in an answer taken after the delete's own, one made since, as an add of the same name before the read answers leaves, so a later write never waits on it for nothing; a replacement a read answered before the delete did is no witness of it. A re-add a read already answered as the delete answers waits on the next answer, or `TX_WAIT_TIMEOUT` where none comes: no answer of this read can be ordered after the delete's commit until its writes answer a transaction.
      send: (asked) =>
        Effect.gen(function* () {
          const was = yield* answeredNow(asked.workspaceId, asked.name);
          const sent = yield* send(asked);
          const answeredBefore = answersNow(asked.workspaceId);

          return written(sent, asked.workspaceId, (rows) => {
            const now = variablesOf(rows).find((variable) => variable.name === asked.name);

            if (now === undefined) return true;

            return (
              was !== undefined &&
              now.createdAt !== was.createdAt &&
              answersNow(asked.workspaceId) > answeredBefore
            );
          });
        }),
    });

    return { held, saved, deleted };
  });
}
