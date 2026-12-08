import { createHash, randomBytes } from "node:crypto";
import type { Database } from "@repo/database/core/query";
import { Sandbox, SandboxCredentialRefused } from "@repo/sandbox";
import { activeSandboxWith } from "@repo/sandbox/provider";
import { Clock, Duration, Effect, Option, Result } from "effect";
import { SANDBOX_UNEXTENDED_CAP } from "../agents/sandbox-lifetime.js";
import {
  failed,
  passed,
  type StepContext,
  type StepDone,
  waiting,
} from "./sandbox-path-outcome.js";
import {
  keptSnapshotIds,
  liveInstanceIds,
  liveMachines,
  machineEvidence,
  ranOn,
} from "./sandbox-path-provider.js";
import {
  reportedOutput,
  SANDBOX_PATH_STEP,
  type SandboxPathReport,
  type SandboxPathStep,
} from "./sandbox-path-report.js";

type ContractRun = Effect.Effect<StepDone, unknown, Sandbox | Database>;

const CONTRACT_FOLDER = {
  KEPT: "/var/tmp/sandbox-path-contract",
  TMP: "/tmp/sandbox-path-contract",
} as const;

const LARGE_FILE = `${CONTRACT_FOLDER.KEPT}/large.bin`;

const LARGE_FILE_BYTES = 512 * 1024;

const FILE_MODE = 0o644;

const INVALID_CREDENTIAL = "sandbox-path-check-invalid-credential";

const REFUSED_WITHIN = Duration.seconds(30);

const DETACHED = {
  RUNNING: "sleep 300",
  EXITING: "exit 7",
  EXIT_CODE: 7,
  WAIT: Duration.seconds(5),
  GRACE: Duration.seconds(15),
  SETTLE: Duration.seconds(30),
} as const;

const SLEEP_GIVE_UP = Duration.minutes(40);

const RUNNING_SLEEP = {
  FILE: `${CONTRACT_FOLDER.KEPT}/sleep-probe`,
  QUIET: Duration.minutes(3),
  GAP_SECONDS: 5,
  GAPS_KEPT: 20,
  COMMAND: "loopCommand",
  STARTED_AT: "loopStartedAt",
} as const;

const RUNNING_SLEEP_LOOP = `mkdir -p ${CONTRACT_FOLDER.KEPT} && : > ${RUNNING_SLEEP.FILE} && while :; do date +%s.%N >> ${RUNNING_SLEEP.FILE}; sleep 1; done`;

const RUNNING_SLEEP_READ = [
  `awk -v quiet=${RUNNING_SLEEP.GAP_SECONDS} -v kept=${RUNNING_SLEEP.GAPS_KEPT} '`,
  "NR == 1 { first = $1 }",
  "NR > 1 { gap = $1 - last; if (gap > longest) longest = gap;",
  '  if (gap > quiet) { gaps++; if (gaps <= kept) printf "gap %.3f %.3f\\n", last, gap } }',
  "{ last = $1; lines++ }",
  'END { printf "lines %d\\ngaps %d\\nlongest %.3f\\nspan %.3f\\n", lines, gaps, longest, last - first }',
  `' ${RUNNING_SLEEP.FILE}`,
].join("\n");

const PROVIDER_RUNNING = "running";

const CONTRACT_TAGS = { purpose: "sandbox-path-contract" } as const;

const RUN_PREFIX_CHARS = 8;

const FACT = {
  BOX: "box",
  SNAPSHOT: "snapshotId",
  RESTORED: "restoredBox",
  CREATED_AT: "createdAt",
} as const;

const MARKER_SPLIT = "---";

const LIVE_SEPARATOR = ",";

function runPrefix(report: SandboxPathReport): string {
  return report.runId.slice(0, RUN_PREFIX_CHARS);
}

function factOf(report: SandboxPathReport, step: SandboxPathStep, key: string): string | undefined {
  const value = report.steps.find((each) => each.step === step)?.facts[key];

  return value === undefined ? undefined : String(value);
}

function sha256Of(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

const markersWritten = (box: string, report: SandboxPathReport, secrets: readonly string[]) =>
  ranOn(
    box,
    [
      `mkdir -p ${CONTRACT_FOLDER.KEPT} ${CONTRACT_FOLDER.TMP}`,
      `echo ${report.runId} > ${CONTRACT_FOLDER.KEPT}/marker`,
      `echo ${report.runId} > ${CONTRACT_FOLDER.TMP}/marker`,
    ].join(" && "),
    secrets,
  );

const markersRead = (box: string, secrets: readonly string[]) =>
  ranOn(
    box,
    [
      `cat ${CONTRACT_FOLDER.KEPT}/marker 2>/dev/null || echo missing`,
      `echo ${MARKER_SPLIT}`,
      `cat ${CONTRACT_FOLDER.TMP}/marker 2>/dev/null || echo missing`,
      `echo ${MARKER_SPLIT}`,
      `sha256sum ${LARGE_FILE} 2>/dev/null || echo missing`,
    ].join("; "),
    secrets,
  );

const refusedFor = (missing: string) =>
  activeSandboxWith(INVALID_CREDENTIAL, SANDBOX_UNEXTENDED_CAP)
    .get(missing)
    .pipe(Effect.result, Effect.timeoutOption(REFUSED_WITHIN), Effect.timed);

export const contractCalls = (context: StepContext): ContractRun =>
  Effect.gen(function* () {
    const missing = factOf(context.report, SANDBOX_PATH_STEP.CONTRACT_BOX, FACT.BOX);

    if (missing === undefined) return failed({ deletedBox: "missing" });
    const sandbox = yield* Sandbox;
    const before = yield* liveInstanceIds;
    const found = yield* sandbox.get(missing);
    const after = yield* liveInstanceIds;
    const [took, answer] = yield* refusedFor(missing);

    const refusal = Option.flatMap(answer, (each) =>
      Result.isFailure(each) ? Option.some(each.failure) : Option.none(),
    );

    const refused = Option.getOrUndefined(refusal);

    const facts = {
      missingId: missing,
      missingAnswered: found === undefined ? "not found" : `found, ${found.status ?? "no status"}`,
      createdByGet: after.join(LIVE_SEPARATOR) !== before.join(LIVE_SEPARATOR),
      badCredential: Option.isNone(answer)
        ? `no answer within ${Duration.format(REFUSED_WITHIN)}`
        : (refused?._tag ?? "answered"),
      badCredentialMs: Duration.toMillis(took),
      badCredentialSaid: reportedOutput(refused?.message ?? "", context.secrets),
    };

    const held =
      found === undefined && !facts.createdByGet && refused instanceof SandboxCredentialRefused;

    return held ? passed(facts) : failed(facts);
  });

export const contractBox = (context: StepContext): ContractRun =>
  Effect.gen(function* () {
    const live = yield* liveMachines;

    if (live.ids.length > 0) return waiting({ liveMachines: live.ids.join(LIVE_SEPARATOR) });
    const { baseSnapshotId, instanceIds } = context.report.ids;

    if (baseSnapshotId === undefined) return failed({ baseSnapshot: "missing" });

    const opened = yield* (yield* Sandbox).create({
      label: `contract-${runPrefix(context.report)}`,
      from: { snapshotId: baseSnapshotId },
      tags: CONTRACT_TAGS,
      env: {},
    });

    return passed(
      {
        [FACT.BOX]: opened.name,
        [FACT.CREATED_AT]: opened.createdAt ?? 0,
        vcpus: opened.vcpus ?? 0,
      },
      { ids: { instanceIds: [...instanceIds, opened.name] } },
    );
  });

const detachedWaited = (box: string) =>
  Effect.gen(function* () {
    const sandbox = yield* Sandbox;
    const asked = { command: "sh", sudo: false } as const;
    const running = yield* sandbox.start(box, { ...asked, args: ["-c", DETACHED.RUNNING] });

    const [waited, runningExit] = yield* Effect.timed(
      sandbox.commandExit(box, running, DETACHED.WAIT),
    );

    yield* sandbox.kill(box, running);

    const killedExit = yield* sandbox.commandExit(box, running, DETACHED.SETTLE);
    const exiting = yield* sandbox.start(box, { ...asked, args: ["-c", DETACHED.EXITING] });
    const exited = yield* sandbox.commandExit(box, exiting, DETACHED.SETTLE);

    return {
      runningExit: String(runningExit),
      waitedMs: Duration.toMillis(waited),
      killedExit: String(killedExit),
      exitedCode: String(exited),
      held:
        runningExit === null &&
        Duration.isLessThanOrEqualTo(waited, Duration.sum(DETACHED.WAIT, DETACHED.GRACE)) &&
        killedExit !== null &&
        exited === DETACHED.EXIT_CODE,
    };
  });

export const contractIo = (context: StepContext): ContractRun =>
  Effect.gen(function* () {
    const box = factOf(context.report, SANDBOX_PATH_STEP.CONTRACT_BOX, FACT.BOX);

    if (box === undefined) return failed({ box: "missing" });
    const sandbox = yield* Sandbox;
    const bytes = randomBytes(LARGE_FILE_BYTES);
    const marked = yield* markersWritten(box, context.report, context.secrets);

    const [wrote] = yield* Effect.timed(
      sandbox.writeFiles(box, [{ path: LARGE_FILE, contents: bytes, mode: FILE_MODE }]),
    );

    const summed = yield* ranOn(box, `sha256sum ${LARGE_FILE}`, context.secrets);
    const detached = yield* detachedWaited(box);
    const { held, ...detachedFacts } = detached;

    const facts = {
      markersWritten: marked.exitCode === 0,
      largeWriteBytes: LARGE_FILE_BYTES,
      largeWriteMs: Duration.toMillis(wrote),
      largeWriteKept: summed.stdout.startsWith(sha256Of(bytes)),
      ...detachedFacts,
    };

    return facts.markersWritten && facts.largeWriteKept && held ? passed(facts) : failed(facts);
  });

export const contractSnapshot = (context: StepContext): ContractRun =>
  Effect.gen(function* () {
    const box = factOf(context.report, SANDBOX_PATH_STEP.CONTRACT_BOX, FACT.BOX);

    if (box === undefined) return failed({ box: "missing" });
    const sandbox = yield* Sandbox;
    const snapshotId = yield* sandbox.snapshot(box);
    yield* sandbox.delete(box);
    const gone = (yield* sandbox.get(box)) === undefined;
    const ids = { snapshotIds: [...context.report.ids.snapshotIds, snapshotId] };

    return gone
      ? passed({ [FACT.SNAPSHOT]: snapshotId, boxGone: gone }, { ids })
      : failed({ [FACT.SNAPSHOT]: snapshotId, boxGone: gone }, { ids });
  });

export const contractRestored = (context: StepContext): ContractRun =>
  Effect.gen(function* () {
    const { report } = context;
    const snapshotId = factOf(report, SANDBOX_PATH_STEP.CONTRACT_SNAPSHOT, FACT.SNAPSHOT);
    const original = factOf(report, SANDBOX_PATH_STEP.CONTRACT_BOX, FACT.CREATED_AT);

    if (snapshotId === undefined) return failed({ snapshot: "missing" });
    const live = yield* liveMachines;

    if (live.ids.length > 0) return waiting({ liveMachines: live.ids.join(LIVE_SEPARATOR) });

    const opened = yield* (yield* Sandbox).create({
      label: `contract-restored-${runPrefix(report)}`,
      from: { snapshotId },
      tags: CONTRACT_TAGS,
      env: {},
    });

    const ids = { instanceIds: [...report.ids.instanceIds, opened.name] };
    const read = yield* markersRead(opened.name, context.secrets);
    const [kept = "", tmp = "", large = ""] = read.stdout.split(MARKER_SPLIT);

    const facts = {
      [FACT.RESTORED]: opened.name,
      [FACT.CREATED_AT]: opened.createdAt ?? 0,
      createdAtNew: String(opened.createdAt ?? 0) !== original,
      varTmpKept: kept.includes(report.runId),
      tmpKept: tmp.includes(report.runId),
      largeFileKept: !large.includes("missing") && large.trim().length > 0,
    };

    return facts.varTmpKept && facts.largeFileKept
      ? passed(facts, { ids })
      : failed(facts, { ids });
  });

const providerStateOf = (id: string) =>
  Effect.map(machineEvidence(id), (evidence) => evidence?.info);

function idleSinceOf(report: SandboxPathReport): number | undefined {
  const touched = report.steps.find(
    (each) => each.step === SANDBOX_PATH_STEP.CONTRACT_RUNNING_SLEEP,
  );

  return touched?.endedAt === undefined ? undefined : Date.parse(touched.endedAt);
}

const checkpointOf = (box: string, when: string) =>
  Effect.map(machineEvidence(box), (evidence) => ({
    [`status${when}`]: evidence?.info.status ?? "not found",
    [`lastCheckpointedAt${when}`]: evidence?.native.lastCheckpointedAt ?? "not answered",
    [`checkpointGeneration${when}`]: evidence?.native.checkpointGeneration ?? "not answered",
  }));

function readingOf(stdout: string) {
  const lines = stdout.split("\n").map((line) => line.trim().split(" "));
  const counted = (key: string) => Number(lines.find(([name]) => name === key)?.[1] ?? 0);

  const gaps = lines
    .filter(([name]) => name === "gap")
    .map(([, start, length]) => `${start}+${length}s`);

  return {
    lines: counted("lines"),
    gapCount: counted("gaps"),
    gaps: gaps.join(LIVE_SEPARATOR),
    longestGapSeconds: counted("longest"),
    spanSeconds: counted("span"),
  };
}

const runningSleepStarted = (box: string, now: number) =>
  Effect.gen(function* () {
    const sandbox = yield* Sandbox;
    const before = yield* checkpointOf(box, "Before");

    const command = yield* sandbox.start(box, {
      command: "sh",
      args: ["-c", RUNNING_SLEEP_LOOP],
      sudo: false,
    });

    return waiting({
      box,
      ...before,
      [RUNNING_SLEEP.COMMAND]: command,
      [RUNNING_SLEEP.STARTED_AT]: now,
    });
  });

const runningSleepRead = (
  box: string,
  command: string,
  facts: Readonly<Record<string, string | number | boolean>>,
  secrets: readonly string[],
) =>
  Effect.gen(function* () {
    const sandbox = yield* Sandbox;
    const after = yield* checkpointOf(box, "After");
    const read = yield* ranOn(box, RUNNING_SLEEP_READ, secrets);
    const killed = yield* Effect.result(sandbox.kill(box, command));
    const reading = readingOf(read.stdout);

    return passed({
      ...facts,
      ...after,
      ...reading,
      readExit: read.exitCode,
      frozeWhileDetached: reading.gapCount > 0,
      loopKilled: Result.isSuccess(killed),
    });
  });

export const contractRunningSleep = (context: StepContext): ContractRun =>
  Effect.gen(function* () {
    const { report } = context;
    const box = factOf(report, SANDBOX_PATH_STEP.CONTRACT_RESTORED, FACT.RESTORED);
    const own = report.steps.find((each) => each.step === SANDBOX_PATH_STEP.CONTRACT_RUNNING_SLEEP);
    const ownFact = (key: string) => factOf(report, SANDBOX_PATH_STEP.CONTRACT_RUNNING_SLEEP, key);
    const command = ownFact(RUNNING_SLEEP.COMMAND);
    const startedAt = ownFact(RUNNING_SLEEP.STARTED_AT);
    const now = yield* Clock.currentTimeMillis;

    if (box === undefined) return failed({ restoredBox: "missing" });

    if (command === undefined || startedAt === undefined)
      return yield* runningSleepStarted(box, now);
    const quietFor = Duration.millis(now - Number(startedAt));

    if (Duration.isLessThan(quietFor, RUNNING_SLEEP.QUIET)) {
      return waiting({ ...own?.facts, quietSeconds: Math.floor(Duration.toSeconds(quietFor)) });
    }

    return yield* runningSleepRead(box, command, own?.facts ?? {}, context.secrets);
  });

export const contractSlept = (context: StepContext): ContractRun =>
  Effect.gen(function* () {
    const { report } = context;
    const box = factOf(report, SANDBOX_PATH_STEP.CONTRACT_RESTORED, FACT.RESTORED);
    const idleSince = idleSinceOf(report);

    if (box === undefined || idleSince === undefined) return failed({ restoredBox: "missing" });
    const asleep = yield* providerStateOf(box);

    if (asleep === undefined) return failed({ box, providerAnswered: "not found before the wake" });
    const idle = Duration.millis((yield* Clock.currentTimeMillis) - idleSince);
    const slept = asleep.status !== PROVIDER_RUNNING;
    const idleMinutes = Math.floor(Duration.toMinutes(idle));

    if (!slept && Duration.isLessThan(idle, SLEEP_GIVE_UP)) {
      return waiting({ box, providerStatus: asleep.status, idleMinutes });
    }

    const before = yield* liveInstanceIds;
    const read = yield* markersRead(box, context.secrets);
    const awake = yield* providerStateOf(box);
    const after = yield* liveInstanceIds;

    const facts = {
      box,
      slept,
      idleMinutes,
      statusBefore: asleep.status,
      statusAfter: awake?.status ?? "not found",
      answered: read.exitCode === 0,
      markerKept: read.stdout.includes(report.runId),
      sameBoxLive: after.includes(box) && after.length === before.length,
      createdAtBefore: asleep.createdAt,
      createdAtAfter: awake?.createdAt ?? "not found",
      createdAtRestarted: awake?.createdAt !== asleep.createdAt,
    };

    return facts.answered && facts.markerKept && facts.sameBoxLive ? passed(facts) : failed(facts);
  });

export const contractCleared = (context: StepContext): ContractRun =>
  Effect.gen(function* () {
    const { report } = context;
    const sandbox = yield* Sandbox;
    const box = factOf(report, SANDBOX_PATH_STEP.CONTRACT_RESTORED, FACT.RESTORED);
    const snapshotId = factOf(report, SANDBOX_PATH_STEP.CONTRACT_SNAPSHOT, FACT.SNAPSHOT);

    if (box !== undefined) yield* sandbox.delete(box);

    if (snapshotId !== undefined) yield* sandbox.deleteSnapshot(snapshotId);
    const boxGone = box === undefined || (yield* sandbox.get(box)) === undefined;
    const kept = yield* keptSnapshotIds;
    const snapshotGone = snapshotId === undefined || !kept.includes(snapshotId);
    const facts = { box: box ?? "none", boxGone, snapshot: snapshotId ?? "none", snapshotGone };

    return boxGone && snapshotGone ? passed(facts) : waiting(facts);
  });
