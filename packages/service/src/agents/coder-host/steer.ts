import { randomUUID } from "node:crypto";
import type { DatabaseServices } from "@repo/database/core/query";
import { settleEndedSessionTurn } from "@repo/database/models/abandoned-turns";
import {
  QUEUE_OUTCOME,
  type QueueOutcome,
  queueSentLine,
  queueWhileBooting,
} from "@repo/database/models/agent-queue-store";
import {
  type Agent,
  type AgentLatestTurn,
  type AgentStoreEffect,
  dispatchMentioningServers,
  latestTurnsOfReached,
  RUNNING_TURN_STATUSES,
  readAgent,
  readAgentOfConversation,
  readAgentRouting,
  taskNamesOf,
  unarchiveAgentFrom,
} from "@repo/database/models/agent-store";
import { type LineFileRead, lineRead } from "@repo/database/models/attached-file-parts";
import {
  MANAGER_CHAT_OUTCOME,
  readManagerChatMessageOfLine,
} from "@repo/database/models/manager-chat-messages";
import { sentLineStands } from "@repo/database/models/message-reads";
import { recordedRuntimeSession } from "@repo/database/models/recorded-session";
import { readTaskDescription } from "@repo/database/models/task-store";
import { releaseWaitedTurns, type WaitedTurn } from "@repo/database/models/turn-state";
import { readAccountNames } from "@repo/database/models/workspace-store";
import {
  type AwaitingLineMetadata,
  type ConversationTarget,
  type LineSender,
  type LostLine,
  STORE_WRITE_EFFECT,
  STORE_WRITE_REFUSAL,
  type StoreWriter,
  turnOpeningLine,
  turnWaitingLines,
} from "@repo/database/models/writer";
import { type ConversationRuntime, MESSAGE_SENDER } from "@repo/database/storage-vocabulary";
import { runsGoal } from "@repo/features/agent-goal-model";
import { STARTING_GRACE_MILLIS } from "@repo/features/agent-status";
import { AGENT_KIND, AGENT_MACHINE, type AgentAttachment } from "@repo/features/agent-wire";
import { MENTION_KIND, withoutMemberLinks } from "@repo/features/mention-link";
import { agentName } from "@repo/features/model-label";
import { leadingCommand, SLASH_COMMAND } from "@repo/features/slash-command";
import type { Task } from "@repo/features/task-wire";
import { causeKind } from "@repo/runtime/effect";
import type { Sandbox } from "@repo/sandbox";
import { sentLineId } from "@repo/wire/host-ids";
import { Clock, Effect, Option, Result } from "effect";
import type * as HttpClient from "effect/http/HttpClient";
import { MESSAGE_CHANNEL, TURN_STATUS } from "../../core.js";
import { recordServerEvent, SERVER_EVENT } from "../../events/server-events.js";
import { afterResponse } from "../../http/after-response.js";
import { HOSTED_HTTP_STATUS } from "../../http/http.js";
import {
  credentialMissing,
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedStoreOrUnavailable,
} from "../../http/http-effect.js";
import { agentSpansAnnotated } from "../../observability/sentry.js";
import { readConversationPictureBytes } from "../../storage/attachment-bytes.js";
import { followAsMessaged } from "../../tasks/task-following.js";
import { controlsAgent, handedSenderWrites, writesToAgent } from "../agent-reach.js";
import { keptHandedImages, senderLabel, turnContent } from "../attached-files.js";
import { mentionedContext, mentionedServers, NO_MENTIONED_READS } from "../mentioned-context.js";
import { readMentioned } from "../mentioned-reads.js";
import {
  type AgentSessions,
  describeUnreachable,
  SESSION_SEND_OUTCOME,
  SESSION_TURN,
  type SessionMessage,
  type SessionUnreachable,
  type TypedTurn,
} from "../sessions/agent-sessions.js";
import { experimentsOnIn } from "../workspace-experiment-on.js";
import { workspaceStepOf, writtenMention } from "../written-mentions.js";
import { messageCredentialMissing } from "./agent-runtime-choice.js";
import { chatOfLine } from "./manager-chat-line.js";
import { ManagerFirstBoot } from "./manager-first-boot.js";
import { harnessOf, nativeRuntimeOfSession } from "./native-runtime.js";
import { reconciledBeforeWrite } from "./reconcile.js";
import { failedCallRefusal, NativeAgentSessions, routedSessions } from "./runtime-sessions.js";
import { TURN_PUBLISH, TurnQueue } from "./turn-delivery.js";

/**
 * steer.ts -- the developer's words handed to a coding agent: the one path a message takes, from the message box or any other sender.
 *
 * The words are handed to the session the agent runs in, where they steer
 * the turn under way or open one, and written as a line awaiting its turn
 * once the harness has taken them. A line a failed turn never took is
 * handed on, never dropped: whoever sends next, those lines go ahead of the
 * words (`resendLostLines`), since a turn the words opened would leave them
 * awaiting a turn no runner will take up again. The hand-over runs inside the conversation's
 * lock, so the turn the harness opens on the line finds the row standing when its
 * own first write takes the lock, and a harness that did not take the message
 * leaves the row withdrawn, read nowhere unless a turn the harness hands it to
 * after all takes it with its kind and sender. Files the developer
 * attached go with the words, to the harness and onto the row, each image kept beside the conversation first
 * and named to the harness by its id (`attached-files.ts`), and so does what the words
 * mention of the description, as it stands now (`mentioned-context.ts`), and a
 * server it mentions is handed to the agent's next turn, unless the words
 * are another coding agent's or a reviewer's, which hand none, or an
 * automation's run, which hands only those its automation's own prompt
 * mentions; the writer fences the write against the caller
 * going away between the two. A send repeated under its key finds the line
 * it already wrote and hands the harness nothing again: read once here, and
 * once more by the writer under the lock, so two sends racing under one key
 * still send once. A hand-over that answered nothing past its deadline, or
 * whose store write failed after the harness took the message, withdrew a
 * line the harness may still hand a turn, which is why the row is kept
 * rather than deleted. GitHub is asked nothing here: a repository the
 * workspace no longer reaches is refused where it is used, by the turn's
 * launch (`checkout.ts`'s `CheckoutRefused`, failing the turn as GitHub's)
 * or by GitHub at the runner's next push, never by a read of every send.
 * The caller is any member who reaches the agent and, for an agent on a
 * task, its task too, which together gate the send, while the line lands in
 * the agent's conversation under the member who started it,
 * naming what sent it: the member, the app from a call, or an automation's run.
 * A teammate's words, a member's other than the starter, are handed to the harness
 * behind a label naming them by their mention link (`attached-files.ts`'s
 * `senderLabel`), which the row leaves out, since its sender is its own
 * column, so the model never reads a teammate's words as the developer's;
 * a Manager's starter's words are labeled as well, so a Manager shared by
 * several members reads every person's line under their name.
 * Who reaches the agent is the caller's; the agent's harness answers the
 * message (`runtime-sessions.ts`). An archived agent takes
 * no message, and is refused as one that names nothing, since every list
 * leaves it out until it is brought back, which a member's words from Slack
 * or an inbox thread in the window do first (`agentTakingMessage`), while a
 * tool never does: another agent's message and the member MCP's inbox writes
 * are refused, naming `unarchive_agent`; it is read again under the
 * conversation's dispatch claim just before the send, which is taken under
 * the row lock its archive takes, so a send claimed after the archive is
 * refused, and an archive after the claim finds the line awaiting. A
 * session its harness answers it no longer runs has ended for good, and nothing
 * will end the turn it was running, so that turn, as read before the harness was
 * asked, is settled failed for its session's end
 * (`@repo/database/models/abandoned-turns`'s `settleEndedSessionTurn`)
 * rather than running until its lease runs out. The words are then
 * no refusal: they open a fresh session over the same conversation, and so
 * does a message to an agent whose
 * session never claimed its record, past the grace its Start's session had
 * to come up in or where its Start opened none. The fresh session claims
 * the record forward, so the ended one is refused from then on, and its
 * harness starts afresh, holding none of what was said; Continue and fork
 * still start a new agent of their own.
 */

/**
 * The developer's words, the files they attached where they did, the key the
 * send is made under, which a repeat carries again, and what sent them, which
 * the row keeps and the harness is not told; and what the row says carried it, the
 * developer's typed ask unless the caller names another agent's message, a
 * thread, a description comment, GitHub, the app, or an automation's run, which the harness is
 * not told either.
 */
export interface SteerLine {
  readonly text: string;
  readonly clientKey: string;
  readonly attachments?: readonly AgentAttachment[] | undefined;
  readonly sender: LineSender;
  readonly metadata?: AwaitingLineMetadata | undefined;
  /** The words the servers handed to the next turn are read from where they are not all of `text`: an automation's own prompt, never a webhook body or a GitHub event's words beside it; `text` otherwise. */
  readonly serverWords?: string | undefined;
  /** The words what the line mentions is read from where they are not all of `text`: a Start's own prompt, never a source agent's replay beside it, and none at all for a Start handed only the description; `text` otherwise. */
  readonly mentionWords?: string | undefined;
  /** The caller's lines of a call the line is, by the keys they were recorded under, oldest first: a delegation's, which starts its turn on those rows, under the newest's key, rather than writing its words again. */
  readonly adopts?: readonly string[] | undefined;
  /** The message of a Manager's chat a member's line is, written with it (`SteerChat`); none for a line of no chat. */
  readonly chat?: SteerChat | undefined;
  /** The account another agent's line stands for where it is handed under a Chief of Staff's member (`handedForOf`), asked again under the dispatch claim (`handedSenderWrites`); none for a line handed under its sender's own. */
  readonly handedFor?: string | undefined;
}

/**
 * A member's line as a message of a Manager's chat: the id the service
 * minted for it, and the root of the thread it replies in. The line is
 * written as any other, its words plain, and the chat's message beside it
 * in its transaction; the model reads its header (`chatHeader`), composed
 * as the harness is handed the line, and as it is handed again from the
 * chat's message, and stored nowhere.
 */
export interface SteerChat {
  readonly id: string;
  readonly threadRoot: string | null;
  /** The message's words where they are not the line's: a reply on an ask's Inbox thread keeps the member's words, without the lead that names the ask to the agent. */
  readonly text?: string | undefined;
  /** The Inbox message whose words it carries, which a reader drawing that thread beside the chat skips. */
  readonly inboxMessageId?: string | undefined;
}

/** Another coding agent as the row of a line it sends keeps it: by its name, id, and model. */
export function agentLineSender(agent: Agent): LineSender {
  return {
    kind: MESSAGE_SENDER.AGENT,
    agentId: agent.id,
    name: agentName(agent),
    model: agent.model,
  };
}

/** What a steer came to: the line sent and written, found already sent under its key, or queued while the agent's machine boots its first launch. */
export const STEER_OUTCOME = {
  SENT: "sent",
  REPEATED: "repeated",
  QUEUED: "queued",
} as const;

/**
 * How a steer reaches the agent: held in its queue while its first launch
 * boots (`@repo/features/agent-boot`'s `bootHold`), as every line is, or
 * handed on at once, which only the queue's own hand-off and a carry-on of
 * a turn the queue already stood aside for are, since either is a line the
 * queue has already let go.
 */
export const STEER_DELIVERY = {
  HELD_WHILE_BOOTING: "held-while-booting",
  NOW: "now",
} as const;

export type SteerDelivery = (typeof STEER_DELIVERY)[keyof typeof STEER_DELIVERY];

type SteerOutcome = (typeof STEER_OUTCOME)[keyof typeof STEER_OUTCOME];

/** The harness's answer to a message it did not take, in the route's words: a session still coming up is tried again, and a failure is read by `failedCallRefusal`, an outage unless the harness said why. A session the harness no longer runs is no refusal: the message opens a fresh one. */
const REFUSAL_OF_SEND_OUTCOME = {
  [SESSION_SEND_OUTCOME.NOT_READY]: HOSTED_REFUSAL.AGENT_NOT_READY,
} as const;

/**
 * Why a line was not written, in the route's words: a conversation gone is
 * the agent gone, a conversation whose lock another write held past the
 * send's wait for it is an outage the same key may retry, since the harness was told
 * nothing, and words the vocabulary refused are the request's own fault.
 */
const REFUSAL_OF_UNWRITTEN_LINE = {
  [STORE_WRITE_REFUSAL.NO_CONVERSATION]: HOSTED_REFUSAL.NOT_FOUND,
  [STORE_WRITE_REFUSAL.BUSY]: HOSTED_REFUSAL.UNAVAILABLE,
  [STORE_WRITE_REFUSAL.MESSAGE_REFUSED]: HOSTED_REFUSAL.INVALID_REQUEST,
} as const;

/**
 * Why a chat message did not land with its line, in the route's words: no
 * Manager's chat the sender reaches names nothing, a reply to no message of
 * it is the request's own fault, and an id another message holds is an
 * outage the same key may retry, which mints another.
 */
const REFUSAL_OF_UNWRITTEN_CHAT = {
  [MANAGER_CHAT_OUTCOME.NO_CHAT]: HOSTED_REFUSAL.NOT_FOUND,
  [MANAGER_CHAT_OUTCOME.NO_THREAD]: HOSTED_REFUSAL.INVALID_REQUEST,
  [MANAGER_CHAT_OUTCOME.ID_TAKEN]: HOSTED_REFUSAL.UNAVAILABLE,
} as const;

/**
 * Whether a message to an agent whose session has not claimed its record
 * opens one: where its Start opened none, as an agent started blank, with
 * neither the description nor a prompt, has none until its first words; or past the
 * grace its first turn may land in, where the session its Start opened never
 * started. Inside the grace a Start's session is still coming up, and a
 * second opened beside it would only lose the record to it, so the developer
 * tries again.
 */
const opensUnclaimed = (agent: Agent) =>
  Effect.map(
    Clock.currentTimeMillis,
    (now) =>
      (agent.descriptionSnapshot === null && agent.prompt === null) ||
      // The Start's grace alone, never the agent's status: a booting agent's lines queue before this, and its queue's hand-off must not wait on the boot.
      now - agent.createdAt.getTime() > STARTING_GRACE_MILLIS,
  );

/** A runtime the client never reached reads as an outage, said in the log by its kind alone. */
const unreached = (failure: SessionUnreachable) =>
  Effect.as(
    Effect.logWarning(
      `the agent's runtime could not be reached to message a coding agent: ${describeUnreachable(failure)}`,
    ),
    { outcome: SESSION_SEND_OUTCOME.FAILED, status: HOSTED_HTTP_STATUS.BAD_GATEWAY } as const,
  );

/** What a teammate's mention link names them by where their account is gone. */
const FORMER_MEMBER = "A former member";

/** The line a Manager reads ahead of a person's chat message: who sent it, its id, and the thread it replies in. */
function chatHeader(name: string, chat: SteerChat): string {
  const thread = chat.threadRoot === null ? "" : ` in thread ${chat.threadRoot}`;

  return `${name}, message ${chat.id}${thread}:`;
}

/** What a line is handed under: a teammate's label, then a chat message's header, each where it has one. */
function headingOf(label: string | undefined, header: string | undefined): string | undefined {
  const pieces = [label, header].filter((piece) => piece !== undefined);

  return pieces.length === 0 ? undefined : pieces.join("\n");
}

/** The header of the chat message written beside a line handed again, read from the chat as the line's sender reaches it; none for a line of no chat. */
const chatHeaderOfLine = (agent: Agent, line: LostLine) =>
  agent.kind !== AGENT_KIND.MANAGER || line.senderUserId === null
    ? Effect.succeed(undefined)
    : Effect.map(
        readManagerChatMessageOfLine(line.senderUserId, agent.id, line.id),
        Option.match({
          onNone: () => undefined,
          onSome: (message) =>
            chatHeader(message.authorName, { id: message.id, threadRoot: message.threadRoot }),
        }),
      );

/** The sender's name as their account holds it, which a chat message keeps and its header reads; none for a line of no chat. */
const chatAuthorOf = (sender: LineSender, chat: SteerChat | undefined) => {
  if (chat === undefined || sender.kind !== MESSAGE_SENDER.MEMBER) return Effect.succeed(undefined);
  const { userId } = sender;

  return Effect.map(readAccountNames([userId]), (names) => ({
    userId,
    name: names.get(userId) ?? FORMER_MEMBER,
  }));
};

/**
 * The label naming the member who sent the line, by their mention link
 * under the agent's workspace: a teammate's on any agent, and on a Manager
 * its starter's too, since a Manager is a coworker several members talk to,
 * and a line left unnamed reads as whoever spoke last. Nothing for a coding
 * agent's starter, the developer it is told it works for, or any other
 * sender, whose line already says who sent it.
 */
const teammateLabel = (agent: Agent, sender: LineSender) => {
  if (
    sender.kind !== MESSAGE_SENDER.MEMBER ||
    (sender.userId === agent.userId && agent.kind !== AGENT_KIND.MANAGER)
  ) {
    return Effect.succeed(undefined);
  }

  const { userId } = sender;

  return Effect.map(
    Effect.all([readAccountNames([userId]), workspaceStepOf(agent.userId, agent.organizationId)], {
      concurrency: "unbounded",
    }),
    ([names, step]) =>
      senderLabel(
        writtenMention(
          { kind: MENTION_KIND.PERSON, userId },
          names.get(userId) ?? FORMER_MEMBER,
          step,
        ),
      ),
  );
};

/** The turn an ended session settles: the newest, where it still stood queued or running before the harness was asked; none otherwise. */
const runningTurnOf = (agent: Agent) =>
  Effect.map(
    hostedStoreOrUnavailable(latestTurnsOfReached([agent.conversationId])),
    (turns): AgentLatestTurn | undefined => {
      const turn = turns.get(agent.conversationId);

      return turn !== undefined && RUNNING_TURN_STATUSES.has(turn.status) ? turn : undefined;
    },
  );

/**
 * The turn read before the send settled failed for its session's end, now
 * that the harness said it runs the session no more; a write that fails is logged
 * and the refusal stands all the same, since the turn's lease still ends it
 * in time.
 */
const settledEnded = (writer: Effect.Effect<StoreWriter>, agent: Agent, turn: AgentLatestTurn) =>
  Effect.gen(function* () {
    const write = yield* writer;
    const now = yield* Clock.currentTimeMillis;
    yield* settleEndedSessionTurn(
      write,
      { id: turn.id, userId: agent.userId, conversationId: agent.conversationId },
      now,
    );
  }).pipe(
    Effect.catchCause((cause) =>
      Effect.logWarning(
        `the turn of a coding agent whose session ended was not settled: ${causeKind(cause)}`,
      ),
    ),
  );

/**
 * The runtime of an agent the member may write to, read off its routing row,
 * or why they may not: the agent gone, a plan whose policy does not admit
 * them (`writesToAgent`), or an agent on its starter's API key whose starter
 * keeps none for its model now, refused by name and never moved to another
 * payer, since our key pays for no coding agent. Note that one on no harness
 * has ended for good whatever paid for it, which the router refuses it as.
 */
const admittedRuntime = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  agent: Agent,
  routing: Effect.Success<ReturnType<typeof readAgentRouting>>,
) {
  if (Option.isNone(routing)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
  const { runtime, payer } = routing.value;
  yield* agentSpansAnnotated({
    agentId: agent.id,
    userId,
    workspaceId: agent.organizationId,
    repository: agent.repository,
    harness: runtime,
  });

  if (!(yield* hostedStoreOrUnavailable(writesToAgent(userId, agent, routing.value)))) {
    return yield* Effect.fail(HOSTED_REFUSAL.NOT_PERMITTED);
  }

  const missing =
    harnessOf(runtime) === undefined
      ? undefined
      : yield* hostedStoreOrUnavailable(messageCredentialMissing(agent, { payer }));

  if (missing !== undefined) return yield* Effect.fail(credentialMissing(missing));

  return runtime;
});

/** What a hand-over to the agent's harness came to past whether it took the words: why it did not, and whether the session the record named had ended. */
interface HandOverOutcome {
  refused: HostedRefusal | undefined;
  ended: boolean;
}

/**
 * The words handed to the agent's harness, answering whether it took them,
 * and writing into `outcome` why it did not and whether the session the
 * record named had ended. Note that a session that no longer runs, or none
 * at all, is no refusal: the words open a fresh session over the same
 * conversation, which claims its record forward from the one that ended, so
 * no developer has to press Continue.
 */
const handedToHarness = (
  agentSessions: AgentSessions<TypedTurn>,
  sessionId: string | undefined,
  message: SessionMessage<TypedTurn>,
  outcome: HandOverOutcome,
) =>
  Effect.gen(function* () {
    if (sessionId !== undefined) {
      const sent = yield* agentSessions
        .send(sessionId, message)
        .pipe(Effect.catchTag("SessionUnreachable", unreached));

      if (sent.outcome === SESSION_SEND_OUTCOME.ACCEPTED) return true;

      if (sent.outcome === SESSION_SEND_OUTCOME.FAILED) {
        outcome.refused = failedCallRefusal(sent);

        return false;
      }

      if (sent.outcome !== SESSION_SEND_OUTCOME.RETIRED) {
        outcome.refused = REFUSAL_OF_SEND_OUTCOME[sent.outcome];

        return false;
      }

      outcome.ended = true;
    }

    const opened = yield* agentSessions
      .open(message)
      .pipe(Effect.catchTag("SessionUnreachable", unreached));

    // Note that the open claims the fresh session's record before it answers accepted, still under the
    // conversation's dispatch claim (`runner-sessions.ts`), because a message sent in between would read
    // the ended session, open a second fresh one, and the newer claim would refuse the first, words and all.
    if (opened.outcome !== SESSION_SEND_OUTCOME.ACCEPTED) {
      outcome.refused = failedCallRefusal(opened);

      return false;
    }

    return true;
  });

/**
 * The agent's task as the sender reads it, none where they reach it no
 * longer; an agent on no task holds none, and is held by its own read.
 */
const heldTaskOf = (userId: string, agent: Agent) =>
  agent.taskId === null
    ? Effect.succeed(Option.some<Task | undefined>(undefined))
    : readTaskDescription(userId, agent.taskId);

/**
 * Why the agent takes no message now, read again as the hand-over runs:
 * its task out of the sender's reach, the agent archived or gone, or, for a
 * line handed under a Chief of Staff's member, its sender no longer free to
 * write to it; nothing while it still takes one.
 */
const refusalNow = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  agent: Agent,
  handedFor?: string,
) {
  const { taskId } = agent;

  // Note that a line handed under a Chief of Staff's member is held to what its sender may write on the route it goes by now.
  if (handedFor !== undefined && !(yield* handedSenderWrites(handedFor, agent))) {
    return HOSTED_REFUSAL.NOT_PERMITTED;
  }

  // Note that an agent on no task is held by its own read alone, below.
  if (taskId !== null && !(yield* taskNamesOf(userId, [taskId])).has(taskId)) {
    return HOSTED_REFUSAL.NOT_FOUND;
  }

  const now = yield* readAgent(userId, agent.id);

  return Option.isNone(now) || now.value.archivedAt !== null ? HOSTED_REFUSAL.NOT_FOUND : undefined;
});

/** A steer as its sender's route reads it: what it came to, and the transaction that wrote the line, where this steer wrote it. */
export interface SteerWritten {
  readonly outcome: SteerOutcome;
  readonly txid?: string;
  /** What a line this send wrote found: the runtime that answers the agent and whether a turn of its was running; none for a repeat. */
  readonly sent?: { readonly runtime: ConversationRuntime; readonly turnRunning: boolean };
}

/**
 * The line queued instead of sent where the agent's first launch still
 * boots, answered as queued; none where no boot holds its lines. Note that
 * what the line mentions and whether GitHub reaches the agent are read as
 * the queue hands it on, since the line goes then, as any queued message.
 */
const heldWhileBooting = Effect.fnUntraced(function* (
  userId: string,
  agent: Agent,
  line: SteerLine,
) {
  const queued = yield* hostedStoreOrUnavailable(
    queueWhileBooting(agent.id, userId, queuedLineOf(line)),
  );

  if (Option.isNone(queued)) return undefined;

  return yield* queuedAnswer(queued.value);
});

/**
 * The line queued instead of sent where a switch of the agent to another
 * provider's harness waits on its turn under way (`switch.ts`), so the
 * harness it switches to takes it once that turn ends, as the queue hands it
 * on, and the harness it leaves never hears it; answered as queued.
 */
const heldBehindSwitch = Effect.fnUntraced(function* (
  userId: string,
  agent: Agent,
  line: SteerLine,
) {
  return yield* queuedAnswer(
    yield* hostedStoreOrUnavailable(queueSentLine(agent.id, userId, queuedLineOf(line))),
  );
});

/** A line as the queue keeps it until it goes: its words, files, key, and what carried it, its sender among them. */
function queuedLineOf(line: SteerLine) {
  return {
    id: randomUUID(),
    sendKey: line.clientKey,
    text: line.text,
    attachments: line.attachments,
    line: {
      sender: line.sender,
      ...(line.metadata === undefined ? undefined : { metadata: line.metadata }),
      ...(line.serverWords === undefined ? undefined : { serverWords: line.serverWords }),
      ...(line.mentionWords === undefined ? undefined : { mentionWords: line.mentionWords }),
      ...(line.adopts === undefined ? undefined : { adopts: line.adopts }),
      ...(line.chat === undefined ? undefined : { chat: line.chat }),
    },
  };
}

/** A line the queue took, answered as queued; refused where the queue was full. */
function queuedAnswer(outcome: QueueOutcome) {
  return outcome === QUEUE_OUTCOME.FULL
    ? Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST)
    : Effect.succeed({ outcome: STEER_OUTCOME.QUEUED } satisfies SteerWritten);
}

/** Hands the line to an agent of the account's workspace, as above; every refusal is the hosted vocabulary's, which the route answers as it is. */
export const steerAgent = (
  agentSessions: AgentSessions<TypedTurn>,
  writer: Effect.Effect<StoreWriter>,
  userId: string,
  agent: Agent,
  line: SteerLine,
) =>
  Effect.map(
    steerAgentWritten(agentSessions, writer, userId, agent, line),
    (written) => written.outcome,
  );

/**
 * As `steerAgent`, with the transaction that wrote the line beside what it
 * came to. While the agent's first launch boots its machine, the line, once
 * admitted, waits in the agent's queue as it was sent, its sender, key, and
 * what carried it kept, and goes once the machine is up
 * (`queueWhileBooting`), unless `delivery` hands it on now.
 */
export const steerAgentWritten = /* @__PURE__ */ Effect.fn("web/steerAgent")(function* (
  agentSessions: AgentSessions<TypedTurn>,
  writer: Effect.Effect<StoreWriter>,
  userId: string,
  agent: Agent,
  asked: SteerLine,
  delivery: SteerDelivery = STEER_DELIVERY.HELD_WHILE_BOOTING,
): Effect.fn.Return<
  SteerWritten,
  HostedRefusal,
  DatabaseServices | HttpClient.HttpClient | Sandbox
> {
  // Note that a delegation goes under its newest line's key, so the row it adopts is the line the harness names back as its turn takes it.
  const newest = asked.adopts?.at(-1);
  // A person's own line to a Manager is a message of its chat whichever door sent it, minted here; one minted already, as the chat's own send's, keeps it.
  const minted = asked.chat ?? (yield* chatOfLine(userId, agent, asked));
  const steered = minted === undefined ? asked : { ...asked, chat: minted };
  const line = newest === undefined ? steered : { ...steered, clientKey: newest };

  // An agent on its starter's own GitHub token, or on its starter's Mac, takes words from its starter alone.
  if (!controlsAgent(userId, agent)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_PERMITTED);

  // The line is written in the agent's conversation, which is its starter's whichever member sends it.
  const target = { userId: agent.userId, conversationId: agent.conversationId };
  // A turn past its deadline is reaped first, so the words open a turn of their own rather than
  // joining one nothing runs (`reconcile.ts`).
  yield* reconciledBeforeWrite(agent);

  // Note that the reads a refusal is decided by are made at once beside each other, since none waits on
  // another, and then judged one by one in the order below, so a send refused for two reasons is
  // refused for the same one it always was; a repeat reads them all for nothing, which is rare.
  const read = yield* Effect.all(
    {
      routing: Effect.result(hostedStoreOrUnavailable(readAgentRouting(userId, agent.id))),
      repeated: Effect.result(
        hostedStoreOrUnavailable(
          sentLineStands(agent.userId, agent.conversationId, sentLineId(line.clientKey)),
        ),
      ),
      // The sender reaches the agent, as the routing read holds, and its task too, read as the sender.
      task: Effect.result(hostedStoreOrUnavailable(heldTaskOf(userId, agent))),
      sessionId: Effect.result(hostedStoreOrUnavailable(recordedRuntimeSession(target))),
      // Read before the harness is asked, so an ended session settles the turn it was running and never one begun since.
      running: Effect.result(runningTurnOf(agent)),
      label: Effect.result(hostedStoreOrUnavailable(teammateLabel(agent, line.sender))),
      author: Effect.result(hostedStoreOrUnavailable(chatAuthorOf(line.sender, line.chat))),
    },
    { concurrency: "unbounded" },
  );

  const routing = yield* Effect.fromResult(read.routing);
  const runtime = yield* admittedRuntime(userId, agent, routing);

  // Note that a harness that keeps no goal, as Cursor's, is refused a `/goal` line rather than handed it as words, so the member is told no goal runs.
  if (!runsGoal(runtime) && leadingCommand(line.text)?.name === SLASH_COMMAND.GOAL) {
    return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
  }

  if (yield* Effect.fromResult(read.repeated)) return { outcome: STEER_OUTCOME.REPEATED };

  // A line handed under a Chief of Staff's member is refused before it queues, replays a lost line, or writes, where its sender may
  // not write to it, though a repeat of one delivered reads as the repeat above; asked again under the dispatch claim (`refusalNow`).
  if (
    line.handedFor !== undefined &&
    !(yield* hostedStoreOrUnavailable(handedSenderWrites(line.handedFor, agent)))
  ) {
    return yield* Effect.fail(HOSTED_REFUSAL.NOT_PERMITTED);
  }

  const held = yield* Effect.fromResult(read.task);

  if (Option.isNone(held)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
  const task = held.value;

  // An archived agent names nothing.
  if (agent.archivedAt !== null) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

  if (delivery === STEER_DELIVERY.HELD_WHILE_BOOTING) {
    // Note that a held delegation waits under the send's own key, never its newest line's, because an edit in the
    // queue drops the lines it names, and the edit's words would then find that line's row and go as a repeat.
    const queued = yield* heldWhileBooting(userId, agent, steered);

    if (queued !== undefined) return queued;

    // A Manager's first words wait while its workspace's drive is built, as a Start's first line does (`manager-first-boot.ts`).
    // Note that the words are queued with the boot itself, so no line sent meanwhile goes ahead of them.
    if (
      (yield* Effect.fromResult(read.sessionId)) === undefined &&
      (yield* (yield* ManagerFirstBoot).held(agentSessions, agent, {
        userId,
        ...queuedLineOf(steered),
      }))
    ) {
      return { outcome: STEER_OUTCOME.QUEUED };
    }

    // Note that a switch waiting on the turn under way is read off the routing row this send reads anyway, so a
    // send to an agent never switched reads nothing more; the words wait for the harness it switches to.
    const pending = Option.getOrUndefined(routing)?.pendingSwitch ?? null;

    if (pending !== null && (yield* Effect.fromResult(read.running)) !== undefined) {
      return yield* heldBehindSwitch(userId, agent, steered);
    }
  }

  // The lines the agent's failed turn never took go ahead of the words, whoever sends them, because a line that
  // opens a newer turn would bury them from every later resend (`resendLostLines`). Note that a carry-on's own line
  // opens its turn first and hands them on after itself (`carry-on.ts`), so a turn cut off at every resume never loops.
  if (line.metadata?.channel !== MESSAGE_CHANNEL.CARRY_ON) {
    yield* resendLostLines(agentSessions, writer, userId, agent);
  }

  // What the words mention goes with them: of the task this send read as its sender, and of the agent's workspace.
  // Note that GitHub's line carries a reviewer's words, which mention nothing on the developer's behalf, so it hands no note of what they mention;
  // and another agent's message links its sender to name who said it, so only what else it mentions is noted.
  const reviewers = line.sender.kind === MESSAGE_SENDER.GITHUB;

  const pointed =
    line.mentionWords ??
    (line.metadata?.channel === MESSAGE_CHANNEL.AGENT_MESSAGE
      ? withoutMemberLinks(line.text)
      : line.text);

  const mentionedRead = yield* Effect.result(
    reviewers
      ? Effect.succeed(NO_MENTIONED_READS)
      : hostedStoreOrUnavailable(
          readMentioned(userId, pointed, { task, workspaceId: agent.organizationId }),
        ),
  );

  // Note that a session found unclaimed is read again now that the lost lines went and the mentions were read,
  // because a Start's session may have claimed its record meanwhile, and the stale read would refuse a send it now takes.
  const sessionId =
    (yield* Effect.fromResult(read.sessionId)) ??
    (yield* hostedStoreOrUnavailable(recordedRuntimeSession(target)));

  if (sessionId === undefined && !(yield* opensUnclaimed(agent))) {
    return yield* Effect.fail(HOSTED_REFUSAL.AGENT_NOT_READY);
  }

  const reads = yield* Effect.fromResult(mentionedRead);

  const experiments = reviewers ? undefined : yield* experimentsOnIn(agent);

  const mentioned =
    experiments === undefined
      ? undefined
      : mentionedContext(pointed, task, reads, experiments.computerUseOn);

  const running = yield* Effect.fromResult(read.running);
  const label = yield* Effect.fromResult(read.label);
  const author = yield* Effect.fromResult(read.author);

  // A chat message is written beside its line, and named to the model by a header ahead of its words, under the teammate's label where there is one.
  const chat =
    line.chat === undefined || author === undefined
      ? undefined
      : {
          id: line.chat.id,
          inReplyTo: line.chat.threadRoot,
          agentId: agent.id,
          userId: author.userId,
          authorName: author.name,
          text: line.chat.text,
          inboxMessageId: line.chat.inboxMessageId,
        };

  const heading = headingOf(
    label,
    chat === undefined
      ? undefined
      : chatHeader(chat.authorName, { id: chat.id, threadRoot: chat.inReplyTo }),
  );

  // Each image is kept beside the agent's conversation before the harness is handed it, so the harness is told its id and the
  // row names it; a repeat under the key was answered above, and the same bytes again keep nothing twice.
  const attachments = yield* hostedStoreOrUnavailable(
    keptHandedImages(target, line.attachments ?? []),
  );

  // The harness's refusal is kept beside the dispatch, since the write answers only whether a row landed,
  // and so is whether the session the record named had ended, whose running turn nothing else ends.
  const outcome: HandOverOutcome = { refused: undefined, ended: false };

  const message = {
    conversationId: agent.conversationId,
    turn: SESSION_TURN.TYPED,
    ...(line.metadata?.channel === MESSAGE_CHANNEL.VOICE ? { spoken: true } : undefined),
    message: turnContent(line.text, attachments, mentioned, heading),
    // The line's own id, which a native harness's runner names back as it takes the message.
    lineId: sentLineId(line.clientKey),
  };

  const send = handedToHarness(agentSessions, sessionId, message, outcome);

  // Note that the archive is read again here, under the conversation's dispatch claim, because a plan's
  // archive takes the conversation's row lock the claim was taken under, and reads the line the claim
  // wrote as work under way, so the two never cross.
  const handOver = Effect.flatMap(refusalNow(userId, agent, line.handedFor), (refusal) => {
    if (refusal === undefined) return send;
    outcome.refused = refusal;

    return Effect.succeed(false);
  });

  // The servers the words mention stand for the agent's next turn from just before the harness hears them, and
  // only where the harness took them; a store failure on the way is read as the harness hearing nothing, which writes
  // nothing and is answered as an outage, since what failed may have been before the hand-over.
  const services = yield* Effect.context<DatabaseServices>();

  // Note that another coding agent's line, or GitHub's carrying a reviewer's words, hands no server, and an automation's
  // run hands only what its own prompt mentions, because which servers an agent is handed is its developer's to switch,
  // never another agent's, a reviewer's, or a webhook caller's.
  const servers =
    line.sender.kind === MESSAGE_SENDER.AGENT || reviewers
      ? []
      : mentionedServers(
          line.serverWords ?? line.text,
          task === undefined ? agent.repository : (task.repository ?? null),
        );

  // Note that a native agent's are written before its harness hears the words too, so the turn its runner
  // opens on them takes them: the hand-over runs in no transaction, so the agent's row a launch writes
  // on its own connection is held by nothing meanwhile.
  const dispatch = dispatchMentioningServers(userId, agent.id, servers, handOver).pipe(
    Effect.catchCause((cause) =>
      Effect.as(
        Effect.logWarning(
          `a message mentioning servers was not handed over, its servers unwritten: ${causeKind(cause)}`,
        ),
        false,
      ),
    ),
    Effect.provide(services),
  );

  const written = yield* hostedStoreOrUnavailable(
    Effect.flatMap(writer, (write) =>
      write.writeAwaitingLine(target, { ...line, attachments, mentioned, chat }, dispatch),
    ),
  );

  if (Result.isFailure(written)) {
    const { failure } = written;

    return yield* Effect.fail(
      failure.refusal === STORE_WRITE_REFUSAL.CHAT_REFUSED
        ? REFUSAL_OF_UNWRITTEN_CHAT[failure.chat]
        : REFUSAL_OF_UNWRITTEN_LINE[failure.refusal],
    );
  }

  // The turn the ended session was running is settled whether or not the fresh session took the words.
  if (outcome.ended && running !== undefined) yield* settledEnded(writer, agent, running);

  if (Option.isNone(written.success))
    return yield* Effect.fail(outcome.refused ?? HOSTED_REFUSAL.UNAVAILABLE);
  const { txid, effect, id } = written.success.value;

  // The words the fresh session took joined the ended session's turn as they were written, and await a turn of their own now.
  if (outcome.ended && running !== undefined) {
    yield* hostedStoreOrUnavailable(
      Effect.flatMap(writer, (write) => write.requeueLine(target, id)),
    );
  }

  // A send that raced another under its key found the line standing under the lock, so it sent nothing new.
  const sent =
    effect === STORE_WRITE_EFFECT.WRITTEN
      ? { sent: { runtime, turnRunning: running?.status === TURN_STATUS.RUNNING } }
      : undefined;

  return txid === undefined
    ? { outcome: STEER_OUTCOME.SENT, ...sent }
    : { outcome: STEER_OUTCOME.SENT, txid, ...sent };
});

/**
 * The agent a member's words are about to reach, as `read` reads it under
 * the member: brought back first where it stands archived, from the very
 * archive read (`unarchiveAgentFrom`), as the Archive agent menu's undo
 * brings it back, so a member who writes to an archived agent, from Slack
 * or on one of its inbox threads, reopens it as a chat tool reopens a
 * conversation; nothing where it is gone. Note that it is read again after
 * and answered as it then stands, because one brought back by someone else
 * meanwhile takes the words too, and one archived again since takes none,
 * which the steer refuses. Only a member's own words bring an agent back:
 * a tool's, GitHub's, and an automation's are refused.
 */
export const agentTakingMessage = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  agentId: string,
  read: (userId: string, agentId: string) => AgentStoreEffect<Option.Option<Agent>>,
) {
  const agent = yield* read(userId, agentId);

  if (Option.isNone(agent) || agent.value.archivedAt === null) return agent;
  yield* unarchiveAgentFrom(userId, agentId, agent.value.archivedAt);

  return yield* read(userId, agentId);
});

/**
 * A file of a lost line as its harness is handed it again: its bytes from
 * the row, or for an image kept beside the conversation, whose row carries
 * none, from the kept picture; nothing where those are gone.
 */
const handedFileOf = (conversationId: string, file: LineFileRead) =>
  Effect.gen(function* () {
    const { name, mediaType, kept } = file;

    if (file.data !== undefined) return [{ name, mediaType, data: file.data, kept }];

    if (kept === undefined || !("id" in kept)) return [];
    const picture = yield* readConversationPictureBytes(conversationId, kept.id);

    return Option.isNone(picture)
      ? []
      : [{ name, mediaType, data: Buffer.from(picture.value.bytes).toString("base64"), kept }];
  });

/**
 * A lost line as its harness is handed it again, as `steerAgentWritten`
 * handed it first: its words, what it mentioned as it stood then, its files,
 * and a teammate's label where a teammate sent it, under the id its row
 * keeps, which the runner names back as it takes it.
 */
const lostLineMessage = (target: ConversationTarget, agent: Agent, line: LostLine) =>
  Effect.gen(function* () {
    const read = lineRead(line.parts);

    const files = yield* Effect.forEach(read.files, (file) =>
      handedFileOf(target.conversationId, file),
    );

    const label =
      line.sender === MESSAGE_SENDER.MEMBER && line.senderUserId !== null
        ? yield* teammateLabel(agent, { kind: MESSAGE_SENDER.MEMBER, userId: line.senderUserId })
        : undefined;

    // A chat message's header is read again from the chat, so the Manager reads the same id however often its line is handed.
    const heading = headingOf(label, yield* chatHeaderOfLine(agent, line));

    const message: SessionMessage<TypedTurn> = {
      conversationId: target.conversationId,
      turn: SESSION_TURN.TYPED,
      // Note that a row's metadata may be a runtime note, which names no channel.
      ...(line.metadata !== null &&
      "channel" in line.metadata &&
      line.metadata.channel === MESSAGE_CHANNEL.VOICE
        ? { spoken: true }
        : undefined),
      message: turnContent(read.text, files.flat(), read.mentioned, heading),
      lineId: line.clientId,
    };

    return message;
  });

/**
 * Whether every member who sent one of the lines given may still write to
 * the agent (`writesToAgent`), as its next launch may spend. A line of no
 * member's, as the app's or an automation's, was admitted by its steer and
 * names no member to ask again.
 */
const sentByWriters = (
  agent: Agent,
  routing: Option.Option.Value<Effect.Success<ReturnType<typeof readAgentRouting>>>,
  lines: readonly LostLine[],
) =>
  Effect.forEach(lines, (each) =>
    each.sender === MESSAGE_SENDER.MEMBER && each.senderUserId !== null
      ? writesToAgent(each.senderUserId, agent, routing)
      : Effect.succeed(true),
  ).pipe(Effect.map((admitted) => admitted.every(Boolean)));

/**
 * A turn its plan's limit cut short handed on to a launch on the next
 * payer, acting for the agent's starter as every native call does: the line
 * that opened it (`turnOpeningLine`) handed again as it was first
 * (`lostLineMessage`), to a runner launched afresh in the session the
 * conversation's record names (`NativeSessions`' `retry`), whose launch
 * chooses its payer anew. The line keeps its client id, so the turn its
 * runner opens it in takes no row of it again, and the conversation shows
 * it once. The lines sent to the turn that no runner took, as a message
 * another agent sent while the limit held the turn, are handed on after it,
 * in the order they were written (`turnWaitingLines`), so none is lost with
 * the runner that ended. Nothing it reads is the ended launch's, so it may
 * run long after that launch ended. An agent gone or on no harness, a session that never
 * claimed its record, a function that cannot reach the harness, and a turn
 * that took no line hand nothing on; answers whether the line went. A turn
 * whose launch could not resume the harness's session (`replayed`) goes on
 * the same way in a fresh session, the lost one let go, handed the agent's
 * steps so far.
 */
export const turnRetried = /* @__PURE__ */ Effect.fn("web/turnRetried")(function* (
  turn: {
    readonly userId: string;
    readonly conversationId: string;
    readonly turnId: string;
  },
  replayed = false,
) {
  const target = { userId: turn.userId, conversationId: turn.conversationId };
  const agent = yield* readAgentOfConversation(turn.userId, turn.conversationId);

  if (Option.isNone(agent)) return false;
  const routing = yield* readAgentRouting(turn.userId, agent.value.id);
  const runtime = harnessOf(Option.getOrUndefined(routing)?.runtime);

  if (runtime === undefined) return false;
  const native = yield* Effect.serviceOption(NativeAgentSessions);

  const reached = Option.flatMap(native, (service) =>
    service.sessions(runtime, agent.value.userId),
  );

  if (Option.isNone(reached)) return false;
  const sessionId = yield* recordedRuntimeSession(target);

  if (sessionId === undefined || nativeRuntimeOfSession(sessionId) === undefined) return false;
  const line = yield* turnOpeningLine(target, turn.turnId);

  if (Option.isNone(line) || Option.isNone(routing)) return false;

  // Note that the relaunch chooses its payer anew, so a teammate's line the agent's plan no longer admits, as since its starter connected a plan of their own alone, goes no further.
  const lines = [line.value, ...(yield* turnWaitingLines(target, turn.turnId))];

  if (!(yield* sentByWriters(agent.value, routing.value, lines))) return false;
  const message = yield* lostLineMessage(target, agent.value, line.value);
  const sessions = yield* reached.value;
  const sent = yield* sessions.retry(sessionId, message, replayed);

  if (sent.outcome !== SESSION_SEND_OUTCOME.ACCEPTED) return false;
  // Note that a line queued for a runner that reads its lines is the relaunch's already, and sent again under its id is the same row.
  const waiting = yield* turnWaitingLines(target, turn.turnId);

  for (const each of waiting) {
    yield* sessions.send(sessionId, yield* lostLineMessage(target, agent.value, each));
  }

  return true;
});

/** How many turns waiting on a limit's reset one sweep has go on. */
const WAITED_TURNS = { RESUME_LIMIT: 100 } as const;

/**
 * The turns held open for a usage limit's reset whose reset has passed at
 * `now` (`releaseWaitedTurns`), a sweep's worth, answering how many: a
 * running one handed on to a launch as a limited turn's retry is
 * (`turnRetried`), past the sweep's answer, since a launch may take most of
 * a minute; a queued one, whose launch the limit refused, published for its
 * delivery again, unkeyed, since its first publish's id may still be kept.
 * A launch its plan refuses again holds a queued turn once more, and leaves
 * a running one open to its progress deadline, which the sweep's reap then
 * fails it at.
 */
export const resumeWaitedTurns = /* @__PURE__ */ Effect.fn("web/resumeWaitedTurns")(function* (
  now: number,
) {
  const released = yield* releaseWaitedTurns(new Date(now), WAITED_TURNS.RESUME_LIMIT);
  yield* handWaitedTurnsOn(released);

  return released.length;
});

/**
 * Turns whose wait for a limit's reset was cleared handed on as its reset
 * does: a queued turn published for its pickup, and a running one handed to
 * a launch as a limited turn's retry (`turnRetried`), past the answer, since
 * a launch may take most of a minute. Both the sweep, once a reset passes,
 * and a reset credit spent before it (`chatgpt-reset-credits.ts`) hand theirs on so.
 */
export const handWaitedTurnsOn = /* @__PURE__ */ Effect.fnUntraced(function* (
  released: readonly WaitedTurn[],
) {
  const queue = yield* TurnQueue;
  yield* Effect.forEach(
    released,
    (turn) =>
      turn.status === TURN_STATUS.QUEUED
        ? queue.publish(turn, TURN_PUBLISH.UNKEYED)
        : afterResponse(
            "a waited turn's retry",
            turnRetried(turn).pipe(
              Effect.flatMap((went) =>
                went
                  ? Effect.void
                  : Effect.logWarning("a turn past its limit's reset was not retried"),
              ),
              Effect.catch((failure) =>
                Effect.logWarning(`a turn past its limit's reset was not retried: ${failure._tag}`),
              ),
              Effect.annotateLogs({ conversationId: turn.conversationId, turnId: turn.turnId }),
            ),
          ),
    { discard: true },
  );
});

/**
 * The lines of the developer's that the agent's failed turn never took,
 * handed to its harness again in the order they were written, each as it
 * was first handed (`lostLineMessage`), so a launch that failed before its
 * runner read its first message loses none of it: the writer moves each to
 * the end of the transcript as it goes and puts back one the harness did
 * not take (`StoreWriter`'s `resendLostLines`). Each hand-over is admitted
 * as a send is, read as it runs, and only where a line was lost, so a send
 * to an agent that lost none reads nothing past the one read of its lines.
 * Answers how many went; fails with the refusal that stopped one, or as an
 * outage where none was said. A carry-on names the turn it carries on
 * (`cutOff`), whose lines go after its own line, though its line opened a
 * newer turn (`carry-on.ts`).
 */
export const resendLostLines = /* @__PURE__ */ Effect.fn("web/resendLostLines")(function* (
  agentSessions: AgentSessions<TypedTurn>,
  writer: Effect.Effect<StoreWriter>,
  userId: string,
  agent: Agent,
  cutOff?: string,
): Effect.fn.Return<number, HostedRefusal, DatabaseServices> {
  // The member who may not steer the agent resends nothing, and their own words are refused as they go.
  if (!controlsAgent(userId, agent)) return 0;
  const target = { userId: agent.userId, conversationId: agent.conversationId };
  const outcome: HandOverOutcome = { refused: undefined, ended: false };
  const services = yield* Effect.context<DatabaseServices>();

  const dispatch = (line: LostLine) =>
    Effect.gen(function* () {
      const routing = yield* hostedStoreOrUnavailable(readAgentRouting(userId, agent.id));
      yield* admittedRuntime(userId, agent, routing);
      const refusal = yield* hostedStoreOrUnavailable(refusalNow(userId, agent));

      if (refusal !== undefined) return yield* Effect.fail(refusal);
      // Read for each line, because the first line's hand-over may open the session the next is sent to.
      const sessionId = yield* hostedStoreOrUnavailable(recordedRuntimeSession(target));

      if (sessionId === undefined && !(yield* opensUnclaimed(agent))) {
        return yield* Effect.fail(HOSTED_REFUSAL.AGENT_NOT_READY);
      }

      const message = yield* hostedStoreOrUnavailable(lostLineMessage(target, agent, line));

      return yield* handedToHarness(agentSessions, sessionId, message, outcome);
    }).pipe(
      Effect.catch((refusal: HostedRefusal) =>
        Effect.sync(() => {
          outcome.refused = refusal;

          return false;
        }),
      ),
      Effect.catchCause((cause) =>
        Effect.as(
          Effect.logWarning(`a lost line was not handed over again: ${causeKind(cause)}`),
          false,
        ),
      ),
      Effect.provide(services),
    );

  const resent = yield* hostedStoreOrUnavailable(
    Effect.flatMap(writer, (write) => write.resendLostLines(target, dispatch, cutOff)),
  );

  if (Result.isFailure(resent)) {
    return yield* Effect.fail(REFUSAL_OF_UNWRITTEN_LINE[resent.failure.refusal]);
  }

  // Note that a resend stopped with no refusal said, as a hand-over past its deadline, is an outage,
  // because words sent after it would reach the agent ahead of the line it still lost.
  if (resent.success.stopped) {
    return yield* Effect.fail(outcome.refused ?? HOSTED_REFUSAL.UNAVAILABLE);
  }

  return resent.success.taken.length;
});

/**
 * A member's own words to an agent they reach, as their message box sends
 * them: handed over on the sessions the deployment reaches acting for them,
 * written under their name (`MESSAGE_SENDER.MEMBER`), so a teammate's carry
 * their label, and counted under them once the line is written; a repeat
 * under its key is not counted again. The member MCP server's
 * `message_agent` sends the same way. The lines the agent's failed turn
 * never took go ahead of the words, as they do ahead of every sender's
 * (`steerAgentWritten`), so the agent reads them in the order they were
 * sent; a retry, the failed turn's Try again, sends its own words only where
 * none was lost, since the lines are what it asks to send again.
 */
export const steerMemberWords = /* @__PURE__ */ Effect.fn("web/steerMemberWords")(function* (
  writer: Effect.Effect<StoreWriter>,
  userId: string,
  agent: Agent,
  line: Omit<SteerLine, "sender">,
  retry = false,
) {
  const agentSessions = yield* routedSessions<TypedTurn>(userId);

  // A retry asks for the lost lines alone, and sends its own words only where none was lost; every other send hands them on ahead of its words (`steerAgentWritten`).
  if (retry && (yield* resendLostLines(agentSessions, writer, userId, agent)) > 0) {
    const sent: SteerWritten = { outcome: STEER_OUTCOME.SENT };

    return sent;
  }

  const written = yield* steerAgentWritten(agentSessions, writer, userId, agent, {
    ...line,
    sender: { kind: MESSAGE_SENDER.MEMBER, userId },
  });

  // A member who messages one of the task's agents follows the task, or a Manager itself, with their machines on where they did not yet; a repeat wrote nothing new.
  if (written.outcome !== STEER_OUTCOME.REPEATED) yield* followAsMessaged(userId, agent);

  if (written.sent !== undefined) {
    yield* recordServerEvent(
      SERVER_EVENT.MESSAGE_SEND,
      { userId, workspaceId: agent.organizationId },
      {
        runtime: written.sent.runtime,
        machine: agent.machine ?? AGENT_MACHINE.VERCEL,
        agent_kind: agent.kind,
        turn_running: written.sent.turnRunning,
        queued: false,
      },
    );
  }

  return written;
});
