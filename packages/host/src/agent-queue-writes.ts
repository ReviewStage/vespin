import { bootHolds } from "@repo/features/agent-boot";
import {
  type AgentQueue,
  type QueuedMessage,
  queueReordered,
} from "@repo/features/agent-queue-wire";
import {
  AGENT_CALL_FAILURE,
  type AgentAgentAnswer,
  type AgentMessageAnswerView,
  type AgentMessageRefusal,
  type AgentQueueAnswerView,
  type AgentQueueParams,
  type AgentRewindParams,
  type AgentUnsendParams,
  agentAgentAnswerSchema,
  agentMessageParamsSchema,
  type SendingMessage,
} from "@repo/features/agent-view";
import {
  AGENT_STATUS,
  type AgentMessageRequest,
  type AgentQueueChange,
  type AgentSummary,
  type AgentTranscriptMessage,
  type MessageAttachment,
  messageCommentSchema,
  QUEUE_CHANGE,
} from "@repo/features/agent-wire";
import { composerDraftClearSchema } from "@repo/features/composer-draft-clear";
import { WRITE_UNTAKEN, writeUntakenOf } from "@repo/features/keyed-write";
import {
  type EntityPool,
  ephemeral,
  NOT_KEPT,
  type Refused,
  type RowKind,
  type WriteDeclaration,
  type Written,
} from "@repo/sync";
import { MESSAGE_ROLE } from "@repo/wire";
import { sentLineId } from "@repo/wire/host-ids";
import {
  Effect,
  Equal,
  MutableHashMap,
  Option,
  PubSub,
  Result,
  Schema,
  type Scope,
  Stream,
} from "effect";
import type { AppTranscript } from "./app-state.js";
import { type CarriedWaits, carriedWaits, type HeldAnswers } from "./live-collection.js";
import type { HeldTranscript } from "./transcript-follow.js";
import { sentUntilAnswered } from "./unanswered-resend.js";

interface Outbox {
  readonly queue: AgentQueue;
  readonly sending: readonly SendingMessage[];
}

interface OutboxRow extends Outbox {
  readonly agentId: string;
}

type OutboxStep = (outbox: Outbox) => Outbox;

interface OutboxChange {
  readonly agentId: string;
  readonly step: OutboxStep;
}

const NO_QUEUE: AgentQueue = { messages: [], revision: -1 };

const NO_PAGE: AppTranscript = { messages: [], pages: 0 };

const AGENT_OUTBOX: RowKind<OutboxRow, OutboxChange> = {
  key: (row) => row.agentId,
  drawn: ({ agentId, step }, row) => {
    const was: Outbox = row ?? { queue: NO_QUEUE, sending: [] };
    const outbox = step(was);

    if (Equal.equals(outbox.queue, was.queue) && outbox.sending === was.sending) return undefined;

    return { agentId, ...outbox };
  },
};

type QueueWrite = AgentQueueParams & { readonly queuedBy: string };

type QueuedWrite = QueueWrite & {
  readonly sentAt: number;
  readonly steered?: SendingMessage;
};

const AGENT_MESSAGE_QUEUED_WRITE = "agents.message";

const messageWriteSchema = Schema.Struct({
  params: agentMessageParamsSchema,
  sentAt: Schema.Number,
  sentBy: Schema.NullOr(Schema.String),
});

type MessageWrite = typeof messageWriteSchema.Type;

function filesOf(
  attachments: readonly MessageAttachment[] | undefined,
  pictures: readonly string[] | undefined,
): Pick<QueuedMessage, "files"> {
  if (attachments === undefined || attachments.length === 0) return {};

  return {
    files: attachments.map((file, index) => {
      const id = pictures?.[index];

      return {
        name: file.name,
        mediaType: file.mediaType,
        ...(id === undefined ? undefined : { id }),
      };
    }),
  };
}

function names(message: QueuedMessage, id: string): boolean {
  return message.id === id || message.sendKey === id;
}

function withMessage(
  queue: AgentQueue,
  id: string,
  changed: (message: QueuedMessage) => QueuedMessage,
): AgentQueue {
  return {
    ...queue,
    messages: queue.messages.map((message) => (names(message, id) ? changed(message) : message)),
  };
}

function addressed(change: AgentQueueChange, storedId: (id: string) => string): AgentQueueChange {
  switch (change.change) {
    case QUEUE_CHANGE.EDIT:
    case QUEUE_CHANGE.HOLD:
    case QUEUE_CHANGE.DELETE:
    case QUEUE_CHANGE.STEER:
      return { ...change, messageId: storedId(change.messageId) };
    case QUEUE_CHANGE.REORDER:
      return { ...change, order: change.order.map(storedId) };
    default:
      return change;
  }
}

function sendingWith(
  sending: readonly SendingMessage[],
  message: SendingMessage,
): readonly SendingMessage[] {
  return sending.some((each) => each.id === message.id) ? sending : [...sending, message];
}

function queueChanged(change: (queue: AgentQueue) => AgentQueue): OutboxStep {
  return (outbox) => ({ ...outbox, queue: change(outbox.queue) });
}

function steered(
  message: QueuedMessage,
  change: Extract<AgentQueueChange, { change: typeof QUEUE_CHANGE.STEER }>,
  pictures: readonly string[] | undefined,
  sentAt: number,
  sentBy: string,
): SendingMessage {
  const clientKey = message.sendKey ?? message.id;

  const files =
    change.text === undefined ? message.files : filesOf(change.attachments, pictures).files;

  return {
    id: sentLineId(clientKey),
    clientKey,
    text: change.text ?? message.text,
    files,
    sentAt,
    steers: true,
    ...(sentBy === "" ? undefined : { sentBy }),
  };
}

function drawnChange({ change, pictures, queuedBy }: QueueWrite, sentAt: number): OutboxStep {
  switch (change.change) {
    case QUEUE_CHANGE.ADD:
      return queueChanged((queue) =>
        queue.messages.some((message) => message.id === change.id)
          ? queue
          : {
              ...queue,
              messages: [
                ...queue.messages,
                {
                  id: change.id,
                  text: change.text,
                  queuedBy,
                  ...filesOf(change.attachments, pictures),
                },
              ],
            },
      );
    case QUEUE_CHANGE.EDIT:
      return queueChanged((queue) =>
        withMessage(queue, change.messageId, ({ editing: _editing, files: _files, ...kept }) => ({
          ...kept,
          text: change.text,
          ...filesOf(change.attachments, pictures),
        })),
      );
    case QUEUE_CHANGE.HOLD:
      return queueChanged((queue) =>
        withMessage(queue, change.messageId, ({ editing: _editing, ...kept }) =>
          change.held ? { ...kept, editing: true } : kept,
        ),
      );
    case QUEUE_CHANGE.DELETE:
      return queueChanged((queue) => ({
        ...queue,
        messages: queue.messages.filter((message) => !names(message, change.messageId)),
      }));
    case QUEUE_CHANGE.REORDER:
      return queueChanged((queue) => ({
        ...queue,
        messages: queueReordered(queue.messages, change.order),
      }));

    case QUEUE_CHANGE.RESUME:
      return queueChanged(({ paused: _paused, ...queue }) => queue);
    case QUEUE_CHANGE.STEER:
      return (outbox) => {
        const message = outbox.queue.messages.find((each) => names(each, change.messageId));

        if (message === undefined) return outbox;

        return {
          queue: {
            ...outbox.queue,
            messages: outbox.queue.messages.filter((each) => each !== message),
          },
          sending: sendingWith(
            outbox.sending,
            steered(message, change, pictures, sentAt, queuedBy),
          ),
        };
      };
  }
}

function answeredOver(answered: AgentQueue): (queue: AgentQueue) => AgentQueue {
  return (queue) => (queue.revision >= answered.revision ? queue : answered);
}

function sendingOf({
  params: { clientKey, text, attachments, pictures, steers, rewinds, taskId, comment, clearsDraft },
  sentAt,
  sentBy,
}: MessageWrite): SendingMessage {
  return {
    id: sentLineId(clientKey),
    clientKey,
    text,
    ...filesOf(attachments, pictures),
    sentAt,
    steers: steers === true,
    ...(rewinds === undefined ? undefined : { rewinds: rewinds.messageId }),
    ...(taskId === undefined ? undefined : { taskId }),
    ...(sentBy === null ? undefined : { sentBy }),
    ...(comment === undefined ? undefined : { comment }),
    ...(clearsDraft === undefined ? undefined : { clearsDraft }),
  };
}

function queuedWith(queue: AgentQueue, { params, sentBy }: MessageWrite): AgentQueue {
  if (queue.messages.some((message) => message.sendKey === params.clientKey)) return queue;

  return {
    ...queue,
    messages: [
      ...queue.messages,
      {
        id: params.clientKey,
        text: params.text,
        queuedBy: sentBy ?? "",
        sendKey: params.clientKey,
        ...filesOf(params.attachments, params.pictures),
      },
    ],
  };
}

function landedLines(messages: readonly AgentTranscriptMessage[]): ReadonlySet<string> {
  return new Set(
    messages.flatMap((message) =>
      message.role === MESSAGE_ROLE.USER && message.clientId !== undefined
        ? [message.clientId]
        : [],
    ),
  );
}

function laid(
  rows: AppTranscript,
  outbox: Outbox | undefined,
  refused: readonly SendingMessage[],
  reader: string | undefined,
): AppTranscript {
  const { sending: _drawn, ...page } = rows;
  const landed = landedLines(page.messages);
  const going = (outbox?.sending ?? []).filter((message) => message.sentBy === reader);
  const queued = new Set((outbox?.queue.messages ?? []).flatMap(({ sendKey }) => sendKey ?? []));

  const sending = [
    ...going,
    ...refused.filter(
      (message) => !going.some((each) => each.id === message.id) && !queued.has(message.clientKey),
    ),
  ].filter((message) => !landed.has(message.id));

  return {
    ...page,
    ...(page.word?.queue === undefined || outbox === undefined
      ? undefined
      : { word: { ...page.word, queue: outbox.queue } }),
    ...(sending.length === 0 ? undefined : { sending }),
  };
}

interface Standing {
  readonly queue: CarriedWaits<OutboxRow>;
  readonly lines: CarriedWaits<AgentTranscriptMessage>;
  readonly redraw: Effect.Effect<void>;
}

export interface OutboxSends {
  readonly queue: (
    agentId: string,
    change: AgentQueueChange,
  ) => Effect.Effect<AgentQueueAnswerView>;
  readonly message: (
    agentId: string,
    request: AgentMessageRequest,
  ) => Effect.Effect<AgentMessageAnswerView>;
  readonly rewind: (agentId: string, messageId: string) => Effect.Effect<AgentAgentAnswer>;
}

export interface AgentQueues {
  readonly held: (
    agentId: string,
    answers: HeldAnswers<AppTranscript>,
  ) => Effect.Effect<HeldTranscript, never, Scope.Scope>;
  readonly queuedWrite: (write: QueueWrite, sentAt: number) => QueuedWrite;
  readonly queue: (
    sends: OutboxSends,
  ) => WriteDeclaration<OutboxRow, OutboxChange, QueuedWrite, AgentQueueAnswerView>;
  readonly message: (
    sends: OutboxSends,
  ) => WriteDeclaration<OutboxRow, OutboxChange, MessageWrite, AgentAgentAnswer>;
  readonly messageAsked: (input: MessageWrite) => Effect.Effect<void>;
  readonly unsend: (params: AgentUnsendParams) => Effect.Effect<void>;
  readonly refusedKept: () => readonly unknown[];
  readonly refusedMoves: Stream.Stream<void>;
  readonly refusedRestored: (account: string, kept: readonly unknown[]) => Effect.Effect<void>;
  readonly refusedForgotten: Effect.Effect<void>;
  readonly inTurn: <Input extends { readonly agentId: string }, Answer extends object>(
    send: (input: Input) => Effect.Effect<Answer>,
  ) => WriteDeclaration<OutboxRow, OutboxChange, Input, Answer>;
  readonly rewind: (
    sends: OutboxSends,
  ) => WriteDeclaration<OutboxRow, OutboxChange, AgentRewindParams, AgentAgentAnswer>;
}

const keptRefusedSchema = Schema.Struct({
  agentId: Schema.String,
  id: Schema.String,
  clientKey: Schema.String,
  text: Schema.String,
  files: Schema.optionalKey(
    Schema.Array(Schema.Struct({ name: Schema.String, mediaType: Schema.String })),
  ),
  sentAt: Schema.Number,
  steers: Schema.Boolean,
  rewinds: Schema.optionalKey(Schema.String),
  restoresFiles: Schema.optionalKey(Schema.Boolean),
  taskId: Schema.optionalKey(Schema.String),
  comment: Schema.optionalKey(messageCommentSchema),
  clearsDraft: Schema.optionalKey(composerDraftClearSchema),
  refused: agentAgentAnswerSchema,
});

type KeptRefused = typeof keptRefusedSchema.Type;

const decodeKeptRefused = Schema.decodeUnknownResult(keptRefusedSchema);
const encodeKeptRefused = Schema.encodeSync(keptRefusedSchema);

function keptOf(
  agentId: string,
  message: SendingMessage,
  refused: AgentMessageRefusal,
): KeptRefused {
  return {
    agentId,
    id: message.id,
    clientKey: message.clientKey,
    text: message.text,
    ...(message.files === undefined
      ? undefined
      : { files: message.files.map(({ name, mediaType }) => ({ name, mediaType })) }),
    sentAt: message.sentAt,
    steers: message.steers,
    ...(message.rewinds === undefined ? undefined : { rewinds: message.rewinds }),
    ...(message.taskId === undefined ? undefined : { taskId: message.taskId }),
    ...(message.comment === undefined ? undefined : { comment: message.comment }),
    ...(message.clearsDraft === undefined ? undefined : { clearsDraft: message.clearsDraft }),
    refused,
  };
}

function refusedOfKept(kept: KeptRefused, sentBy: string): [string, SendingMessage] | undefined {
  const { agentId, refused, ...message } = kept;

  return "failure" in refused ? [agentId, { ...message, sentBy, refused }] : undefined;
}

const unchanged: OutboxStep = (outbox) => outbox;

export function agentQueues(
  pool: EntityPool,
  accountId: () => string | undefined,
  agentListed: (agentId: string) => AgentSummary | undefined = () => undefined,
): Effect.Effect<AgentQueues, never, Scope.Scope> {
  return Effect.flatMap(PubSub.unbounded<void>(), (moves) =>
    Effect.sync(() => {
      const standing = MutableHashMap.empty<string, Standing>();
      const booting = MutableHashMap.empty<string, boolean>();
      const stored = MutableHashMap.empty<string, string>();

      const storedIn = (queue: AgentQueue) => {
        for (const { id, sendKey } of queue.messages) {
          if (sendKey !== undefined && sendKey !== id) MutableHashMap.set(stored, sendKey, id);
        }
      };

      const storedId = (id: string) => Option.getOrElse(MutableHashMap.get(stored, id), () => id);

      const holdsLines = (agentId: string) =>
        Option.getOrElse(MutableHashMap.get(booting, agentId), () => {
          const listed = agentListed(agentId);

          return listed?.status === AGENT_STATUS.STARTING && listed.turnId === null;
        });

      const refused = MutableHashMap.empty<
        string,
        MutableHashMap.MutableHashMap<string, readonly SendingMessage[]>
      >();

      const restored = new Set<string>();

      const refusedBy = (account: string | undefined) =>
        account === undefined
          ? undefined
          : Option.getOrUndefined(MutableHashMap.get(refused, account));

      const refusedOf = (agentId: string): readonly SendingMessage[] =>
        Option.getOrElse(
          Option.flatMap(Option.fromUndefinedOr(refusedBy(accountId())), (byAgent) =>
            MutableHashMap.get(byAgent, agentId),
          ),
          () => [],
        );

      const refusedChanged = (
        account: string | undefined,
        agentId: string,
        change: (was: readonly SendingMessage[]) => readonly SendingMessage[],
        drawn = true,
      ) =>
        Effect.suspend(() => {
          if (account === undefined) return Effect.void;

          const byAgent =
            refusedBy(account) ?? MutableHashMap.empty<string, readonly SendingMessage[]>();

          MutableHashMap.set(refused, account, byAgent);
          const now = change(Option.getOrElse(MutableHashMap.get(byAgent, agentId), () => []));

          if (now.length === 0) MutableHashMap.remove(byAgent, agentId);
          else MutableHashMap.set(byAgent, agentId, now);

          return Effect.andThen(
            PubSub.publish(moves, undefined),
            Option.match(MutableHashMap.get(standing, agentId), {
              onNone: () => Effect.void,
              onSome: (waits) => (drawn ? waits.redraw : Effect.void),
            }),
          );
        });

      const without = (id: string) => (was: readonly SendingMessage[]) =>
        was.filter((message) => message.id !== id);

      const wentAfterAll = (agentId: string, messages: readonly AgentTranscriptMessage[]) =>
        Effect.suspend(() => {
          const landed = landedLines(messages);

          const went = refusedOf(agentId).filter(
            (message) => restored.has(message.id) && landed.has(message.id),
          );

          if (went.length === 0) return Effect.void;

          for (const message of went) restored.delete(message.id);
          const ids = new Set(went.map((message) => message.id));

          return refusedChanged(accountId(), agentId, (was) =>
            was.filter((message) => !ids.has(message.id)),
          );
        });

      const stand = (agentId: string, waits: Standing) =>
        Effect.acquireRelease(
          Effect.sync(() => MutableHashMap.set(standing, agentId, waits)),
          () =>
            Effect.sync(() => {
              if (Option.getOrUndefined(MutableHashMap.get(standing, agentId)) === waits) {
                MutableHashMap.remove(standing, agentId);
              }
            }),
        );

      const held = (agentId: string, answers: HeldAnswers<AppTranscript>) =>
        Effect.gen(function* () {
          const redraw = Effect.sync(() => {
            const rows = answers.rows();

            const drawn = laid(
              rows ?? NO_PAGE,
              outboxes.row(agentId),
              refusedOf(agentId),
              accountId(),
            );

            if (rows !== undefined || drawn.sending !== undefined) answers.redrawn(drawn);
          });

          const outboxes = yield* pool.stand(AGENT_OUTBOX, {
            kept: ephemeral(NOT_KEPT.HOLDER),
            redraw: () => redraw,
            confirmation: () => undefined,
          });

          const waits: Standing = {
            queue: yield* carriedWaits(() => outboxes.synced()),
            lines: yield* carriedWaits(() => answers.rows()?.messages ?? []),
            redraw,
          };

          yield* stand(agentId, waits);

          const taken = (queue: AgentQueue) =>
            Effect.andThen(
              Effect.sync(() => storedIn(queue)),
              Effect.andThen(
                outboxes.answer([{ agentId, queue, sending: [] }], { at: BigInt(queue.revision) }),
                waits.queue.answered,
              ),
            );

          const keptWord = answers.rows()?.word;

          if (keptWord !== undefined) {
            MutableHashMap.set(booting, agentId, bootHolds(keptWord.boot?.phase));
          }

          const kept = keptWord?.queue;

          if (kept !== undefined) yield* Effect.andThen(taken(kept), redraw);
          yield* Effect.addFinalizer(() =>
            Effect.sync(() => {
              const rows = answers.rows();

              if (rows === undefined || outboxes.pending().length === 0) return;
              answers.redrawn(laid(rows, outboxes.synced()[0], refusedOf(agentId), accountId()));
            }),
          );

          return {
            rows: () => {
              const rows = answers.rows();

              return rows === undefined
                ? undefined
                : laid(rows, outboxes.synced()[0], [], accountId());
            },
            answered: (rows) =>
              Effect.gen(function* () {
                const queue = rows.word?.queue;
                MutableHashMap.set(booting, agentId, bootHolds(rows.word?.boot?.phase));

                if (queue !== undefined) yield* taken(queue);
                yield* wentAfterAll(agentId, rows.messages);
                answers.answered(
                  laid(rows, outboxes.row(agentId), refusedOf(agentId), accountId()),
                  () => laid(rows, outboxes.synced()[0], [], accountId()),
                );
                yield* waits.lines.answered;
              }),
            redrawn: (rows) =>
              Effect.sync(() =>
                answers.redrawn(laid(rows, outboxes.row(agentId), refusedOf(agentId), accountId())),
              ),
          } satisfies HeldTranscript;
        });

      const carriedFor = <Row>(
        agentId: string,
        waitsOf: (waits: Standing) => CarriedWaits<Row>,
        until: (rows: readonly Row[]) => boolean,
      ) =>
        Effect.suspend(() => {
          const waits = Option.getOrUndefined(MutableHashMap.get(standing, agentId));

          return waits === undefined ? Effect.void : waitsOf(waits).carried(until);
        });

      const queueCarried = (agentId: string, queue: AgentQueue) =>
        carriedFor(
          agentId,
          (waits) => waits.queue,
          (rows) => rows.some((row) => row.queue.revision >= queue.revision),
        );

      const lineCarried = (agentId: string, id: string) =>
        carriedFor(
          agentId,
          (waits) => waits.lines,
          (messages) => landedLines(messages).has(id),
        );

      const queueAnswered = (answered: AgentQueue): OutboxStep =>
        queueChanged(answeredOver(answered));

      const queue = (
        sends: OutboxSends,
      ): WriteDeclaration<OutboxRow, OutboxChange, QueuedWrite, AgentQueueAnswerView> => ({
        kind: AGENT_OUTBOX,
        keys: ({ agentId }) => [agentId],
        change: (input) => ({ agentId: input.agentId, step: drawnChange(input, input.sentAt) }),
        send: (input) =>
          Effect.map(
            input.queuedBy === "" || input.queuedBy !== accountId()
              ? Effect.succeed<AgentQueueAnswerView>({ failure: AGENT_CALL_FAILURE.UNANSWERED })
              : sends.queue(input.agentId, addressed(input.change, storedId)),
            (
              answer,
            ): Written<OutboxChange, AgentQueueAnswerView> | Refused<AgentQueueAnswerView> => {
              if (!("queue" in answer)) return { refused: answer };
              const { agentId, change } = input;
              const over = queueAnswered(answer.queue);
              const taken = { agentId, step: over };
              const queueLands = queueCarried(agentId, answer.queue);

              if (change.change !== QUEUE_CHANGE.STEER) {
                return { answer, txid: undefined, standsAs: taken, taken, carried: queueLands };
              }

              const line = input.steered;

              return {
                answer,
                txid: undefined,
                standsAs: {
                  agentId,
                  step: (outbox) => {
                    const now = over(outbox);

                    return line === undefined
                      ? now
                      : { ...now, sending: sendingWith(now.sending, line) };
                  },
                },
                taken,
                carried: Effect.andThen(
                  queueLands,
                  line === undefined ? Effect.void : lineCarried(agentId, line.id),
                ),
              };
            },
          ),
      });

      const message = (
        sends: OutboxSends,
      ): WriteDeclaration<OutboxRow, OutboxChange, MessageWrite, AgentAgentAnswer> => ({
        kind: AGENT_OUTBOX,
        keys: ({ params }) => [params.agentId],
        change: (input) => ({
          agentId: input.params.agentId,
          step: holdsLines(input.params.agentId)
            ? queueChanged((queue) => queuedWith(queue, input))
            : (outbox) => ({ ...outbox, sending: sendingWith(outbox.sending, sendingOf(input)) }),
        }),
        send: (input, { waited }) =>
          Effect.gen(function* () {
            const {
              params: {
                agentId,
                pictures: _pictures,
                steers: _steers,
                taskId: _taskId,
                rewinds,
                ...request
              },
              sentBy: sender,
            } = input;

            const line = sendingOf(input);

            if (sender === null || sender !== accountId()) {
              yield* refusedChanged(sender ?? undefined, agentId, (was) => [
                ...without(line.id)(was),
                { ...line, refused: { failure: AGENT_CALL_FAILURE.UNANSWERED } },
              ]);

              return {
                refused: { failure: AGENT_CALL_FAILURE.UNANSWERED },
              } satisfies Refused<AgentAgentAnswer>;
            }

            const alreadyRewound = refusedOf(agentId).some(
              (each) => each.id === line.id && each.refused?.rewound === true,
            );

            if (rewinds !== undefined && !alreadyRewound) {
              const rewound = yield* sends.rewind(agentId, rewinds.messageId);

              if ("failure" in rewound) {
                if (waited && writeUntakenOf(rewound.cause) === WRITE_UNTAKEN.UNANSWERED) {
                  return {
                    refused: rewound,
                    unanswered: true as const,
                  } satisfies Refused<AgentAgentAnswer>;
                }

                yield* refusedChanged(sender, agentId, (was) => [
                  ...without(line.id)(was),
                  { ...line, refused: rewound },
                ]);

                return { refused: rewound } satisfies Refused<AgentAgentAnswer>;
              }

              yield* refusedChanged(sender, agentId, (was) => [
                ...without(line.id)(was),
                { ...line, refused: { failure: AGENT_CALL_FAILURE.UNANSWERED, rewound: true } },
              ]);
            }

            if (sender !== accountId()) {
              yield* refusedChanged(sender, agentId, (was) => [
                ...without(line.id)(was),
                { ...line, refused: { failure: AGENT_CALL_FAILURE.UNANSWERED } },
              ]);

              return {
                refused: { failure: AGENT_CALL_FAILURE.UNANSWERED },
              } satisfies Refused<AgentAgentAnswer>;
            }

            const answer = waited
              ? yield* sends.message(agentId, request)
              : yield* sentUntilAnswered(sends.message(agentId, request), {
                  still: () => sender === accountId(),
                  waiting: (unanswered) =>
                    refusedChanged(sender, agentId, (was) => [
                      ...without(line.id)(was),
                      {
                        ...line,
                        refused:
                          rewinds === undefined ? unanswered : { ...unanswered, rewound: true },
                      },
                    ]),
                });

            if ("failure" in answer) {
              const said: AgentMessageRefusal =
                rewinds === undefined ? answer : { ...answer, rewound: true };

              yield* refusedChanged(sender, agentId, (was) => [
                ...without(line.id)(was),
                { ...line, refused: said },
              ]);

              if (waited && writeUntakenOf(answer.cause) === WRITE_UNTAKEN.UNANSWERED) {
                return {
                  refused: said,
                  unanswered: true as const,
                } satisfies Refused<AgentAgentAnswer>;
              }

              return { refused: said } satisfies Refused<AgentAgentAnswer>;
            }

            yield* refusedChanged(sender, agentId, without(line.id));

            if (answer.queued !== undefined) {
              storedIn(answer.queued);
              const taken = { agentId, step: queueAnswered(answer.queued) };

              return {
                answer: { agent: answer.agent, queued: true },
                txid: undefined,
                standsAs: taken,
                taken,
                carried: queueCarried(agentId, answer.queued),
              } satisfies Written<OutboxChange, AgentAgentAnswer>;
            }

            return {
              answer: { agent: answer.agent },
              txid: undefined,
              standsAs: {
                agentId,
                step: (outbox) => ({ ...outbox, sending: sendingWith(outbox.sending, line) }),
              },
              taken: { agentId, step: unchanged },
              carried: lineCarried(agentId, line.id),
            } satisfies Written<OutboxChange, AgentAgentAnswer>;
          }),
        queue: {
          name: AGENT_MESSAGE_QUEUED_WRITE,
          input: messageWriteSchema,
          queued: () => ({ failure: AGENT_CALL_FAILURE.UNANSWERED }),
          holds: () => true,
        },
      });

      const rewind = (
        sends: OutboxSends,
      ): WriteDeclaration<OutboxRow, OutboxChange, AgentRewindParams, AgentAgentAnswer> => ({
        kind: AGENT_OUTBOX,
        keys: ({ agentId }) => [agentId],
        change: ({ agentId }) => ({ agentId, step: unchanged }),
        send: ({ agentId, messageId }) =>
          Effect.map(
            sends.rewind(agentId, messageId),
            (answer): Written<OutboxChange, AgentAgentAnswer> | Refused<AgentAgentAnswer> =>
              "failure" in answer
                ? { refused: answer }
                : { answer, txid: undefined, settled: true },
          ),
      });

      const inTurn = <Input extends { readonly agentId: string }, Answer extends object>(
        send: (input: Input) => Effect.Effect<Answer>,
      ): WriteDeclaration<OutboxRow, OutboxChange, Input, Answer> => ({
        kind: AGENT_OUTBOX,
        keys: ({ agentId }) => [agentId],
        change: ({ agentId }) => ({ agentId, step: unchanged }),
        send: (input) =>
          Effect.map(send(input), (answer): Written<OutboxChange, Answer> | Refused<Answer> =>
            "failure" in answer ? { refused: answer } : { answer, txid: undefined, settled: true },
          ),
      });

      const queuedWrite = (write: QueueWrite, sentAt: number): QueuedWrite => {
        const { change } = write;

        if (change.change !== QUEUE_CHANGE.STEER) return { ...write, sentAt };

        const message = pool
          .row(AGENT_OUTBOX, write.agentId)
          ?.queue.messages.find((each) => names(each, change.messageId));

        return message === undefined
          ? { ...write, sentAt }
          : {
              ...write,
              sentAt,
              steered: steered(message, change, write.pictures, sentAt, write.queuedBy),
            };
      };

      const messageAsked = (input: MessageWrite) => {
        const line = sendingOf(input);

        return refusedChanged(
          input.sentBy ?? undefined,
          input.params.agentId,
          (was) => [
            ...without(line.id)(was),
            { ...line, refused: { failure: AGENT_CALL_FAILURE.UNANSWERED } },
          ],
          false,
        );
      };

      const unsend = ({ agentId, lineId }: AgentUnsendParams) =>
        refusedChanged(accountId(), agentId, without(lineId));

      const refusedKept = () =>
        [
          ...(refusedBy(accountId()) ?? MutableHashMap.empty<string, readonly SendingMessage[]>()),
        ].flatMap(([agentId, messages]) =>
          messages.flatMap((message) =>
            message.refused === undefined
              ? []
              : [encodeKeptRefused(keptOf(agentId, message, message.refused))],
          ),
        );

      const refusedRestored = (account: string, kept: readonly unknown[]) =>
        Effect.forEach(
          kept.flatMap((entry) => {
            const decoded = decodeKeptRefused(entry);

            const read = Result.isFailure(decoded)
              ? undefined
              : refusedOfKept(decoded.success, account);

            return read === undefined ? [] : [read];
          }),
          ([agentId, message]) =>
            Effect.suspend(() => {
              restored.add(message.id);

              return refusedChanged(account, agentId, (was) =>
                was.some((each) => each.id === message.id) ? was : [...was, message],
              );
            }),
          { discard: true },
        );

      const refusedForgotten = Effect.suspend(() => {
        restored.clear();

        const agents = [...refused].flatMap(([, byAgent]) =>
          [...byAgent].map(([agentId]) => agentId),
        );

        MutableHashMap.clear(refused);

        return Effect.andThen(
          PubSub.publish(moves, undefined),
          Effect.forEach(
            agents,
            (agentId) =>
              Option.match(MutableHashMap.get(standing, agentId), {
                onNone: () => Effect.void,
                onSome: (waits) => waits.redraw,
              }),
            { discard: true },
          ),
        );
      });

      return {
        held,
        queuedWrite,
        queue,
        message,
        inTurn,
        rewind,
        messageAsked,
        unsend,
        refusedKept,
        refusedMoves: Stream.fromPubSub(moves),
        refusedRestored,
        refusedForgotten,
      };
    }),
  );
}
