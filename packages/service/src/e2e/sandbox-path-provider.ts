import { SANDBOX_IDS, Sandbox } from "@repo/sandbox";
import { activeSandboxProvider } from "@repo/sandbox/provider";
import { Data, Duration, Effect } from "effect";
import { reportedOutput } from "./sandbox-path-report.js";
import { namespaceInstanceIds } from "./sandbox-path-rows.js";

const COMMAND_WITHIN = Duration.minutes(2);

const LIVE_SOURCE = {
  PROVIDER: "the provider's machine list",
  ROWS: "this namespace's rows, read one by one: the provider keeps no machine list",
} as const;

type LiveSource = (typeof LIVE_SOURCE)[keyof typeof LIVE_SOURCE];

interface LiveMachines {
  readonly ids: readonly string[];
  readonly source: LiveSource;
}

class ProviderUnlisted extends Data.TaggedError("ProviderUnlisted")<{
  readonly what: string;
  readonly cause: unknown;
}> {
  override get message(): string {
    return `the provider did not list its ${this.what}`;
  }
}

const rowsStillLive = Effect.gen(function* () {
  const sandbox = yield* Sandbox;
  const named = yield* namespaceInstanceIds(sandbox.namespace);

  const listed = yield* Effect.forEach([...new Set(named)], (id) =>
    Effect.map(sandbox.get(id), (found) => (found === undefined ? [] : [id])),
  );

  return { ids: listed.flat(), source: LIVE_SOURCE.ROWS } satisfies LiveMachines;
});

export const liveMachines = Effect.gen(function* () {
  const sandbox = yield* Sandbox;
  const instances = activeSandboxProvider().instances;

  if (instances.list === undefined) return yield* rowsStillLive;

  const rows = yield* Effect.tryPromise({
    try: async () => (await instances.list?.()) ?? [],
    catch: (cause) => new ProviderUnlisted({ what: "machines", cause }),
  });

  const ids = rows.map((row) => row.instanceId);

  return {
    ids:
      sandbox.ids === SANDBOX_IDS.OPAQUE
        ? ids
        : ids.filter((id) => id.startsWith(sandbox.namespace)),
    source: LIVE_SOURCE.PROVIDER,
  } satisfies LiveMachines;
});

export const liveInstanceIds = Effect.map(liveMachines, (live) => live.ids);

export const keptSnapshotIds = Effect.gen(function* () {
  const snapshots = activeSandboxProvider().snapshot;

  if (snapshots === undefined) {
    return yield* new ProviderUnlisted({ what: "snapshots", cause: "it keeps no snapshots" });
  }

  const rows = yield* Effect.tryPromise({
    try: () => snapshots.list(),
    catch: (cause) => new ProviderUnlisted({ what: "snapshots", cause }),
  });

  return rows.map((row) => row.id);
});

type EvidenceValue = string | number | boolean | Date | null | undefined;

interface NativeMachine {
  readonly name?: EvidenceValue;
  readonly status?: EvidenceValue;
  readonly createdAt?: EvidenceValue;
  readonly startedAt?: EvidenceValue;
  readonly updatedAt?: EvidenceValue;
  readonly expiresAt?: EvidenceValue;
  readonly lastCheckpointedAt?: EvidenceValue;
  readonly checkpointGeneration?: EvidenceValue;
  readonly imageId?: EvidenceValue;
  readonly snapshotId?: EvidenceValue;
  readonly size?: EvidenceValue;
  readonly vcpuCount?: EvidenceValue;
  readonly memoryMib?: EvidenceValue;
  readonly region?: EvidenceValue;
  readonly appName?: EvidenceValue;
  readonly architecture?: EvidenceValue;
  readonly errorMessage?: EvidenceValue;
}

const EVIDENCE_CHARS = 2000;

function evidenceWord(value: EvidenceValue): string | undefined {
  if (value === undefined || value === null) return undefined;

  return value instanceof Date ? value.toISOString() : String(value).slice(0, EVIDENCE_CHARS);
}

function nativeEvidence(native: NativeMachine): readonly (readonly [string, string])[] {
  const read: readonly (readonly [string, EvidenceValue])[] = [
    ["name", native.name],
    ["status", native.status],
    ["createdAt", native.createdAt],
    ["startedAt", native.startedAt],
    ["updatedAt", native.updatedAt],
    ["expiresAt", native.expiresAt],
    ["lastCheckpointedAt", native.lastCheckpointedAt],
    ["checkpointGeneration", native.checkpointGeneration],
    ["imageId", native.imageId],
    ["snapshotId", native.snapshotId],
    ["size", native.size],
    ["vcpuCount", native.vcpuCount],
    ["memoryMib", native.memoryMib],
    ["region", native.region],
    ["appName", native.appName],
    ["architecture", native.architecture],
    ["errorMessage", native.errorMessage],
  ];

  return read.flatMap(([key, value]) => {
    const word = evidenceWord(value);

    return word === undefined ? [] : [[key, word] as const];
  });
}

function nativeOf(found: { getInstance(): NativeMachine }): NativeMachine {
  return found.getInstance();
}

export const machineEvidence = (id: string) =>
  Effect.gen(function* () {
    const instances = activeSandboxProvider().instances;

    const found = yield* Effect.tryPromise({
      try: () => instances.getById(id),
      catch: (cause) => new ProviderUnlisted({ what: `machine ${id}`, cause }),
    });

    if (found === null) return undefined;

    const info = yield* Effect.tryPromise({
      try: () => found.getInfo(),
      catch: (cause) => new ProviderUnlisted({ what: `machine ${id}'s info`, cause }),
    });

    return {
      info: {
        id: info.id,
        status: info.status,
        createdAt: info.createdAt.toISOString(),
        metadata: JSON.stringify(info.metadata ?? {}).slice(0, EVIDENCE_CHARS),
      },
      native: Object.fromEntries(nativeEvidence(nativeOf(found))),
    };
  });

export const machineDestroyed = (id: string) =>
  Effect.tryPromise({
    try: () => activeSandboxProvider().instances.destroy(id),
    catch: (cause) => new ProviderUnlisted({ what: `machine ${id}'s destroy`, cause }),
  });

export const ranOn = (name: string, script: string, secrets: readonly string[]) =>
  Effect.gen(function* () {
    const sandbox = yield* Sandbox;

    const ran = yield* sandbox.run(name, {
      command: "sh",
      args: ["-c", script],
      cwd: "/",
      within: COMMAND_WITHIN,
    });

    return {
      exitCode: ran.exitCode,
      stdout: reportedOutput(ran.stdout, secrets),
      stderr: reportedOutput(ran.stderr, secrets),
    };
  });
