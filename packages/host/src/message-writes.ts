import { wireUuidSchema } from "@repo/features";
import type {
  AgentChatSendAnswerView,
  AgentChatSendParams,
  ManagerChatEditParams,
  ManagerChatPinParams,
  ManagerChatReactParams,
  ManagerChatRefusal,
  ManagerChatUnsendParams,
} from "@repo/features/agent-view";
import { INBOX_MESSAGE_AUTHOR } from "@repo/features/inbox-wire";
import {
  type ManagerChatAttachment,
  type ManagerChatReactionCount,
  withReaction,
} from "@repo/features/manager-chat-live";
import {
  type EntityPool,
  type FieldChange,
  ROW_GONE,
  type WriteDeclaration,
  type Written,
} from "@repo/sync";
import { Effect, Schema } from "effect";
import { chatMessage, MESSAGE, type PooledMessage, pooled, UNSEQUENCED } from "./messages-pool.js";

interface MessageSender {
  readonly userId: string;
  readonly name: string | null;
}

export interface MessageWritesDependencies {
  readonly pool: EntityPool;
  readonly on: () => boolean;
  readonly send: (params: AgentChatSendParams) => Effect.Effect<AgentChatSendAnswerView>;
  readonly sender: () => MessageSender | undefined;
  readonly now: () => number;
}

interface SendInput {
  readonly params: AgentChatSendParams & { readonly id: string };
  readonly drawn: PooledMessage;
  readonly held: boolean;
}

interface DeleteInput {
  readonly id: string;
}

type Pressed<Params, Answer> = (params: Params) => Effect.Effect<Answer>;

type Unchanged = { readonly failure: unknown } | { readonly changed: boolean };

export interface MessageWrites {
  readonly sends: (params: AgentChatSendParams) => boolean;
  readonly sent: (params: AgentChatSendParams) => Effect.Effect<AgentChatSendAnswerView>;
  readonly unsent: (params: ManagerChatUnsendParams) => Effect.Effect<boolean>;
  readonly edited: <Answer extends Unchanged>(
    send: Pressed<ManagerChatEditParams, Answer>,
  ) => Pressed<ManagerChatEditParams, Answer>;
  readonly reacted: <Answer extends Unchanged>(
    send: Pressed<ManagerChatReactParams, Answer>,
  ) => Pressed<ManagerChatReactParams, Answer>;
  readonly pinned: <Answer extends Unchanged>(
    send: Pressed<ManagerChatPinParams, Answer>,
  ) => Pressed<ManagerChatPinParams, Answer>;
}

const isChosenId = Schema.is(wireUuidSchema);

function attachmentsOf(params: AgentChatSendParams): readonly ManagerChatAttachment[] {
  return (params.attachments ?? []).map(({ name, mediaType, data }) => ({
    name,
    mediaType,
    url: `data:${mediaType};base64,${data}`,
  }));
}

function drawnSend(
  params: AgentChatSendParams,
  sender: MessageSender | undefined,
  at: number,
): PooledMessage {
  return pooled(
    {
      id: params.clientKey,
      itemId: null,
      agentId: params.agentId,
      chatId: params.clientKey,
      seq: UNSEQUENCED,
      clientKey: params.clientKey,
      author: INBOX_MESSAGE_AUTHOR.MEMBER,
      userId: sender?.userId ?? null,
      name: sender?.name ?? null,
      text: params.text,
      ask: null,
      answers: null,
      addresseeId: null,
      addresseeName: null,
      attachments: attachmentsOf(params),
      threadRoot: params.threadRoot ?? null,
      broadcast: params.broadcast ?? false,
      turnId: null,
      lineId: null,
      growing: false,
      createdAt: at,
      editedAt: null,
      reactionKinds: [],
      reactionCounts: [],
      reactionsReacted: [],
      reactionEmoji: [],
      reactorKinds: [],
      reactorNames: [],
      reactorUserIds: [],
      pinnedAt: null,
      pinnedByName: null,
      thread: null,
      slackMirrored: false,
    },
    [],
  );
}

interface Pressing<Params> {
  readonly params: Params;
  readonly id: string;
}

function reactionsOf(row: PooledMessage): readonly ManagerChatReactionCount[] {
  return row.reactionKinds.map((kind, at) => ({
    kind,
    count: row.reactionCounts[at] ?? 0,
    reacted: row.reactionsReacted[at] === true,
    emoji: row.reactionEmoji[at] ?? "",
  }));
}

function reactionPressed(
  row: PooledMessage,
  { kind, reacted, emoji }: ManagerChatReactParams,
): Partial<PooledMessage> {
  const held = reactionsOf(row);
  const pressed = withReaction(held, kind, reacted, emoji);

  if (pressed === held) return {};

  return {
    reactionKinds: pressed.map((reaction) => reaction.kind),
    reactionCounts: pressed.map((reaction) => reaction.count),
    reactionsReacted: pressed.map((reaction) => reaction.reacted),
    reactionEmoji: pressed.map((reaction) => reaction.emoji ?? ""),
  };
}

function pressDeclaration<Params extends { readonly messageId: string }, Answer extends Unchanged>(
  change: (params: Params) => FieldChange<PooledMessage>,
  send: Pressed<Params, Answer>,
): WriteDeclaration<PooledMessage, FieldChange<PooledMessage>, Pressing<Params>, Answer> {
  return {
    kind: MESSAGE,
    keys: ({ id }) => [id],
    change: ({ params }) => change(params),
    send: ({ params }) =>
      Effect.map(send(params), (answer) => {
        if ("failure" in answer) return { refused: answer };

        return answer.changed
          ? { answer, txid: undefined }
          : { answer, txid: undefined, settled: true };
      }),
  };
}

function standsAs(input: SendInput, refused?: ManagerChatRefusal): FieldChange<PooledMessage> {
  if (input.held) return () => ({ refused });

  return { made: refused === undefined ? input.drawn : { ...input.drawn, refused } };
}

const sendDeclaration = (
  send: MessageWritesDependencies["send"],
): WriteDeclaration<
  PooledMessage,
  FieldChange<PooledMessage>,
  SendInput,
  AgentChatSendAnswerView
> => ({
  kind: MESSAGE,
  keys: ({ params }) => [params.id],
  change: (input) => standsAs(input),
  send: (input) =>
    Effect.map(send(input.params), (answer) =>
      "failure" in answer
        ? { refused: answer, taken: standsAs(input, answer) }
        : ({ answer, txid: undefined } satisfies Written<
            FieldChange<PooledMessage>,
            AgentChatSendAnswerView
          >),
    ),
});

const deleteDeclaration: WriteDeclaration<
  PooledMessage,
  FieldChange<PooledMessage>,
  DeleteInput,
  boolean
> = {
  kind: MESSAGE,
  keys: ({ id }) => [id],
  change: () => () => ROW_GONE,
  send: () => Effect.succeed({ answer: true, txid: undefined }),
};

export function messageWrites(dependencies: MessageWritesDependencies): MessageWrites {
  const { pool, on, now, sender } = dependencies;
  const sending = sendDeclaration(dependencies.send);

  const pressing =
    <Params extends { readonly agentId: string; readonly messageId: string }>(
      change: (params: Params) => FieldChange<PooledMessage>,
    ) =>
    <Answer extends Unchanged>(send: Pressed<Params, Answer>): Pressed<Params, Answer> => {
      const declaration = pressDeclaration(change, send);

      return (params) =>
        on()
          ? Effect.flatMap(chatMessage(pool, params.agentId, params.messageId), (held) =>
              held === undefined ? send(params) : pool.write(declaration, { params, id: held.id }),
            )
          : send(params);
    };

  const edited = pressing<ManagerChatEditParams>(({ text }) => {
    const editedAt = now();

    return (row) => (row.text === text ? {} : { text, editedAt });
  });

  const reacted = pressing<ManagerChatReactParams>(
    (params) => (row) => reactionPressed(row, params),
  );

  const pinned = pressing<ManagerChatPinParams>(({ pinned, pinnedByName }) => {
    const pinnedAt = now();

    return (row) =>
      (row.pinnedAt !== null) === pinned
        ? {}
        : pinned
          ? { pinnedAt, pinnedByName: pinnedByName ?? null }
          : { pinnedAt: null, pinnedByName: null };
  });

  const sends = (params: AgentChatSendParams) => {
    const held = pool.row(MESSAGE, params.clientKey);

    return (
      on() &&
      isChosenId(params.clientKey) &&
      (params.id === undefined || params.id === params.clientKey) &&
      (held === undefined ? params.retry !== true : held.agentId === params.agentId)
    );
  };

  const sent = (params: AgentChatSendParams) =>
    Effect.suspend(() => {
      const id = params.clientKey;
      const held = pool.row(MESSAGE, id) !== undefined;
      const drawn = drawnSend(params, sender(), now());

      return pool.write(sending, { params: { ...params, id }, drawn, held });
    });

  const unsent = ({ agentId, clientKey }: ManagerChatUnsendParams) =>
    Effect.suspend(() => {
      const held = pool.row(MESSAGE, clientKey);

      return held?.refused === undefined || held.agentId !== agentId
        ? Effect.succeed(false)
        : pool.write(deleteDeclaration, { id: clientKey });
    });

  return { sends, sent, unsent, edited, reacted, pinned };
}
