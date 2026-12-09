import { DEVICE_ARCH, SANDBOX_PROVIDER, type SandboxProviderKey } from "@repo/wire";
import type { Provider } from "computesdk";
import { Clock, Effect, Layer } from "effect";
import { type ComputeSandboxConfig, computeSandbox } from "../compute-sandbox.js";
import {
  type SandboxProviderEntry,
  SandboxRegistry,
  type SandboxRegistryService,
} from "../registry.js";
import { Sandbox, type SandboxService } from "../sandbox.js";
import { SANDBOX_IDS, SANDBOX_STATUS, SandboxUnavailable } from "../vocabulary.js";
import {
  type MemorySandboxHooks,
  type MemorySandboxRecord,
  type MemorySandboxState,
  memoryCreatedAt,
  memoryProvider,
  memoryRefusal,
  memorySessionOf,
  memorySessionOpened,
  memorySnapshotCreated,
  memoryStateOf,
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
    lifetime: undefined,
    ids: SANDBOX_IDS.LABELED,
    vcpus: MEMORY_VCPUS,
    classify: memoryRefusal,
    stateOf: memoryStateOf,
    sessionOf: memorySessionOf,
    snapshotCreated: memorySnapshotCreated,
    createOptions: { tags: true, restoreEnv: true },
    declared: { ports: [], billed: false },
    arch: () => DEVICE_ARCH.X64,
    cloudPlaceable,
  };
}

function memoryRegistry(provider: Provider, service: SandboxService): SandboxRegistryService {
  const entries = new Map<SandboxProviderKey, SandboxProviderEntry>([
    [SANDBOX_PROVIDER.VERCEL, memorySandboxEntry(SANDBOX_PROVIDER.VERCEL, provider, true)],
    [SANDBOX_PROVIDER.HOST, memorySandboxEntry(SANDBOX_PROVIDER.HOST, provider, false)],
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
  return memoryRegistry(memorySandbox().provider, service);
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
  };

  const clock = { now: () => Date.now() };
  const provider = memoryProvider({ state, hooks, now: () => clock.now() })({});

  const service = computeSandbox(provider, {
    vcpus: MEMORY_VCPUS,
    classify: memoryRefusal,
    stateOf: memoryStateOf,
    sessionOf: memorySessionOf,
    snapshotCreated: memorySnapshotCreated,
    ...config,
  });

  const registry = memoryRegistry(provider, service);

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
        lifetimeMs: undefined,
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
