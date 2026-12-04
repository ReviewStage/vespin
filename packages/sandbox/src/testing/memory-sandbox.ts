import type { Provider } from "computesdk";
import { Clock, Effect, Layer } from "effect";
import { computeSandbox } from "../compute-sandbox.js";
import { Sandbox, type SandboxService } from "../sandbox.js";
import { SANDBOX_STATUS } from "../vocabulary.js";
import {
  type MemorySandboxHooks,
  type MemorySandboxRecord,
  type MemorySandboxState,
  memoryProvider,
} from "./memory-provider.js";

export interface MemorySandbox {
  readonly layer: Layer.Layer<Sandbox>;
  readonly state: MemorySandboxState;
  readonly service: SandboxService;
  readonly provider: Provider;
  readonly stand: (
    sandbox: Partial<MemorySandboxRecord> & { readonly name: string },
  ) => MemorySandboxRecord;
  readonly exited: (commandId: string, code: number) => void;
}

export function memorySandbox(hooks: MemorySandboxHooks = {}): MemorySandbox {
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
  };

  const clock = { now: () => Date.now() };
  const provider = memoryProvider({ state, hooks, now: () => clock.now() })({});
  const service = computeSandbox(provider);
  let stood = 0;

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
      stood += 1;

      const record: MemorySandboxRecord = {
        status: SANDBOX_STATUS.RUNNING,
        running: `stood_${stood}`,
        tags: {},
        snapshotId: undefined,
        persistent: true,
        createdAt: 0,
        from: { blank: true },
        vcpus: undefined,
        env: {},
        expiresAt: undefined,
        ...sandbox,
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
