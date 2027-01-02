import {
  AGENT_CALL_FAILURE,
  type AgentInboxMessagedView,
  type AgentInboxStartFrom,
  type AgentInboxStartParams,
} from "@repo/features/agent-view";
import {
  type EntityPool,
  type FieldChange,
  fieldKind,
  ROW_GONE,
  type WriteDeclaration,
} from "@repo/sync";
import { Deferred, Effect } from "effect";
import type { AppInboxStartOut, AppInboxStarts } from "./app-state.js";
import { drawnSend, isChosenId, type MessageSender } from "./message-writes.js";
import {
  MESSAGE,
  type MessageChange,
  type MessageRefusal,
  type PooledMessage,
} from "./messages-pool.js";

const UNANSWERED = { failure: AGENT_CALL_FAILURE.UNANSWERED } as const;

type StartAsked = AgentInboxStartParams & {
  readonly from: AgentInboxStartFrom;
  readonly at: number;
};

type StartRowAsked = StartAsked & { readonly sender: MessageSender | null };

const START_LANDED: MessageChange = (row) => (row.startedFrom === undefined ? {} : ROW_GONE);

const NO_ROW = fieldKind((row: { readonly id: string }) => row.id);

export interface InboxStartsDependencies {
  readonly pool: EntityPool;
  readonly send: (request: AgentInboxStartParams) => Effect.Effect<AgentInboxMessagedView>;
  readonly confirm: (txid: string | undefined) => Effect.Effect<void>;
  readonly held: (itemId: string) => Effect.Effect<void>;
  readonly tell: (starts: AppInboxStarts) => void;
  readonly now: () => number;
  readonly sender: () => MessageSender | undefined;
  readonly stood?: Effect.Effect<void>;
}

export interface InboxStarts {
  readonly start: (
    params: AgentInboxStartParams & { readonly from: AgentInboxStartFrom },
  ) => Effect.Effect<AgentInboxMessagedView>;
  readonly reset: Effect.Effect<void>;
}

function outOf(asked: StartAsked): AppInboxStartOut {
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
    { readonly out: AppInboxStartOut; readonly answer: Deferred.Deferred<AgentInboxMessagedView> }
  >();

  const sentOut = new Set<string>();

  const tellNow = () =>
    dependencies.tell({
      starts: [...asked.values()].map(({ out }) => out).toSorted((one, other) => one.at - other.at),
    });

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

        return { refused: answer, taken: { sent: startRow(input, answer) } };
      });
    },
  };

  const ownKey = (clientKey: string) => {
    const held = pool.row(MESSAGE, clientKey);

    return held === undefined || held.startedFrom !== undefined;
  };

  const written = (input: StartAsked) =>
    isChosenId(input.clientKey) &&
    (input.id === undefined || input.id === input.clientKey) &&
    ownKey(input.clientKey) &&
    !sentOut.has(input.clientKey)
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

      return Effect.map(dependencies.send(request), (answer) =>
        "failure" in answer ? { refused: answer } : { answer, txid: answer.txid },
      );
    },
  };

  const start: InboxStarts["start"] = (params) =>
    Effect.gen(function* () {
      const key = params.clientKey;
      const standing = asked.get(key);

      if (standing !== undefined) return yield* Deferred.await(standing.answer);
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

  const reset = Effect.sync(() => {
    asked.clear();
    sentOut.clear();
    tellNow();
  });

  return {
    start,
    reset,
  };
}
