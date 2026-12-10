import { DEVICE_ARCH, SANDBOX_PROVIDER, SANDBOX_VCPUS, type SandboxProviderKey } from "@repo/wire";
import type { Provider } from "computesdk";
import { Clock, type Duration, Effect, Layer } from "effect";
import {
  type ComputeSandboxConfig,
  capabilitiesOf,
  computeSandbox,
  type SandboxSnapshotExpiry,
} from "../compute-sandbox.js";
import type { NativeCommands } from "../native-commands.js";
import { instaboxSnapshotProgressOf } from "../provider/snapshot-progress.js";
import {
  type SandboxProviderEntry,
  SandboxRegistry,
  type SandboxRegistryService,
} from "../registry.js";
import { Sandbox, type SandboxService } from "../sandbox.js";
import {
  SANDBOX_IDS,
  SANDBOX_PORT_AUTH,
  SANDBOX_STATUS,
  SandboxUnavailable,
} from "../vocabulary.js";
import {
  type MemoryProvider,
  type MemorySandboxHooks,
  type MemorySandboxRecord,
  type MemorySandboxState,
  memoryCreatedAt,
  memoryFileBytes,
  memoryInstanceName,
  memoryProvider,
  memoryRefusal,
  memorySessionOf,
  memorySessionOpened,
  memorySnapshotCreated,
  memoryStateOf,
} from "./memory-provider.js";

const MEMORY_VCPUS = SANDBOX_VCPUS.TWO;

export interface MemorySandbox {
  readonly layer: Layer.Layer<Sandbox | SandboxRegistry>;
  readonly registry: SandboxRegistryService;
  readonly state: MemorySandboxState;
  readonly service: SandboxService;
  readonly provider: Provider;
  readonly commands: NativeCommands;
  readonly stand: (
    sandbox: Partial<MemorySandboxRecord> & { readonly name: string },
  ) => MemorySandboxRecord;
  readonly exited: (commandId: string, code: number) => void;
}

export function memorySandboxEntry(
  key: SandboxProviderKey,
  { provider, commands }: MemoryProvider,
  cloudPlaceable: boolean,
): SandboxProviderEntry {
  return {
    key,
    open: () => provider,
    commands,
    lifetime: undefined,
    ids: SANDBOX_IDS.LABELED,
    vcpus: MEMORY_VCPUS,
    capabilities: capabilitiesOf(provider, commands.stdin),
    classify: memoryRefusal,
    files: memoryFileBytes,
    stateOf: memoryStateOf,
    sessionOf: memorySessionOf,
    snapshotCreated: memorySnapshotCreated,
    vcpusOf: undefined,
    snapshotProgressOf: instaboxSnapshotProgressOf,
    createOptions: { tags: true, restoreEnv: true, sizes: true },
    declared: { ports: [], portAuth: SANDBOX_PORT_AUTH.NONE, billed: false },
    arch: () => DEVICE_ARCH.X64,
    cloudPlaceable,
    snapshotExpiry: undefined,
  };
}

function memoryRegistry(memory: MemoryProvider, service: SandboxService): SandboxRegistryService {
  const entries = new Map<SandboxProviderKey, SandboxProviderEntry>([
    [SANDBOX_PROVIDER.VERCEL, memorySandboxEntry(SANDBOX_PROVIDER.VERCEL, memory, true)],
    [SANDBOX_PROVIDER.HOST, memorySandboxEntry(SANDBOX_PROVIDER.HOST, memory, false)],
  ]);

  const opened = (key: SandboxProviderKey) =>
    entries.has(key)
      ? Effect.succeed(service)
      : Effect.fail(new SandboxUnavailable({ retryable: false, detail: `no ${key} sandboxes` }));

  return {
    deploymentDefault: SANDBOX_PROVIDER.VERCEL,
    namespace: service.namespace,
    cloudProviders: [SANDBOX_PROVIDER.VERCEL],
    entry: (key) => entries.get(key),
    cloud: opened,
    open: (placement) => opened(placement.provider),
  };
}

export function sandboxRegistryOver(service: SandboxService): SandboxRegistryService {
  return memoryRegistry(memorySandbox(), service);
}

export function memorySnapshotExpiry(
  after: Duration.Duration,
  expiresAt?: Date,
): SandboxSnapshotExpiry {
  return { after, take: async () => ({ id: "", expiresAt }) };
}

function takenInMemory(provider: Provider, expiry: SandboxSnapshotExpiry): SandboxSnapshotExpiry {
  return {
    after: expiry.after,
    take: async (instance, after, name) => {
      const snapshots = provider.snapshot;

      if (snapshots === undefined) throw new Error("this memory provider keeps no snapshots");

      const made = await snapshots.create(
        memoryInstanceName(instance),
        name === undefined ? {} : { name },
      );

      const asked = await expiry.take(instance, after, name);

      return { id: made.id, metadata: made.metadata, expiresAt: asked.expiresAt };
    },
  };
}

export function memorySandbox(
  hooks: MemorySandboxHooks = {},
  config: Partial<ComputeSandboxConfig> = {},
): MemorySandbox {
  const state: MemorySandboxState = {
    sandboxes: new Map(),
    made: [],
    commands: [],
    files: [],
    snapshots: [],
    goneSnapshots: new Set(),
    stopped: [],
    deleted: [],
    resumed: [],
    sent: [],
    started: { last: 0 },
    sessions: { opened: 0 },
    shellTierJobs: [],
    published: [],
    volumes: new Set(),
    deletedVolumes: [],
  };

  const clock = { now: () => Date.now() };
  const memory = memoryProvider({ state, hooks, now: () => clock.now() });
  const { provider, commands } = memory;

  const service = computeSandbox(provider, {
    vcpus: MEMORY_VCPUS,
    classify: memoryRefusal,
    files: memoryFileBytes,
    stateOf: memoryStateOf,
    sessionOf: memorySessionOf,
    snapshotCreated: memorySnapshotCreated,
    commands,
    snapshotProgressOf: instaboxSnapshotProgressOf,
    ...config,
    snapshotExpiry:
      config.snapshotExpiry === undefined
        ? undefined
        : takenInMemory(provider, config.snapshotExpiry),
  });

  const registry = memoryRegistry(memory, service);

  return {
    layer: Layer.merge(
      Layer.effect(
        Sandbox,
        Clock.clockWith((current) =>
          Effect.sync(() => {
            clock.now = () => current.currentTimeMillisUnsafe();

            return service;
          }),
        ),
      ),
      Layer.succeed(SandboxRegistry, registry),
    ),
    registry,
    state,
    service,
    provider,
    commands,
    stand: (sandbox) => {
      const createdAt = memoryCreatedAt(state, sandbox.createdAt ?? clock.now());

      const record: MemorySandboxRecord = {
        status: SANDBOX_STATUS.RUNNING,
        tags: {},
        snapshotId: undefined,
        persistent: true,
        from: { blank: true },
        vcpus: undefined,
        env: {},
        lifetimeMs: undefined,
        mounts: {},
        ...sandbox,
        createdAt,
        running: sandbox.running ?? memorySessionOpened(state),
      };

      state.sandboxes.set(record.name, record);
      state.made.push(record);

      return record;
    },
    exited: (commandId, code) => {
      const found = state.commands.find((each) => each.id === commandId);

      if (found !== undefined) found.exit = code;
    },
  };
}
