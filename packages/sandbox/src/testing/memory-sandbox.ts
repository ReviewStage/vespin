import { DEVICE_ARCH, SANDBOX_PROVIDER, type SandboxProviderKey } from "@repo/wire";
import type { Provider } from "computesdk";
import { Clock, Effect, Layer } from "effect";
import { type ComputeSandboxConfig, computeSandbox } from "../compute-sandbox.js";
import {
  type SandboxProviderEntry,
  SandboxRegistry,
  type SandboxRegistryEntry,
  type SandboxRegistryService,
} from "../registry.js";
import { Sandbox, type SandboxService } from "../sandbox.js";
import { SANDBOX_IDS, SANDBOX_STATUS, SandboxUnavailable } from "../vocabulary.js";
import {
  type MemorySandboxHooks,
  type MemorySandboxRecord,
  type MemorySandboxState,
  memoryCreatedAt,
  memoryFileBytes,
  memoryProvider,
  memorySessionOf,
  memorySessionOpened,
  memorySnapshotCreated,
} from "./memory-provider.js";

const MEMORY_VCPUS = 2;

export interface MemorySandbox {
  readonly layer: Layer.Layer<Sandbox | SandboxRegistry>;
  readonly registry: SandboxRegistryService;
  readonly state: MemorySandboxState;
  readonly service: SandboxService;
  readonly provider: Provider;
  readonly stand: (
    sandbox: Partial<MemorySandboxRecord> & { readonly name: string },
  ) => MemorySandboxRecord;
  readonly exited: (commandId: string, code: number) => void;
}

export function memorySandboxEntry(
  key: SandboxProviderKey,
  provider: Provider,
  cloudPlaceable: boolean,
): SandboxProviderEntry {
  return {
    key,
    open: () => provider,
    ids: SANDBOX_IDS.LABELED,
    vcpus: MEMORY_VCPUS,
    sessionOf: memorySessionOf,
    snapshotCreated: memorySnapshotCreated,
    files: memoryFileBytes,
    declared: { ports: [], billed: false },
    arch: () => DEVICE_ARCH.X64,
    cloudPlaceable,
  };
}

function memoryRegistry(
  provider: Provider,
  cloud: SandboxService,
  host: SandboxService,
): SandboxRegistryService {
  const entries = new Map<SandboxProviderKey, SandboxRegistryEntry>([
    [SANDBOX_PROVIDER.VERCEL, memorySandboxEntry(SANDBOX_PROVIDER.VERCEL, provider, true)],
    [
      SANDBOX_PROVIDER.HOST,
      {
        key: SANDBOX_PROVIDER.HOST,
        service: host,
        declared: { ports: [], billed: false },
        arch: () => DEVICE_ARCH.ARM64,
        cloudPlaceable: false,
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
  return memoryRegistry(memorySandbox().provider, service, host);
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
  };

  const clock = { now: () => Date.now() };
  const provider = memoryProvider({ state, hooks, now: () => clock.now() })({});

  const service = computeSandbox(provider, {
    vcpus: MEMORY_VCPUS,
    sessionOf: memorySessionOf,
    snapshotCreated: memorySnapshotCreated,
    files: memoryFileBytes,
    ...config,
  });

  const registry = memoryRegistry(provider, service, service);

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
