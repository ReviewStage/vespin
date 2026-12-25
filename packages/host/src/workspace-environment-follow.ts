import { refusedFacts } from "@repo/features/failure-facts";
import { orderedLiveRows } from "@repo/features/live-read";
import { type LIVE_READ, LIVE_SIGNED_OUT } from "@repo/features/live-wire";
import {
  WORKSPACE_ENVIRONMENT_READ,
  type WorkspaceEnvironmentLiveAnswer,
  workspaceVariablesOf,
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
import { type HeldKeeping, type HeldKeptStore, keptHeld, keptWhile } from "./held-kept.js";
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
  LIVE_GONE,
  type LiveFailure,
  restarting,
} from "./live-follow.js";

interface EnvironmentRow {
  readonly workspaceId: string;
  readonly variables: readonly AppWorkspaceVariable[];
}

interface Standing {
  readonly waits: CarriedWaits<EnvironmentRow>;
  readonly synced: () => readonly EnvironmentRow[];
  readonly answers: () => number;
}

const WORKSPACE_ENVIRONMENT = fieldKind((row: EnvironmentRow) => row.workspaceId);

export interface WorkspaceEnvironmentDependencies {
  readonly seal: (
    workspaceId: string,
  ) => (
    poll: boolean,
    after?: string,
  ) => Effect.Effect<WorkspaceEnvironmentLiveAnswer | LiveFailure>;
  readonly gate: () => boolean;
  readonly pool: EntityPool;
  readonly tell: (held: AppWorkspaceEnvironment) => void;
  readonly held?: HeldKeptStore | undefined;
  readonly reachesWorkspace: (workspaceId: string) => boolean;
}

const KEPT_WORKSPACES = 16;

const keptVariableSchema = Schema.Struct({
  name: Schema.String,
  secret: Schema.Boolean,
  updatedAt: Schema.Number,
  createdAt: Schema.optionalKey(Schema.Number),
  createdBy: Schema.optionalKey(Schema.Struct({ userId: Schema.String, name: Schema.String })),
  updatedBy: Schema.optionalKey(Schema.Struct({ userId: Schema.String, name: Schema.String })),
});

type KeptVariable = typeof keptVariableSchema.Type;

function keptVariable({
  value: _value,
  sending: _sending,
  ...named
}: AppWorkspaceVariable): KeptVariable {
  return { ...named, secret: named.secret !== false };
}

function keptEnvironment(
  store: HeldKeptStore | undefined,
): HeldKeeping<string, readonly AppWorkspaceVariable[]> {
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

function variablesOf(rows: readonly EnvironmentRow[]): readonly AppWorkspaceVariable[] {
  return rows[0]?.variables ?? [];
}

interface StoodRow {
  readonly answer: (variables: readonly AppWorkspaceVariable[]) => Effect.Effect<void>;
}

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
        confirmation: () => undefined,
      },
    );

    const waits = yield* carriedWaits(() => environment.synced());
    let taken = 0;
    yield* stand({ waits, synced: () => environment.synced(), answers: () => taken });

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

function followEnvironment(
  dependencies: WorkspaceEnvironmentDependencies,
  workspaceId: string,
  answers: HeldAnswers<readonly AppWorkspaceVariable[]>,
  stand: (standing: Standing) => Effect.Effect<void, never, Scope.Scope>,
): Effect.Effect<void> {
  const seal = dependencies.seal(workspaceId);

  const attempt = (kept: StoodRow | undefined) =>
    Effect.scoped(
      Effect.gen(function* () {
        const first = yield* firstRead(seal(false));

        if ("failure" in first) {
          if (first.gone !== true) {
            answers.unanswered(first.cause);

            return true;
          }

          if (first.failure !== LIVE_SIGNED_OUT.failure)
            answers.refused(refusedFacts(first.failure, first.cause));

          return false;
        }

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
            row.answer(
              workspaceVariablesOf(
                orderedLiveRows(WORKSPACE_ENVIRONMENT_READ.parts.variables, rows.variables),
                read.configs,
              ),
            ),
        ).pipe(
          Effect.as(false),
          Effect.catch((broken) => Effect.succeed(broken.reason === LIVE_GONE)),
        );

        if (!gone) return true;

        if (endedBy !== undefined && endedBy.failure !== LIVE_SIGNED_OUT.failure) {
          answers.refused(refusedFacts(endedBy.failure, endedBy.cause));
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

export interface WorkspaceEnvironmentReads {
  readonly held: HeldSlice<string>;
  readonly saved: <Answer>(
    send: (request: WorkspaceVariablesSaveRequest) => Effect.Effect<EnvironmentWritten<Answer>>,
  ) => WriteDeclaration<EnvironmentRow, FieldChange<EnvironmentRow>, VariablesSaveAsked, Answer>;
  readonly deleted: <Answer>(
    send: (asked: VariableDeleteAsked) => Effect.Effect<EnvironmentWritten<Answer>>,
  ) => WriteDeclaration<EnvironmentRow, FieldChange<EnvironmentRow>, VariableDeleteAsked, Answer>;
}

export type EnvironmentWritten<Answer> =
  | { readonly answer: Answer; readonly environment: WorkspaceEnvironmentAnswer }
  | { readonly refused: Answer };

interface VariablesSaveAsked extends WorkspaceVariablesSaveRequest {
  readonly askedAt: number;
  readonly by: { readonly userId: string; readonly name: string } | undefined;
}

interface VariableDeleteAsked {
  readonly workspaceId: string;
  readonly name: string;
}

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

export function workspaceEnvironmentReads(
  dependencies: WorkspaceEnvironmentDependencies,
): Effect.Effect<WorkspaceEnvironmentReads, never, Scope.Scope> {
  return Effect.gen(function* () {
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

    const answeredNow = (workspaceId: string, name: string) =>
      Effect.sync(() => {
        const follow = Option.getOrUndefined(MutableHashMap.get(standing, workspaceId));

        return variablesOf(follow?.synced() ?? []).find((variable) => variable.name === name);
      });

    const answersNow = (workspaceId: string) =>
      Option.getOrUndefined(MutableHashMap.get(standing, workspaceId))?.answers() ?? 0;

    const held = yield* heldSlice<typeof LIVE_READ.WORKSPACE_ENVIRONMENT, string>({
      empty: NO_KEYS_HELD,
      path: (workspaceId) => [workspaceId],
      gate: dependencies.gate,
      tell: dependencies.tell,
      follow: (workspaceId, answers) =>
        followEnvironment(dependencies, workspaceId, answers, stand(workspaceId)),
      kept: keptWhile(keptEnvironment(dependencies.held), dependencies.reachesWorkspace),
    });

    const carried = (workspaceId: string, until: (rows: readonly EnvironmentRow[]) => boolean) =>
      Effect.suspend(() => {
        const follow = Option.getOrUndefined(MutableHashMap.get(standing, workspaceId));

        return follow === undefined
          ? Effect.void
          : follow.waits.carried((rows) => follow.answers() > 0 && until(rows));
      });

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
