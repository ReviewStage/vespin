import { wireUuidSchema } from "@repo/features";
import {
  AGENT_CALL_FAILURE,
  type AgentChatSendAnswerView,
  type AgentChatSendParams,
  type AgentInboxMessagedView,
  type AgentInboxMessageParams,
  agentChatSendParamsSchema,
  agentInboxMessageParamsSchema,
  type ManagerChatEditAnswerView,
  type ManagerChatEditParams,
  type ManagerChatPinAnswerView,
  type ManagerChatPinParams,
  type ManagerChatReactAnswerView,
  type ManagerChatReactParams,
  type ManagerChatUnsendParams,
  managerChatEditParamsSchema,
  managerChatPinParamsSchema,
  managerChatReactParamsSchema,
} from "@repo/features/agent-view";
import type { FailureFacts } from "@repo/features/failure-facts";
import { INBOX_MESSAGE_AUTHOR } from "@repo/features/inbox-wire";
import { WRITE_UNTAKEN, writeUntakenOf } from "@repo/features/keyed-write";
import {
  type ManagerChatAttachment,
  type ManagerChatReactionCount,
  withReaction,
} from "@repo/features/manager-chat-live";
import {
  type AnyBeside,
  type AnyWrite,
  anyWrite,
  type DeclaredHandler,
  declaredEither,
  declaredWrite,
  type EntityPool,
  ROW_GONE,
  type WriteDeclaration,
  type Written,
} from "@repo/sync";
import { Effect, Schema } from "effect";
import {
  chatMessage,
  MESSAGE,
  type MessageChange,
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
  readonly sendOnce: (params: AgentChatSendParams) => Effect.Effect<AgentChatSendAnswerView>;
  readonly edit: Pressed<ManagerChatEditParams, ManagerChatEditAnswerView>;
  readonly react: Pressed<ManagerChatReactParams, ManagerChatReactAnswerView>;
  readonly pin: Pressed<ManagerChatPinParams, ManagerChatPinAnswerView>;
  readonly messageOnce: (params: AgentInboxMessageParams) => Effect.Effect<AgentInboxMessagedView>;
  readonly messageBeside: (
    params: AgentInboxMessageParams,
  ) => readonly AnyBeside<AgentInboxMessageParams, AgentInboxMessagedView>[];
  readonly sender: () => MessageSender | undefined;
  readonly now: () => number;
}

interface SendInput<Params> {
  readonly params: Params;
  readonly at: number;
  readonly sender: MessageSender | null;
}

interface SendPlan<Params, Answer> {
  readonly sent: (params: Params) => SentMessage;
  readonly send: Pressed<Params, Answer>;
}

interface SendQueue<Params, Answer> {
  readonly name: string;
  readonly params: Schema.Codec<Params, unknown>;
  readonly queued: Answer;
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

type Unchanged =
  | { readonly failure: unknown; readonly cause?: FailureFacts | undefined }
  | { readonly changed: boolean };

export interface MessageWrites {
  readonly sends: (params: AgentChatSendParams) => boolean;
  readonly sent: (params: AgentChatSendParams) => Effect.Effect<AgentChatSendAnswerView>;
  readonly messaged: (
    send: DeclaredHandler<Pressed<AgentInboxMessageParams, AgentInboxMessagedView>>,
  ) => DeclaredHandler<Pressed<AgentInboxMessageParams, AgentInboxMessagedView>>;
  readonly unsent: (params: ManagerChatUnsendParams) => Effect.Effect<boolean>;
  readonly edited: Pressed<ManagerChatEditParams, ManagerChatEditAnswerView>;
  readonly reacted: Pressed<ManagerChatReactParams, ManagerChatReactAnswerView>;
  readonly pinned: Pressed<ManagerChatPinParams, ManagerChatPinAnswerView>;
  readonly queueable: readonly AnyWrite[];
}

const MESSAGE_QUEUED_WRITE = {
  CHAT_SEND: "messages.chatSend",
  INBOX_MESSAGE: "messages.inboxMessage",
  CHAT_EDIT: "messages.chatEdit",
  CHAT_REACT: "messages.chatReact",
  CHAT_PIN: "messages.chatPin",
} as const;

const UNANSWERED = { failure: AGENT_CALL_FAILURE.UNANSWERED } as const;

const senderSchema = Schema.NullOr(
  Schema.Struct({ userId: Schema.String, name: Schema.NullOr(Schema.String) }),
);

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

type Presses<Params> = readonly [Params, ...Params[]];

interface Pressing<Params> {
  readonly presses: Presses<Params>;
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

interface PressPlan<Params, Answer> {
  readonly name: string;
  readonly params: Schema.Codec<Params, unknown>;
  readonly send: Pressed<Params, Answer>;
  readonly queued: Answer;
  readonly merged: (queued: Presses<Params>, next: Params) => Presses<Params>;
}

const latest = <Params>(_queued: Presses<Params>, next: Params): Presses<Params> => [next];

type Patched = (row: PooledMessage) => Partial<PooledMessage>;

function changedInTurn<Params>(
  change: (params: Params) => Patched,
  presses: Presses<Params>,
): Patched {
  return (row) => {
    const made: Partial<PooledMessage> = {};

    for (const params of presses) Object.assign(made, change(params)({ ...row, ...made }));

    return made;
  };
}

function sentInTurn<Params, Answer extends Unchanged>(
  send: Pressed<Params, Answer>,
  [first, ...rest]: Presses<Params>,
): Effect.Effect<{ readonly answer: Answer; readonly changed: boolean }> {
  return Effect.gen(function* () {
    let answer = yield* send(first);
    let changed = "changed" in answer && answer.changed;

    for (const params of rest) {
      if ("failure" in answer) break;
      answer = yield* send(params);
      changed = changed || ("changed" in answer && answer.changed);
    }

    return { answer, changed };
  });
}

function unansweredPress(answer: { readonly cause?: FailureFacts | undefined }): boolean {
  return writeUntakenOf(answer.cause) === WRITE_UNTAKEN.UNANSWERED;
}

function pressDeclaration<Params extends { readonly messageId: string }, Answer extends Unchanged>(
  change: (params: Params) => Patched,
  plan: PressPlan<Params, Answer>,
): WriteDeclaration<PooledMessage, MessageChange, Pressing<Params>, Answer> {
  return {
    kind: MESSAGE,
    keys: ({ id }) => [id],
    change: ({ presses }) => changedInTurn(change, presses),
    send: ({ presses }, { waited }) =>
      Effect.map(sentInTurn(plan.send, presses), ({ answer, changed }) => {
        if ("failure" in answer) {
          return unansweredPress(answer)
            ? { refused: answer, unanswered: true as const }
            : { refused: answer };
        }

        return changed || waited
          ? { answer, txid: undefined }
          : { answer, txid: undefined, settled: true };
      }),
    queue: {
      name: plan.name,
      input: Schema.Struct({ presses: Schema.NonEmptyArray(plan.params), id: Schema.String }),
      queued: () => plan.queued,
      holds: () => true,
      coalesced: (queued, next) => ({
        id: queued.id,
        presses: next.presses.reduce(plan.merged, queued.presses),
      }),
    },
  };
}

function standsAs<Params, Answer>(
  plan: SendPlan<Params, Answer>,
  input: SendInput<Params>,
  refused?: MessageRefusal,
): MessageChange {
  const drawn = drawnSend(plan.sent(input.params), input.sender ?? undefined, input.at);

  return { sent: refused === undefined ? drawn : { ...drawn, refused } };
}

function besideOf<Params, Answer>(
  beside: AnyBeside<Params, Answer>,
): AnyBeside<SendInput<Params>, Answer> {
  return (use) =>
    beside((change) =>
      use({
        ...change,
        keys: (input: SendInput<Params>) => change.keys(input.params),
        change: (input: SendInput<Params>) => change.change(input.params),
      }),
    );
}

function unanswered(refused: MessageRefusal): boolean {
  return writeUntakenOf(refused.cause) === WRITE_UNTAKEN.UNANSWERED;
}

function sendDeclaration<Params extends { readonly clientKey: string }, Answer extends object>(
  plan: SendPlan<Params, Answer>,
  refusalOf: (answer: Answer) => MessageRefusal | undefined,
  queue?: SendQueue<Params, Answer>,
  beside?: (params: Params) => readonly AnyBeside<Params, Answer>[],
): WriteDeclaration<PooledMessage, MessageChange, SendInput<Params>, Answer> {
  return {
    kind: MESSAGE,
    ...(beside === undefined
      ? undefined
      : { beside: (input: SendInput<Params>) => beside(input.params).map(besideOf) }),
    keys: ({ params }) => [params.clientKey],
    change: (input) => standsAs(plan, input),
    send: (input) =>
      Effect.map(plan.send(input.params), (answer) => {
        const refused = refusalOf(answer);

        if (refused === undefined) {
          return { answer, txid: undefined } satisfies Written<MessageChange, Answer>;
        }

        const taken = standsAs(plan, input, refused);

        return queue !== undefined && unanswered(refused)
          ? { refused: answer, unanswered: true as const, taken }
          : { refused: answer, taken };
      }),
    ...(queue === undefined
      ? undefined
      : {
          queue: {
            name: queue.name,
            input: Schema.Struct({ params: queue.params, at: Schema.Number, sender: senderSchema }),
            queued: () => queue.queued,
            holds: () => true,
          },
        }),
  };
}

function refusalOf<Answer extends object>(answer: Answer | MessageRefusal) {
  return "failure" in answer ? answer : undefined;
}

const deleteDeclaration: WriteDeclaration<PooledMessage, MessageChange, DeleteInput, boolean> = {
  kind: MESSAGE,
  keys: ({ id }) => [id],
  change: () => () => ROW_GONE,
  send: () => Effect.succeed({ answer: true, txid: undefined }),
};

export function messageWrites(dependencies: MessageWritesDependencies): MessageWrites {
  const { pool, on, now, sender } = dependencies;

  const chatSent = (params: AgentChatSendParams): SentMessage => ({
    ...params,
    itemId: null,
    chatId: params.clientKey,
  });

  const withId = <Params extends ClientMinted>(params: Params) => ({
    ...params,
    id: params.clientKey,
  });

  const queuedSending = sendDeclaration(
    { sent: chatSent, send: (params) => dependencies.sendOnce(withId(params)) },
    refusalOf<AgentChatSendAnswerView>,
    { name: MESSAGE_QUEUED_WRITE.CHAT_SEND, params: agentChatSendParamsSchema, queued: UNANSWERED },
  );

  const sending = sendDeclaration(
    { sent: chatSent, send: (params) => dependencies.send(withId(params)) },
    refusalOf<AgentChatSendAnswerView>,
  );

  const inboxSent = (params: AgentInboxMessageParams): SentMessage => ({
    ...params,
    agentId: null,
    chatId: null,
  });

  const inboxWithId = (params: AgentInboxMessageParams) =>
    params.answers === undefined ? withId(params) : params;

  const queuedMessaging = sendDeclaration(
    { sent: inboxSent, send: (params) => dependencies.messageOnce(inboxWithId(params)) },
    refusalOf<AgentInboxMessagedView>,
    {
      name: MESSAGE_QUEUED_WRITE.INBOX_MESSAGE,
      params: agentInboxMessageParamsSchema,
      queued: UNANSWERED,
    },
    dependencies.messageBeside,
  );

  const clientMinted = (params: ClientMinted) =>
    on() &&
    isChosenId(params.clientKey) &&
    (params.id === undefined || params.id === params.clientKey);

  const sentInput = <Params extends ClientMinted>(params: Params) =>
    Effect.sync((): SendInput<Params> => ({ params, at: now(), sender: sender() ?? null }));

  const pressing = <
    Params extends { readonly agentId: string; readonly messageId: string },
    Answer extends Unchanged,
  >(
    declaration: WriteDeclaration<PooledMessage, MessageChange, Pressing<Params>, Answer>,
    send: Pressed<Params, Answer>,
  ): Pressed<Params, Answer> => {
    return (params) =>
      on()
        ? Effect.flatMap(chatMessage(pool, params.agentId, params.messageId), (held) =>
            pool.write(declaration, { presses: [params], id: held?.id ?? params.messageId }),
          )
        : send(params);
  };

  const editing = pressDeclaration<ManagerChatEditParams, ManagerChatEditAnswerView>(
    ({ text }) => {
      const editedAt = now();

      return (row) => (row.text === text ? {} : { text, editedAt });
    },
    {
      name: MESSAGE_QUEUED_WRITE.CHAT_EDIT,
      params: managerChatEditParamsSchema,
      send: dependencies.edit,
      queued: UNANSWERED,
      merged: latest,
    },
  );

  const reacting = pressDeclaration<ManagerChatReactParams, ManagerChatReactAnswerView>(
    (params) => (row) => reactionPressed(row, params),
    {
      name: MESSAGE_QUEUED_WRITE.CHAT_REACT,
      params: managerChatReactParamsSchema,
      send: dependencies.react,
      queued: UNANSWERED,
      merged: (queued, next) => {
        const [first, ...rest] = [...queued.filter(({ kind }) => kind !== next.kind), next];

        return first === undefined ? [next] : [first, ...rest];
      },
    },
  );

  const pinning = pressDeclaration<ManagerChatPinParams, ManagerChatPinAnswerView>(
    ({ pinned, pinnedByName }) => {
      const pinnedAt = now();

      return (row) =>
        (row.pinnedAt !== null) === pinned
          ? {}
          : pinned
            ? { pinnedAt, pinnedByName: pinnedByName ?? null }
            : { pinnedAt: null, pinnedByName: null };
    },
    {
      name: MESSAGE_QUEUED_WRITE.CHAT_PIN,
      params: managerChatPinParamsSchema,
      send: dependencies.pin,
      queued: UNANSWERED,
      merged: latest,
    },
  );

  const edited = pressing(editing, dependencies.edit);
  const reacted = pressing(reacting, dependencies.react);
  const pinned = pressing(pinning, dependencies.pin);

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

  const queuedSent = declaredWrite(pool, queuedSending, {
    read: sentInput<AgentChatSendParams>,
  });

  const sentNow = declaredWrite(pool, sending, { read: sentInput<AgentChatSendParams> });

  const sent = (params: AgentChatSendParams) =>
    (params.attachments ?? []).length === 0 ? queuedSent(params) : sentNow(params);

  const queuedMessaged = declaredWrite(pool, queuedMessaging, {
    read: sentInput<AgentInboxMessageParams>,
  });

  const messaged: MessageWrites["messaged"] = (send) =>
    declaredEither(
      (params) => messages(params) && (params.attachments ?? []).length === 0,
      queuedMessaged,
      declaredEither(
        messages,
        declaredWrite(
          pool,
          sendDeclaration(
            { sent: inboxSent, send: (params) => send(inboxWithId(params)) },
            refusalOf<AgentInboxMessagedView>,
          ),
          { read: sentInput<AgentInboxMessageParams> },
        ),
        send,
      ),
    );

  const unsent = ({ agentId, clientKey }: ManagerChatUnsendParams) =>
    Effect.suspend(() => {
      const held = pool.row(MESSAGE, clientKey);

      return held?.refused === undefined || held.agentId !== agentId
        ? Effect.succeed(false)
        : pool.write(deleteDeclaration, { id: clientKey });
    });

  return {
    sends,
    sent,
    messaged,
    unsent,
    edited,
    reacted,
    pinned,
    queueable: [
      anyWrite(queuedSending),
      anyWrite(queuedMessaging),
      anyWrite(editing),
      anyWrite(reacting),
      anyWrite(pinning),
    ],
  };
}
