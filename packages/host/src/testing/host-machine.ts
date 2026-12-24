import { NodeFileSystem, NodePath } from "@effect/platform-node";
import { PRODUCT_PLATFORM } from "@repo/features/analytics";
import { noNetwork } from "@repo/wire/testing";
import { ConfigProvider, Layer } from "effect";
import type * as HttpClient from "effect/http/HttpClient";
import { hostKernelLayer } from "../effect/kernel.js";
import {
  AppIdentity,
  Environment,
  ExternalOpener,
  IdSource,
  RunMode,
  reporterLayer,
  ShutdownSignal,
  StateRoot,
} from "../effect/seams.js";
import type { OpenExternal } from "../host-kernel.js";
import { runModeFor } from "../run-mode.js";

export function machineOver(
  stateRoot: string,
  options: {
    readonly service?: Layer.Layer<HttpClient.HttpClient>;
    readonly openExternal?: OpenExternal;
  } = {},
) {
  return Layer.provideMerge(
    hostKernelLayer,
    Layer.mergeAll(
      Layer.succeed(StateRoot, stateRoot),
      Layer.succeed(
        RunMode,
        runModeFor({ capture: false, fixture: options.service === undefined }),
      ),
      Layer.succeed(AppIdentity, {
        appVersion: "0.0.0-test",
        packaged: false,
        platform: PRODUCT_PLATFORM.DESKTOP,
      }),
      Layer.succeed(Environment, ConfigProvider.fromEnvRecord({})),
      Layer.succeed(IdSource, { create: () => "id" }),
      Layer.succeed(ExternalOpener, {
        open: options.openExternal ?? (async () => undefined),
      }),
      reporterLayer(() => undefined),
      Layer.succeed(ShutdownSignal, { notify: undefined }),
      NodeFileSystem.layer,
      NodePath.layer,
      options.service ?? noNetwork,
    ),
  );
}
