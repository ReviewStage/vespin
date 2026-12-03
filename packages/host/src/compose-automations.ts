import type { HostedAutomationClient } from "@repo/features";
import {
  AUTOMATION_RUNS_READ,
  AUTOMATION_WORKSPACE_RUNS_READ,
  AUTOMATIONS_READ,
  automationRunsGraceEdge,
  automationRunsOfLiveRows,
  automationWorkspaceRunsGraceEdge,
  automationWorkspaceRunsOfLiveRows,
} from "@repo/features/automation-live";
import {
  AUTOMATION_CALL_FAILURE,
  AUTOMATION_FOLLOW,
  type AutomationChangeParams,
  type AutomationCreateParams,
  type AutomationDeletedView,
  type AutomationFollow,
  type AutomationIdParams,
  type AutomationView,
} from "@repo/features/automation-view";
import {
  type AutomationRunSummary,
  type AutomationWorkspaceRun,
  automationRunSummarySchema,
  automationWorkspaceRunSchema,
} from "@repo/features/automation-wire";
import { LIVE_READ, LIVE_SIGNED_OUT } from "@repo/features/live-wire";
import {
  declaredWrite,
  type EntityPool,
  ephemeral,
  type FieldChange,
  NOT_KEPT,
  ROW_GONE,
  type WriteDeclaration,
} from "@repo/sync";
import { Data, Effect, Result, Schema, type Scope } from "effect";
import { Base64Url, Hex } from "effect/encoding";
import * as HttpClient from "effect/http/HttpClient";
import { type AppHostReads, NO_KEYS_HELD } from "./app-state.js";
import {
  AUTOMATION,
  type AutomationListCollections,
  type AutomationRow,
  answeredRow,
  askedRow,
  automationListCollections,
  changedFields,
  writtenFields,
} from "./automation-collections.js";
import { followAutomationRead, historyAtEdges } from "./automation-follow.js";
import type { AccountComposer } from "./compose-account.js";
import type { Composer } from "./composer.js";
import { type AUTOMATION_ACTS, AUTOMATION_FOLLOWS } from "./contract/index.js";
import { type HeldKept, type HeldKeptStore, keptHeld, NOT_STORED } from "./held-kept.js";
import { type HostActTable, liveTold } from "./host-acts.js";
import type { HostKernel } from "./host-kernel.js";
import { type HeldAnswers, type HeldSlice, heldSlice } from "./live-collection.js";
import { confirmWrite, type TxWait } from "./live-follow.js";
import type { RunMode } from "./run-mode.js";

export type AutomationsClient = Pick<
  HostedAutomationClient,
  "create" | "change" | "remove" | "runNow" | "replaceWebhookSecret" | "liveRead"
>;

export interface AutomationsDependencies {
  kernel: Pick<HostKernel, "emit" | "now" | "createId" | "hostedServiceBaseUrl"> & {
    runMode: Pick<RunMode, "sendsNetwork">;
  };
  account: Pick<AccountComposer, "capabilitiesActive">;
  accountId: () => string | undefined;
  client: AutomationsClient;
  pool: EntityPool;
  held?: HeldKeptStore | undefined;
}

export interface AutomationsComposer extends Composer {
  readonly acts: HostActTable<typeof AUTOMATION_ACTS> & HostActTable<typeof AUTOMATION_FOLLOWS>;
  readonly open: Effect.Effect<void>;
  readonly reset: Effect.Effect<void>;
}

type ByKind<Value> = Readonly<Record<AutomationFollow["kind"], Value>>;

type Waits = ByKind<Map<string, TxWait>>;

interface Held {
  readonly slices: ByKind<HeldSlice<string>>;
  readonly refusedHere: Set<string>;
  readonly waits: Waits;
  readonly lists: Map<string, AutomationListCollections>;
}

interface AutomationFollows {
  readonly [AUTOMATION_FOLLOW.WORKSPACE]: (
    workspaceId: string,
    answers: HeldAnswers<AppHostReads[typeof LIVE_READ.AUTOMATIONS]>,
  ) => Effect.Effect<void>;
  readonly [AUTOMATION_FOLLOW.RUNS]: (
    automationId: string,
    answers: HeldAnswers<AppHostReads[typeof LIVE_READ.AUTOMATION_RUNS]>,
  ) => Effect.Effect<void>;
  readonly [AUTOMATION_FOLLOW.WORKSPACE_RUNS]: (
    workspaceId: string,
    answers: HeldAnswers<AppHostReads[typeof LIVE_READ.AUTOMATION_WORKSPACE_RUNS]>,
  ) => Effect.Effect<void>;
}

type Asked = <Answer>(
  call: Effect.Effect<Answer, never, HttpClient.HttpClient>,
) => Effect.Effect<Answer | typeof UNANSWERED>;

const UNANSWERED = { failure: AUTOMATION_CALL_FAILURE.UNANSWERED } as const;

const KEPT_RUN_HISTORIES = 20;

function keptRuns(store: HeldKeptStore): HeldKept<string, readonly AutomationRunSummary[]> {
  return keptHeld(store, {
    read: "automationRuns",
    version: 1,
    entries: KEPT_RUN_HISTORIES,
    keyOf: (automationId: string) => automationId,
    schema: Schema.Array(automationRunSummarySchema),
    keptOf: (runs: readonly AutomationRunSummary[]) => runs,
    rowsOf: (runs): readonly AutomationRunSummary[] => runs,
  });
}

function keptWorkspaceRuns(
  store: HeldKeptStore,
  refusedHere: ReadonlySet<string>,
): HeldKept<string, readonly AutomationWorkspaceRun[]> {
  const kept = keptHeld(store, {
    read: "automationWorkspaceRuns",
    version: 1,
    entries: KEPT_RUN_HISTORIES,
    keyOf: (workspaceId: string) => workspaceId,
    schema: Schema.Array(automationWorkspaceRunSchema),
    keptOf: (runs: readonly AutomationWorkspaceRun[]) => runs,
    rowsOf: (runs): readonly AutomationWorkspaceRun[] => runs,
  });

  return {
    ...kept,
    loaded: (workspaceId) =>
      Effect.flatMap(kept.loaded(workspaceId), (runs) =>
        runs?.some((run) => refusedHere.has(run.automation.id)) === true
          ? Effect.as(kept.forget(workspaceId), undefined)
          : Effect.succeed(runs),
      ),
  };
}

const WEBHOOK_SECRET_BYTES = 32;

function mintedWebhookSecret(): string {
  return Base64Url.encode(crypto.getRandomValues(new Uint8Array(WEBHOOK_SECRET_BYTES)));
}

function webhookSecretHash(secret: string): Effect.Effect<string, WebhookSecretHashFailed> {
  return Effect.map(
    Effect.tryPromise({
      try: () => crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret)),
      catch: (cause) => new WebhookSecretHashFailed({ cause }),
    }),
    (digest) => Hex.encode(new Uint8Array(digest)),
  );
}

class WebhookSecretHashFailed extends Data.TaggedError("WebhookSecretHashFailed")<{
  readonly cause: unknown;
}> {}

function handing(standing: Map<string, TxWait>, id: string) {
  let handed: TxWait | undefined;

  return {
    onTxWait: (wait: TxWait | undefined) => {
      if (wait !== undefined) standing.set(id, wait);
      else if (standing.get(id) === handed) standing.delete(id);
      handed = wait;
    },
    handed: () => handed,
  };
}

function automationFollows(
  dependencies: AutomationsDependencies,
  asked: Asked,
  waits: Waits,
  lists: Held["lists"],
  refusedHere: Set<string>,
): AutomationFollows {
  const { kernel, client } = dependencies;
  const workspaceRunsHeld = new Map<string, HeldAnswers<readonly AutomationWorkspaceRun[]>>();

  const sealed = <Answer>(
    userId: string | undefined,
    read: (userId: string) => Effect.Effect<Answer, never, HttpClient.HttpClient>,
  ) => (userId === undefined ? Effect.succeed(LIVE_SIGNED_OUT) : asked(read(userId)));

  return {
    [AUTOMATION_FOLLOW.WORKSPACE]: (workspaceId, answers) => {
      const userId = dependencies.accountId();
      const wait = handing(waits[AUTOMATION_FOLLOW.WORKSPACE], workspaceId);

      return Effect.scoped(
        Effect.gen(function* () {
          const list = yield* automationListCollections({
            pool: dependencies.pool,
            workspaceId,
            draw: answers.answered,
            serviceBaseUrl: kernel.hostedServiceBaseUrl,
            txWait: wait.handed,
          });

          lists.set(workspaceId, list);
          yield* Effect.addFinalizer(() =>
            Effect.sync(() => {
              if (lists.get(workspaceId) === list) lists.delete(workspaceId);
            }),
          );
          yield* followAutomationRead(AUTOMATIONS_READ.rows, {
            live: (poll, after) =>
              sealed(userId, (user) =>
                client.liveRead(
                  AUTOMATIONS_READ,
                  { workspaceId, userId: user },
                  poll ? { after } : undefined,
                ),
              ),
            take: list.answer,
            unanswered: answers.unanswered,
            onTxWait: wait.onTxWait,
          });
        }),
      );
    },
    [AUTOMATION_FOLLOW.RUNS]: (automationId, answers) => {
      const userId = dependencies.accountId();
      const wait = handing(waits[AUTOMATION_FOLLOW.RUNS], automationId);

      return Effect.scoped(
        Effect.flatMap(
          historyAtEdges(automationRunsOfLiveRows, automationRunsGraceEdge, answers.answered),
          (take) =>
            followAutomationRead(AUTOMATION_RUNS_READ.rows, {
              live: (poll, after) =>
                sealed(userId, (user) =>
                  client.liveRead(
                    AUTOMATION_RUNS_READ,
                    { id: automationId, userId: user },
                    poll ? { after } : undefined,
                  ),
                ),
              take,
              unanswered: answers.unanswered,
              gone: () => {
                refusedHere.add(automationId);

                for (const held of workspaceRunsHeld.values()) {
                  if (held.rows()?.some((run) => run.automation.id === automationId) === true) {
                    held.refused();
                  }
                }

                answers.refused();
              },
              onTxWait: wait.onTxWait,
            }),
        ),
      );
    },
    [AUTOMATION_FOLLOW.WORKSPACE_RUNS]: (workspaceId, answers) => {
      const userId = dependencies.accountId();
      const wait = handing(waits[AUTOMATION_FOLLOW.WORKSPACE_RUNS], workspaceId);

      return Effect.scoped(
        Effect.flatMap(
          Effect.andThen(
            Effect.acquireRelease(
              Effect.sync(() => workspaceRunsHeld.set(workspaceId, answers)),
              () =>
                Effect.sync(() => {
                  if (workspaceRunsHeld.get(workspaceId) === answers) {
                    workspaceRunsHeld.delete(workspaceId);
                  }
                }),
            ),
            historyAtEdges(
              automationWorkspaceRunsOfLiveRows,
              automationWorkspaceRunsGraceEdge,
              (runs) =>
                runs.some((run) => refusedHere.has(run.automation.id))
                  ? answers.refused()
                  : answers.answered(runs),
            ),
          ),
          (take) =>
            followAutomationRead(AUTOMATION_WORKSPACE_RUNS_READ.rows, {
              live: (poll, after) =>
                sealed(userId, (user) =>
                  client.liveRead(
                    AUTOMATION_WORKSPACE_RUNS_READ,
                    { workspaceId, userId: user },
                    poll ? { after } : undefined,
                  ),
                ),
              take,
              unanswered: answers.unanswered,
              gone: () => answers.refused(),
              onTxWait: wait.onTxWait,
            }),
        ),
      );
    },
  };
}

export function composeAutomations(
  dependencies: AutomationsDependencies,
): Effect.Effect<AutomationsComposer, never, Scope.Scope | HttpClient.HttpClient> {
  return Effect.gen(function* () {
    const http = yield* HttpClient.HttpClient;
    const { kernel, account } = dependencies;
    const gate = () => kernel.runMode.sendsNetwork && account.capabilitiesActive();

    const asked: Asked = (call) =>
      gate()
        ? Effect.provideService(call, HttpClient.HttpClient, http)
        : Effect.succeed(UNANSWERED);

    const waits: Waits = {
      [AUTOMATION_FOLLOW.WORKSPACE]: new Map(),
      [AUTOMATION_FOLLOW.RUNS]: new Map(),
      [AUTOMATION_FOLLOW.WORKSPACE_RUNS]: new Map(),
    };

    const lists: Held["lists"] = new Map();
    const refusedHere = new Set<string>();
    const follows = automationFollows(dependencies, asked, waits, lists, refusedHere);
    const follow = AUTOMATION_FOLLOWS.AUTOMATIONS_FOLLOW;

    const slices: Held["slices"] = yield* Effect.all({
      [AUTOMATION_FOLLOW.WORKSPACE]: heldSlice<typeof LIVE_READ.AUTOMATIONS, string>({
        kept: ephemeral(NOT_KEPT.POOL),
        empty: NO_KEYS_HELD,
        path: (workspaceId) => [workspaceId],
        gate,
        follow: follows[AUTOMATION_FOLLOW.WORKSPACE],
        tell: liveTold(kernel.emit, follow, LIVE_READ.AUTOMATIONS),
      }),
      [AUTOMATION_FOLLOW.RUNS]: heldSlice<typeof LIVE_READ.AUTOMATION_RUNS, string>({
        empty: NO_KEYS_HELD,
        path: (automationId) => [automationId],
        gate,
        follow: follows[AUTOMATION_FOLLOW.RUNS],
        tell: liveTold(kernel.emit, follow, LIVE_READ.AUTOMATION_RUNS),
        kept: dependencies.held === undefined ? NOT_STORED : keptRuns(dependencies.held),
      }),
      [AUTOMATION_FOLLOW.WORKSPACE_RUNS]: heldSlice<
        typeof LIVE_READ.AUTOMATION_WORKSPACE_RUNS,
        string
      >({
        empty: NO_KEYS_HELD,
        path: (workspaceId) => [workspaceId],
        gate,
        follow: follows[AUTOMATION_FOLLOW.WORKSPACE_RUNS],
        tell: liveTold(kernel.emit, follow, LIVE_READ.AUTOMATION_WORKSPACE_RUNS),
        kept:
          dependencies.held === undefined
            ? NOT_STORED
            : keptWorkspaceRuns(dependencies.held, refusedHere),
      }),
    });

    return composed(dependencies, gate, asked, { slices, waits, lists, refusedHere });
  });
}

function composed(
  dependencies: AutomationsDependencies,
  gate: () => boolean,
  asked: Asked,
  { slices, waits, lists, refusedHere }: Held,
): AutomationsComposer {
  const { kernel, client } = dependencies;

  const listShowing = (automationId: string) => {
    for (const [workspaceId, list] of lists) {
      if (list.holds(automationId)) return { workspaceId, list };
    }

    return undefined;
  };

  const confirmed = (txid: string | undefined, on: readonly (TxWait | undefined)[]) =>
    Effect.suspend(() => {
      const standing = on.filter((wait): wait is TxWait => wait !== undefined);

      return txid === undefined
        ? Effect.void
        : Effect.asVoid(
            Effect.all(
              standing.map((wait) => confirmWrite(wait, txid)),
              { concurrency: "unbounded" },
            ),
          );
    });

  const waitsShowing = (automationId: string, workspaceId: string | undefined, ran: boolean) => {
    const listed = workspaceId ?? listShowing(automationId)?.workspaceId;

    return [
      listed === undefined ? undefined : waits[AUTOMATION_FOLLOW.WORKSPACE].get(listed),
      ran ? waits[AUTOMATION_FOLLOW.RUNS].get(automationId) : undefined,
      ran && listed !== undefined ? waits[AUTOMATION_FOLLOW.WORKSPACE_RUNS].get(listed) : undefined,
    ];
  };

  const made: WriteDeclaration<
    AutomationRow,
    FieldChange<AutomationRow>,
    {
      readonly request: AutomationCreateParams & { readonly id: string };
      readonly row: AutomationRow | undefined;
    },
    AutomationView
  > = {
    kind: AUTOMATION,
    keys: ({ request, row }) => (row === undefined ? [] : [request.id]),
    change: ({ row }) => (row === undefined ? () => ({}) : { made: row }),
    send: ({ request }) =>
      Effect.map(asked(client.create(request)), (answer) =>
        "automation" in answer
          ? { answer, txid: answer.txid, taken: { made: answeredRow(answer.automation) } }
          : { refused: answer },
      ),
  };

  const changed: WriteDeclaration<
    AutomationRow,
    FieldChange<AutomationRow>,
    AutomationChangeParams,
    AutomationView
  > = {
    kind: AUTOMATION,
    keys: (change) => [change.automationId],
    change: (change) => () => changedFields(change.change),
    send: (change) =>
      Effect.map(asked(client.change(change)), (answer) =>
        "automation" in answer
          ? { answer, txid: answer.txid, taken: () => writtenFields(answer.automation) }
          : { refused: answer },
      ),
  };

  const deleted: WriteDeclaration<
    AutomationRow,
    FieldChange<AutomationRow>,
    AutomationIdParams,
    AutomationDeletedView
  > = {
    kind: AUTOMATION,
    keys: (named) => [named.automationId],
    change: () => () => ROW_GONE,
    send: (named) =>
      Effect.map(asked(client.remove(named)), (answer) =>
        "deleted" in answer ? { answer, txid: answer.txid } : { refused: answer },
      ),
  };

  const acts: AutomationsComposer["acts"] = {
    AUTOMATIONS_CREATE: declaredWrite(dependencies.pool, made, {
      read: (asked: AutomationCreateParams) =>
        Effect.sync(() => {
          const request = { ...asked, id: asked.id ?? kernel.createId() };
          const userId = dependencies.accountId();

          return {
            request,
            row:
              gate() && userId !== undefined
                ? askedRow(request, { userId, at: kernel.now() })
                : undefined,
          };
        }),
    }),
    AUTOMATIONS_CHANGE: declaredWrite(dependencies.pool, changed),
    AUTOMATIONS_DELETE: declaredWrite(dependencies.pool, deleted),
    AUTOMATIONS_RUN: (run) =>
      Effect.gen(function* () {
        const answer = yield* asked(client.runNow(run));

        if ("run" in answer) {
          yield* confirmed(answer.txid, waitsShowing(run.automationId, undefined, true));
        }

        return answer;
      }),
    AUTOMATIONS_NEW_WEBHOOK_SECRET: (named) =>
      Effect.gen(function* () {
        if (!gate()) return UNANSWERED;
        const secret = mintedWebhookSecret();
        const hashed = yield* Effect.result(webhookSecretHash(secret));

        if (Result.isFailure(hashed)) return UNANSWERED;

        const replaced = yield* asked(
          client.replaceWebhookSecret({
            automationId: named.automationId,
            webhookSecretHash: hashed.success,
          }),
        );

        if ("failure" in replaced) return replaced;
        yield* confirmed(
          replaced.txid,
          waitsShowing(replaced.automation.id, replaced.automation.workspaceId, false),
        );

        return { automation: replaced.automation, webhookSecret: secret };
      }),
    AUTOMATIONS_FOLLOW: {
      hold: ({ kind, id }) => slices[kind].hold(id),
      retry: ({ kind, id }) => slices[kind].retry(id),
    },
  };

  const kinds = Object.values(AUTOMATION_FOLLOW);

  const reset = Effect.andThen(
    Effect.forEach(kinds, (kind) => slices[kind].end, { discard: true }),
    Effect.sync(() => refusedHere.clear()),
  );

  const open = Effect.forEach(kinds, (kind) => slices[kind].open, { discard: true });

  return { methods: {}, acts, lifetime: Effect.void, open, reset };
}
