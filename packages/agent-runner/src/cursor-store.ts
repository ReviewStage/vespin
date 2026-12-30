import type {
  LocalAgentCheckpointFilter,
  LocalAgentDocument,
  LocalAgentRunDocument,
  LocalAgentRunEventDocument,
  LocalAgentStore,
  LocalAgentStoreListResult,
} from "@cursor/sdk";
import { Data, Duration, Effect, Option, Schema, type Scope, Semaphore } from "effect";
import { RUNNER_TRANSCRIPTS } from "./protocol.js";
import { type TranscriptStore, turnFilesKept } from "./transcripts.js";

type CursorTranscripts = Omit<TranscriptStore, "listSessions" | "delete" | "listSubkeys">;

const CURSOR_ENTRY = {
  AGENT: "agent",
  CHECKPOINT: "checkpoint",
  CHECKPOINT_PART: "checkpoint_part",
  CUT: "cut",
  INSTRUCTIONS: "instructions",
} as const;

const AgentRowSchema = Schema.Struct({
  agentId: Schema.String,
  cwd: Schema.String,
  status: Schema.Literals(["idle", "running", "error", "archived"]),
  activeRunId: Schema.optionalKey(Schema.NullOr(Schema.String)),
  name: Schema.optionalKey(Schema.NullOr(Schema.String)),
  createdAt: Schema.Number,
  updatedAt: Schema.Number,
  latestCheckpoint: Schema.optionalKey(
    Schema.NullOr(Schema.Struct({ schemaVersion: Schema.Literal(1), rootBlobId: Schema.String })),
  ),
  sdkMetadata: Schema.optionalKey(Schema.Record(Schema.String, Schema.Unknown)),
});

const CursorEntrySchema = Schema.Union([
  Schema.Struct({ type: Schema.Literal(CURSOR_ENTRY.AGENT), agent: AgentRowSchema }),
  Schema.Struct({
    type: Schema.Literal(CURSOR_ENTRY.CHECKPOINT),
    agentId: Schema.String,
    blobId: Schema.String,
    data: Schema.String,
  }),
  Schema.Struct({
    type: Schema.Literal(CURSOR_ENTRY.CHECKPOINT_PART),
    agentId: Schema.String,
    blobId: Schema.String,
    part: Schema.Int,
    parts: Schema.Int,
    data: Schema.String,
  }),
  Schema.Struct({
    type: Schema.Literal(CURSOR_ENTRY.INSTRUCTIONS),
    agentId: Schema.String,
    due: Schema.Boolean,
  }),
  Schema.Struct({
    type: Schema.Literal(CURSOR_ENTRY.CUT),
    agentId: Schema.String,
    before: Schema.String,
    root: Schema.NullOr(Schema.String),
  }),
]);

type CursorEntry = typeof CursorEntrySchema.Type;

const decodeEntry = Schema.decodeUnknownOption(CursorEntrySchema);

const APPEND_BYTES = 3 * 1024 * 1024;

const PART_CHARS = 2 * 1024 * 1024;

const APPEND_TIMEOUT = Duration.seconds(30);

const LIST_DEFAULT = 100;

function keyOf(agentId: string) {
  return { projectKey: RUNNER_TRANSCRIPTS.CURSOR_PROJECT, sessionId: agentId };
}

function page<T>(
  items: readonly T[],
  cursor: string | undefined,
  limit: number | undefined,
): LocalAgentStoreListResult<T> {
  const from = cursor === undefined ? 0 : Number.parseInt(cursor, 10);
  const until = from + (limit ?? LIST_DEFAULT);
  const slice = items.slice(from, until);

  return until < items.length ? { items: slice, nextCursor: String(until) } : { items: slice };
}

function blobMatches(
  key: { readonly agentId: string; readonly blobId: string },
  filter: LocalAgentCheckpointFilter | undefined,
): boolean {
  const agents = filter?.agentIds ?? [];
  const blobs = filter?.blobIds ?? [];

  return (
    (agents.length === 0 || agents.includes(key.agentId)) &&
    (blobs.length === 0 || blobs.includes(key.blobId))
  );
}

class StoreUnkept extends Data.TaggedError("StoreUnkept") {}

export interface CursorStore {
  readonly store: LocalAgentStore;
  readonly holds: (agentId: string) => boolean;
  readonly conversed: (agentId: string) => boolean;
  readonly markCut: (agentId: string, before: string) => void;
  readonly cutBefore: (agentId: string, before: string) => void;
  readonly instructionsDue: (agentId: string) => boolean;
  readonly dueInstructions: (agentId: string, due: boolean) => void;
  readonly mirror: Effect.Effect<void, StoreUnkept>;
  readonly turnKept: Effect.Effect<void, never, Scope.Scope>;
}

export function cursorStore(
  cwd: string,
  held: readonly CursorEntry[],
  transcripts: CursorTranscripts | undefined,
  forkAs?: string,
): CursorStore {
  const agents = new Map<string, LocalAgentDocument>();
  const blobs = new Map<string, { readonly agentId: string; readonly data: Uint8Array }>();
  const runs = new Map<string, LocalAgentRunDocument>();
  const events = new Map<string, LocalAgentRunEventDocument[]>();
  const cuts = new Map<string, Map<string, string | null>>();
  const due = new Map<string, boolean>();
  const entries = forkAs === undefined ? held : held.map((entry) => ownedBy(entry, forkAs));
  const unsent: CursorEntry[] = forkAs === undefined ? [] : [...entries];

  const keepCut = (agentId: string, before: string, root: string | null) => {
    const marks = cuts.get(agentId) ?? new Map<string, string | null>();
    marks.set(before, root);
    cuts.set(agentId, marks);
  };

  for (const entry of entries) {
    if (entry.type === CURSOR_ENTRY.AGENT) {
      agents.set(entry.agent.agentId, entry.agent);
    } else if (entry.type === CURSOR_ENTRY.CHECKPOINT) {
      blobs.set(entry.blobId, { agentId: entry.agentId, data: Buffer.from(entry.data, "base64") });
    } else if (entry.type === CURSOR_ENTRY.INSTRUCTIONS) {
      due.set(entry.agentId, entry.due);
    } else if (entry.type === CURSOR_ENTRY.CUT) {
      keepCut(entry.agentId, entry.before, entry.root);
    }
  }

  for (const [blobId, blob] of joinedParts(entries)) blobs.set(blobId, blob);

  const keepAgent = (agent: LocalAgentDocument) => {
    agents.set(agent.agentId, agent);
    unsent.push({ type: CURSOR_ENTRY.AGENT, agent: { ...agent } });

    return { ...agent, cwd };
  };

  const keepBlob = (agentId: string, blobId: string, data: Uint8Array) => {
    blobs.set(blobId, { agentId, data });
    unsent.push(...blobEntries(agentId, blobId, Buffer.from(data).toString("base64")));
  };

  const dueInstructions = (agentId: string, value: boolean) => {
    if (due.get(agentId) === value) return;
    due.set(agentId, value);
    unsent.push({ type: CURSOR_ENTRY.INSTRUCTIONS, agentId, due: value });
  };

  const markCut = (agentId: string, before: string) => {
    if (cuts.get(agentId)?.has(before) === true) return;
    const root = agents.get(agentId)?.latestCheckpoint?.rootBlobId ?? null;
    keepCut(agentId, before, root);
    unsent.push({ type: CURSOR_ENTRY.CUT, agentId, before, root });
  };

  const cutBefore = (agentId: string, before: string) => {
    const marks = cuts.get(agentId);
    const agent = agents.get(agentId);

    if (marks === undefined || !marks.has(before) || agent === undefined) return;
    const root = marks.get(before) ?? null;

    if (root === null) agents.delete(agentId);
    else keepAgent({ ...agent, latestCheckpoint: { schemaVersion: 1, rootBlobId: root } });
  };

  const here = (agent: LocalAgentDocument): LocalAgentDocument => ({ ...agent, cwd });

  const store: LocalAgentStore = {
    agents: {
      get: async ({ agentId }) => {
        const agent = agents.get(agentId);

        return agent === undefined ? null : here(agent);
      },
      create: async ({ agent }) => keepAgent(agent),
      update: async ({ agent }) => keepAgent(agent),
      delete: async ({ filter }) => {
        for (const agentId of filter.agentIds ?? [...agents.keys()]) agents.delete(agentId);
      },
      list: async (input) =>
        page(
          [...agents.values()].map(here).sort((left, right) => right.updatedAt - left.updatedAt),
          input?.filter?.cursor,
          input?.filter?.limit,
        ),
    },
    checkpoints: {
      get: async ({ blobId }) => blobs.get(blobId)?.data ?? null,
      create: async ({ agentId, blobId, data }) => keepBlob(agentId, blobId, data),
      update: async ({ agentId, blobId, data }) => keepBlob(agentId, blobId, data),
      delete: async ({ filter }) => {
        for (const [blobId, blob] of blobs) {
          if (blobMatches({ agentId: blob.agentId, blobId }, filter)) blobs.delete(blobId);
        }
      },
      list: async (input) =>
        page(
          [...blobs.entries()]
            .flatMap(([blobId, blob]) =>
              blobMatches({ agentId: blob.agentId, blobId }, input?.filter) ? [blobId] : [],
            )
            .sort(),
          input?.filter?.cursor,
          input?.filter?.limit,
        ),
    },
    runs: {
      get: async ({ runId }) => runs.get(runId) ?? null,
      create: async ({ run }) => {
        runs.set(run.runId, run);

        return run;
      },
      update: async ({ run }) => {
        runs.set(run.runId, run);

        return run;
      },
      delete: async ({ filter }) => {
        for (const run of [...runs.values()]) {
          const byAgent = filter.agentIds === undefined || filter.agentIds.includes(run.agentId);
          const byRun = filter.runIds === undefined || filter.runIds.includes(run.runId);

          if (byAgent && byRun) {
            runs.delete(run.runId);
            events.delete(run.runId);
          }
        }
      },
      list: async (input) => {
        const filter = input?.filter;

        const matching = [...runs.values()]
          .filter(
            (run) =>
              (filter?.agentIds === undefined || filter.agentIds.includes(run.agentId)) &&
              (filter?.runIds === undefined || filter.runIds.includes(run.runId)),
          )
          .sort((left, right) => left.turnNumber - right.turnNumber);

        return page(matching, filter?.cursor, filter?.limit);
      },
    },
    runEvents: {
      append: async (input) => {
        const stream = events.get(input.runId) ?? [];

        const keyed =
          input.idempotencyKey === undefined || input.idempotencyKey === null
            ? undefined
            : stream.find((event) => event.idempotencyKey === input.idempotencyKey);

        if (keyed !== undefined) return keyed;
        const seq = stream.length + 1;

        const event: LocalAgentRunEventDocument = {
          runId: input.runId,
          seq,
          offset: String(seq),
          eventType: input.eventType,
          payload: input.payload ?? null,
          payloadRef: input.payloadRef ?? null,
          idempotencyKey: input.idempotencyKey ?? null,
          createdAt: Date.now(),
        };

        events.set(input.runId, [...stream, event]);

        return event;
      },
      list: async ({ runId, afterOffset, limit }) => {
        const after = afterOffset === undefined || afterOffset === null ? 0 : Number(afterOffset);
        const later = (events.get(runId) ?? []).filter((event) => event.seq > after);
        const items = later.slice(0, limit ?? LIST_DEFAULT);
        const last = items.at(-1);

        return later.length > items.length && last !== undefined
          ? { items, nextOffset: last.offset }
          : { items };
      },
      delete: async ({ filter }) => {
        for (const runId of filter.runIds ?? [...events.keys()]) events.delete(runId);
      },
    },
  };

  const sending = Semaphore.makeUnsafe(1);

  const mirror = Effect.gen(function* () {
    if (transcripts === undefined) return;

    while (unsent.length > 0) {
      const batch = batchOf(unsent);
      const agentId = agentOf(batch[0]);

      yield* Effect.tryPromise(() => transcripts.append(keyOf(agentId), batch)).pipe(
        Effect.timeout(APPEND_TIMEOUT),
      );
      unsent.splice(0, batch.length);
    }
  }).pipe(
    Effect.mapError(() => new StoreUnkept()),
    sending.withPermit,
  );

  const turnMirrored = Effect.catch(mirror, () =>
    Effect.logWarning("agent-runner: the Cursor agent's store was not mirrored"),
  );

  return {
    store,
    holds: (agentId) => agents.has(agentId),
    conversed: (agentId) => agents.get(agentId)?.latestCheckpoint != null,
    markCut,
    cutBefore,
    instructionsDue: (agentId) => due.get(agentId) === true,
    dueInstructions,
    mirror,
    turnKept: Effect.suspend(() =>
      transcripts === undefined || unsent.length === 0
        ? Effect.void
        : turnFilesKept(transcripts, turnMirrored),
    ),
  };
}

function agentOf(entry: CursorEntry | undefined): string {
  if (entry === undefined) return "";

  return entry.type === CURSOR_ENTRY.AGENT ? entry.agent.agentId : entry.agentId;
}

function ownedBy(entry: CursorEntry, agentId: string): CursorEntry {
  return entry.type === CURSOR_ENTRY.AGENT
    ? { ...entry, agent: { ...entry.agent, agentId } }
    : { ...entry, agentId };
}

function blobEntries(agentId: string, blobId: string, data: string): CursorEntry[] {
  if (data.length <= PART_CHARS) return [{ type: CURSOR_ENTRY.CHECKPOINT, agentId, blobId, data }];
  const parts = Math.ceil(data.length / PART_CHARS);

  return Array.from({ length: parts }, (_, part) => ({
    type: CURSOR_ENTRY.CHECKPOINT_PART,
    agentId,
    blobId,
    part,
    parts,
    data: data.slice(part * PART_CHARS, (part + 1) * PART_CHARS),
  }));
}

function joinedParts(entries: readonly CursorEntry[]) {
  const held = new Map<
    string,
    { readonly agentId: string; readonly parts: (string | undefined)[] }
  >();

  for (const entry of entries) {
    if (entry.type !== CURSOR_ENTRY.CHECKPOINT_PART) continue;

    const blob = held.get(entry.blobId) ?? {
      agentId: entry.agentId,
      parts: Array.from({ length: entry.parts }, () => undefined),
    };

    blob.parts[entry.part] = entry.data;
    held.set(entry.blobId, blob);
  }

  return [...held].flatMap(([blobId, { agentId, parts }]) =>
    parts.every((part) => part !== undefined)
      ? [[blobId, { agentId, data: Buffer.from(parts.join(""), "base64") }] as const]
      : [],
  );
}

function batchOf(unsent: readonly CursorEntry[]): CursorEntry[] {
  const agentId = agentOf(unsent[0]);
  const batch: CursorEntry[] = [];
  let bytes = 0;

  for (const entry of unsent) {
    const size = Buffer.byteLength(JSON.stringify(entry));

    if (agentOf(entry) !== agentId || (batch.length > 0 && bytes + size > APPEND_BYTES)) break;
    batch.push(entry);
    bytes += size;
  }

  return batch;
}

export const restoredEntries = Effect.fn("agent-runner/cursor/restoredEntries")(function* (
  transcripts: CursorTranscripts,
  agentId: string,
) {
  const entries = yield* Effect.tryPromise(() => transcripts.load(keyOf(agentId)));

  return (entries ?? []).flatMap((entry) => Option.toArray(decodeEntry(entry)));
});
