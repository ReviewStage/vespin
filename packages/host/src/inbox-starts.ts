import {
  AGENT_CALL_FAILURE,
  type AgentInboxMessagedView,
  type AgentInboxStartFrom,
  type AgentInboxStartParams,
  agentInboxStartFromSchema,
  agentInboxStartParamsSchema,
} from "@repo/features/agent-view";
import { WRITE_UNTAKEN, writeUntakenOf } from "@repo/features/keyed-write";
import {
  type AnyWrite,
  anyWrite,
  type EntityPool,
  type FieldChange,
  fieldKind,
  type QueuedWriteName,
  ROW_GONE,
  type WriteDeclaration,
} from "@repo/sync";
import { Deferred, Effect, Option, Schema, type Scope, Stream } from "effect";
import type { AppInboxStartOut, AppInboxStartRefused } from "./app-state.js";
import { drawnSend, isChosenId, type MessageSender, senderSchema } from "./message-writes.js";
import {
  MESSAGE,
  type MessageChange,
  type MessageRefusal,
  type PooledMessage,
} from "./messages-pool.js";

const INBOX_START_QUEUED = {
  OUT: "agents.inboxStart",
  ROW: "agents.inboxStartRow",
} as const satisfies Readonly<Record<string, QueuedWriteName>>;

const QUEUED_NAMES: ReadonlySet<string> = new Set(Object.values(INBOX_START_QUEUED));

const UNANSWERED = { failure: AGENT_CALL_FAILURE.UNANSWERED } as const;

const startOutSchema = Schema.Struct({
  ...agentInboxStartParamsSchema.fields,
  from: agentInboxStartFromSchema,
  at: Schema.Number,
});

type StartAsked = typeof startOutSchema.Type;

const startRowSchema = Schema.Struct({ ...startOutSchema.fields, sender: senderSchema });

type StartRowAsked = typeof startRowSchema.Type;

const START_LANDED: MessageChange = (row) => (row.startedFrom === undefined ? {} : ROW_GONE);

const decodeStart = Schema.decodeUnknownOption(startOutSchema);

const NO_ROW = fieldKind((row: { readonly id: string }) => row.id);

type InboxStartOut = AppInboxStartOut;

interface AppInboxStartsTold {
  readonly starts: readonly InboxStartOut[];
  readonly refused: readonly AppInboxStartRefused[];
}

export interface InboxStartsDependencies {
  readonly pool: EntityPool;
  readonly send: (request: AgentInboxStartParams) => Effect.Effect<AgentInboxMessagedView>;
  readonly confirm: (txid: string | undefined) => Effect.Effect<void>;
  readonly held: (itemId: string) => Effect.Effect<void>;
  readonly tell: (starts: AppInboxStartsTold) => void;
  readonly now: () => number;
  readonly sender: () => MessageSender | undefined;
  readonly stood?: Effect.Effect<void>;
}

export interface InboxStarts {
  readonly start: (
    params: AgentInboxStartParams & { readonly from: AgentInboxStartFrom },
  ) => Effect.Effect<AgentInboxMessagedView>;
  readonly queueable: readonly AnyWrite[];
  readonly watch: Effect.Effect<void, never, Scope.Scope>;
  readonly reset: Effect.Effect<void>;
  readonly letGo: (clientKey: string) => Effect.Effect<void>;
}

function outOf(asked: StartAsked): InboxStartOut {
  return {
    key: asked.clientKey,
    itemId: asked.from.itemId,
    taskId: asked.from.taskId ?? null,
    workspaceId: asked.from.workspaceId,
    text: asked.text,
    attachments: asked.attachments ?? [],
    at: asked.at,
  };
}

function startRow(asked: StartRowAsked, refused?: MessageRefusal): PooledMessage {
  const { clientKey, from } = asked;

  const sent = drawnSend(
    {
      clientKey,
      itemId: clientKey,
      agentId: null,
      chatId: null,
      text: asked.text,
      attachments: asked.attachments,
    },
    asked.sender ?? undefined,
    asked.at,
  );

  return {
    ...sent,
    startedFrom: { itemId: from.itemId, taskId: from.taskId ?? null },
    ...(refused === undefined ? undefined : { refused }),
  };
}

export function inboxStarts(dependencies: InboxStartsDependencies): InboxStarts {
  const { pool } = dependencies;
  const stood = dependencies.stood ?? Effect.void;

  const asked = new Map<
    string,
    { readonly out: InboxStartOut; readonly answer: Deferred.Deferred<AgentInboxMessagedView> }
  >();

  const refused = new Map<string, AppInboxStartRefused>();

  const sentOut = new Set<string>();

  let told = "";

  const tellNow = () => {
    const out = new Map([...asked].map(([key, each]) => [key, each.out]));

    for (const entry of pool.queued()) {
      if (!QUEUED_NAMES.has(entry.name)) continue;
      const kept = decodeStart(entry.input);

      if (Option.isSome(kept) && !out.has(kept.value.clientKey)) {
        out.set(kept.value.clientKey, outOf(kept.value));
      }
    }

    const starts = [...out.values()].toSorted((one, other) => one.at - other.at);
    const refusedNow = [...refused.values()];
    const keys = JSON.stringify([starts.map((each) => each.key), [...refused.keys()]]);

    if (keys === told) return;
    told = keys;
    dependencies.tell({ starts, refused: refusedNow });
  };

  const refusedOutside = (input: StartAsked, failure: AppInboxStartRefused["failure"]) => {
    if (asked.has(input.clientKey)) return;
    refused.set(input.clientKey, { ...outOf(input), failure });
    tellNow();
  };

  const rowDeclaration: WriteDeclaration<
    PooledMessage,
    MessageChange,
    StartRowAsked,
    AgentInboxMessagedView
  > = {
    kind: MESSAGE,
    keys: (input) => [input.clientKey],
    change: (input) => ({ sent: startRow(input) }),
    send: (input) => {
      const { from: _from, at: _at, sender: _sender, ...request } = input;

      const sent = Effect.andThen(stood, dependencies.send({ ...request, id: input.clientKey }));

      return Effect.map(sent, (answer) => {
        if (!("failure" in answer)) {
          return {
            answer,
            txid: answer.txid,
            taken: START_LANDED,
            carried: dependencies.held(answer.item.id),
          };
        }

        const taken = { sent: startRow(input, answer) };

        if (writeUntakenOf(answer.cause) === WRITE_UNTAKEN.UNANSWERED) {
          return { refused: answer, unanswered: true as const, taken };
        }

        refusedOutside(input, answer.failure);

        return { refused: answer, taken };
      });
    },
    queue: {
      name: INBOX_START_QUEUED.ROW,
      input: startRowSchema,
      queued: () => UNANSWERED,
      holds: () => true,
    },
  };

  const sentBefore = (clientKey: string) =>
    sentOut.has(clientKey) ||
    pool.queued().some((entry) => {
      if (entry.name !== INBOX_START_QUEUED.OUT) return false;
      const kept = decodeStart(entry.input);

      return Option.isSome(kept) && kept.value.clientKey === clientKey;
    });

  const ownKey = (clientKey: string) => {
    const held = pool.row(MESSAGE, clientKey);

    return held === undefined || held.startedFrom !== undefined;
  };

  const written = (input: StartAsked) =>
    isChosenId(input.clientKey) &&
    (input.id === undefined || input.id === input.clientKey) &&
    ownKey(input.clientKey) &&
    !sentBefore(input.clientKey)
      ? Effect.andThen(
          stood,
          pool.write(rowDeclaration, { ...input, sender: dependencies.sender() ?? null }),
        )
      : pool.write(declaration, input);

  const declaration: WriteDeclaration<
    { readonly id: string },
    FieldChange<{ readonly id: string }>,
    StartAsked,
    AgentInboxMessagedView
  > = {
    kind: NO_ROW,
    keys: () => [],
    change: () => () => ({}),
    send: (input) => {
      const { from: _from, at: _at, ...request } = input;
      sentOut.add(input.clientKey);

      return Effect.map(dependencies.send(request), (answer) => {
        if (!("failure" in answer)) return { answer, txid: answer.txid };

        if (writeUntakenOf(answer.cause) === WRITE_UNTAKEN.UNANSWERED) {
          return { refused: answer, unanswered: true as const };
        }

        refusedOutside(input, answer.failure);

        return { refused: answer };
      });
    },
    queue: {
      name: INBOX_START_QUEUED.OUT,
      input: startOutSchema,
      queued: () => UNANSWERED,
      holds: () => true,
    },
  };

  const start: InboxStarts["start"] = (params) =>
    Effect.gen(function* () {
      const key = params.clientKey;
      const standing = asked.get(key);

      if (standing !== undefined) return yield* Deferred.await(standing.answer);
      refused.delete(key);
      const input: StartAsked = { ...params, at: dependencies.now() };
      const answer = yield* Deferred.make<AgentInboxMessagedView>();
      asked.set(key, { out: outOf(input), answer });
      tellNow();

      return yield* written(input).pipe(
        Effect.tap((written) =>
          "failure" in written ? Effect.void : dependencies.confirm(written.txid),
        ),
        Effect.tap((written) => Deferred.succeed(answer, written)),
        Effect.ensuring(
          Effect.andThen(
            Deferred.succeed(answer, UNANSWERED),
            Effect.sync(() => {
              asked.delete(key);
              tellNow();
            }),
          ),
        ),
      );
    });

  const watch = Effect.asVoid(
    Effect.forkScoped(Stream.runForEach(pool.queueMoves, () => Effect.sync(tellNow))),
  );

  const reset = Effect.sync(() => {
    refused.clear();
    sentOut.clear();
    tellNow();
  });

  const letGo = (clientKey: string) =>
    Effect.sync(() => {
      if (refused.delete(clientKey)) tellNow();
    });

  return {
    start,
    queueable: [anyWrite(declaration), anyWrite(rowDeclaration)],
    watch,
    reset,
    letGo,
  };
}
