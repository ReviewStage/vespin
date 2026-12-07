import { Cause, Effect, Option, Schema } from "effect";
import { scrubbedOutput } from "../agents/scrubbed-output.js";
import { BlobStore } from "../storage/blob-store.js";

const REPORT_FOLDER = "sandbox-path-check";

const REPORT_TYPE = "application/json";

const OUTPUT_CHARS = 4000;

const SECRET_LEAST = 12;

export const SANDBOX_PATH_STEP = {
  SCRATCH: "scratch",
  BASE_EXPIRED: "base-expired",
  BASE_BUILT: "base-built",
  CONTRACT_BOX: "contract-box",
  CONTRACT_IO: "contract-io",
  CONTRACT_SNAPSHOT: "contract-snapshot",
  CONTRACT_CALLS: "contract-calls",
  CONTRACT_RESTORED: "contract-restored",
  CONTRACT_RUNNING_SLEEP: "contract-running-sleep",
  CONTRACT_SLEPT: "contract-slept",
  CONTRACT_CLEARED: "contract-cleared",
  MACHINES_FREE: "machines-free",
  AGENT_STARTED: "agent-started",
  TURN_SETTLED: "turn-settled",
  TURN_READ: "turn-read",
  PUT_AWAY: "put-away",
  RESUMED: "resumed",
  GUARD_PLANTED: "guard-planted",
  GUARD_CHECKED: "guard-checked",
  TORN_DOWN: "torn-down",
} as const;

export type SandboxPathStep = (typeof SANDBOX_PATH_STEP)[keyof typeof SANDBOX_PATH_STEP];

export const CONTRACT_STEPS: readonly SandboxPathStep[] = [
  SANDBOX_PATH_STEP.CONTRACT_BOX,
  SANDBOX_PATH_STEP.CONTRACT_IO,
  SANDBOX_PATH_STEP.CONTRACT_SNAPSHOT,
  SANDBOX_PATH_STEP.CONTRACT_CALLS,
  SANDBOX_PATH_STEP.CONTRACT_RESTORED,
  SANDBOX_PATH_STEP.CONTRACT_RUNNING_SLEEP,
  SANDBOX_PATH_STEP.CONTRACT_SLEPT,
  SANDBOX_PATH_STEP.CONTRACT_CLEARED,
];

export const SANDBOX_PATH_OUTCOME = {
  RUNNING: "running",
  WAITING: "waiting",
  PASSED: "passed",
  FAILED: "failed",
  SKIPPED: "skipped",
} as const;

export const GONE_KIND = { INSTANCE: "instance", SNAPSHOT: "snapshot" } as const;

const StepSchema = Schema.Literals(Object.values(SANDBOX_PATH_STEP));

const OutcomeSchema = Schema.Literals(Object.values(SANDBOX_PATH_OUTCOME));

const FactSchema = Schema.Union([Schema.String, Schema.Number, Schema.Boolean]);

const StepRecordSchema = Schema.Struct({
  step: StepSchema,
  startedAt: Schema.String,
  endedAt: Schema.optional(Schema.String),
  outcome: OutcomeSchema,
  facts: Schema.Record(Schema.String, FactSchema),
});

export type StepRecord = typeof StepRecordSchema.Type;

const GoneSchema = Schema.Struct({
  kind: Schema.Literals(Object.values(GONE_KIND)),
  id: Schema.String,
  gone: Schema.Boolean,
  said: Schema.String,
});

export type GoneRecord = typeof GoneSchema.Type;

const IdsSchema = Schema.Struct({
  userId: Schema.optional(Schema.String),
  workspaceId: Schema.optional(Schema.String),
  taskId: Schema.optional(Schema.String),
  agentId: Schema.optional(Schema.String),
  conversationId: Schema.optional(Schema.String),
  sessionId: Schema.optional(Schema.String),
  baseSnapshotId: Schema.optional(Schema.String),
  syntheticSessionId: Schema.optional(Schema.String),
  instanceIds: Schema.Array(Schema.String),
  snapshotIds: Schema.Array(Schema.String),
});

export type SandboxPathIds = typeof IdsSchema.Type;

const ScreenshotSchema = Schema.Struct({ contentType: Schema.String, base64: Schema.String });

const ReportSchema = Schema.Struct({
  runId: Schema.String,
  namespace: Schema.String,
  startedAt: Schema.String,
  endedAt: Schema.optionalKey(Schema.String),
  outcome: OutcomeSchema,
  next: Schema.NullOr(StepSchema),
  failure: Schema.optionalKey(Schema.String),
  leaseUntil: Schema.Number,
  ids: IdsSchema,
  steps: Schema.Array(StepRecordSchema),
  skipped: Schema.optionalKey(Schema.Array(StepSchema)),
  gone: Schema.Array(GoneSchema),
  pageTitle: Schema.optional(Schema.String),
  screenshot: Schema.optional(ScreenshotSchema),
});

export type SandboxPathReport = typeof ReportSchema.Type;

const decodeReport = Schema.decodeUnknownOption(Schema.fromJsonString(ReportSchema));

function reportPathOf(namespace: string): string {
  return `${REPORT_FOLDER}/${encodeURIComponent(namespace)}/report.json`;
}

export function environmentSecrets(
  environment: Readonly<Record<string, string | undefined>>,
): readonly string[] {
  return Object.values(environment).filter(
    (value): value is string => value !== undefined && value.trim().length >= SECRET_LEAST,
  );
}

export function reportedOutput(text: string, secrets: readonly string[]): string {
  const scrubbed = scrubbedOutput(text, secrets).trim();

  return scrubbed.length <= OUTPUT_CHARS ? scrubbed : `…${scrubbed.slice(-OUTPUT_CHARS)}`;
}

export interface StoredSandboxPathReport {
  readonly report: SandboxPathReport;
  readonly etag: Option.Option<string>;
}

export const readSandboxPathReport = (namespace: string) =>
  Effect.gen(function* () {
    const store = yield* BlobStore;
    const read = yield* store.getLatest(reportPathOf(namespace));

    return Option.flatMap(read, (latest) =>
      Option.map(decodeReport(new TextDecoder().decode(latest.bytes)), (report) => ({
        report,
        etag: Option.some(latest.etag),
      })),
    );
  });

export const writeSandboxPathReport = (from: Option.Option<string>, report: SandboxPathReport) =>
  Effect.gen(function* () {
    const store = yield* BlobStore;

    const written = yield* store.putIfUnchanged(
      reportPathOf(report.namespace),
      new TextEncoder().encode(JSON.stringify(report)),
      REPORT_TYPE,
      from,
    );

    return Option.map(
      written,
      (etag): StoredSandboxPathReport => ({
        report,
        etag: Option.some(etag),
      }),
    );
  });

const CAUSE_DEPTH = 4;

export function causeSaid(cause: Cause.Cause<unknown>): string {
  if (Cause.hasInterruptsOnly(cause)) return "interrupted";
  const said: string[] = [];
  let error = Cause.squash(cause);

  while (said.length < CAUSE_DEPTH && error instanceof Error) {
    said.push(`${error.name}: ${error.message}`);
    error = error.cause;
  }

  if (said.length < CAUSE_DEPTH && error !== undefined && error !== null) said.push(String(error));

  return said.join(" <- ");
}

export const probeBlobWritten = (namespace: string) =>
  Effect.gen(function* () {
    const store = yield* BlobStore;
    const path = `${REPORT_FOLDER}/${encodeURIComponent(namespace)}/probe.json`;
    yield* store.put(path, new TextEncoder().encode("{}"), REPORT_TYPE);
    const read = yield* store.getLatest(path);
    yield* store.delete([path]);

    return Option.isSome(read);
  });
