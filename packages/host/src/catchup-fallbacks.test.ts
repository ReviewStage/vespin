import { NodeFileSystem } from "@effect/platform-node";
import { expect, it } from "@effect/vitest";
import type { ProductEvent } from "@repo/features/analytics";
import { temporaryDirectoryScoped } from "@repo/runtime/testing";
import { APP_SETTING_SCHEMA } from "@repo/settings";
import { recordingHttpClient } from "@repo/wire/testing";
import { Context, Effect, Layer } from "effect";
import { CatchupFallbacks } from "./catchup-fallbacks.js";
import { hostAssemblyLayer } from "./compose-host.js";
import { HostAssemblyTag, hostStandingLayer } from "./effect/host.js";
import { PlatformEventCapture } from "./effect/seams.js";
import { fixedAccountSource } from "./testing/fixed-account-source.js";
import { machineOver } from "./testing/host-machine.js";

it.live("a built host counts each fallback reason once a run, and only while usage is shared", () =>
  Effect.gen(function* () {
    const stateRoot = yield* temporaryDirectoryScoped("catchup-fallbacks-");
    const service = recordingHttpClient(() => new Response(null, { status: 503 }));

    const falling = Effect.fnUntraced(function* (usageData: boolean) {
      const captured: ProductEvent[] = [];

      const built = yield* Layer.build(
        hostStandingLayer.pipe(
          Layer.provideMerge(hostAssemblyLayer([])),
          Layer.provide(
            Layer.mergeAll(
              machineOver(stateRoot, { service: service.layer }),
              fixedAccountSource(),
              Layer.succeed(PlatformEventCapture, (event) => void captured.push(event)),
            ),
          ),
        ),
      );

      yield* Context.get(built, HostAssemblyTag).acts.SETTING_UPDATE({
        field: APP_SETTING_SCHEMA.usageData.field,
        value: usageData,
      });
      const count = yield* Effect.provideContext(CatchupFallbacks, built);
      count("stalled");
      count("stalled");
      count("unanswered");

      return captured.flatMap(({ name, properties }) =>
        name === "sync:catchup_fallback" ? [properties] : [],
      );
    }, Effect.scoped);

    expect(yield* falling(false)).toEqual([]);
    expect(yield* falling(true)).toEqual([
      { catchup_fallback_reason: "stalled" },
      { catchup_fallback_reason: "unanswered" },
    ]);
  }).pipe(Effect.scoped, Effect.provide(NodeFileSystem.layer)),
);
