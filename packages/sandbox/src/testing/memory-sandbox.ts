import type { Provider } from "computesdk";
import { Clock, Effect, Layer } from "effect";
import { type ComputeSandboxConfig, computeSandbox } from "../compute-sandbox.js";
import { Sandbox, type SandboxService } from "../sandbox.js";
import { SANDBOX_STATUS } from "../vocabulary.js";
import {
  type MemorySandboxHooks,
  type MemorySandboxRecord,
  type MemorySandboxState,
  memoryProvider,
  memoryRefusal,
  memorySessionStart,
  memoryStateOf,
} from "./memory-provider.js";

const MEMORY_VCPUS = 2;

export interface MemorySandbox {
  readonly layer: Layer.Layer<Sandbox>;
  readonly state: MemorySandboxState;
  readonly service: SandboxService;
  readonly provider: Provider;
  readonly stand: (
    sandbox: Partial<Omit<MemorySandboxRecord, "running">> & { readonly name: string },
  ) => MemorySandboxRecord;
  readonly exited: (commandId: string, code: number) => void;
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
  };

  const clock = { now: () => Date.now() };
  const provider = memoryProvider({ state, hooks, now: () => clock.now() })({});

  const service = computeSandbox(provider, {
    vcpus: MEMORY_VCPUS,
    classify: memoryRefusal,
    stateOf: memoryStateOf,
    ...config,
  });

  return {
    layer: Layer.effect(
      Sandbox,
      Clock.clockWith((current) =>
        Effect.sync(() => {
          clock.now = () => current.currentTimeMillisUnsafe();

          return service;
        }),
      ),
    ),
    state,
    service,
    provider,
    stand: (sandbox) => {
      const createdAt = memorySessionStart(state, sandbox.createdAt ?? clock.now());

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
        running: String(createdAt),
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
