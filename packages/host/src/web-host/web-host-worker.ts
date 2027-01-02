import {
  type SentryCaptureHint,
  sentryReporterLayer,
  workerUncaughtHint,
} from "@repo/features/sentry-reporting";
import { type Endpoint, expose, type Remote, wrap } from "comlink";
import { Effect, Layer, ManagedRuntime } from "effect";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import { WindowPushes } from "../act-port/index.js";
import type { AppStateRead, TaskListRowsWanted } from "../app-state.js";
import { publishAppStateChanges } from "../client/index.js";
import { PUSH } from "../contract/index.js";
import {
  type SendMetric,
  type SentryMetrics,
  sentryMetricsOver,
  sentryTelemetryLayer,
} from "../sentry-telemetry.js";
import { FILES_KEY } from "../web-store/local-storage-file-system.js";
import { PAGE, WebClientTag, type WebHostRun, webHostLayer } from "./compose-web-host.js";
import { mirroredStorage, type StoredItem } from "./mirrored-storage.js";
import { type HostPage, type PageTells, pageHeard } from "./page.js";

export interface WorkerFailure {
  readonly name: string;
  readonly message: string;
  readonly stack?: string | undefined;
}

export interface WorkerTells {
  readonly stored: (item: StoredItem) => void;
  readonly failed: (failure: WorkerFailure, hint: SentryCaptureHint) => void;
  readonly measured: (send: keyof SentryMetrics, ...metric: Parameters<SendMetric>) => void;
}

interface WorkerStart {
  readonly run: Omit<WebHostRun, "fixture">;
  readonly stored: readonly StoredItem[];
}

export interface HostWorker {
  readonly start: (start: WorkerStart, acts: MessagePort) => Promise<void>;
  readonly requestAppState: () => Promise<AppStateRead>;
}

export interface EarlyAnswer {
  readonly status: number;
  readonly body: string;
}

export interface HostWorkerTold extends Omit<PageTells, "filesChanged"> {
  readonly sessionRead: (answer: EarlyAnswer | undefined) => void;
  readonly storedElsewhere: (item: StoredItem) => void;
  readonly pageTaskList: (ask: number) => void;
  readonly wantTaskListRows: (ask: number, wanted: TaskListRowsWanted) => void;
}

export interface WorkerLaunch {
  readonly end: Endpoint;
  readonly sessionPath: string;
  readonly onUncaught: (
    listener: (cause: unknown) => { readonly pageAwaitsStart: boolean },
  ) => void;
}

function failureOf(cause: unknown): WorkerFailure {
  if (!(cause instanceof Error)) return { name: "Error", message: String(cause) };

  return { name: cause.name, message: cause.message, stack: cause.stack };
}

export function runWebHostWorker({ end, sessionPath, onUncaught }: WorkerLaunch): void {
  const page: Remote<HostPage & WorkerTells> = wrap(end);
  const heard = pageHeard();
  const pushes = new WindowPushes<typeof PAGE>();
  const early = Promise.withResolvers<EarlyAnswer | undefined>();
  let sessionTaken = false;
  let started = false;
  let client: WebClientTag["Service"] | undefined;
  let takeStored: ((item: StoredItem) => void) | undefined;

  const { filesChanged, ...tells } = heard.tells;

  const report = (message: string): void => {
    console.warn(message);
  };

  const standing = (): WebClientTag["Service"] => {
    if (client === undefined) throw new Error("The tab's host does not stand yet");

    return client;
  };

  const own: HostWorker & HostWorkerTold = {
    ...tells,
    sessionRead: early.resolve,
    storedElsewhere: (item) => {
      takeStored?.(item);

      if (item[0] === FILES_KEY) filesChanged();
    },
    requestAppState: async () => {
      const { snapshot, state } = standing();
      const read = snapshot();
      const shown = pushes.readWhole(PAGE, read, state.taskList());

      return {
        ...read,
        taskList: shown.parts,
        ...(shown.more ? { taskListMore: true as const } : undefined),
        ...(shown.answered > 0 ? { taskListAnswered: shown.answered } : undefined),
      };
    },
    pageTaskList: (ask) => pushes.askPage(PAGE, ask),
    wantTaskListRows: (ask, wanted) => pushes.wantRows(PAGE, ask, wanted),
    start: async ({ run, stored }, acts) => {
      const sessionUrl = new URL(sessionPath, run.origin).href;

      const fetchTakingSession: typeof fetch = async (input, init) => {
        const asksSession = !sessionTaken && String(input) === sessionUrl;

        if (!asksSession) return fetch(input, init);
        sessionTaken = true;
        const answer = await early.promise;

        if (answer === undefined) return fetch(input, init);
        const { status, body } = answer;

        return new Response(body === "" ? null : body, { status });
      };

      const { storage, take, landed } = mirroredStorage(stored, (item) => page.stored(item));
      takeStored = take;

      const served = Layer.effectDiscard(
        Effect.gen(function* () {
          const composed = yield* WebClientTag;
          const { state, snapshot, servesActs } = composed;
          client = composed;

          yield* publishAppStateChanges(
            state,
            () => Effect.sync(() => pushes.pushState(PAGE, snapshot(), state.taskList())),
            report,
          );
          yield* servesActs(acts, pushes);
        }),
      );

      const runtime = ManagedRuntime.make(
        Layer.provideMerge(
          webHostLayer(
            {
              run,
              page,
              heard,
              storage,
              landed,
              httpClient: Layer.provide(
                FetchHttpClient.layer,
                Layer.succeed(FetchHttpClient.Fetch, fetchTakingSession),
              ),
              fork: (effect) => {
                runtime.runFork(Effect.withErrorReporting(effect, { defectsOnly: true }));
              },
              openPlace: (place) => {
                void page.focus();
                pushes.push(PAGE, PUSH.SHOW_LINK, { workspace: "", place });
              },
              report,
            },
            served,
          ),
          Layer.merge(
            sentryReporterLayer({
              captureException: (error, hint) => {
                page.failed(failureOf(error), hint);

                return "";
              },
            }),
            sentryTelemetryLayer(
              sentryMetricsOver((send, ...metric) => {
                page.measured(send, ...metric);
              }),
            ),
          ),
        ),
      );

      await runtime.runPromise(Effect.void);
      started = true;
    },
  };

  expose(own, end);
  onUncaught((cause) => {
    page.failed(failureOf(cause), workerUncaughtHint());

    return { pageAwaitsStart: !started };
  });
}
