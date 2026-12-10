import { type Agent, agentTaskId, readVisibleAgent } from "@repo/database/models/agent-store";
import {
  claimReplyButtonPress,
  type ReplyButton,
  readAgentStartedByPress,
  readReplyButton,
  releaseReplyButtonPress,
  settleReplyButtonPress,
} from "@repo/database/models/reply-buttons";
import { readAccountNames } from "@repo/database/models/workspace-store";
import type { StoreWriter } from "@repo/database/models/writer";
import { MENTION_KIND } from "@repo/features/mention-link";
import { agentName } from "@repo/features/model-label";
import {
  REPLY_BUTTON_ACTION,
  type ReplyButtonSent,
  type ReplyButtonView,
  suggestionLine,
} from "@repo/features/reply-button-wire";
import { EXPERIMENT } from "@repo/settings";
import { MESSAGE_CHANNEL, type SuggestedBy } from "@repo/wire";
import { DateTime, Effect, Option } from "effect";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedStoreOrUnavailable,
  pathUuid,
} from "../../http/http-effect.js";
import { reachedAgentById } from "../agent-reach.js";
import type { SummaryModelOf } from "../coder-host/replay-summary.js";
import { routedSessions } from "../coder-host/runtime-sessions.js";
import { type StartServices, startRequestedAgent } from "../coder-host/start.js";
import { steerMemberWords } from "../coder-host/steer.js";
import type { TypedTurn } from "../sessions/agent-sessions.js";
import { handedFilesOrNone } from "../uploaded-files.js";
import { experimentOnIn } from "../workspace-experiment-on.js";
import { workspaceStepOf, writtenMention } from "../written-mentions.js";

const namedAgent = (userId: string, agentId: string | null) =>
  Effect.gen(function* () {
    if (agentId === null) return null;
    const agent = yield* hostedStoreOrUnavailable(readVisibleAgent(userId, agentId));

    return Option.match(agent, {
      onNone: () => null,
      onSome: (found: Agent) => ({
        id: found.id,
        taskId: agentTaskId(found),
        title: agentName(found),
      }),
    });
  });

const viewOf = (userId: string, button: ReplyButton, made: Agent) =>
  Effect.gen(function* () {
    const { action } = button;

    const sendTo =
      action.kind === REPLY_BUTTON_ACTION.SEND ? yield* namedAgent(userId, action.agentId) : null;

    const by =
      button.pressedBy === null
        ? new Map<string, string>()
        : yield* hostedStoreOrUnavailable(readAccountNames([button.pressedBy]));

    const pressed =
      button.pressedAt === null
        ? null
        : {
            at: button.pressedAt.getTime(),
            by: button.pressedBy === null ? null : (by.get(button.pressedBy) ?? null),
            byReader: button.pressedBy === userId,
            agent: yield* namedAgent(userId, button.reachedAgentId),
          };

    const view: ReplyButtonView = {
      id: button.id,
      agentId: button.agentId,
      label: button.label,
      action,
      repository: made.repository,
      sendTo,
      pressed,
    };

    return view;
  });

const reachedButton = (userId: string, agentId: string, buttonId: string) =>
  Effect.gen(function* () {
    const { agent } = yield* reachedAgentById(userId, agentId);
    const id = yield* pathUuid(buttonId);
    const read = yield* hostedStoreOrUnavailable(readReplyButton(userId, id));

    if (Option.isNone(read) || read.value.agentId !== agent.id) {
      return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
    }

    if (!(yield* experimentOnIn(read.value.organizationId, EXPERIMENT.REPLY_BUTTONS))) {
      return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
    }

    return { button: read.value, agent };
  });

export const readReplyButtonView = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  agentId: string,
  buttonId: string,
) {
  const { button, agent } = yield* reachedButton(userId, agentId, buttonId);

  return yield* viewOf(userId, button, agent);
});

function sentFits(button: ReplyButton, sent: ReplyButtonSent): boolean {
  const { title, branch, model, effort, disabledServers, runsOn, permissionMode } = sent;

  if (button.action.kind === REPLY_BUTTON_ACTION.SEND) {
    return [title, branch, model, effort, disabledServers, runsOn, permissionMode].every(
      (each) => each === undefined,
    );
  }

  return (model === undefined) === (effort === undefined);
}

const runPressed = (
  writer: Effect.Effect<StoreWriter>,
  userId: string,
  button: ReplyButton,
  made: Agent,
  sent: ReplyButtonSent,
  summaryModel: SummaryModelOf,
): Effect.Effect<string, HostedRefusal, StartServices> =>
  Effect.gen(function* () {
    const { action } = button;
    const step = yield* hostedStoreOrUnavailable(workspaceStepOf(userId, made.organizationId));
    const name = agentName(made);
    const mention = writtenMention({ kind: MENTION_KIND.AGENT, agentId: made.id }, name, step);
    const words = suggestionLine(mention, sent.words);
    const suggestedBy: SuggestedBy = { agent_id: made.id, name, button_id: button.id };
    const files = sent.attachments === undefined ? undefined : { attachments: sent.attachments };

    if (action.kind === REPLY_BUTTON_ACTION.SEND) {
      const { agent } = yield* reachedAgentById(userId, action.agentId);
      const target = { userId: agent.userId, conversationId: agent.conversationId };
      const handed = yield* handedFilesOrNone(userId, target, sent.attachments);

      yield* steerMemberWords(writer, userId, agent, {
        text: words,
        clientKey: button.id,
        ...(handed === undefined ? undefined : { attachments: handed }),
        metadata: { channel: MESSAGE_CHANNEL.SUGGESTION, suggested_by: suggestedBy },
      });

      return agent.id;
    }

    const already = yield* hostedStoreOrUnavailable(
      readAgentStartedByPress(button.id, button.taskId),
    );

    if (already !== undefined) return already;

    const started = yield* startRequestedAgent(
      routedSessions<TypedTurn>(userId),
      userId,
      { taskId: button.taskId },
      {
        idempotencyKey: button.id,
        prompt: words,
        ...files,
        ...(sent.title === undefined ? undefined : { title: sent.title }),
        ...(sent.branch === undefined ? undefined : { branch: sent.branch }),
        ...(sent.model === undefined || sent.effort === undefined
          ? undefined
          : { model: sent.model, effort: sent.effort }),
        ...(sent.disabledServers === undefined
          ? undefined
          : { disabledServers: sent.disabledServers }),
        ...(sent.runsOn === undefined ? undefined : { runsOn: sent.runsOn }),
        ...(sent.permissionMode === undefined
          ? undefined
          : { permissionMode: sent.permissionMode }),
      },
      summaryModel,
      undefined,
      undefined,
      suggestedBy,
    );

    return started.agent.id;
  });

export const pressReplyButton = /* @__PURE__ */ Effect.fnUntraced(function* (
  writer: Effect.Effect<StoreWriter>,
  userId: string,
  agentId: string,
  buttonId: string,
  sent: ReplyButtonSent,
  summaryModel: SummaryModelOf,
) {
  const { button, agent } = yield* reachedButton(userId, agentId, buttonId);

  if (!sentFits(button, sent)) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
  const now = yield* DateTime.nowAsDate;
  const claimed = yield* hostedStoreOrUnavailable(claimReplyButtonPress(button.id, userId, now));

  if (claimed !== undefined) {
    const reached = yield* runPressed(writer, userId, button, agent, sent, summaryModel).pipe(
      Effect.tapError(() =>
        hostedStoreOrUnavailable(releaseReplyButtonPress(button.id, claimed)).pipe(Effect.ignore),
      ),
    );

    yield* hostedStoreOrUnavailable(settleReplyButtonPress(button.id, userId, reached, now));
  }

  const settled = yield* hostedStoreOrUnavailable(readReplyButton(userId, button.id));

  return yield* viewOf(
    userId,
    Option.getOrElse(settled, () => button),
    agent,
  );
});
