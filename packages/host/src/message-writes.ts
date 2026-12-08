import { wireUuidSchema } from "@repo/features";
import type {
  AgentChatSendAnswerView,
  AgentChatSendParams,
  AgentInboxMessagedView,
  AgentInboxMessageParams,
  ManagerChatEditParams,
  ManagerChatPinParams,
  ManagerChatReactParams,
  ManagerChatUnsendParams,
} from "@repo/features/agent-view";
import { INBOX_MESSAGE_AUTHOR } from "@repo/features/inbox-wire";
import {
  type ManagerChatAttachment,
  type ManagerChatReactionCount,
  withReaction,
} from "@repo/features/manager-chat-live";
import {
  type DeclaredHandler,
  declaredEither,
  declaredWrite,
  type EntityPool,
  type FieldChange,
  ROW_GONE,
  type WriteDeclaration,
  type Written,
} from "@repo/sync";
import { Effect, Schema } from "effect";
import {
  chatMessage,
  MESSAGE,
  type MessageRefusal,
  type PooledMessage,
  pooled,
  UNSEQUENCED,
} from "./messages-pool.js";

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

interface SendInput<Params> {
  readonly params: Params;
  readonly drawn: PooledMessage;
  readonly held: boolean;
}

interface SentMessage {
  readonly clientKey: string;
  readonly itemId: string | null;
  readonly agentId: string | null;
  readonly chatId: string | null;
  readonly text: string;
  readonly attachments?: AgentChatSendParams["attachments"];
  readonly threadRoot?: string | undefined;
  readonly broadcast?: boolean | undefined;
  readonly answers?: PooledMessage["answers"] | undefined;
}

interface ClientMinted {
  readonly clientKey: string;
  readonly id?: string | undefined;
}

interface DeleteInput {
  readonly id: string;
}

type Pressed<Params, Answer> = (params: Params) => Effect.Effect<Answer>;

type Unchanged = { readonly failure: unknown } | { readonly changed: boolean };

export interface MessageWrites {
  readonly sends: (params: AgentChatSendParams) => boolean;
  readonly sent: (params: AgentChatSendParams) => Effect.Effect<AgentChatSendAnswerView>;
  readonly messaged: (
    send: DeclaredHandler<Pressed<AgentInboxMessageParams, AgentInboxMessagedView>>,
  ) => DeclaredHandler<Pressed<AgentInboxMessageParams, AgentInboxMessagedView>>;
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

function attachmentsOf(sent: SentMessage): readonly ManagerChatAttachment[] {
  return (sent.attachments ?? []).map(({ name, mediaType, data }) => ({
    name,
    mediaType,
    url: `data:${mediaType};base64,${data}`,
  }));
}

function drawnSend(
  sent: SentMessage,
  sender: MessageSender | undefined,
  at: number,
): PooledMessage {
  return pooled(
    {
      id: sent.clientKey,
      itemId: sent.itemId,
      agentId: sent.agentId,
      chatId: sent.chatId,
      seq: UNSEQUENCED,
      clientKey: sent.clientKey,
      author: INBOX_MESSAGE_AUTHOR.MEMBER,
      userId: sender?.userId ?? null,
      name: sender?.name ?? null,
      text: sent.text,
      ask: null,
      answers: sent.answers ?? null,
      addresseeId: null,
      addresseeName: null,
      attachments: attachmentsOf(sent),
      threadRoot: sent.threadRoot ?? null,
      broadcast: sent.broadcast ?? false,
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
      pinnedById: null,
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

function standsAs<Params>(
  input: SendInput<Params>,
  refused?: MessageRefusal,
): FieldChange<PooledMessage> {
  if (input.held) return () => ({ refused });

  return { made: refused === undefined ? input.drawn : { ...input.drawn, refused } };
}

function sendDeclaration<Params, Answer extends object>(
  send: Pressed<Params, Answer>,
  refusalOf: (answer: Answer) => MessageRefusal | undefined,
): WriteDeclaration<PooledMessage, FieldChange<PooledMessage>, SendInput<Params>, Answer> {
  return {
    kind: MESSAGE,
    keys: ({ drawn }) => [drawn.id],
    change: (input) => standsAs(input),
    send: (input) =>
      Effect.map(send(input.params), (answer) => {
        const refused = refusalOf(answer);

        return refused === undefined
          ? ({ answer, txid: undefined } satisfies Written<FieldChange<PooledMessage>, Answer>)
          : { refused: answer, taken: standsAs(input, refused) };
      }),
  };
}

function refusalOf<Answer extends object>(answer: Answer | MessageRefusal) {
  return "failure" in answer ? answer : undefined;
}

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
  const sending = sendDeclaration(dependencies.send, refusalOf<AgentChatSendAnswerView>);

  const clientMinted = (params: ClientMinted) =>
    on() &&
    isChosenId(params.clientKey) &&
    (params.id === undefined || params.id === params.clientKey);

  const sentInput = <Params extends ClientMinted>(
    params: Params,
    sent: SentMessage,
    chosen: boolean,
  ) =>
    Effect.sync(
      (): SendInput<Params> => ({
        params: chosen ? { ...params, id: params.clientKey } : params,
        drawn: drawnSend(sent, sender(), now()),
        held: pool.row(MESSAGE, params.clientKey) !== undefined,
      }),
    );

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
      clientMinted(params) &&
      (held === undefined ? params.retry !== true : held.agentId === params.agentId)
    );
  };

  const messages = (params: AgentInboxMessageParams) => {
    const held = pool.row(MESSAGE, params.clientKey);

    return clientMinted(params) && (held === undefined || held.itemId === params.itemId);
  };

  const sent = declaredWrite(pool, sending, {
    read: (params: AgentChatSendParams) =>
      sentInput(params, { ...params, itemId: null, chatId: params.clientKey }, true),
  });

  const messaged: MessageWrites["messaged"] = (send) =>
    declaredEither(
      messages,
      declaredWrite(pool, sendDeclaration(send, refusalOf<AgentInboxMessagedView>), {
        read: (params: AgentInboxMessageParams) =>
          sentInput(
            params,
            { ...params, agentId: null, chatId: null },
            params.answers === undefined,
          ),
      }),
      send,
    );

  const unsent = ({ agentId, clientKey }: ManagerChatUnsendParams) =>
    Effect.suspend(() => {
      const held = pool.row(MESSAGE, clientKey);

      return held?.refused === undefined || held.agentId !== agentId
        ? Effect.succeed(false)
        : pool.write(deleteDeclaration, { id: clientKey });
    });

  return { sends, sent, messaged, unsent, edited, reacted, pinned };
}
