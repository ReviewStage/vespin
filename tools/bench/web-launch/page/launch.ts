import { Deferred, Duration, Effect, Option, Schema, Stream } from "effect";
import { TestClock } from "effect/testing";
import { SYNC_FAMILY } from "../../../../packages/features/src/sync-families.js";
import { GATEWAY_EVENT, type GatewayEventKind } from "../../../../packages/gateway/src/index.js";
import { composeTasks } from "../../../../packages/host/src/compose-tasks.js";
import { composeWorkspaces } from "../../../../packages/host/src/compose-workspaces.js";
import { COMMENT_THREAD } from "../../../../packages/host/src/description-comment-reads.js";
import {
  KEPT_CONTENT_CHARACTERS,
  keptContent,
} from "../../../../packages/host/src/kept-content.js";
import { type LocalStoreBackendSeam, localCopy } from "../../../../packages/host/src/local-copy.js";
import { MANAGER_PIN } from "../../../../packages/host/src/manager-pins-pool.js";
import { MANAGER_THREAD } from "../../../../packages/host/src/manager-threads-pool.js";
import { MESSAGE } from "../../../../packages/host/src/messages-pool.js";
import { PAGE } from "../../../../packages/host/src/pages-kept.js";
import { REVISION } from "../../../../packages/host/src/revisions-kept.js";
import { INBOX_SWITCHED, syncSwitches } from "../../../../packages/host/src/sync-switches.js";
import { AGENT, PLAN } from "../../../../packages/host/src/task-list-collections.js";
import { TASK_RECORD } from "../../../../packages/host/src/task-record-kept.js";
import { agentListRow } from "../../../../packages/host/src/testing/task-list-rows.js";
import {
  type FakeService,
  fakeService,
  subject,
  task,
} from "../../../../packages/host/src/testing/tasks-subject.js";
import { TURN } from "../../../../packages/host/src/turns-pool.js";
import { windowFocus } from "../../../../packages/host/src/window-focus.js";
import { type EntityPool, entityPool } from "../../../../packages/sync/src/index.js";
import type { WireValue } from "../../../../packages/wire/src/index.js";
import { noNetwork } from "../../../../packages/wire/src/testing/http-client-fake.js";

const ACCOUNT = "user-dana";

const FIRST_OPENED = [
  MESSAGE,
  TURN,
  MANAGER_THREAD,
  MANAGER_PIN,
  PLAN,
  AGENT,
  TASK_RECORD,
  COMMENT_THREAD,
  PAGE,
  REVISION,
] as const;

export const HOUSEKEEPING = {
  EARLY: "early",
  AFTER_LIST: "after-list",
  POOL_AFTER_LIST: "pool-after-list",
} as const;

export type Housekeeping = (typeof HOUSEKEEPING)[keyof typeof HOUSEKEEPING];

export interface Relaunched {
  readonly openMs: number;
  readonly listedMs: number;
  readonly tasks: number;
  readonly agents: number;
}

export interface Counts {
  readonly tasks: number;
  readonly agents: number;
}

export interface Marks {
  readonly mark: (name: string) => void;
  readonly now: () => number;
}

const toldView = Schema.decodeUnknownOption(
  Schema.Struct({
    listed: Schema.optionalKey(Schema.Boolean),
    tasks: Schema.optionalKey(Schema.Array(Schema.Unknown)),
    taskAgents: Schema.optionalKey(Schema.Array(Schema.Unknown)),
  }),
);

const uuid = (prefix: number, at: number) =>
  `${String(prefix).padStart(8, "0")}-0000-4000-8000-${at.toString(16).padStart(12, "0")}`;

const tick = Effect.promise(() => new Promise<void>((resolve) => setTimeout(resolve, 0)));

function accountRows(tasks: number, agents: number) {
  const rows = Array.from({ length: tasks }, (_, at) =>
    task(uuid(1, at), `Task ${at}`, `# Task ${at}`, 10_000 + at),
  );

  const agentRows = Array.from({ length: agents }, (_, at) => ({
    ...agentListRow(uuid(1, at % tasks), 20_000 + at),
    id: uuid(2, at),
  }));

  return { service: fakeService(rows), agents: agentRows };
}

const warmed = (pool: EntityPool) =>
  Effect.forEach(FIRST_OPENED, (kind) => pool.warm(kind), { discard: true });

const pooled = (backend: LocalStoreBackendSeam, drawn: Effect.Effect<void>) =>
  Effect.gen(function* () {
    const switches = syncSwitches(INBOX_SWITCHED);
    switches.opened({ [SYNC_FAMILY.TASKS.switch]: true });
    const copy = yield* localCopy(backend);

    const pool = yield* entityPool({
      mintKey: () => crypto.randomUUID(),
      replayRefused: Effect.void,
      holder: () => ACCOUNT,
      store: switches.kept(copy.store),
      drawn,
    });

    return { switches, copy, pool };
  });

const storeOpened = (
  { switches, copy, pool }: Effect.Success<ReturnType<typeof pooled>>,
  drawn: Effect.Effect<void>,
) =>
  copy.open(
    ACCOUNT,
    { kept: () => [], moves: Stream.empty, restored: () => Effect.void },
    { drawn, warm: Effect.andThen(drawn, warmed(pool)), keeps: switches.keeps },
  );

export const filled = (backend: LocalStoreBackendSeam, tasks: number, agents: number) =>
  Effect.gen(function* () {
    const { service, agents: agentRows } = accountRows(tasks, agents);
    const opened = yield* pooled(backend, Effect.void);
    yield* storeOpened(opened, Effect.void);
    const { copy, pool } = opened;

    const first = yield* subject(service, {
      pool,
      syncs: true,
      held: copy.held,
      drafts: copy.drafts,
    });

    yield* first.call("TASKS_REFRESH", undefined);
    yield* first.listed(agentRows);

    for (
      let at = 0;
      at < 400 &&
      (first.last()?.tasks.length !== tasks || (first.last()?.taskAgents?.length ?? 0) < agents);
      at += 1
    ) {
      yield* tick;
      yield* TestClock.adjust(Duration.millis(100));
    }

    for (let at = 0; at < 100; at += 1) {
      yield* tick;
      yield* TestClock.adjust(Duration.millis(1000));
    }

    return {
      tasks: first.last()?.tasks.length ?? 0,
      agents: first.last()?.taskAgents?.length ?? 0,
    } satisfies Counts;
  });

export const relaunched = (
  backend: LocalStoreBackendSeam,
  { mark, now }: Marks,
  housekeeping: Housekeeping,
) =>
  Effect.gen(function* () {
    const service: FakeService = accountRows(0, 0).service;
    const poolDrawn = yield* Deferred.make<void>();
    const said = yield* Deferred.make<Counts>();
    let saidAt = 0;
    const opened = yield* pooled(backend, Deferred.await(poolDrawn));
    const { copy, pool } = opened;

    const kernel = {
      runMode: { sendsNetwork: true },
      now: () => 0,
      createId: () => crypto.randomUUID(),
      emit: (kind: GatewayEventKind, payload: WireValue) => {
        if (kind !== GATEWAY_EVENT.TASKS_CHANGED || saidAt !== 0) return;
        const view = Option.getOrUndefined(toldView(payload));

        if (view?.listed !== true) return;
        saidAt = now();
        mark("launch.list.drawn");

        Deferred.doneUnsafe(
          said,
          Effect.succeed({
            tasks: view.tasks?.length ?? -1,
            agents: view.taskAgents?.length ?? -1,
          }),
        );
      },
    };

    const focus = yield* windowFocus;
    const kept = yield* keptContent(KEPT_CONTENT_CHARACTERS);
    const account = { capabilitiesActive: () => true };
    const member = () => ({ userId: ACCOUNT, name: "Dana" });

    const tasks = yield* composeTasks({
      kernel,
      recordProductEvent: () => undefined,
      account,
      client: service,
      accountId: () => ACCOUNT,
      member,
      kept,
      focus,
      pool,
      offlineRefused: { clear: () => undefined },
      held: copy.held,
      drafts: copy.drafts,
      syncs: () => true,
    }).pipe(Effect.provide(noNetwork));

    const workspaces = yield* composeWorkspaces({
      kernel,
      account,
      client: service,
      accountId: () => ACCOUNT,
      member,
      kept,
      focus,
      pool,
      githubMoved: Effect.void,
      modelsMoved: Effect.void,
      recordProductEvent: () => undefined,
      tasks: tasks.workspaces,
      held: copy.held,
    }).pipe(Effect.provide(noNetwork));

    yield* tasks.link({ workspacesRefreshed: workspaces.refreshed });

    yield* Effect.forkScoped(
      Effect.andThen(
        housekeeping === HOUSEKEEPING.POOL_AFTER_LIST ? tasks.listLaid : Effect.void,
        Deferred.succeed(poolDrawn, undefined),
      ),
    );
    mark("launch.store.opening");
    const startedAt = now();
    yield* storeOpened(opened, housekeeping === HOUSEKEEPING.EARLY ? Effect.void : tasks.listLaid);
    const openedAt = now();
    mark("launch.store.opened");
    yield* tasks.open;
    const counts = yield* Deferred.await(said);

    return {
      openMs: openedAt - startedAt,
      listedMs: saidAt - openedAt,
      ...counts,
    } satisfies Relaunched;
  });
