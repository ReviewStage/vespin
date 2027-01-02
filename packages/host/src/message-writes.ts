import { wireUuidSchema } from "@repo/features";
import {
  AGENT_CALL_FAILURE,
  type AgentChatSendAnswerView,
  type AgentChatSendParams,
  type AgentInboxMessagedView,
  type AgentInboxMessageParams,
  type AgentInboxUnsendParams,
  agentChatSendParamsSchema,
  agentInboxMessageParamsSchema,
  type ManagerChatEditAnswerView,
  type ManagerChatEditParams,
  type ManagerChatPinAnswerView,
  type ManagerChatPinParams,
  type ManagerChatReactAnswerView,
  type ManagerChatReactParams,
  type ManagerChatThreadDeleteParams,
  type ManagerChatUnsendParams,
  managerChatEditParamsSchema,
  managerChatPinParamsSchema,
  managerChatReactParamsSchema,
  type managerChatThreadDeleteAnswerViewSchema,
} from "@repo/features/agent-view";
import { isUploadedAttachment } from "@repo/features/agent-wire";
import type { FailureFacts } from "@repo/features/failure-facts";
import { INBOX_MESSAGE_AUTHOR } from "@repo/features/inbox-wire";
import { WRITE_UNTAKEN, writeUntakenOf } from "@repo/features/keyed-write";
import {
  chatEditPressed,
  type ManagerChatAttachment,
  type ManagerChatReactionCount,
  withReaction,
} from "@repo/features/manager-chat-live";
import {
  type AnyBeside,
  type AnyWrite,
  anyBeside,
  anyWrite,
  type DeclaredHandler,
  declaredEither,
  declaredWrite,
  type EntityPool,
  type FieldChange,
  type QueuedWriteName,
  ROW_GONE,
  type WriteDeclaration,
  type Written,
} from "@repo/sync";
import { Effect, Option, Schema, type Scope, Stream } from "effect";
import {
  type AppMessageSends,
  type AppQueuedChatSend,
  type AppQueuedInboxMessageSend,
  type AppQueuedMessageSend,
  type AppRefusedMessageSend,
  QUEUED_MESSAGE_SEND_KIND,
} from "./app-state.js";
import { MANAGER_THREAD, type ManagerThreadChange, pooledThread } from "./manager-threads-pool.js";
import {
  chatMessage,
  chatThreadMessages,
  MESSAGE,
  type MessageChange,
  type MessageRefusal,
  type PooledMessage,
  pooled,
} from "./messages-pool.js";
import { UNSEQUENCED } from "./pool-rows.js";

export interface MessageSender {
  readonly userId: string;
  readonly name: string | null;
}

export interface MessageWritesDependencies {
  readonly pool: EntityPool;
  readonly sendOnce: (params: AgentChatSendParams) => Effect.Effect<AgentChatSendAnswerView>;
  readonly edit: Pressed<ManagerChatEditParams, ManagerChatEditAnswerView>;
  readonly react: Pressed<ManagerChatReactParams, ManagerChatReactAnswerView>;
  readonly pin: Pressed<ManagerChatPinParams, ManagerChatPinAnswerView>;
  readonly deleteThread: Pressed<ManagerChatThreadDeleteParams, ThreadDeleted>;
  readonly messageOnce: (params: AgentInboxMessageParams) => Effect.Effect<AgentInboxMessagedView>;
  readonly messageBeside: (
    params: AgentInboxMessageParams,
  ) => readonly AnyBeside<AgentInboxMessageParams, AgentInboxMessagedView>[];
  readonly stood?: Effect.Effect<void>;
  readonly sender: () => MessageSender | undefined;
  readonly now: () => number;
  readonly tell?: (sends: AppMessageSends) => void;
  readonly taskIdOf?: (itemId: string) => string | null;
  readonly workspaceIdOf?: (sentTo: SentTo) => string | undefined;
}

type SentTo = { readonly agentId: string } | { readonly itemId: string };

interface SendInput<Params> {
  readonly params: Params;
  readonly at: number;
  readonly sender: MessageSender | null;
  readonly workspaceId?: string | undefined;
}

interface SendPlan<Params, Answer> {
  readonly sent: (params: Params) => SentMessage;
  readonly send: Pressed<Params, Answer>;
  readonly takenAt?: (answer: Answer) => number | undefined;
}

interface SendQueue<Params, Answer> {
  readonly name: string;
  readonly params: Schema.Codec<Params, unknown>;
  readonly queued: Answer;
}

export interface SentMessage {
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

type ThreadDeleted = typeof managerChatThreadDeleteAnswerViewSchema.Type;

interface ThreadDeleteInput {
  readonly params: ManagerChatThreadDeleteParams;
  readonly ids: readonly string[];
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
  readonly inboxUnsent: (params: AgentInboxUnsendParams) => Effect.Effect<boolean>;
  readonly edited: Pressed<ManagerChatEditParams, ManagerChatEditAnswerView>;
  readonly reacted: Pressed<ManagerChatReactParams, ManagerChatReactAnswerView>;
  readonly pinned: Pressed<ManagerChatPinParams, ManagerChatPinAnswerView>;
  readonly threadDeleted: DeclaredHandler<Pressed<ManagerChatThreadDeleteParams, ThreadDeleted>>;
  readonly queueable: readonly AnyWrite[];
  readonly watch: Effect.Effect<void, never, Scope.Scope>;
  readonly reset: Effect.Effect<void>;
  readonly refusedInbox: (
    params: AgentInboxMessageParams,
    refusal: MessageRefusal,
    at: number,
  ) => void;
  readonly clearRefused: (clientKey: string) => void;
}

export const MESSAGE_QUEUED_WRITE = {
  CHAT_SEND: "messages.chatSend",
  INBOX_MESSAGE: "messages.inboxMessage",
  INBOX_MESSAGE_OUT: "agents.inboxMessage",
  CHAT_EDIT: "messages.chatEdit",
  CHAT_REACT: "messages.chatReact",
  CHAT_PIN: "messages.chatPin",
} as const satisfies Readonly<Record<string, QueuedWriteName>>;

const UNANSWERED = { failure: AGENT_CALL_FAILURE.UNANSWERED } as const;

export const senderSchema = Schema.NullOr(
  Schema.Struct({ userId: Schema.String, name: Schema.NullOr(Schema.String) }),
);

const sentFields = {
  at: Schema.Number,
  sender: senderSchema,
  workspaceId: Schema.optional(Schema.String),
};

const queuedChatInputSchema = Schema.Struct({
  params: agentChatSendParamsSchema,
  ...sentFields,
});

const queuedInboxInputSchema = Schema.Struct({
  params: agentInboxMessageParamsSchema,
  ...sentFields,
});

const decodeQueuedChatInput = Schema.decodeUnknownOption(queuedChatInputSchema);
const decodeQueuedInboxInput = Schema.decodeUnknownOption(queuedInboxInputSchema);
const decodeQueuedInboxParams = Schema.decodeUnknownOption(agentInboxMessageParamsSchema);

function queuedChatSendOf({
  params,
  at,
  workspaceId,
}: Omit<SendInput<AgentChatSendParams>, "sender">): AppQueuedChatSend {
  return {
    kind: QUEUED_MESSAGE_SEND_KIND.CHAT_SEND,
    key: params.clientKey,
    agentId: params.agentId,
    ...(workspaceId === undefined ? undefined : { workspaceId }),
    text: params.text,
    ...(params.threadRoot === undefined ? undefined : { threadRoot: params.threadRoot }),
    ...(params.broadcast === undefined ? undefined : { broadcast: params.broadcast }),
    at,
  };
}

function queuedInboxSendOf(
  { params, at, workspaceId }: Omit<SendInput<AgentInboxMessageParams>, "sender">,
  taskId: string | null,
): AppQueuedInboxMessageSend {
  return {
    kind: QUEUED_MESSAGE_SEND_KIND.INBOX_MESSAGE,
    key: params.clientKey,
    itemId: params.itemId,
    taskId,
    ...(workspaceId === undefined ? undefined : { workspaceId }),
    text: params.text,
    ...(params.attachments === undefined || params.attachments.length === 0
      ? undefined
      : { attachments: params.attachments }),
    ...(params.answers === undefined ? undefined : { answers: params.answers }),
    ...(params.revision === undefined ? undefined : { revision: params.revision }),
    at,
  };
}

function refusedSendOf(send: AppQueuedMessageSend, refusal: MessageRefusal): AppRefusedMessageSend {
  return { ...send, ...refusal };
}

export const isChosenId = Schema.is(wireUuidSchema);

function attachmentsOf(sent: SentMessage): readonly ManagerChatAttachment[] {
  return (sent.attachments ?? []).map((file) => ({
    name: file.name,
    mediaType: file.mediaType,
    url: isUploadedAttachment(file) ? "" : `data:${file.mediaType};base64,${file.data}`,
  }));
}

export function drawnSend(
  sent: SentMessage,
  sender: MessageSender | undefined,
  at: number,
): PooledMessage {
  const uploads = (sent.attachments ?? []).filter(isUploadedAttachment);

  const row = pooled(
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

  return uploads.length === 0 ? row : { ...row, uploads };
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

interface PressPlan<Params, Answer> {
  readonly name: string;
  readonly params: Schema.Codec<Params, unknown>;
  readonly send: Pressed<Params, Answer>;
  readonly queued: Answer;
  readonly coalesced: (queued: Params, next: Params) => Params | undefined;
}

const latest = <Params>(_queued: Params, next: Params): Params => next;

function unansweredPress(answer: { readonly cause?: FailureFacts | undefined }): boolean {
  return writeUntakenOf(answer.cause) === WRITE_UNTAKEN.UNANSWERED;
}

function pressDeclaration<Params extends { readonly messageId: string }, Answer extends Unchanged>(
  change: (params: Params) => FieldChange<PooledMessage>,
  plan: PressPlan<Params, Answer>,
): WriteDeclaration<PooledMessage, MessageChange, Pressing<Params>, Answer> {
  return {
    kind: MESSAGE,
    keys: ({ id }) => [id],
    change: ({ params }) => change(params),
    send: ({ params }, { waited }) =>
      Effect.map(plan.send(params), (answer) => {
        if ("failure" in answer) {
          return unansweredPress(answer)
            ? { refused: answer, unanswered: true as const }
            : { refused: answer };
        }

        return answer.changed || waited
          ? { answer, txid: undefined }
          : { answer, txid: undefined, settled: true };
      }),
    queue: {
      name: plan.name,
      input: Schema.Struct({ params: plan.params, id: Schema.String }),
      queued: () => plan.queued,
      holds: () => true,
      coalesced: (queued, next) => {
        const params = plan.coalesced(queued.params, next.params);

        return params === undefined ? undefined : { params, id: queued.id };
      },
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

function deliveredAs<Params, Answer>(
  plan: SendPlan<Params, Answer>,
  input: SendInput<Params>,
  answer: Answer,
): MessageChange {
  const drawn = drawnSend(plan.sent(input.params), input.sender ?? undefined, input.at);
  const takenAt = plan.takenAt?.(answer);

  return {
    sent:
      takenAt === undefined
        ? { ...drawn, delivered: true }
        : { ...drawn, delivered: true, takenAt },
  };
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
  queue: SendQueue<Params, Answer>,
  beside: ((params: Params) => readonly AnyBeside<Params, Answer>[]) | undefined,
  onSettled: (input: SendInput<Params>, refused?: MessageRefusal) => void,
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
          onSettled(input);

          return {
            answer,
            txid: undefined,
            taken: deliveredAs(plan, input, answer),
          } satisfies Written<MessageChange, Answer>;
        }

        const taken = standsAs(plan, input, refused);

        if (unanswered(refused)) {
          return { refused: answer, unanswered: true as const, taken };
        }

        onSettled(input, refused);

        return { refused: answer, taken };
      }),
    queue: {
      name: queue.name,
      input: Schema.Struct({ params: queue.params, ...sentFields }),
      queued: () => queue.queued,
      holds: () => true,
    },
  };
}

function refusalOf<Answer extends object>(answer: Answer | MessageRefusal) {
  return "failure" in answer ? answer : undefined;
}

function itemTouched(answer: AgentInboxMessagedView): number | undefined {
  return "item" in answer ? answer.item.touched : undefined;
}

const deleteDeclaration: WriteDeclaration<PooledMessage, MessageChange, DeleteInput, boolean> = {
  kind: MESSAGE,
  keys: ({ id }) => [id],
  change: () => () => ROW_GONE,
  send: () => Effect.succeed({ answer: true, txid: undefined }),
};

export function messageWrites(dependencies: MessageWritesDependencies): MessageWrites {
  const { pool, now, sender } = dependencies;
  const stood = dependencies.stood ?? Effect.void;
  const taskIdOf = dependencies.taskIdOf ?? (() => null);
  const workspaceIdOf = dependencies.workspaceIdOf ?? (() => undefined);
  const refused = new Map<string, AppRefusedMessageSend>();
  let told: string | undefined;

  const unkeyedInput = (params: AgentInboxMessageParams, at: number) => ({
    params,
    at,
    workspaceId: workspaceIdOf(params),
  });

  const queuedSendOf = (
    entry: ReturnType<EntityPool["queued"]>[number],
  ): Option.Option<AppQueuedMessageSend> => {
    switch (entry.name) {
      case MESSAGE_QUEUED_WRITE.CHAT_SEND:
        return Option.map(decodeQueuedChatInput(entry.input), queuedChatSendOf);
      case MESSAGE_QUEUED_WRITE.INBOX_MESSAGE:
        return Option.map(decodeQueuedInboxInput(entry.input), (input) =>
          queuedInboxSendOf(input, taskIdOf(input.params.itemId)),
        );
      case MESSAGE_QUEUED_WRITE.INBOX_MESSAGE_OUT:
        return Option.map(decodeQueuedInboxParams(entry.input), (params) =>
          queuedInboxSendOf(unkeyedInput(params, entry.laidAt), taskIdOf(params.itemId)),
        );
      default:
        return Option.none();
    }
  };

  const tellNow = () => {
    if (dependencies.tell === undefined) return;
    const queuedByKey = new Map<string, AppQueuedMessageSend>();

    for (const entry of pool.queued()) {
      const send = Option.getOrUndefined(queuedSendOf(entry));

      if (send !== undefined && !queuedByKey.has(send.key)) queuedByKey.set(send.key, send);
    }

    const queued = [...queuedByKey.values()].toSorted((one, other) => one.at - other.at);
    const refusedNow = [...refused.values()].filter((each) => !queuedByKey.has(each.key));

    const signature = JSON.stringify([
      queued.map((each) => each.key),
      refusedNow.map((each) => [each.key, each.failure]),
    ]);

    if (signature === told) return;
    told = signature;
    dependencies.tell({ queued, refused: refusedNow });
  };

  const clearRefused = (clientKey: string) => {
    if (refused.delete(clientKey)) tellNow();
  };

  const recordRefused = (send: AppQueuedMessageSend, refusal: MessageRefusal) => {
    refused.set(send.key, refusedSendOf(send, refusal));
    told = undefined;
    tellNow();
  };

  const refusedInbox: MessageWrites["refusedInbox"] = (params, refusal, at) => {
    recordRefused(queuedInboxSendOf(unkeyedInput(params, at), taskIdOf(params.itemId)), refusal);
  };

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
    undefined,
    (input, refusal) => {
      if (refusal === undefined) clearRefused(input.params.clientKey);
      else recordRefused(queuedChatSendOf(input), refusal);
    },
  );

  const inboxSent = (params: AgentInboxMessageParams): SentMessage => ({
    ...params,
    agentId: null,
    chatId: null,
  });

  const inboxWithId = (params: AgentInboxMessageParams) =>
    params.answers === undefined ? withId(params) : params;

  const queuedMessaging = sendDeclaration(
    {
      sent: inboxSent,
      send: (params) => Effect.andThen(stood, dependencies.messageOnce(inboxWithId(params))),
      takenAt: itemTouched,
    },
    refusalOf<AgentInboxMessagedView>,
    {
      name: MESSAGE_QUEUED_WRITE.INBOX_MESSAGE,
      params: agentInboxMessageParamsSchema,
      queued: UNANSWERED,
    },
    dependencies.messageBeside,
    (input, refusal) => {
      if (refusal === undefined) clearRefused(input.params.clientKey);
      else recordRefused(queuedInboxSendOf(input, taskIdOf(input.params.itemId)), refusal);
    },
  );

  const clientMinted = (params: ClientMinted) =>
    isChosenId(params.clientKey) && (params.id === undefined || params.id === params.clientKey);

  const sentInput = <Params extends ClientMinted & SentTo>(params: Params) =>
    Effect.sync((): SendInput<Params> => {
      const workspaceId = workspaceIdOf(params);

      return {
        params,
        at: now(),
        sender: sender() ?? null,
        ...(workspaceId === undefined ? undefined : { workspaceId }),
      };
    });

  const pressing = <
    Params extends { readonly agentId: string; readonly messageId: string },
    Answer extends Unchanged,
  >(
    declaration: WriteDeclaration<PooledMessage, MessageChange, Pressing<Params>, Answer>,
  ): Pressed<Params, Answer> => {
    return (params) =>
      Effect.flatMap(chatMessage(pool, params.agentId, params.messageId), (held) =>
        pool.write(declaration, { params, id: held?.id ?? params.messageId }),
      );
  };

  const editing = pressDeclaration<ManagerChatEditParams, ManagerChatEditAnswerView>(
    (press) => {
      const editedAt = now();

      return (row) => chatEditPressed(row, press, editedAt);
    },
    {
      name: MESSAGE_QUEUED_WRITE.CHAT_EDIT,
      params: managerChatEditParamsSchema,
      send: dependencies.edit,
      queued: UNANSWERED,
      coalesced: (queued, next) =>
        next.answers === undefined && queued.answers !== undefined
          ? { ...next, answers: queued.answers }
          : next,
    },
  );

  const reacting = pressDeclaration<ManagerChatReactParams, ManagerChatReactAnswerView>(
    (params) => (row) => reactionPressed(row, params),
    {
      name: MESSAGE_QUEUED_WRITE.CHAT_REACT,
      params: managerChatReactParamsSchema,
      send: dependencies.react,
      queued: UNANSWERED,
      coalesced: (queued, next) => (queued.kind === next.kind ? next : undefined),
    },
  );

  const pinning = pressDeclaration<ManagerChatPinParams, ManagerChatPinAnswerView>(
    ({ pinned, pinnedByName, pinnedById }) => {
      const pinnedAt = now();

      return (row) =>
        (row.pinnedAt !== null) === pinned
          ? {}
          : pinned
            ? { pinnedAt, pinnedByName: pinnedByName ?? null, pinnedById: pinnedById ?? null }
            : { pinnedAt: null, pinnedByName: null, pinnedById: null };
    },
    {
      name: MESSAGE_QUEUED_WRITE.CHAT_PIN,
      params: managerChatPinParamsSchema,
      send: dependencies.pin,
      queued: UNANSWERED,
      coalesced: latest,
    },
  );

  const threadDeleting: WriteDeclaration<
    PooledMessage,
    MessageChange,
    ThreadDeleteInput,
    ThreadDeleted
  > = {
    kind: MESSAGE,
    keys: ({ ids }) => ids,
    change: () => () => ROW_GONE,
    beside: () => [
      anyBeside({
        kind: MANAGER_THREAD,
        keys: ({ params }: ThreadDeleteInput) => {
          const thread = pooledThread(pool, params.agentId, params.messageId);

          return thread === undefined ? [] : [thread.id];
        },
        change: (): ManagerThreadChange => () => ROW_GONE,
        confirmedBy: () => undefined,
      }),
    ],
    send: ({ params }) =>
      Effect.map(dependencies.deleteThread(params), (answer) =>
        "failure" in answer ? { refused: answer } : { answer, txid: undefined },
      ),
  };

  const threadDeleted = declaredWrite(pool, threadDeleting, {
    read: (params: ManagerChatThreadDeleteParams) =>
      Effect.map(chatThreadMessages(pool, params.agentId, params.messageId), (rows) => ({
        params,
        ids: rows.map((row) => row.id),
      })),
  });

  const edited = pressing(editing);
  const reacted = pressing(reacting);
  const pinned = pressing(pinning);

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

  const sent = declaredWrite(pool, queuedSending, {
    read: sentInput<AgentChatSendParams>,
  });

  const inboxInput = (params: AgentInboxMessageParams) => Effect.andThen(stood, sentInput(params));

  const queuedMessaged = declaredWrite(pool, queuedMessaging, { read: inboxInput });

  const messaged: MessageWrites["messaged"] = (send) =>
    declaredEither(messages, queuedMessaged, send);

  const letGo = (
    clientKey: string,
    refusedOwned: (kept: AppRefusedMessageSend) => boolean,
    rowOwned: (row: PooledMessage) => boolean,
  ) =>
    Effect.suspend(() => {
      const kept = refused.get(clientKey);
      const cleared = kept !== undefined && refusedOwned(kept) && refused.delete(clientKey);

      if (cleared) tellNow();
      const held = pool.row(MESSAGE, clientKey);

      return held?.refused === undefined || !rowOwned(held)
        ? Effect.succeed(cleared)
        : pool.write(deleteDeclaration, { id: clientKey });
    });

  const unsent = ({ agentId, clientKey }: ManagerChatUnsendParams) =>
    letGo(
      clientKey,
      (kept) => kept.kind === QUEUED_MESSAGE_SEND_KIND.CHAT_SEND && kept.agentId === agentId,
      (row) => row.agentId === agentId,
    );

  const inboxUnsent = ({ itemId, clientKey }: AgentInboxUnsendParams) =>
    letGo(
      clientKey,
      (kept) => kept.kind === QUEUED_MESSAGE_SEND_KIND.INBOX_MESSAGE && kept.itemId === itemId,
      (row) => row.itemId === itemId,
    );

  const watch = Effect.andThen(
    Effect.sync(tellNow),
    Effect.asVoid(
      Effect.forkScoped(Stream.runForEach(pool.queueMoves, () => Effect.sync(tellNow))),
    ),
  );

  const reset = Effect.sync(() => {
    refused.clear();
    tellNow();
  });

  return {
    sends,
    sent,
    messaged,
    unsent,
    inboxUnsent,
    edited,
    reacted,
    pinned,
    threadDeleted,
    queueable: [
      anyWrite(queuedSending),
      anyWrite(queuedMessaging),
      anyWrite(editing),
      anyWrite(reacting),
      anyWrite(pinning),
    ],
    watch,
    reset,
    refusedInbox,
    clearRefused,
  };
}
