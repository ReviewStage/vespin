import { readFileSync } from "node:fs";
import type {
  AgentOptions,
  InteractionUpdate,
  LocalAgentDocument,
  LocalAgentStore,
  RunResultStatus,
  SDKMessage,
  SDKUserMessage,
  SendOptions,
  SteerAckOutcome,
} from "@cursor/sdk";
import { Effect, Layer, Predicate, Schema } from "effect";
import { type CursorAgentHandle, type CursorRun, CursorSdk } from "../cursor-sdk.js";

interface FakeDelta {
  readonly delta: InteractionUpdate;
}

export interface FakeRun {
  readonly messages: readonly (SDKMessage | FakeDelta)[];
  readonly status?: RunResultStatus;
  readonly error?: string;
  readonly errorCode?: string;
  readonly waitRejects?: { readonly name: string; readonly code: string; readonly message: string };
  readonly held?: boolean;
  readonly steered?: SteerAckOutcome;
  readonly checkpointBytes?: number;
  readonly refused?: string;
  readonly stalled?: boolean;
}

interface CursorRecord {
  readonly created: AgentOptions[];
  readonly resumed: {
    readonly agentId: string;
    readonly options: AgentOptions;
    readonly checkpoint: Uint8Array | null;
  }[];
  readonly sent: { readonly message: SDKUserMessage; readonly options: SendOptions }[];
  readonly steers: string[];
  readonly summaries: number[];
  readonly environment: Record<string, string>;
  closed: boolean;
}

const RecordedLineSchema = Schema.Struct({
  phase: Schema.String,
  direction: Schema.Literals(["client", "server", "runner"]),
  message: Schema.Record(Schema.String, Schema.Json),
});

const decodeRecordedLine = Schema.decodeUnknownSync(Schema.fromJsonString(RecordedLineSchema));

function isStreamed(message: unknown): message is SDKMessage | FakeDelta {
  return Predicate.hasProperty(message, "type") || Predicate.hasProperty(message, "delta");
}

export function recordedCursorSession(phase: string) {
  const recorded = readFileSync(new URL("./cursor.jsonl", import.meta.url), "utf8")
    .split("\n")
    .filter((text) => text !== "")
    .map((text) => decodeRecordedLine(text))
    .filter((line) => line.phase === phase);

  return {
    script: {
      messages: recorded.flatMap(({ direction, message }) =>
        direction === "server" && isStreamed(message) ? [message] : [],
      ),
    } satisfies FakeRun,
    sent: recorded.flatMap(({ direction, message }) => (direction === "client" ? [message] : [])),
    posted: recorded.flatMap(({ direction, message }) =>
      direction === "runner" || (direction === "server" && Predicate.hasProperty(message, "type"))
        ? [message]
        : [],
    ),
  };
}

function withoutHandles({ apiKey: _apiKey, local, ...options }: AgentOptions) {
  const { store: _store, ...kept } = local ?? {};

  return { ...options, local: kept };
}

export function sentToCursor(record: CursorRecord): readonly Schema.Json[] {
  const calls = [
    ...record.created.map((options) => ({ call: "create", options: withoutHandles(options) })),
    ...record.resumed.map(({ agentId, options }) => ({
      call: "resume",
      agentId,
      options: withoutHandles(options),
    })),
    ...record.sent.map(({ message, options: { model, local } }) => ({
      call: "send",
      message,
      options: { model, local },
    })),
  ];

  return JSON.parse(JSON.stringify(calls));
}

function fakeBlobOf(run: number, bytes?: number) {
  const words = new TextEncoder().encode(`conversation through run ${run}`);

  return {
    blobId: `blob-${run}`,
    data: bytes === undefined ? words : new Uint8Array(bytes).map((_, at) => at % 251),
  };
}

function settler() {
  let settle = () => {};

  const settled = new Promise<void>((resolve) => {
    settle = resolve;
  });

  return { settled, settle };
}

export function fakeCursor(
  runs: readonly FakeRun[],
  options: { readonly signedIn?: boolean; readonly env?: Readonly<Record<string, string>> } = {},
) {
  const record: CursorRecord = {
    created: [],
    resumed: [],
    sent: [],
    steers: [],
    summaries: [],
    environment: { ...options.env },
    closed: false,
  };

  let played = 0;
  let going = false;
  let release = () => {};
  const waiters = new Set<{ readonly holds: () => boolean; readonly settle: () => void }>();

  const changed = () => {
    for (const waiter of waiters) {
      if (!waiter.holds()) continue;
      waiters.delete(waiter);
      waiter.settle();
    }
  };

  const until = (holds: (seen: CursorRecord) => boolean) =>
    Effect.promise(
      () =>
        new Promise<void>((settle) => {
          waiters.add({ holds: () => holds(record), settle });
          changed();
        }),
    );

  const runOf = (
    store: LocalAgentStore | undefined,
    agentId: string,
    sendOptions?: SendOptions,
  ): CursorRun => {
    const script = runs[played] ?? { messages: [] };
    played += 1;
    const number = played;
    const held = settler();
    let canceled = false;
    release = held.settle;

    if (script.held !== true) held.settle();

    const checkpoint = async () => {
      const row = await store?.agents.get({ agentId });

      if (store === undefined || row === null || row === undefined) return;
      const blob = fakeBlobOf(number, script.checkpointBytes);
      await store.checkpoints.create({ agentId, ...blob });
      await store.agents.update({
        agent: { ...row, latestCheckpoint: { schemaVersion: 1, rootBlobId: blob.blobId } },
      });
    };

    going = true;

    const ended = (async () => {
      await held.settled;
      await checkpoint();
      going = false;
    })();

    return {
      stream: async function* () {
        for (const item of script.messages) {
          if ("delta" in item) await sendOptions?.onDelta?.({ update: item.delta });
          else yield item;
        }

        await ended;
      },
      wait: async () => {
        await ended;

        if (script.waitRejects !== undefined) {
          const { name, code, message } = script.waitRejects;

          throw Object.assign(new Error(message), { name, code });
        }

        return {
          id: `run-${number}`,
          status: canceled ? "cancelled" : (script.status ?? "finished"),
          ...(script.error === undefined
            ? undefined
            : {
                error: {
                  message: script.error,
                  ...(script.errorCode === undefined ? undefined : { code: script.errorCode }),
                },
              }),
        };
      },
      cancel: async () => {
        canceled = true;
        held.settle();
      },
      steer: async (text) => {
        record.steers.push(text);
        changed();

        return script.steered ?? "complete_delivered";
      },
    };
  };

  const agentOf = (options: AgentOptions, agentId: string): CursorAgentHandle => ({
    send: async (message, sendOptions) => {
      record.sent.push({ message, options: sendOptions });
      changed();

      return runOf(options.local?.store, agentId, sendOptions);
    },
    summarize: async () => {
      if (going) throw new Error("Cursor cannot summarize while the agent runs.");
      record.summaries.push(played);
      const refused = runs[played]?.refused;

      if (runs[played]?.stalled === true) return new Promise<never>(() => {});

      if (refused !== undefined) {
        played += 1;
        throw new Error(refused);
      }

      return runOf(options.local?.store, agentId);
    },
    close: () => {
      record.closed = true;
    },
  });

  const layer = Layer.succeed(CursorSdk, {
    create: async (_sdk, options) => {
      record.created.push(options);
      const agentId = options.agentId ?? "agent-made";
      const now = 0;

      const row: LocalAgentDocument = {
        agentId,
        cwd: options.local?.cwd ?? "",
        status: "idle",
        createdAt: now,
        updatedAt: now,
      };

      await options.local?.store?.agents.create({ agent: row });
      changed();

      return agentOf(options, agentId);
    },
    resume: async (_sdk, agentId, options) => {
      const store = options.local?.store;
      const row = await store?.agents.get({ agentId });
      const root = row?.latestCheckpoint?.rootBlobId;

      const checkpoint =
        root === undefined
          ? null
          : ((await store?.checkpoints.get({ agentId, blobId: root })) ?? null);

      record.resumed.push({ agentId, options, checkpoint });

      if (row === null || row === undefined || row.cwd !== options.local?.cwd) {
        throw new Error(`Agent ${agentId} not found`);
      }

      return agentOf(options, agentId);
    },
    signedIn: async () => options.signedIn ?? true,
    setEnvironment: (changes) => {
      for (const [name, value] of Object.entries(changes)) {
        if (value === undefined) delete record.environment[name];
        else record.environment[name] = value;
      }
    },
  });

  return { layer, record, until, release: () => release() };
}
