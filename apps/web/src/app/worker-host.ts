import type { AppBridge } from "@repo/host/bridge";
import type { ActPortClient } from "@repo/host/contract";
import type { DuplicateGatewayMethod, DuplicateHostAct } from "@repo/host/effect";
import {
  type HostPage,
  type HostWorker,
  type HostWorkerTold,
  hostItemsIn,
  putItem,
  type WorkerFailure,
  type WorkerTells,
} from "@repo/host/web-host";
import { tabStorage } from "@repo/host/web-store";
import { openPushStream } from "@repo/panel/app-bridge";
import { reportUnexpected } from "@repo/runtime/effect";
import { expose, type Remote, transfer, wrap } from "comlink";
import { Effect, Exit, Layer, Scope } from "effect";
import { EARLY_SESSION, fetchTakingEarlySession } from "./early-session";
import { tabPage } from "./tab-page";
import { composeWeb, signInLeft, type WebHost, type WebHostOptions, WebHostTag } from "./web-host";
import { type WebSentryReports, webDeploymentCommit } from "./web-sentry";

export interface WorkerHostOptions extends WebHostOptions {
  readonly captureException: WebSentryReports["captureException"];
}

async function earlySessionBody(): Promise<string | undefined> {
  try {
    const answer = await fetchTakingEarlySession(new URL(EARLY_SESSION.PATH, location.origin), {
      credentials: "same-origin",
    });

    return answer.ok ? await answer.text() : undefined;
  } catch {
    return undefined;
  }
}

function errorOf({ name, message, stack }: WorkerFailure): Error {
  const error = new Error(message);
  error.name = name;

  if (stack !== undefined) error.stack = stack;

  return error;
}

const openedWorker = Effect.acquireRelease(
  Effect.sync(() => new Worker(new URL("./host-worker.ts", import.meta.url), { type: "module" })),
  (worker) => Effect.sync(() => worker.terminate()),
);

const workerFailed = (worker: Worker) =>
  Effect.callback<never, Error>((resume) => {
    const failed = (event: ErrorEvent) =>
      resume(Effect.fail(new Error(event.message || "The host's worker did not load")));

    worker.addEventListener("error", failed);

    return Effect.sync(() => worker.removeEventListener("error", failed));
  });

const startedWorker = Effect.fnUntraced(function* (options: WorkerHostOptions) {
  const { history, linkPlatform, captureException } = options;
  const storage = tabStorage();
  const worker = yield* openedWorker;
  // SAFETY: the worker exposes both; a told method answers nothing, so its caller drops the promise `Remote` adds.
  const host = wrap<HostWorker>(worker) as Remote<HostWorker> & HostWorkerTold;
  const tab = yield* tabPage({ history, storage, linkPlatform, signInLeft, tells: host });

  const answered: HostPage & WorkerTells = {
    ...tab.page,
    stored: (item) => putItem(storage, item),
    failed: (failure, hint) => {
      captureException(errorOf(failure), hint);
    },
  };

  expose(answered, worker);

  const acts = new MessageChannel();
  void earlySessionBody().then(host.sessionRead);

  yield* Effect.raceFirst(
    Effect.tryPromise(() =>
      host.start(
        {
          run: { origin: location.origin, appVersion: webDeploymentCommit() },
          stored: hostItemsIn(storage),
        },
        transfer(acts.port2, [acts.port2]),
      ),
    ),
    workerFailed(worker),
  );

  const bridge = async (client: ActPortClient): Promise<AppBridge> => {
    const pushes = openPushStream(client);
    await pushes.opened;

    return {
      ...pushes.listeners,
      requestAppState: host.requestAppState,
      notifyReady: tab.notifyReady,
      pageTaskList: host.pageTaskList,
      wantTaskListRows: host.wantTaskListRows,
    };
  };

  return {
    bridge,
    actPort: acts.port1,
    actPortClient: tab.actPortClient,
    platform: tab.platform,
  } satisfies WebHost;
});

export function composeWebInWorker(
  options: WorkerHostOptions,
): Layer.Layer<WebHostTag, DuplicateGatewayMethod | DuplicateHostAct> {
  return Layer.unwrap(
    Effect.gen(function* () {
      const scope = yield* Scope.fork(yield* Effect.scope);
      const started = yield* Effect.exit(Scope.provide(startedWorker(options), scope));

      if (Exit.isSuccess(started)) return Layer.succeed(WebHostTag, started.value);
      yield* Scope.close(scope, started);
      yield* reportUnexpected("the tab's host did not start in its worker", {});

      return composeWeb(options);
    }),
  );
}
