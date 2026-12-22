import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { agentBootOf } from "@repo/database/models/agent-boot-store";
import {
  claimQueuedMessage,
  editQueuedMessage,
  holdQueuedMessage,
  QUEUE_OUTCOME,
  type QueuedMessageRow,
  queueAgentMessage,
  readAgentQueue,
  releaseQueuedMessage,
  reorderAgentQueue,
  resumeAgentQueue,
  takeQueuedMessage,
} from "@repo/database/models/agent-queue-store";
import type { Agent } from "@repo/database/models/agent-store";
import { deleteQueuedSendQuotes } from "@repo/database/models/message-quotes";
import type { LineSender } from "@repo/database/models/writer";
import { MESSAGE_SENDER } from "@repo/database/storage-vocabulary";
import { bootHolds } from "@repo/features/agent-boot";
import { type AgentQueueChange, QUEUE_CHANGE } from "@repo/features/agent-wire";
import { DateTime, Effect, Option } from "effect";
import { memberSenderOf } from "../../auth/caller-connection.js";
import { afterResponse } from "../../http/after-response.js";
import { HOSTED_REFUSAL, hostedStoreOrUnavailable } from "../../http/http-effect.js";
import { followAsMessaged } from "../../tasks/task-following.js";
import { handedFilesOrNone } from "../uploaded-files.js";
import { claimNext, sendClaimed, sendQueued } from "./agent-queue.js";
import { wireQueue } from "./agent-queue-page.js";
import { MANAGER_INTRO_KEY } from "./manager-intro-key.js";
import { routedSessions } from "./runtime-sessions.js";
import { spokenLineMetadata } from "./spoken-line.js";
import { STEER_OUTCOME, type SteerChat } from "./steer.js";

const HANDS_ON: ReadonlySet<string> = new Set([
  QUEUE_CHANGE.ADD,
  QUEUE_CHANGE.EDIT,
  QUEUE_CHANGE.REORDER,
  QUEUE_CHANGE.RESUME,
  QUEUE_CHANGE.HOLD,
]);

const INTRO_UNLISTED: ReadonlySet<string> = new Set([MANAGER_INTRO_KEY]);

function queuedLine(
  sender: LineSender,
  body: Parameters<typeof spokenLineMetadata>[0] & {
    readonly lines?: readonly string[] | undefined;
  },
  chat: SteerChat | undefined,
) {
  const metadata = spokenLineMetadata(body);

  if (metadata === undefined) {
    return sender.kind === MESSAGE_SENDER.MEMBER && sender.viaClientId !== undefined
      ? { sender }
      : undefined;
  }

  return {
    sender,
    metadata,
    ...(body.lines === undefined ? undefined : { adopts: body.lines }),
    ...(chat === undefined ? undefined : { chat }),
  };
}

const found = <A>(effect: Effect.Effect<Option.Option<A>, StoreFailure, DatabaseServices>) =>
  Effect.flatMap(hostedStoreOrUnavailable(effect), (answer) =>
    Option.isSome(answer) ? Effect.succeed(answer.value) : Effect.fail(HOSTED_REFUSAL.NOT_FOUND),
  );

const applyChange = Effect.fn("web/applyQueueChange")(function* (
  userId: string,
  agent: Agent,
  body: AgentQueueChange,
  chat: SteerChat | undefined,
) {
  const target = { userId: agent.userId, conversationId: agent.conversationId };

  const handed = (files: Parameters<typeof handedFilesOrNone>[2]) =>
    handedFilesOrNone(userId, target, files);

  switch (body.change) {
    case QUEUE_CHANGE.ADD: {
      const attachments = yield* handed(body.attachments);

      const outcome = yield* found(
        queueAgentMessage(userId, agent.id, {
          id: body.id,
          text: body.text,
          attachments,
          line: queuedLine(yield* memberSenderOf(userId), body, chat),
        }),
      );

      if (outcome === QUEUE_OUTCOME.FULL) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);

      if (outcome === QUEUE_OUTCOME.QUEUED) yield* followAsMessaged(userId, agent);

      return;
    }

    case QUEUE_CHANGE.EDIT: {
      const attachments = yield* handed(body.attachments);

      yield* hostedStoreOrUnavailable(deleteQueuedSendQuotes(agent.id, body.messageId));

      if (
        !(yield* found(editQueuedMessage(userId, agent.id, body.messageId, body.text, attachments)))
      ) {
        return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
      }

      return;
    }

    case QUEUE_CHANGE.DELETE:
      yield* hostedStoreOrUnavailable(deleteQueuedSendQuotes(agent.id, body.messageId));

      if (Option.isNone(yield* found(takeQueuedMessage(userId, agent.id, body.messageId)))) {
        return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
      }

      return;
    case QUEUE_CHANGE.HOLD:
      if (!(yield* found(holdQueuedMessage(userId, agent.id, body.messageId, body.held)))) {
        return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
      }

      return;
    case QUEUE_CHANGE.STEER: {
      const boot = yield* hostedStoreOrUnavailable(agentBootOf(agent.id));

      if (bootHolds(Option.getOrUndefined(boot)?.phase)) {
        return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
      }

      const attachments = yield* handed(body.attachments);

      const claimed = yield* found(
        claimQueuedMessage(
          userId,
          agent.id,
          body.messageId,
          body.text === undefined ? undefined : { text: body.text, attachments },
        ),
      );

      if (Option.isNone(claimed)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
      const message = claimed.value;

      const outcome = yield* sendQueued(routedSessions, agent, message).pipe(
        Effect.tapError(() => hostedStoreOrUnavailable(releaseQueuedMessage(agent.id, message))),
      );

      return outcome === STEER_OUTCOME.SENT;
    }

    case QUEUE_CHANGE.REORDER:
      if (!(yield* found(reorderAgentQueue(userId, agent.id, body.order, INTRO_UNLISTED)))) {
        return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
      }

      return;
    case QUEUE_CHANGE.RESUME:
      yield* found(resumeAgentQueue(userId, agent.id));

      return;
    default:
      return yield* Effect.die(`unhandled queue change: ${JSON.stringify(body satisfies never)}`);
  }
});

export const changedAgentQueue = Effect.fn("web/changeAgentQueue")(function* (
  userId: string,
  agent: Agent,
  body: AgentQueueChange,
  chat?: SteerChat,
) {
  const steered = yield* applyChange(userId, agent, body, chat);

  const claimed = HANDS_ON.has(body.change)
    ? yield* claimNext(agent)
    : Option.none<QueuedMessageRow>();

  if (Option.isSome(claimed)) {
    yield* afterResponse("agent-queue", sendClaimed(routedSessions, agent, claimed.value));
  }

  const queue = yield* found(readAgentQueue(userId, agent.id));

  return {
    queue: wireQueue(queue, yield* DateTime.nowAsDate),
    handedOn: steered === true || Option.isSome(claimed),
  };
});

export const changeAgentQueue = (
  userId: string,
  agent: Agent,
  body: AgentQueueChange,
  chat?: SteerChat,
) => Effect.map(changedAgentQueue(userId, agent, body, chat), ({ queue }) => queue);
