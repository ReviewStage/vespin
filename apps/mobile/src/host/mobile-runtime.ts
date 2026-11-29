/**
 * mobile-runtime.ts -- the app's one runtime edge: the host composed and started on one runtime, which every act runs on, and drained as that runtime is disposed.
 *
 * This module is a runtime edge, as
 * the web's `web-root.tsx` is: it builds the app's one runtime over the
 * host's layer (`compose-mobile.ts`) and hands the root what stands.
 * Nothing else in the app runs an Effect.
 */

import { followStream, type OpenedStream } from "@repo/host/follow-stream";
import { Effect, Fiber, Layer, ManagedRuntime } from "effect";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import type * as HttpClient from "effect/http/HttpClient";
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
export type MobileHostStartOptions = Omit<MobileHostOptions, "httpClient" | "fork"> & {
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

/** The host as started: what the screens read and act through, the follows they hold open, and its close, which drains it. */
export interface StandingMobileHost extends MobileHost {
  readonly follow: HostFollow;
  readonly close: () => Promise<void>;
}

/**
 * Composes the host and reads what stands once every composer has started
 * and the first bootstrap is in the document. A host that cannot stand
 * rejects, its runtime disposed, so the root can say so.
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

  // The reporters stand beneath the host, so every fiber it forks and every act reports through them.
  runtime = ManagedRuntime.make(
    Layer.provideMerge(
      composeMobile({ ...launch, httpClient, fork }),
      errorReporting ?? Layer.empty,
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
