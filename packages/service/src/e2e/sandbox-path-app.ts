import { randomUUID } from "node:crypto";
import type { DatabaseServices } from "@repo/database/core/query";
import { Sandbox } from "@repo/sandbox";
import {
  Cause,
  Clock,
  Config,
  Data,
  Duration,
  Effect,
  Exit,
  Layer,
  Option,
  Redacted,
} from "effect";
import { HttpRouter } from "effect/http";
import type { AgentImage } from "../agents/coder-host/agent-image.js";
import { agentSandboxLayer } from "../agents/terminal/agent-sandbox.js";
import {
  bearerMatchesSecret,
  errorResponse,
  HOSTED_API_ERROR,
  HOSTED_HTTP_STATUS,
  jsonResponse,
} from "../http/http.js";
import { effectPassthrough, hostedNotFoundRoute } from "../http/http-effect.js";
import { ANY_METHOD } from "../route.js";
import type { StepDone } from "./sandbox-path-outcome.js";
import {
  keptSnapshotIds,
  liveMachines,
  machineDestroyed,
  machineEvidence,
} from "./sandbox-path-provider.js";
import { snapshotPurged } from "./sandbox-path-purge.js";
import {
  CONTRACT_STEPS,
  causeSaid,
  environmentSecrets,
  probeBlobWritten,
  readSandboxPathReport,
  reportedOutput,
  SANDBOX_PATH_OUTCOME,
  SANDBOX_PATH_STEP,
  type SandboxPathReport,
  type SandboxPathStep,
  type StepRecord,
  type StoredSandboxPathReport,
  writeSandboxPathReport,
} from "./sandbox-path-report.js";
import { rowsNaming } from "./sandbox-path-rows.js";
import { STEP_BOUND, STEP_ORDER, STEP_RUN } from "./sandbox-path-steps.js";

export const SANDBOX_PATH_CHECK = {
  PATH: "/api/e2e/sandbox-path",
  SECRET: "SANDBOX_E2E_SECRET",
} as const;

const CALL_BUDGET = Duration.seconds(60);

const LEASE = Duration.minutes(6);

const METHOD = { GET: "GET", POST: "POST" } as const;

const PHASE = {
  REPORT_READ: "preflight: report read",
  LIVE_MACHINES: "preflight: live-machine list",
  REPORT_WRITE: "report write",
  SNAPSHOT_LIST: "preflight: snapshot list",
} as const;

const CHECK_FAILED = "sandbox-path-check-failed";

class SandboxPathFailed extends Data.TaggedError("SandboxPathFailed")<{
  readonly phase: string;
  readonly said: string;
}> {}

const phased =
  (phase: string) =>
  <A, E, R>(effect: Effect.Effect<A, E, R>): Effect.Effect<A, E | SandboxPathFailed, R> =>
    Effect.catchCause(
      effect,
      (cause): Effect.Effect<never, E | SandboxPathFailed> =>
        Cause.hasInterruptsOnly(cause)
          ? Effect.failCause(cause)
          : Effect.fail(new SandboxPathFailed({ phase, said: causeSaid(cause) })),
    );

class ReportMoved extends Data.TaggedError("ReportMoved") {}

const reportWritten = (from: Option.Option<string>, report: SandboxPathReport) =>
  writeSandboxPathReport(from, report).pipe(
    phased(PHASE.REPORT_WRITE),
    Effect.flatMap((written) =>
      Option.match(written, {
        onNone: () => Effect.fail(new ReportMoved()),
        onSome: Effect.succeed,
      }),
    ),
  );

const reportRead = (namespace: string) =>
  readSandboxPathReport(namespace).pipe(phased(PHASE.REPORT_READ));

const isoOf = (ms: number) => new Date(ms).toISOString();

function stepAfter(
  step: SandboxPathStep,
  now: number,
  report: SandboxPathReport,
): SandboxPathReport {
  const at = STEP_ORDER.indexOf(step);
  const skipping = report.skipped ?? [];
  const next = STEP_ORDER.slice(at + 1).find((each) => !skipping.includes(each)) ?? null;
  const passedOver = STEP_ORDER.slice(at + 1, next === null ? undefined : STEP_ORDER.indexOf(next));

  const skippedRecords = passedOver.map((each) => ({
    step: each,
    startedAt: isoOf(now),
    endedAt: isoOf(now),
    outcome: SANDBOX_PATH_OUTCOME.SKIPPED,
    facts: { skipped: "asked when the run started" },
  }));

  return { ...report, next, steps: [...report.steps, ...skippedRecords] };
}

function currentRecord(report: SandboxPathReport): StepRecord | undefined {
  return report.steps.findLast((each) => each.step === report.next);
}

function withRecord(report: SandboxPathReport, record: StepRecord): SandboxPathReport {
  const others = report.steps.filter((each) => each.step !== record.step);

  return { ...report, steps: [...others, record] };
}

function ended(report: SandboxPathReport, now: number): SandboxPathReport {
  return {
    ...report,
    next: null,
    endedAt: isoOf(now),
    outcome:
      report.failure === undefined ? SANDBOX_PATH_OUTCOME.PASSED : SANDBOX_PATH_OUTCOME.FAILED,
  };
}

function failedAt(report: SandboxPathReport, failure: string, now: number): SandboxPathReport {
  return report.next === SANDBOX_PATH_STEP.TORN_DOWN
    ? ended({ ...report, failure: report.failure ?? failure }, now)
    : { ...report, failure, next: SANDBOX_PATH_STEP.TORN_DOWN };
}

function teardownRetried(step: SandboxPathStep, done: StepDone): StepDone {
  const retried =
    step === SANDBOX_PATH_STEP.TORN_DOWN && done.outcome === SANDBOX_PATH_OUTCOME.FAILED;

  return retried ? { ...done, outcome: SANDBOX_PATH_OUTCOME.WAITING } : done;
}

function settled(report: SandboxPathReport, finished: StepDone, now: number): SandboxPathReport {
  const step = report.next;
  const before = currentRecord(report);

  if (step === null || before === undefined) return report;
  const done = teardownRetried(step, finished);

  const recorded = withRecord(report, {
    ...before,
    outcome: done.outcome,
    facts: done.facts,
    endedAt: done.outcome === SANDBOX_PATH_OUTCOME.WAITING ? undefined : isoOf(now),
  });

  const kept: SandboxPathReport = {
    ...recorded,
    leaseUntil: 0,
    ids: { ...recorded.ids, ...done.ids },
    gone: done.gone ?? recorded.gone,
    pageTitle: done.pageTitle ?? recorded.pageTitle,
    screenshot: done.screenshot ?? recorded.screenshot,
  };

  if (done.outcome === SANDBOX_PATH_OUTCOME.FAILED) return failedAt(kept, `${step} failed`, now);

  if (done.outcome === SANDBOX_PATH_OUTCOME.WAITING) return kept;

  return step === SANDBOX_PATH_STEP.TORN_DOWN ? ended(kept, now) : stepAfter(step, now, kept);
}

function stalled(report: SandboxPathReport, now: number): string | undefined {
  const step = report.next;
  const record = currentRecord(report);

  if (step === null || record === undefined || step === SANDBOX_PATH_STEP.TORN_DOWN) {
    return undefined;
  }

  if (record.outcome === SANDBOX_PATH_OUTCOME.RUNNING) return `${step} was cut off mid-step`;

  const over = now - Date.parse(record.startedAt) > Duration.toMillis(STEP_BOUND[step]);

  return over ? `${step} passed its bound of ${Duration.format(STEP_BOUND[step])}` : undefined;
}

const stepRun = (stored: StoredSandboxPathReport, secrets: readonly string[]) =>
  Effect.gen(function* () {
    const { report } = stored;
    const step = report.next;

    if (step === null) return stored;
    const now = yield* Clock.currentTimeMillis;
    const before = currentRecord(report);

    const leased = withRecord(
      { ...report, leaseUntil: now + Duration.toMillis(LEASE) },
      {
        step,
        startedAt: before?.startedAt ?? isoOf(now),
        outcome: SANDBOX_PATH_OUTCOME.RUNNING,
        facts: before?.facts ?? {},
      },
    );

    const claimed = yield* reportWritten(stored.etag, leased);

    const done: StepDone = yield* STEP_RUN[step]({ report: leased, secrets }).pipe(
      Effect.catchCause((cause) =>
        Effect.succeed({
          outcome: SANDBOX_PATH_OUTCOME.FAILED,
          facts: { error: reportedOutput(causeSaid(cause), secrets) },
        }),
      ),
    );

    const after = settled(leased, done, yield* Clock.currentTimeMillis);

    return yield* reportWritten(claimed.etag, after);
  });

const advanced = (start: StoredSandboxPathReport, secrets: readonly string[]) =>
  Effect.gen(function* () {
    const began = yield* Clock.currentTimeMillis;
    let stored = start;

    while (stored.report.next !== null) {
      const now = yield* Clock.currentTimeMillis;

      if (stored.report.leaseUntil > now || now - began > Duration.toMillis(CALL_BUDGET)) break;
      const stall = stalled(stored.report, now);

      if (stall !== undefined) {
        stored = yield* reportWritten(stored.etag, failedAt(stored.report, stall, now));
        continue;
      }

      stored = yield* stepRun(stored, secrets);

      if (currentRecord(stored.report)?.outcome === SANDBOX_PATH_OUTCOME.WAITING) break;
    }

    return stored.report;
  });

const movedOn =
  (namespace: string) =>
  <E, R>(run: Effect.Effect<Response, E | ReportMoved, R>) =>
    Effect.catchIf(
      run,
      (failure): failure is ReportMoved => failure instanceof ReportMoved,
      () =>
        Effect.map(reportRead(namespace), (latest) =>
          jsonResponse(HOSTED_HTTP_STATUS.CONFLICT, {
            refused: "the report moved on under this call; nothing was written over it",
            report: Option.getOrNull(Option.map(latest, (stored) => stored.report)),
          }),
        ),
    );

const runStarted = (
  namespace: string,
  secrets: readonly string[],
  skipped: readonly SandboxPathStep[],
) =>
  Effect.gen(function* () {
    const standing = yield* reportRead(namespace);

    if (Option.isSome(standing) && standing.value.report.next !== null) {
      return jsonResponse(HOSTED_HTTP_STATUS.CONFLICT, {
        refused: "a run is still going",
        report: yield* advanced(standing.value, secrets),
      });
    }

    const live = yield* liveMachines.pipe(phased(PHASE.LIVE_MACHINES));

    if (live.ids.length > 0) {
      return jsonResponse(HOSTED_HTTP_STATUS.CONFLICT, {
        refused: "a machine is live; nothing was started and nothing was deleted",
        live: live.ids,
        readFrom: live.source,
      });
    }

    const now = yield* Clock.currentTimeMillis;

    const report: SandboxPathReport = {
      runId: randomUUID(),
      namespace,
      startedAt: isoOf(now),
      outcome: SANDBOX_PATH_OUTCOME.RUNNING,
      next: SANDBOX_PATH_STEP.SCRATCH,
      leaseUntil: 0,
      ids: { instanceIds: [], snapshotIds: [] },
      steps: [],
      ...(skipped.length === 0 ? undefined : { skipped }),
      gone: [],
    };

    const from = Option.flatMap(standing, (stored) => stored.etag);
    const started = yield* reportWritten(from, report);

    return jsonResponse(HOSTED_HTTP_STATUS.ACCEPTED, yield* advanced(started, secrets));
  }).pipe(movedOn(namespace));

const runRead = (namespace: string, secrets: readonly string[]) =>
  Effect.gen(function* () {
    const standing = yield* reportRead(namespace);

    if (Option.isNone(standing)) {
      return errorResponse(HOSTED_HTTP_STATUS.NOT_FOUND, HOSTED_API_ERROR.NOT_FOUND);
    }

    return jsonResponse(HOSTED_HTTP_STATUS.OK, yield* advanced(standing.value, secrets));
  }).pipe(movedOn(namespace));

const PREFLIGHT_PARAM = "preflight";

const REAP_PARAM = "reap";

const CONTRACT_PARAM = "contract";

const PURGE_PARAM = "purgeSnapshot";

const CONTRACT_SKIP = "skip";

const reapRun = (namespace: string, id: string, secrets: readonly string[]) =>
  Effect.gen(function* () {
    const evidence = yield* machineEvidence(id);
    const live = yield* liveMachines.pipe(phased(PHASE.LIVE_MACHINES));
    const rows = yield* rowsNaming(id);
    const standing = yield* reportRead(namespace);
    const running = Option.isSome(standing) && standing.value.report.next !== null;
    const listed = live.ids.includes(id);
    const named = Object.values(rows.blocking).some((n) => n > 0);

    const before = {
      id,
      evidence: evidence ?? "the provider answered no machine",
      listed,
      listedFrom: live.source,
      rows,
      runGoing: running,
    };

    const refusal = !listed
      ? "the machine is not in the provider's live list for this deployment's app"
      : named
        ? "a session, seed or base row in this database names the machine"
        : running
          ? "a run is going"
          : undefined;

    if (refusal !== undefined) {
      return jsonResponse(HOSTED_HTTP_STATUS.CONFLICT, {
        refused: refusal,
        before: JSON.parse(reportedOutput(JSON.stringify(before), secrets)),
      });
    }

    yield* machineDestroyed(id);
    const after = yield* machineEvidence(id);
    const liveAfter = yield* liveMachines.pipe(phased(PHASE.LIVE_MACHINES));

    return jsonResponse(HOSTED_HTTP_STATUS.OK, {
      reaped: id,
      before: JSON.parse(reportedOutput(JSON.stringify(before), secrets)),
      afterGetById:
        after === undefined ? "gone" : JSON.parse(reportedOutput(JSON.stringify(after), secrets)),
      afterListed: liveAfter.ids.includes(id),
    });
  });

const purgeRun = (namespace: string, snapshotId: string, secrets: readonly string[]) =>
  Effect.gen(function* () {
    const standing = yield* reportRead(namespace);
    const running = Option.isSome(standing) && standing.value.report.next !== null;
    const purged = yield* snapshotPurged(snapshotId, running, keptSnapshotIds);
    const said = JSON.parse(reportedOutput(JSON.stringify(purged), secrets));

    if ("refused" in purged) return jsonResponse(HOSTED_HTTP_STATUS.CONFLICT, said);

    if ("unconfirmed" in purged) return jsonResponse(HOSTED_HTTP_STATUS.BAD_GATEWAY, said);

    return jsonResponse(HOSTED_HTTP_STATUS.OK, said);
  });

const probed = <A, E, R>(
  phase: string,
  effect: Effect.Effect<A, E, R>,
  said: (value: A) => string,
  secrets: readonly string[],
) =>
  Effect.gen(function* () {
    const exit = yield* Effect.exit(effect);

    if (Exit.isSuccess(exit)) return { phase, ok: true, said: said(exit.value) };
    const cause = reportedOutput(causeSaid(exit.cause), secrets);
    yield* Effect.logWarning(`the sandbox path preflight failed in ${phase}: ${cause}`);

    return { phase, ok: false, said: cause };
  });

const preflightRun = (namespace: string, secrets: readonly string[]) =>
  Effect.gen(function* () {
    const read = yield* probed(
      PHASE.REPORT_READ,
      readSandboxPathReport(namespace),
      (found) => (Option.isSome(found) ? "a report stands" : "no report"),
      secrets,
    );

    const live = yield* probed(
      PHASE.LIVE_MACHINES,
      liveMachines,
      (machines) => `${machines.ids.length} live, read from ${machines.source}`,
      secrets,
    );

    const write = yield* probed(
      PHASE.REPORT_WRITE,
      probeBlobWritten(namespace),
      (readBack) => (readBack ? "written, read back and deleted" : "written but not read back"),
      secrets,
    );

    const snapshots = yield* probed(
      PHASE.SNAPSHOT_LIST,
      keptSnapshotIds,
      (ids) => `${ids.length} snapshots listed`,
      secrets,
    );

    return jsonResponse(HOSTED_HTTP_STATUS.OK, { preflight: [read, live, write, snapshots] });
  });

const failedAnswer = (method: string, cause: Cause.Cause<unknown>, secrets: readonly string[]) =>
  Effect.gen(function* () {
    if (Cause.hasInterruptsOnly(cause)) return yield* Effect.failCause(cause);

    const found = Option.filter(
      Cause.findErrorOption(cause),
      (failure): failure is SandboxPathFailed => failure instanceof SandboxPathFailed,
    );

    const phase = Option.match(found, { onNone: () => method, onSome: (failed) => failed.phase });

    const said = Option.match(found, {
      onNone: () => causeSaid(cause),
      onSome: (failed) => failed.said,
    });

    const scrubbed = reportedOutput(said, secrets);

    yield* Effect.logWarning(`the sandbox path check failed in ${phase}: ${scrubbed}`);

    return jsonResponse(HOSTED_HTTP_STATUS.INTERNAL_ERROR, {
      error: CHECK_FAILED,
      phase,
      cause: scrubbed,
    });
  });

const secretRead = Config.option(Config.Redacted(SANDBOX_PATH_CHECK.SECRET)).pipe(
  Effect.map((read) => Option.filter(read, (secret) => Redacted.value(secret).trim().length > 0)),
  Effect.orElseSucceed(() => Option.none<Redacted.Redacted>()),
);

export function sandboxPathApp(
  image: Layer.Layer<AgentImage, never, DatabaseServices | Sandbox>,
  environment: Readonly<Record<string, string | undefined>>,
) {
  const secrets = environmentSecrets(environment);
  const machines = Layer.provideMerge(agentSandboxLayer, image);

  const answer = Effect.fn("web/sandboxPathCheck")(function* (request: Request) {
    const { namespace } = yield* Sandbox;

    if (namespace === "") {
      return errorResponse(HOSTED_HTTP_STATUS.NOT_FOUND, HOSTED_API_ERROR.NOT_FOUND);
    }

    const secret = yield* secretRead;

    if (Option.isNone(secret)) {
      return errorResponse(HOSTED_HTTP_STATUS.SERVICE_UNAVAILABLE, HOSTED_API_ERROR.UNAVAILABLE);
    }

    if (!bearerMatchesSecret(request, secret.value)) {
      return errorResponse(HOSTED_HTTP_STATUS.UNAUTHORIZED, HOSTED_API_ERROR.INVALID_TOKEN);
    }

    const answered = <R>(run: Effect.Effect<Response, unknown, R>) =>
      Effect.provide(run, machines).pipe(
        Effect.catchCause((cause) => failedAnswer(request.method, cause, secrets)),
      );

    const params = new URL(request.url).searchParams;
    const reap = params.get(REAP_PARAM)?.trim() ?? "";

    if (request.method === METHOD.POST && reap !== "") {
      return yield* answered(reapRun(namespace, reap, secrets));
    }

    const purge = params.get(PURGE_PARAM)?.trim() ?? "";

    if (request.method === METHOD.POST && purge !== "") {
      return yield* answered(purgeRun(namespace, purge, secrets));
    }

    if (request.method === METHOD.POST) {
      const skipped = params.get(CONTRACT_PARAM) === CONTRACT_SKIP ? CONTRACT_STEPS : [];

      return yield* answered(runStarted(namespace, secrets, skipped));
    }

    const preflight = params.has(PREFLIGHT_PARAM);

    if (request.method === METHOD.GET && preflight) {
      return yield* answered(preflightRun(namespace, secrets));
    }

    if (request.method === METHOD.GET) return yield* answered(runRead(namespace, secrets));

    return errorResponse(
      HOSTED_HTTP_STATUS.METHOD_NOT_ALLOWED,
      HOSTED_API_ERROR.METHOD_NOT_ALLOWED,
    );
  });

  return Layer.mergeAll(
    HttpRouter.add(ANY_METHOD, SANDBOX_PATH_CHECK.PATH, effectPassthrough(answer)),
    hostedNotFoundRoute,
  );
}
