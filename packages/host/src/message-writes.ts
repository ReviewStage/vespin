import { wireUuidSchema } from "@repo/features";
import type {
  AgentChatSendAnswerView,
  AgentChatSendParams,
  ManagerChatRefusal,
  ManagerChatUnsendParams,
} from "@repo/features/agent-view";
import { INBOX_MESSAGE_AUTHOR } from "@repo/features/inbox-wire";
import type { ManagerChatAttachment } from "@repo/features/manager-chat-live";
import {
  type EntityPool,
  type FieldChange,
  ROW_GONE,
  type WriteDeclaration,
  type Written,
} from "@repo/sync";
import { Effect, Schema } from "effect";
import { MESSAGE, type PooledMessage, pooled, UNSEQUENCED } from "./messages-pool.js";

interface MessageSender {
  readonly userId: string;
  readonly name: string | null;
}

export interface MessageWritesDependencies {
  readonly pool: EntityPool;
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

export interface MessageWrites {
  readonly sends: (params: AgentChatSendParams) => boolean;
  readonly sent: (params: AgentChatSendParams) => Effect.Effect<AgentChatSendAnswerView>;
  readonly unsent: (params: ManagerChatUnsendParams) => Effect.Effect<boolean>;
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
      pinnedById: null,
      thread: null,
      slackMirrored: false,
    },
    [],
  );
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
  const { pool } = dependencies;
  const sending = sendDeclaration(dependencies.send);

  const sends = (params: AgentChatSendParams) => {
    const held = pool.row(MESSAGE, params.clientKey);

    return (
      isChosenId(params.clientKey) &&
      (params.id === undefined || params.id === params.clientKey) &&
      (held === undefined ? params.retry !== true : held.agentId === params.agentId)
    );
  };

  const sent = (params: AgentChatSendParams) =>
    Effect.suspend(() => {
      const id = params.clientKey;
      const held = pool.row(MESSAGE, id) !== undefined;
      const drawn = drawnSend(params, dependencies.sender(), dependencies.now());

      return pool.write(sending, { params: { ...params, id }, drawn, held });
    });

  const unsent = ({ agentId, clientKey }: ManagerChatUnsendParams) =>
    Effect.suspend(() => {
      const held = pool.row(MESSAGE, clientKey);

      return held?.refused === undefined || held.agentId !== agentId
        ? Effect.succeed(false)
        : pool.write(deleteDeclaration, { id: clientKey });
    });

  return { sends, sent, unsent };
}
