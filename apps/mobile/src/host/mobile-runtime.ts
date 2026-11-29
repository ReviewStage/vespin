/**
 * mobile-runtime.ts -- the app's one runtime edge: the host composed and started on one runtime, which every act runs on, and drained as that runtime is disposed.
 *
 * This module is a runtime edge, as
 * the web's `web-root.tsx` is: it builds the app's one runtime over the
 * host's layer (`compose-mobile.ts`) and hands the root what stands.
 * Nothing else in the app runs an Effect.
 */

import { HOSTED_SERVICE_PATH } from "@repo/features";
import type { RunProfile } from "@repo/host/app-state";
import { followStream, type OpenedStream } from "@repo/host/follow-stream";
import { Effect, Fiber, Layer, ManagedRuntime } from "effect";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as HttpClient from "effect/http/HttpClient";
import { LAUNCH_PHASE, noteLaunchPhase } from "../launch-phases.js";
import {
  composeMobile,
  type DeviceSeams,
  type MobileHost,
  MobileHostTag,
} from "./compose-mobile.js";

/** What the app's root hands the start: the device as the host reads it, and what this launch is. */
export interface MobileHostStartOptions {
  /** The profile a fixture run stands on; none for a live run. */
  readonly fixture: RunProfile | undefined;
  /** Whether a fixture run stands as the service's refusal of an old build leaves it; never in a live run. */
  readonly fixtureUpdateNeeded?: boolean | undefined;
  /** Whether a fixture run holds a machine's ask for an agent's command; never in a live run. */
  readonly fixtureMachineAsk?: boolean | undefined;
  readonly fixtureSetupOwed?: boolean | undefined;
  readonly fixtureInboxOff?: boolean | undefined;
  /** Whether a fixture run's account stands with the Inbox feed experiment on; never in a live run. */
  readonly fixtureInboxFeed?: boolean | undefined;
  /** Whether a fixture run refuses the writes a flow presses; never in a live run. */
  readonly fixtureRefusesWrites?: boolean | undefined;
  /** Where a fixture run's agent recording is served over HTTP on the rig; never in a live run. */
  readonly fixtureMediaOrigin?: string | undefined;
  /** This build's version, as the app's config names it. */
  readonly appVersion: string;
  /** Where the host keeps its files. */
  readonly stateRoot: string;
  readonly device: DeviceSeams;
  /** The client every service call goes out on; the device's fetch where none is given. */
  readonly httpClient?: Layer.Layer<HttpClient.HttpClient>;
  /** Effect's reporters the host's runtime stands on, Sentry's among them; Effect's own where none is given. */
  readonly errorReporting?: Layer.Layer<never>;
}

/** A stream the screens hold open on the act port, such as a transcript's follow, until the stop handed back is called. */
export type HostFollow = <View>(
  open: () => Promise<OpenedStream<View>>,
  take: (view: View) => void,
) => () => void;

/** The host as started: what the screens read and act through, the follows they hold open, and its close, which drains it. */
export interface StandingMobileHost extends MobileHost {
  readonly follow: HostFollow;
  readonly close: () => Promise<void>;
}

/** Whether a request's address is the Inbox's items read, its query aside. */
function readsInboxItems(url: string): boolean {
  return url.split("?")[0]?.endsWith(HOSTED_SERVICE_PATH.LIVE_INBOX_ITEMS) === true;
}

/**
 * The client `layer` gives, noting when the launch's first Inbox items read
 * went out and when its answer's headers came back
 * (`LAUNCH_PHASE.INBOX_SENT`, `INBOX_ANSWERED`), so `app:ready` says how
 * much of its wait was the service's. Note that only the path is read, and
 * nothing of the request or its answer is kept.
 */
function notingInboxRead(
  layer: Layer.Layer<HttpClient.HttpClient>,
): Layer.Layer<HttpClient.HttpClient> {
  const noted = Effect.gen(function* () {
    const client = yield* HttpClient.HttpClient;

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
  });

  return Layer.effect(HttpClient.HttpClient)(noted).pipe(Layer.provide(layer));
}

/**
 * Composes the host and reads what stands once every composer has started
 * and the first bootstrap is in the document. A host that cannot stand
 * rejects, its runtime disposed, so the root can say so.
 */
export async function startMobileHost(
  options: MobileHostStartOptions,
): Promise<StandingMobileHost> {
  const httpClient = notingInboxRead(options.httpClient ?? FetchHttpClient.layer);
  // Note that a count is forked only once the host stands, by which time the runtime is set.
  let runtime: ManagedRuntime.ManagedRuntime<MobileHostTag, unknown>;

  // A defect in a count is reported, as the desktop's acts are.
  const fork = (effect: Effect.Effect<void>): void => {
    runtime.runFork(Effect.withErrorReporting(effect, { defectsOnly: true }));
  };

  // The reporters stand beneath the host, so every fiber it forks and every act reports through them.
  runtime = ManagedRuntime.make(
    Layer.provideMerge(
      composeMobile({
        httpClient,
        fork,
        fixture: options.fixture,
        fixtureUpdateNeeded: options.fixtureUpdateNeeded,
        fixtureMachineAsk: options.fixtureMachineAsk,
        fixtureSetupOwed: options.fixtureSetupOwed,
        fixtureInboxOff: options.fixtureInboxOff,
        fixtureInboxFeed: options.fixtureInboxFeed,
        fixtureRefusesWrites: options.fixtureRefusesWrites,
        fixtureMediaOrigin: options.fixtureMediaOrigin,
        appVersion: options.appVersion,
        stateRoot: options.stateRoot,
        device: options.device,
      }),
      options.errorReporting ?? Layer.empty,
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
