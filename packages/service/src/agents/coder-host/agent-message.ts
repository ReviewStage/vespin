import { type Agent, readAgentRouting } from "@repo/database/models/agent-store";
import { isWorkspaceMember } from "@repo/database/models/workspace-store";
import { AGENT_TOOL } from "@repo/features/agent-tools";
import {
  AGENT_BOUNDS,
  AGENT_MESSAGE_LEAD,
  AGENT_STATUS,
  agentMessageReplyLine,
  MANAGER_ROLE,
} from "@repo/features/agent-wire";
import { MENTION_KIND } from "@repo/features/mention-link";
import { agentName } from "@repo/features/model-label";
import type { WireRecord } from "@repo/wire";
import { describeWire } from "@repo/wire/effect";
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
import { controlsAgent, writesToAgent } from "../agent-reach.js";
import {
  type AgentCall,
  type AgentToolServices,
  agentToolRejected,
  callerAgent,
  callerTask,
  callerUserId,
  callerWorkspace,
  orStoreRefusal,
} from "../agent-tools.js";
import { workspaceAgentsByIdPrefix, workspaceMessageableAgent } from "../workspace-agents.js";
import { workspaceStepOf, writtenMention } from "../written-mentions.js";
import { agentLineSender, steerAgent } from "./steer.js";

/**
 * agent-message.ts -- `message_agent`: one coding agent's message to another of its workspace, shown in the two agents' transcripts alone.
 *
 * The sender's transcript keeps the call; the other agent's takes the
 * message as a line steered into its session: minted for that agent's
 * starter, whose principal its turn runs under, under the sending agent's
 * name (`MESSAGE_SENDER.AGENT`), marked as an agent message
 * (`MESSAGE_CHANNEL.AGENT_MESSAGE`), so its window draws it as the sender's
 * bubble rather than the developer's, and keyed by the call's own id,
 * so a call run again sends once. Its words open with who sent it, by the
 * sender's mention link, and close with how to answer, by the sender's id,
 * both written here rather than by the model, so the receiving agent reads
 * them as a colleague's word, never the developer's or the app's. The message
 * stands in the two transcripts and nowhere else. It reaches any agent of the sender's
 * workspace, on any task, held to what a steer into it is held to, and
 * another member's Chief of Staff by its whole id, though the sender reads
 * nothing of it (`agentMessageableBy`); one
 * whose starter has left the workspace, one whose task stands done or
 * canceled (`settledTaskRefusal`), an archived one, which only
 * `unarchive_agent` brings back, or the sender itself, takes none.
 */

/**
 * The room the head and the reply line take of a message's bound, which
 * its words leave free, so the line the other agent receives is never
 * longer than one a member could send.
 */
const MESSAGE_FRAME_ROOM_CHARS = 1_000;

/** The fewest of an id's first characters that name an agent by it: the first group of a UUID. */
const MIN_ID_PREFIX_CHARS = 8;

/** How many agents a whole id's near match reads: a lone one beside the sender, and one more to tell several from it. */
const NEAR_MATCH_READ = 3;

/** The most agents an ambiguous prefix's refusal names. */
const MAX_NAMED_MATCHES = 5;

/** An id's start as a model shortens it: its first group in hex, and any more of the UUID after it. */
const ID_PREFIX_PATTERN = /^[0-9a-f]{8}[0-9a-f-]{0,27}$/u;

/** How the call named the agent: by its whole id, or by the start of one. */
const AGENT_ID_ASKED = {
  WHOLE: "whole",
  PREFIX: "prefix",
} as const;

type AgentIdAsked =
  | { readonly kind: typeof AGENT_ID_ASKED.WHOLE; readonly id: string }
  | { readonly kind: typeof AGENT_ID_ASKED.PREFIX; readonly prefix: string };

/** The most characters a message's own words may spell. */
export const MAX_MESSAGE_WORDS_CHARS = AGENT_BOUNDS.MAX_MESSAGE_CHARS - MESSAGE_FRAME_ROOM_CHARS;

/**
 * Why `message_agent` sent nothing, in words the model can act on. Each
 * refusal names one thing wrong and what to do about it: the id and the
 * words are read apart, so a long report is never told to check its id.
 */
export const MESSAGE_AGENT_REFUSAL = {
  UNREADABLE: "Not sent: pass an agentId and a text; nothing else is read.",
  MALFORMED_ID:
    `Not sent: agentId is not an agent's id; pass the id ${AGENT_TOOL.LIST_AGENTS} answered, ` +
    "or the one a message from the agent closed with.",
  EMPTY: "Not sent: the text is empty; say what to tell the agent.",
  /** Claude Code's own messaging tools name their words `message`, which its agents carry here from habit. */
  MESSAGE_KEY: "Not sent: message_agent takes no message; pass what to tell the agent as text.",
  /** The message's own length, so the agent knows how much to cut. */
  TOO_LONG: (length: number) =>
    `Not sent: the text is ${length} characters, over the ${MAX_MESSAGE_WORDS_CHARS} one message ` +
    "may spell; cut it to fit, or send it in parts.",
  SELF: "Not sent: that id is your own; message another agent.",
  /** A member's words reach an agent as their own line, which this tool, one agent's message to another, does not send. */
  NOT_AGENT: "Not sent: only a coding agent messages another agent.",
  NO_AGENT: `Not sent: no agent of your workspace has that id; ${AGENT_TOOL.LIST_AGENTS} names them.`,
  /** A whole id that names no agent, where one agent's id opens the same: most likely a mistyped copy of it. */
  NEAR_AGENT: (near: string) =>
    `Not sent: no agent of your workspace has that id; did you mean ${near}, whose id opens the same? ` +
    "Pass its whole id to message it.",
  /** An id's start that opens more than one agent's id, each named so the caller picks one. */
  AMBIGUOUS: (prefix: string, matches: readonly string[], more: boolean) =>
    `Not sent: ${prefix} opens the id of more than one agent of your workspace: ${matches.join("; ")}` +
    `${more ? "; and more" : ""}. Pass the whole id of the one you mean.`,
  ARCHIVED:
    "Not sent: that agent is archived, so it takes no message and no message brings it back. " +
    `Bring it back first with ${AGENT_TOOL.UNARCHIVE_AGENT} (its agentId), then call again.`,
  STARTER_LEFT:
    "Not sent: the member who started that agent has left your workspace, so nothing reaches it.",
  NOT_PERMITTED:
    "Not sent: that agent runs on its starter's own GitHub token or plan, so only they and their agents can message it.",
  NOT_REACHABLE:
    "Not sent: the GitHub installation connected to the workspace no longer reaches that agent's repository.",
  NOT_READY:
    "Not sent: that agent's session is still coming up; the same message a moment later is taken.",
  RETIRED:
    "Not sent: that agent's session has ended for good, so nothing reaches it; only a new agent goes on from its work, " +
    `which ${AGENT_TOOL.START_AGENT} starts with that agent's id as its from.`,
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

/** The refusal's sentence for each hosted refusal a steer may answer; any other is the service down. */
const REFUSAL_WORDS: ReadonlyMap<string, string> = new Map([
  [HOSTED_API_ERROR.NOT_PERMITTED, MESSAGE_AGENT_REFUSAL.NOT_PERMITTED],
  [HOSTED_API_ERROR.NOT_FOUND, MESSAGE_AGENT_REFUSAL.NO_AGENT],
  [HOSTED_API_ERROR.REPOSITORY_NOT_REACHABLE, MESSAGE_AGENT_REFUSAL.NOT_REACHABLE],
  [HOSTED_API_ERROR.AGENT_NOT_READY, MESSAGE_AGENT_REFUSAL.NOT_READY],
  [HOSTED_API_ERROR.AGENT_RETIRED, MESSAGE_AGENT_REFUSAL.RETIRED],
  [HOSTED_API_ERROR.AGENT_PLAN_SIGNED_OUT, MESSAGE_AGENT_REFUSAL.PLAN_SIGNED_OUT],
  [HOSTED_API_ERROR.AGENT_PLAN_UNREACHABLE, MESSAGE_AGENT_REFUSAL.PLAN_UNREACHABLE],
  [HOSTED_API_ERROR.AGENT_PLAN_LIMIT_REACHED, MESSAGE_AGENT_REFUSAL.PLAN_LIMIT_REACHED],
  [HOSTED_API_ERROR.AGENT_PLAN_INELIGIBLE, MESSAGE_AGENT_REFUSAL.PLAN_INELIGIBLE],
]);

const MESSAGE_AGENT_INPUT = Schema.Struct({
  agentId: describeWire(
    wireUuidSchema,
    `The agent's id, as ${AGENT_TOOL.LIST_AGENTS} answered it or a message from it named it.`,
  ),
  text: describeWire(
    Schema.Trim.check(Schema.isNonEmpty(), Schema.isMaxLength(MAX_MESSAGE_WORDS_CHARS)),
    "What to tell the agent, as a message it reads in its own conversation, short and complete.",
  ),
});

const readAgentId = Schema.decodeUnknownResult(wireUuidSchema);

/** The agent the call names: its whole id, or the start of one of at least its first group; nothing for any other value. */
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

/** An agent as a refusal names it: its whole id and its title. */
function namedAgent(agent: Agent): string {
  return `${agent.id} (${agentName(agent)})`;
}

/**
 * The call's id and words, each read apart so the refusal names the one
 * that failed: a malformed id, empty words, or words over the bound, told
 * with their length.
 */
function readMessage(
  input: UnparsedWireValue,
): Result.Result<{ readonly agentId: AgentIdAsked; readonly text: string }, string> {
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

  return Result.succeed({ agentId: agentId.value, text });
}

/** `message_agent` as a coding agent is offered it: its name, its words, and its input. */
export const MESSAGE_AGENT_TOOL = {
  name: AGENT_TOOL.MESSAGE_AGENT,
  description:
    "Send another agent of your workspace a message, by its id, on any task. It lands in that agent's " +
    "conversation under your name, opening with your mention link and closing with how to answer you, and " +
    "only the two of you see it: a running agent reads it at its next step, and an idle one starts a turn on it; " +
    `an archived agent is refused: bring it back with ${AGENT_TOOL.UNARCHIVE_AGENT} first. An agent whose task is done or canceled is refused, since a tool never ` +
    `reopens a task: move the task with ${AGENT_TOOL.UPDATE_TASK} first. The call answers once its session took it, without waiting for a reply.`,
  inputSchema: MESSAGE_AGENT_INPUT,
} as const;

/** A steer's refusal in the model's words, with when a plan's reached limit resets where the provider said. */
export function messageRefusalWords(refusal: HostedRefusal): string {
  const words = REFUSAL_WORDS.get(refusal.error) ?? MESSAGE_AGENT_REFUSAL.UNAVAILABLE;

  return refusal.resetsAt === undefined
    ? words
    : `${words} It resets at ${new Date(refusal.resetsAt).toISOString()}.`;
}

/**
 * The account the line is handed to the agent under: the sender's, or a
 * Chief of Staff's own member's, since none but that member reads it, so
 * the steer's reads of it as the sender's would find no agent. Note that
 * the line is written in the agent's conversation, its member's, either way.
 */
function handedAs(userId: string, target: Agent): string {
  return target.managerRole === MANAGER_ROLE.CHIEF_OF_STAFF ? target.userId : userId;
}

/**
 * Whether the sender may write to an agent the line is handed to under
 * another account (`handedAs`): as a steer would ask it of the sender, its
 * GitHub token and Mac (`controlsAgent`) and the plan it runs on
 * (`writesToAgent`), the plan read as the agent's member, the sender being
 * unable to read the agent at all. So a teammate's message never spends a
 * plan that is its member's alone.
 */
const senderWrites = Effect.fnUntraced(function* (userId: string, target: Agent) {
  if (!controlsAgent(userId, target)) return false;
  const routing = yield* readAgentRouting(target.userId, target.id);

  return Option.isSome(routing) && (yield* writesToAgent(userId, target, routing.value));
});

/** The line the other agent receives: who sent it, by its mention link, the words, and how to answer. */
function messageLine(sender: Agent, senderMention: string, text: string): string {
  const head = `${AGENT_MESSAGE_LEAD} · ${senderMention} to you:`;

  return [head, text, agentMessageReplyLine(sender.id)].join("\n\n");
}

/**
 * The words handed to another agent as the sender's message, as
 * `message_agent` sends them: the line minted for the receiving agent's
 * starter, whose principal its turn runs under, under the sender's name and
 * mention link, keyed by the call's own id, so a call run again sends once.
 */
export const steerAgentMessage = (
  call: AgentCall,
  sender: Agent,
  target: Agent,
  workspaceId: string,
  text: string,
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
        text: messageLine(sender, mention, text),
        clientKey: call.clientKey,
        sender: agentLineSender(sender),
        metadata: { channel: MESSAGE_CHANNEL.AGENT_MESSAGE },
      },
    ).pipe(Effect.result);
  });

/**
 * The agent of the workspace the call names, or why none: a whole id is
 * read as it stands, and where it names none, the refusal names the one
 * agent whose id opens with the same first group, if exactly one does, since
 * a model most often mistypes past it; an id's start names the one agent
 * whose id opens with it, and one that opens several is refused, naming them.
 */
const askedAgent = Effect.fnUntraced(function* (
  userId: string,
  workspaceId: string,
  asked: AgentIdAsked,
  sender: Agent,
) {
  if (asked.kind === AGENT_ID_ASKED.WHOLE) {
    const found = yield* workspaceMessageableAgent(userId, workspaceId, asked.id);

    if (Option.isSome(found)) return Result.succeed(found.value);
    const head = asked.id.slice(0, MIN_ID_PREFIX_CHARS);

    // Note that the sender is never the agent a near match means.
    const near = (yield* workspaceAgentsByIdPrefix(
      userId,
      workspaceId,
      head,
      NEAR_MATCH_READ,
    )).filter((agent) => agent.id !== sender.id);

    const [lone] = near;

    return Result.fail(
      lone !== undefined && near.length === 1
        ? MESSAGE_AGENT_REFUSAL.NEAR_AGENT(namedAgent(lone))
        : MESSAGE_AGENT_REFUSAL.NO_AGENT,
    );
  }

  const { prefix } = asked;

  // One past the names a refusal shows tells it that more stand.
  const matches = yield* workspaceAgentsByIdPrefix(
    userId,
    workspaceId,
    prefix,
    MAX_NAMED_MATCHES + 1,
  );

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

/** One call of `message_agent`: the words handed to another agent of the caller's workspace, or why nothing was sent. */
export function runMessageAgent(
  call: AgentCall,
  input: UnparsedWireValue,
): Effect.Effect<WireRecord, never, AgentToolServices> {
  const asked = readMessage(input);

  if (Result.isFailure(asked)) return Effect.succeed(agentToolRejected(asked.failure));
  const { agentId, text } = asked.success;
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

      // An id's start may name the sender itself, which a whole id was refused for above.
      if (target.id === sender.id) return agentToolRejected(MESSAGE_AGENT_REFUSAL.SELF);

      // An agent runs as its starter, so one whose starter left the workspace hears nothing of it.
      if (!(yield* isWorkspaceMember(target.userId, workspace.value))) {
        return agentToolRejected(MESSAGE_AGENT_REFUSAL.STARTER_LEFT);
      }

      // A turn on a done or canceled task would reopen it unasked, so the caller moves the task itself first.
      const settled = yield* settledTaskRefusal(userId, target.taskId);

      if (Option.isSome(settled)) return agentToolRejected(settled.value);

      // A tool never brings an archived agent back, so the caller unarchives it itself first; one archived meanwhile the steer refuses.
      if (target.archivedAt !== null) return agentToolRejected(MESSAGE_AGENT_REFUSAL.ARCHIVED);

      // Note that a line handed under the agent's member is held to what the sender may write, which the steer then asks of its member.
      if (handedAs(userId, target) !== userId && !(yield* senderWrites(userId, target))) {
        return agentToolRejected(MESSAGE_AGENT_REFUSAL.NOT_PERMITTED);
      }

      const sent = yield* steerAgentMessage(call, sender, target, workspace.value, text);

      if (Result.isFailure(sent)) return agentToolRejected(messageRefusalWords(sent.failure));

      return {
        status: ACTION_RESULT_STATUS.ACCEPTED,
        delivery: sent.success,
        agent: {
          id: target.id,
          title: agentName(target),
          model: target.model,
          status: AGENT_STATUS.RUNNING,
          onYourTask: target.taskId === callerTask(caller),
        },
      };
    }),
  );
}
