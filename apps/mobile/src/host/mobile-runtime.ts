import { HOSTED_SERVICE_PATH } from "@repo/features";
import { LIVE_SOCKET } from "@repo/features/live-wire";
import { GATE_STEP, type GateStep } from "@repo/host";
import { followStream, type OpenedStream } from "@repo/host/follow-stream";
import { budgetedScheduler } from "@repo/runtime/effect";
import { Deferred, Effect, Exit, Fiber, Layer, ManagedRuntime, Scheduler } from "effect";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as HttpClient from "effect/http/HttpClient";
import type * as HttpClientResponse from "effect/http/HttpClientResponse";
import {
  hearLaunchPhases,
  LAUNCH_PHASE,
  type LaunchPhase,
  launchPhaseNoted,
  noteLaunchPhase,
} from "../launch-phases.js";
import { LIVE_STEP, noteLiveStep } from "../live-steps.js";
import { type AppStateObserved, appStateObserved } from "./app-state-observed.js";
import {
  composeMobile,
  type MobileHost,
  type MobileHostOptions,
  MobileHostTag,
} from "./compose-mobile.js";

export type MobileHostStartOptions = Omit<
  MobileHostOptions,
  "httpClient" | "fork" | "watchServiceCalls" | "watchGate" | "firstDrawn"
> & {
  readonly errorReporting?: Layer.Layer<never>;
};

export type HostFollow = <View>(
  open: () => Promise<OpenedStream<View>>,
  take: (view: View) => void,
) => () => void;

export interface StandingMobileHost extends Omit<MobileHost, "begin" | "opened" | "state"> {
  readonly state: AppStateObserved;
  readonly follow: HostFollow;
  readonly begin: () => void;
  readonly opened: Promise<void>;
  readonly close: () => Promise<void>;
}

function readsInboxItems(url: string): boolean {
  return url.split("?")[0]?.endsWith(HOSTED_SERVICE_PATH.LIVE_INBOX_ITEMS) === true;
}

function answersLiveRead({ request, status }: HttpClientResponse.HttpClientResponse): boolean {
  return status < 300 && request.url.split("?")[0]?.includes(LIVE_SOCKET.READ_PREFIX) === true;
}

function notingLiveReads(client: HttpClient.HttpClient): HttpClient.HttpClient {
  return client.pipe(
    HttpClient.tapRequest((request) =>
      Effect.sync(() => {
        if (readsInboxItems(request.url)) noteLaunchPhase(LAUNCH_PHASE.INBOX_SENT);
      }),
    ),
    HttpClient.tap((response) =>
      Effect.sync(() => {
        if (readsInboxItems(response.request.url)) noteLaunchPhase(LAUNCH_PHASE.INBOX_ANSWERED);

        if (answersLiveRead(response)) noteLiveStep(LIVE_STEP.ANSWERED);
      }),
    ),
  );
}

const GATE_PHASE: Readonly<Record<GateStep, LaunchPhase | undefined>> = {
  [GATE_STEP.ACCESS]: LAUNCH_PHASE.GATE_ACCESS,
  [GATE_STEP.LOCAL]: undefined,
  [GATE_STEP.LAID]: undefined,
  [GATE_STEP.TASKS]: LAUNCH_PHASE.GATE_TASKS,
  [GATE_STEP.WORKSPACES]: LAUNCH_PHASE.GATE_WORKSPACES,
  [GATE_STEP.AGENTS]: LAUNCH_PHASE.GATE_AGENTS,
  [GATE_STEP.OPEN]: LAUNCH_PHASE.GATE_OPEN,
};

function notingGateStep(step: GateStep): void {
  const phase = GATE_PHASE[step];

  if (phase !== undefined) noteLaunchPhase(phase);
}

interface LaunchDrawn {
  readonly drawn: Effect.Effect<void>;
  readonly stop: () => void;
}

function launchDrawn(): LaunchDrawn {
  const drawn = Deferred.makeUnsafe<void>();
  let stop = (): void => {};

  const settle = (): void => {
    if (!launchPhaseNoted(LAUNCH_PHASE.FIRST_FRAME)) return;
    stop();
    requestAnimationFrame(() => {
      setTimeout(() => Deferred.doneUnsafe(drawn, Exit.void), 0);
    });
  };

  stop = hearLaunchPhases(settle);
  settle();

  return { drawn: Deferred.await(drawn), stop: () => stop() };
}

export async function startMobileHost(
  options: MobileHostStartOptions,
): Promise<StandingMobileHost> {
  const { errorReporting, ...launch } = options;
  let runtime: ManagedRuntime.ManagedRuntime<MobileHostTag, unknown>;
  const firstDrawn = launchDrawn();

  const fork = (effect: Effect.Effect<void>): void => {
    runtime.runFork(Effect.withErrorReporting(effect, { defectsOnly: true }));
  };

  runtime = ManagedRuntime.make(
    Layer.provideMerge(
      composeMobile({
        ...launch,
        httpClient: FetchHttpClient.layer,
        watchServiceCalls: notingLiveReads,
        watchGate: notingGateStep,
        firstDrawn: firstDrawn.drawn,
        fork,
      }),
      [errorReporting ?? Layer.empty, Layer.succeed(Scheduler.Scheduler, budgetedScheduler())],
    ),
  );

  try {
    const host = await runtime.runPromise(MobileHostTag);

    const follow: HostFollow = (open, take) => {
      const fiber = runtime.runFork(followStream(open, take));

      return () => {
        runtime.runFork(Fiber.interrupt(fiber));
      };
    };

    return {
      state: appStateObserved(host.state, (effect) => runtime.runFork(effect)),
      count: host.count,
      begin: () => {
        runtime.runFork(host.begin);
      },
      opened: runtime.runPromise(host.opened),
      acts: host.acts,
      inboxRows: host.inboxRows,
      keptNow: host.keptNow,
      readsOver: host.readsOver,
      follow,
      close: () => {
        firstDrawn.stop();

        return runtime.dispose();
      },
    };
  } catch (error) {
    firstDrawn.stop();
    await runtime.dispose();
    throw error;
  }
}
