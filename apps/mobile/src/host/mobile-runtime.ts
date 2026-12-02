/**
 * mobile-runtime.ts -- the app's one runtime edge: the host composed and started on one runtime, which every act runs on, and drained as that runtime is disposed.
 *
 * This module is a runtime edge, as
 * the web's `web-root.tsx` is: it builds the app's one runtime over the
 * host's layer (`compose-mobile.ts`) and hands the root what stands.
 * Nothing else in the app runs an Effect.
 *
 * Every fiber of it runs on `@repo/runtime`'s `budgetedScheduler`, because
 * Effect's default yields through `setImmediate`, which React Native shims
 * onto a microtask, so no yield of the host's ever handed the JS thread
 * back and a sliced read held it from its first slice to its last. The
 * desktop and the host daemon keep Effect's default, over Node's own
 * `setImmediate`.
 */

import { HOSTED_SERVICE_PATH } from "@repo/features";
import { GATE_STEP, type GateStep } from "@repo/host";
import { followStream, type OpenedStream } from "@repo/host/follow-stream";
import { budgetedScheduler } from "@repo/runtime/effect";
import { Effect, Fiber, Layer, ManagedRuntime, Scheduler } from "effect";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as HttpClient from "effect/http/HttpClient";
import { LAUNCH_PHASE, type LaunchPhase, noteLaunchPhase } from "../launch-phases.js";
import {
  composeMobile,
  type MobileHost,
  type MobileHostOptions,
  MobileHostTag,
} from "./compose-mobile.js";

/**
 * What the app's root hands the start: what this launch is, every fixture
 * option `composeMobile` reads among it, the device as the host reads it,
 * and the client and reporters it stands on. Note that it is `composeMobile`'s
 * own options but for what the start makes itself, and is handed on whole,
 * because a launch option forwarded by name was dropped here once
 * (`-resetCredits`), so its fixture stood without the plan it asked for.
 */
export type MobileHostStartOptions = Omit<
  MobileHostOptions,
  "httpClient" | "fork" | "watchServiceCalls" | "watchGate"
> & {
  /** The client every service call goes out on; the device's fetch where none is given. */
  readonly httpClient?: Layer.Layer<HttpClient.HttpClient>;
  /** Effect's reporters the host's runtime stands on, Sentry's among them; Effect's own where none is given. */
  readonly errorReporting?: Layer.Layer<never>;
};

/** A stream the screens hold open on the act port, such as a transcript's follow, until the stop handed back is called. */
export type HostFollow = <View>(
  open: () => Promise<OpenedStream<View>>,
  take: (view: View) => void,
) => () => void;

/** The host as started: what the screens read and act through, the follows they hold open, when the account's opening beside it is over, and its close, which drains it. */
export interface StandingMobileHost extends Omit<MobileHost, "opened"> {
  readonly follow: HostFollow;
  /** Answers once the account's concerns have opened beside the standing host; rejects with what ended the opening, its close among it. */
  readonly opened: Promise<void>;
  readonly close: () => Promise<void>;
}

/** Whether a request's address is the Inbox's items read, its query aside. */
function readsInboxItems(url: string): boolean {
  return url.split("?")[0]?.endsWith(HOSTED_SERVICE_PATH.LIVE_INBOX_ITEMS) === true;
}

/**
 * `client`, noting when the launch's first Inbox items read went out and
 * when its answer's headers came back (`LAUNCH_PHASE.INBOX_SENT`,
 * `INBOX_ANSWERED`), over the socket or HTTP alike, so `app:ready` says how
 * much of its wait was the service's. Note that only the path is read, and
 * nothing of the request or its answer is kept.
 */
function notingInboxRead(client: HttpClient.HttpClient): HttpClient.HttpClient {
  return client.pipe(
    HttpClient.tapRequest((request) =>
      Effect.sync(() => {
        if (readsInboxItems(request.url)) noteLaunchPhase(LAUNCH_PHASE.INBOX_SENT);
      }),
    ),
    HttpClient.tap((response) =>
      Effect.sync(() => {
        if (readsInboxItems(response.request.url)) noteLaunchPhase(LAUNCH_PHASE.INBOX_ANSWERED);
      }),
    ),
  );
}

/** The launch phase each step of the account gate's opening reaches; none for a step the phone's launch does not tell apart. */
const GATE_PHASE: Readonly<Record<GateStep, LaunchPhase | undefined>> = {
  [GATE_STEP.ACCESS]: LAUNCH_PHASE.GATE_ACCESS,
  [GATE_STEP.LOCAL]: undefined,
  [GATE_STEP.LAID]: undefined,
  [GATE_STEP.TASKS]: LAUNCH_PHASE.GATE_TASKS,
  [GATE_STEP.WORKSPACES]: LAUNCH_PHASE.GATE_WORKSPACES,
  [GATE_STEP.AGENTS]: LAUNCH_PHASE.GATE_AGENTS,
  [GATE_STEP.OPEN]: LAUNCH_PHASE.GATE_OPEN,
};

/** Notes that the launch's account gate finished `step`, so a launch that never stood says which step it still waited on. */
function notingGateStep(step: GateStep): void {
  const phase = GATE_PHASE[step];

  if (phase !== undefined) noteLaunchPhase(phase);
}

/**
 * Composes the host and reads what stands once every composer has started
 * and the first bootstrap is in the document, the account's concerns then
 * opening beside it (`opened`). A host that cannot stand rejects, its
 * runtime disposed, so the root can say so.
 */
export async function startMobileHost(
  options: MobileHostStartOptions,
): Promise<StandingMobileHost> {
  const { errorReporting, httpClient: given, ...launch } = options;
  const httpClient = given ?? FetchHttpClient.layer;
  // Note that a count is forked only once the host stands, by which time the runtime is set.
  let runtime: ManagedRuntime.ManagedRuntime<MobileHostTag, unknown>;

  // A defect in a count is reported, as the desktop's acts are.
  const fork = (effect: Effect.Effect<void>): void => {
    runtime.runFork(Effect.withErrorReporting(effect, { defectsOnly: true }));
  };

  // The reporters and the scheduler stand beneath the host, so every fiber it forks and every act reports through them and yields to the event loop.
  runtime = ManagedRuntime.make(
    Layer.provideMerge(
      composeMobile({
        ...launch,
        httpClient,
        watchServiceCalls: notingInboxRead,
        watchGate: notingGateStep,
        fork,
      }),
      [errorReporting ?? Layer.empty, Layer.succeed(Scheduler.Scheduler, budgetedScheduler())],
    ),
  );

  try {
    const host = await runtime.runPromise(MobileHostTag);

    // A follow runs on the host's runtime, opened again as it breaks, until its stop interrupts it.
    const follow: HostFollow = (open, take) => {
      const fiber = runtime.runFork(followStream(open, take));

      return () => {
        runtime.runFork(Fiber.interrupt(fiber));
      };
    };

    return {
      bridge: host.bridge,
      opened: runtime.runPromise(host.opened),
      acts: host.acts,
      inboxRows: host.inboxRows,
      taskListRows: host.taskListRows,
      follow,
      close: () => runtime.dispose(),
    };
  } catch (error) {
    await runtime.dispose();
    throw error;
  }
}
