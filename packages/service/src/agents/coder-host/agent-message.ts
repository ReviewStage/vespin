import { type Agent, listVisibleAgentsByIdPrefix } from "@repo/database/models/agent-store";
import { isManagerMember, isWorkspaceMember } from "@repo/database/models/workspace-store";
import { AGENT_TOOL } from "@repo/features/agent-tools";
import {
  AGENT_BOUNDS,
  AGENT_MESSAGE_LEAD,
  AGENT_STATUS,
  type AgentAttachment,
  agentMessageReplyLine,
} from "@repo/features/agent-wire";
import { MENTION_KIND } from "@repo/features/mention-link";
import { agentName } from "@repo/features/model-label";
import { isChiefOfStaff } from "@repo/features/workspace-managers-model";
import type { WireRecord } from "@repo/wire";
import { describeWire } from "@repo/wire/effect";
import { sentLineId } from "@repo/wire/host-ids";
import { Effect, Option, Predicate, Result, Schema } from "effect";
import {
  ACTION_RESULT_STATUS,
  HOSTED_API_ERROR,
  isRecord,
  MESSAGE_CHANNEL,
  type UnparsedWireValue,
  wireUuidSchema,
} from "../../core.js";
import type { HostedRefusal } from "../../http/http-effect.js";
import { settledTaskRefusal } from "../../tasks/task-finish.js";
import { handedAs } from "../agent-reach.js";
import {
  type AgentCall,
  type AgentToolServices,
  agentToolRejected,
  callerAgent,
  callerUserId,
  callerWorkspace,
  FROM_MESSAGE_INPUT,
  onYourTaskOf,
  orStoreRefusal,
} from "../agent-tools.js";
import { agentViewer, PUBLIC_READ_ONLY, privateToAnother, writesAgent } from "../answer-reach.js";
import { keepForwardedCopies } from "../message-quotes.js";
import { workspaceMessageableAgent } from "../workspace-agents.js";
import { workspaceStepOf, writtenMention } from "../written-mentions.js";
import { FORK_KEY } from "./fork-key.js";
import {
  forwardedImageRefusalWords,
  forwardedImages,
  forwardedImagesInput,
} from "./forwarded-images.js";
import { FORWARD_INPUT, forwardAsked, readForwards, withForwards } from "./forwarded-messages.js";
import { carriedChatIds, causeOfRelay, type WorkCause } from "./from-message.js";
import { agentLineSender, steerAgent } from "./steer.js";

const MESSAGE_FRAME_ROOM_CHARS = 1_000;

const MIN_ID_PREFIX_CHARS = 8;

const NEAR_MATCH_READ = 3;

const MAX_NAMED_MATCHES = 5;

const ID_PREFIX_PATTERN = /^[0-9a-f]{8}[0-9a-f-]{0,27}$/u;

const AGENT_ID_ASKED = {
  WHOLE: "whole",
  PREFIX: "prefix",
} as const;

type AgentIdAsked =
  | { readonly kind: typeof AGENT_ID_ASKED.WHOLE; readonly id: string }
  | { readonly kind: typeof AGENT_ID_ASKED.PREFIX; readonly prefix: string };

export const MAX_MESSAGE_WORDS_CHARS = AGENT_BOUNDS.MAX_MESSAGE_CHARS - MESSAGE_FRAME_ROOM_CHARS;

export const MESSAGE_AGENT_REFUSAL = {
  UNREADABLE: "Not sent: pass an agentId and a text; nothing else is read.",
  MALFORMED_ID:
    `Not sent: agentId is not an agent's id; pass the id ${AGENT_TOOL.LIST_AGENTS} answered, ` +
    "or the one a message from the agent closed with.",
  EMPTY: "Not sent: the text is empty; say what to tell the agent.",
  MESSAGE_KEY: "Not sent: message_agent takes no message; pass what to tell the agent as text.",
  IMAGES:
    `Not sent: images is a list of at most ${AGENT_BOUNDS.MAX_ATTACHMENTS} attachment ids of pictures ` +
    "in your own conversation, each the whole 36-character id, never a prefix.",
  TOO_LONG: (length: number) =>
    `Not sent: the text is ${length} characters, over the ${MAX_MESSAGE_WORDS_CHARS} one message ` +
    "may spell; cut it to fit, or send it in parts.",
  FROM_MESSAGE:
    'Not sent: fromMessage is the id of a member\'s chat message or automation run, or "none".',
  SELF: "Not sent: that id is your own; message another agent.",
  NOT_AGENT: "Not sent: only a coding agent messages another agent.",
  NO_AGENT: `Not sent: no agent of your workspace has that id; ${AGENT_TOOL.LIST_AGENTS} names them.`,
  NEAR_AGENT: (near: string) =>
    `Not sent: no agent of your workspace has that id; did you mean ${near}, whose id opens the same? ` +
    "Pass its whole id to message it.",
  AMBIGUOUS: (prefix: string, matches: readonly string[], more: boolean) =>
    `Not sent: ${prefix} opens the id of more than one agent of your workspace: ${matches.join("; ")}` +
    `${more ? "; and more" : ""}. Pass the whole id of the one you mean.`,
  ARCHIVED:
    "Not sent: that agent is archived, so it takes no message and no message brings it back. " +
    `Bring it back first with ${AGENT_TOOL.UNARCHIVE_AGENT} (its agentId), then call again.`,
  STARTER_LEFT:
    "Not sent: the member who started that agent has left your workspace, so nothing reaches it.",
  NOT_PERMITTED: "Not sent: the member this message is for is no longer in that agent's workspace.",
  NOT_REACHABLE:
    "Not sent: the GitHub installation connected to the workspace no longer reaches that agent's repository.",
  NOT_READY:
    "Not sent: that agent's session is still coming up; the same message a moment later is taken.",
  RETIRED:
    "Not sent: that agent's session has ended for good, so nothing reaches it; only a new agent goes on from its work, " +
    `which ${AGENT_TOOL.START_AGENT} starts with that agent's id as its from.`,
  CREDENTIAL_MISSING:
    "Not sent: no plan or API key is connected to pay for that agent, so it cannot run until its starter connects one in Settings.",
  API_KEY_UNREADABLE:
    "Not sent: the API key that pays for that agent is saved but cannot be read, so it cannot run until its starter saves it again in Settings.",
  PLAN_SIGNED_OUT:
    "Not sent: the plan that pays for that agent is signed out, so it cannot run until its starter signs in again in Settings.",
  PLAN_UNREACHABLE:
    "Not sent: the provider of the plan that pays for that agent did not answer; the same message in a minute or two may be taken.",
  PLAN_LIMIT_REACHED:
    "Not sent: the plan that pays for that agent has reached its usage limit; it waits until the limit resets.",
  PLAN_INELIGIBLE:
    "Not sent: the plan that pays for that agent is not eligible to run it, its provider said.",
  UNAVAILABLE: "Not sent: the service could not take the message just now.",
} as const;

const ONE_WAY_NOTE =
  `That agent cannot answer you with ${AGENT_TOOL.MESSAGE_AGENT}: your id is out of its reach. ` +
  "Expect no direct reply.";

const REFUSAL_WORDS: ReadonlyMap<string, string> = new Map([
  [HOSTED_API_ERROR.NOT_PERMITTED, MESSAGE_AGENT_REFUSAL.NOT_PERMITTED],
  [HOSTED_API_ERROR.NOT_FOUND, MESSAGE_AGENT_REFUSAL.NO_AGENT],
  [HOSTED_API_ERROR.REPOSITORY_NOT_REACHABLE, MESSAGE_AGENT_REFUSAL.NOT_REACHABLE],
  [HOSTED_API_ERROR.AGENT_NOT_READY, MESSAGE_AGENT_REFUSAL.NOT_READY],
  [HOSTED_API_ERROR.AGENT_RETIRED, MESSAGE_AGENT_REFUSAL.RETIRED],
  [HOSTED_API_ERROR.AGENT_CREDENTIAL_MISSING, MESSAGE_AGENT_REFUSAL.CREDENTIAL_MISSING],
  [HOSTED_API_ERROR.AGENT_API_KEY_UNREADABLE, MESSAGE_AGENT_REFUSAL.API_KEY_UNREADABLE],
  [HOSTED_API_ERROR.AGENT_PLAN_SIGNED_OUT, MESSAGE_AGENT_REFUSAL.PLAN_SIGNED_OUT],
  [HOSTED_API_ERROR.AGENT_PLAN_UNREACHABLE, MESSAGE_AGENT_REFUSAL.PLAN_UNREACHABLE],
  [HOSTED_API_ERROR.AGENT_PLAN_LIMIT_REACHED, MESSAGE_AGENT_REFUSAL.PLAN_LIMIT_REACHED],
  [HOSTED_API_ERROR.AGENT_PLAN_INELIGIBLE, MESSAGE_AGENT_REFUSAL.PLAN_INELIGIBLE],
]);

const MESSAGE_AGENT_INPUT = Schema.Struct({
  agentId: describeWire(
    wireUuidSchema,
    `The agent's id, from ${AGENT_TOOL.LIST_AGENTS} or a message from it.`,
  ),
  text: describeWire(
    Schema.Trim.check(Schema.isNonEmpty(), Schema.isMaxLength(MAX_MESSAGE_WORDS_CHARS)),
    "What to tell it, short and complete.",
  ),
  forward: FORWARD_INPUT,
  images: Schema.optionalKey(forwardedImagesInput("with this message")),
  fromMessage: FROM_MESSAGE_INPUT,
});

const readAgentId = Schema.decodeUnknownResult(wireUuidSchema);

const readImages = Schema.decodeUnknownResult(MESSAGE_AGENT_INPUT.fields.images);

const readFromMessage = Schema.decodeUnknownResult(MESSAGE_AGENT_INPUT.fields.fromMessage);

interface MessageAsked {
  readonly agentId: AgentIdAsked;
  readonly text: string;
  readonly forward: readonly string[];
  readonly images: readonly string[];
  readonly fromMessage: string | undefined;
}

function askedAgentId(value: UnparsedWireValue): Option.Option<AgentIdAsked> {
  const whole = readAgentId(value);

  if (Result.isSuccess(whole))
    return Option.some({ kind: AGENT_ID_ASKED.WHOLE, id: whole.success });

  if (!Predicate.isString(value)) return Option.none();
  const prefix = value.trim().toLowerCase();

  return ID_PREFIX_PATTERN.test(prefix)
    ? Option.some({ kind: AGENT_ID_ASKED.PREFIX, prefix })
    : Option.none();
}

function namedAgent(agent: Agent): string {
  return `${agent.id} (${agentName(agent)})`;
}

function readMessage(input: UnparsedWireValue): Result.Result<MessageAsked, string> {
  if (!isRecord(input)) return Result.fail(MESSAGE_AGENT_REFUSAL.UNREADABLE);

  if (input.message !== undefined) return Result.fail(MESSAGE_AGENT_REFUSAL.MESSAGE_KEY);
  const words = input.text;

  if (!Predicate.isString(words)) return Result.fail(MESSAGE_AGENT_REFUSAL.UNREADABLE);
  const agentId = askedAgentId(input.agentId);

  if (Option.isNone(agentId)) return Result.fail(MESSAGE_AGENT_REFUSAL.MALFORMED_ID);
  const text = words.trim();

  if (text.length === 0) return Result.fail(MESSAGE_AGENT_REFUSAL.EMPTY);

  if (text.length > MAX_MESSAGE_WORDS_CHARS) {
    return Result.fail(MESSAGE_AGENT_REFUSAL.TOO_LONG(text.length));
  }

  const forward = forwardAsked(input.forward);

  if (Result.isFailure(forward)) return Result.fail(forward.failure);

  const images = input.images === undefined ? Result.succeed([]) : readImages(input.images);

  if (Result.isFailure(images)) return Result.fail(MESSAGE_AGENT_REFUSAL.IMAGES);

  const fromMessage =
    input.fromMessage === undefined
      ? Result.succeed(undefined)
      : readFromMessage(input.fromMessage);

  if (Result.isFailure(fromMessage)) return Result.fail(MESSAGE_AGENT_REFUSAL.FROM_MESSAGE);

  return Result.succeed({
    agentId: agentId.value,
    text,
    forward: forward.success,
    images: images.success,
    fromMessage: fromMessage.success,
  });
}

export const MESSAGE_AGENT_TOOL = {
  name: AGENT_TOOL.MESSAGE_AGENT,
  description:
    "Send another agent of your workspace a message, on any task, which only the two of you see. " +
    "A running agent reads it at its next step, an idle one starts a turn on it, and an idle " +
    "Manager first waits 30 seconds, so what reaches it meanwhile is read in the same turn, except from " +
    "the Chief of Staff; the call does not wait for a reply. An archived agent is refused until " +
    `${AGENT_TOOL.UNARCHIVE_AGENT}, and one whose task is done or canceled until ${AGENT_TOOL.UPDATE_TASK} moves the task. ` +
    'Every message wakes its receiver, so never send one that only acknowledges, such as "On it" or "Thanks": ' +
    `react 👍 with ${AGENT_TOOL.REACT_TO_AGENT} instead.`,
  inputSchema: MESSAGE_AGENT_INPUT,
} as const;

export function messageRefusalWords(refusal: HostedRefusal): string {
  const words = REFUSAL_WORDS.get(refusal.error) ?? MESSAGE_AGENT_REFUSAL.UNAVAILABLE;

  return refusal.resetsAt === undefined
    ? words
    : `${words} It resets at ${new Date(refusal.resetsAt).toISOString()}.`;
}

function relayedWords(chatIds: readonly string[]): string {
  return chatIds.length === 0
    ? ""
    : `, relaying member message ${chatIds.join(", ")} (name it as fromMessage),`;
}

function messageLine(
  sender: Agent,
  senderMention: string,
  text: string,
  chatIds: readonly string[],
  answerable: boolean,
): string {
  const head = `${AGENT_MESSAGE_LEAD} · ${senderMention}${relayedWords(chatIds)} to you:`;

  return [head, text, ...(answerable ? [agentMessageReplyLine(sender.id)] : [])].join("\n\n");
}

const steerAgentMessage = (
  call: AgentCall,
  sender: Agent,
  target: Agent,
  workspaceId: string,
  text: string,
  attachments: readonly AgentAttachment[],
  cause: WorkCause,
  answerable: boolean,
) =>
  Effect.gen(function* () {
    const userId = callerUserId(call.caller);
    const step = yield* workspaceStepOf(userId, workspaceId);

    const mention = writtenMention(
      { kind: MENTION_KIND.AGENT, agentId: sender.id },
      agentName(sender),
      step,
    );

    return yield* steerAgent(
      call.agentSessionsAs(target.userId),
      call.writer,
      handedAs(userId, target),
      target,
      {
        text: messageLine(sender, mention, text, carriedChatIds(cause), answerable),
        clientKey: call.clientKey,
        attachments,
        sender: agentLineSender(sender),
        forkKey: FORK_KEY.agent(sender.id),
        metadata: {
          channel: MESSAGE_CHANNEL.AGENT_MESSAGE,
          ...(cause.origins.length === 0
            ? undefined
            : { origins: cause.origins.map((each) => each.originId) }),
        },
        ...(handedAs(userId, target) === userId ? undefined : { handedFor: userId }),
        ...(isChiefOfStaff(sender) ? undefined : { gathers: true }),
      },
    ).pipe(Effect.result);
  });

function hiddenFrom(sender: Agent, target: Agent): boolean {
  return !isChiefOfStaff(target) && privateToAnother(agentViewer(sender), target);
}

const sideRefusal = Effect.fnUntraced(function* (sender: Agent, target: Agent) {
  if (hiddenFrom(sender, target)) return MESSAGE_AGENT_REFUSAL.NO_AGENT;

  const { privateManagerId } = sender;

  if (privateManagerId === null) return undefined;

  if (!isChiefOfStaff(target)) {
    return writesAgent(agentViewer(sender), target) ? undefined : PUBLIC_READ_ONLY;
  }

  return (yield* isManagerMember(target.userId, privateManagerId))
    ? undefined
    : MESSAGE_AGENT_REFUSAL.NO_AGENT;
});

const askedAgent = Effect.fnUntraced(function* (
  userId: string,
  workspaceId: string,
  asked: AgentIdAsked,
  sender: Agent,
) {
  if (asked.kind === AGENT_ID_ASKED.WHOLE) {
    const found = yield* workspaceMessageableAgent(userId, workspaceId, asked.id, sender);

    if (Option.isSome(found)) return Result.succeed(found.value);
    const head = asked.id.slice(0, MIN_ID_PREFIX_CHARS);

    const near = (yield* listVisibleAgentsByIdPrefix(
      userId,
      workspaceId,
      head,
      NEAR_MATCH_READ,
    )).filter((agent) => agent.id !== sender.id && !hiddenFrom(sender, agent));

    const [lone] = near;

    return Result.fail(
      lone !== undefined && near.length === 1
        ? MESSAGE_AGENT_REFUSAL.NEAR_AGENT(namedAgent(lone))
        : MESSAGE_AGENT_REFUSAL.NO_AGENT,
    );
  }

  const { prefix } = asked;

  const matches = (yield* listVisibleAgentsByIdPrefix(
    userId,
    workspaceId,
    prefix,
    MAX_NAMED_MATCHES + 1,
  )).filter((agent) => !hiddenFrom(sender, agent));

  const [only] = matches;

  if (only === undefined) return Result.fail(MESSAGE_AGENT_REFUSAL.NO_AGENT);

  if (matches.length > 1) {
    const named = matches.slice(0, MAX_NAMED_MATCHES).map(namedAgent);

    return Result.fail(
      MESSAGE_AGENT_REFUSAL.AMBIGUOUS(prefix, named, matches.length > MAX_NAMED_MATCHES),
    );
  }

  return Result.succeed(only);
});

export function runMessageAgent(
  call: AgentCall,
  input: UnparsedWireValue,
): Effect.Effect<WireRecord, never, AgentToolServices> {
  const asked = readMessage(input);

  if (Result.isFailure(asked)) return Effect.succeed(agentToolRejected(asked.failure));
  const { agentId, text, forward, images, fromMessage } = asked.success;
  const { caller } = call;
  const sender = callerAgent(caller);

  if (sender === undefined) {
    return Effect.succeed(agentToolRejected(MESSAGE_AGENT_REFUSAL.NOT_AGENT));
  }

  if (agentId.kind === AGENT_ID_ASKED.WHOLE && agentId.id === sender.id) {
    return Effect.succeed(agentToolRejected(MESSAGE_AGENT_REFUSAL.SELF));
  }

  return orStoreRefusal(
    Effect.gen(function* () {
      const userId = callerUserId(caller);
      const workspace = yield* callerWorkspace(caller);

      if (Option.isNone(workspace)) return agentToolRejected(MESSAGE_AGENT_REFUSAL.NO_AGENT);
      const found = yield* askedAgent(userId, workspace.value, agentId, sender);

      if (Result.isFailure(found)) return agentToolRejected(found.failure);
      const target = found.success;

      if (target.id === sender.id) return agentToolRejected(MESSAGE_AGENT_REFUSAL.SELF);
      const shut = yield* sideRefusal(sender, target);

      if (shut !== undefined) return agentToolRejected(shut);

      if (!(yield* isWorkspaceMember(target.userId, workspace.value))) {
        return agentToolRejected(MESSAGE_AGENT_REFUSAL.STARTER_LEFT);
      }

      const settled = yield* settledTaskRefusal(userId, target.taskId);

      if (Option.isSome(settled)) return agentToolRejected(settled.value);

      if (target.archivedAt !== null) return agentToolRejected(MESSAGE_AGENT_REFUSAL.ARCHIVED);

      const forwards = yield* readForwards(sender, forward);

      if (Result.isFailure(forwards)) return agentToolRejected(forwards.failure);

      const attachments = yield* forwardedImages(
        { userId, organizationId: workspace.value, conversationId: sender.conversationId },
        images,
      );

      if (Result.isFailure(attachments)) {
        return agentToolRejected(`Not sent: ${forwardedImageRefusalWords(attachments.failure)}`);
      }

      const cause = yield* causeOfRelay(sender, fromMessage);

      if (Result.isFailure(cause)) return agentToolRejected(`Not sent: ${cause.failure}`);

      const answerable =
        Option.isSome(
          yield* workspaceMessageableAgent(target.userId, workspace.value, sender.id, target),
        ) && (yield* sideRefusal(target, sender)) === undefined;

      const sent = yield* steerAgentMessage(
        call,
        sender,
        target,
        workspace.value,
        yield* withForwards(sender, text, forwards.success),
        attachments.success,
        cause.success,
        answerable,
      );

      if (Result.isFailure(sent)) return agentToolRejected(messageRefusalWords(sent.failure));
      const messageId = sentLineId(call.clientKey);
      yield* keepForwardedCopies(agentViewer(sender), target, messageId, forwards.success);

      return {
        status: ACTION_RESULT_STATUS.ACCEPTED,
        delivery: sent.success,
        messageId,
        agent: {
          id: target.id,
          title: agentName(target),
          model: target.model,
          status: AGENT_STATUS.RUNNING,
          ...onYourTaskOf(caller, target.taskId),
        },
        ...(answerable ? undefined : { note: ONE_WAY_NOTE }),
      };
    }),
  );
}
