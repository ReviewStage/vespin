import { DEVICE_ARCH, SANDBOX_PROVIDER, SANDBOX_VCPUS, type SandboxProviderKey } from "@repo/wire";
import type { Provider } from "computesdk";
import { Clock, type Duration, Effect, Layer } from "effect";
import {
  type ComputeSandboxConfig,
  computeSandbox,
  type SandboxSnapshotExpiry,
} from "../compute-sandbox.js";
import type { NativeCommands } from "../native-commands.js";
import { instaboxSnapshotProgressOf } from "../provider/snapshot-progress.js";
import {
  type SandboxProviderEntry,
  SandboxRegistry,
  type SandboxRegistryEntry,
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
  memorySessionOf,
  memorySessionOpened,
  memorySnapshotCreated,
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
    ids: SANDBOX_IDS.LABELED,
    vcpus: MEMORY_VCPUS,
    sessionOf: memorySessionOf,
    snapshotCreated: memorySnapshotCreated,
    files: memoryFileBytes,
    snapshotProgressOf: instaboxSnapshotProgressOf,
    declared: { ports: [], portAuth: SANDBOX_PORT_AUTH.NONE, billed: false },
    arch: () => DEVICE_ARCH.X64,
    cloudPlaceable,
    snapshotExpiry: undefined,
  };
}

function memoryRegistry(
  memory: MemoryProvider,
  cloud: SandboxService,
  host: SandboxService,
): SandboxRegistryService {
  const entries = new Map<SandboxProviderKey, SandboxRegistryEntry>([
    [SANDBOX_PROVIDER.VERCEL, memorySandboxEntry(SANDBOX_PROVIDER.VERCEL, memory, true)],
    [
      SANDBOX_PROVIDER.HOST,
      {
        key: SANDBOX_PROVIDER.HOST,
        service: host,
        declared: { ports: [], portAuth: SANDBOX_PORT_AUTH.NONE, billed: false },
        arch: () => DEVICE_ARCH.ARM64,
        cloudPlaceable: false,
        snapshotExpiry: undefined,
      },
    ],
  ]);

  const opened = (key: SandboxProviderKey) => {
    if (key === SANDBOX_PROVIDER.HOST) return Effect.succeed(host);

    return entries.has(key)
      ? Effect.succeed(cloud)
      : Effect.fail(new SandboxUnavailable({ retryable: false, detail: `no ${key} sandboxes` }));
  };

  return {
    deploymentDefault: SANDBOX_PROVIDER.VERCEL,
    namespace: cloud.namespace,
    cloudProviders: [SANDBOX_PROVIDER.VERCEL],
    entry: (key) => entries.get(key),
    cloud: opened,
    open: (placement) => opened(placement.provider),
  };
}

export function sandboxRegistryOver(
  service: SandboxService,
  host: SandboxService = service,
): SandboxRegistryService {
  return memoryRegistry(memorySandbox(), service, host);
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
    touched: [],
    sent: [],
    started: { last: 0 },
    sessions: { opened: 0 },
    published: [],
    volumes: new Set(),
    deletedVolumes: [],
  };

  const clock = { now: () => Date.now() };
  const memory = memoryProvider({ state, hooks, now: () => clock.now() });
  const { provider, commands } = memory;

  const service = computeSandbox(provider, {
    vcpus: MEMORY_VCPUS,
    sessionOf: memorySessionOf,
    snapshotCreated: memorySnapshotCreated,
    files: memoryFileBytes,
    snapshotProgressOf: instaboxSnapshotProgressOf,
    commands,
    ...config,
    snapshotExpiry:
      config.snapshotExpiry === undefined
        ? undefined
        : takenInMemory(provider, config.snapshotExpiry),
  });

  const registry = memoryRegistry(memory, service, service);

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
        expiresAt: undefined,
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
