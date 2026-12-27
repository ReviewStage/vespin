import type { DatabaseServices } from "@repo/database/core/query";
import type { SandboxRegistry } from "@repo/sandbox";
import { Effect, Layer } from "effect";
import { HttpClient, HttpRouter } from "effect/http";
import type { AgentImage } from "../agents/coder-host/agent-image.js";
import { keepRunningSandboxesUp } from "../agents/coder-host/reconcile.js";
import { putAwayIdleSandboxesOfEachProvider } from "../agents/coder-host/sandbox-put-away.js";
import { stopIdleHostSandboxes } from "../agents/machine/host-sandbox.js";
import { pruneSandboxNamespaceRecords } from "../agents/sandbox-namespace-prune.js";
import { sweepSandboxPool } from "../agents/sandbox-pool.js";
import { HostedEnvironment } from "../environment.js";
import type { GitHubApp } from "../github/github-app.js";
import { effectPassthrough, hostedNotFoundRoute } from "../http/http-effect.js";
import { type CronMonitor, sentryCronCheckIns } from "../observability/sentry.js";
import { ANY_METHOD, type WebRoutes } from "../route.js";
import { nudgeQuietTasks } from "../tasks/quiet-task-nudges.js";
import { CRON_JOB, MAINTENANCE_SWEEP, MAINTENANCE_SWEEP_PATH } from "./maintenance-bounds.js";
import { handleMaintenanceSweep } from "./maintenance-sweep.js";

const SWEEP_MONITOR: CronMonitor = {
  slug: CRON_JOB.SWEEP,
  crontab: MAINTENANCE_SWEEP.CRONTAB,
  maxRuntimeMinutes: 1,
  checkInMarginMinutes: 1,
  failuresBeforeIssue: 3,
};

type AgentImageLayer = Layer.Layer<AgentImage, never, DatabaseServices | SandboxRegistry>;

const maintenanceSweepEffect = /* @__PURE__ */ Effect.fn("web/maintenanceSweepEffect")(function* (
  request: Request,
  image: AgentImageLayer,
): Effect.fn.Return<
  Response,
  unknown,
  DatabaseServices | HostedEnvironment | HttpClient.HttpClient | GitHubApp | SandboxRegistry
> {
  const environment = yield* HostedEnvironment;
  const http = yield* HttpClient.HttpClient;

  return yield* handleMaintenanceSweep({
    request,
    cronSecret: environment.cronSecret,
    monitor: sentryCronCheckIns(SWEEP_MONITOR),
    keepSandboxesUp: keepRunningSandboxesUp,
    putAwaySandboxes: (now) =>
      Effect.provideService(putAwayIdleSandboxesOfEachProvider(now), HttpClient.HttpClient, http),
    stopIdleHostSandboxes,
    pruneSandboxRecords: pruneSandboxNamespaceRecords,
    sweepSandboxPool: () => Effect.provide(sweepSandboxPool(), image),
    nudgeQuietTasks: (now, late) =>
      Effect.provideService(nudgeQuietTasks(now, late), HttpClient.HttpClient, http),
  });
});

export function maintenanceApp(
  image: AgentImageLayer,
): WebRoutes<
  DatabaseServices | HostedEnvironment | HttpClient.HttpClient | GitHubApp | SandboxRegistry
> {
  return Layer.mergeAll(
    HttpRouter.add(
      ANY_METHOD,
      MAINTENANCE_SWEEP_PATH,
      effectPassthrough((request) => maintenanceSweepEffect(request, image)),
    ),
    hostedNotFoundRoute,
  );
}
