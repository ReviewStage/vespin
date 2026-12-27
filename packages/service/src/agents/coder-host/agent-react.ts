import {
  newestAgentLineFrom,
  reactAgentMessage,
} from "@repo/database/models/agent-message-reactions";
import { AGENT_TOOL } from "@repo/features/agent-tools";
import type { WireRecord } from "@repo/wire";
import { describeWire } from "@repo/wire/effect";
import { DateTime, Effect, Option, Result, Schema } from "effect";
import { ACTION_RESULT_STATUS, type UnparsedWireValue, wireUuidSchema } from "../../core.js";
import {
  type AgentCall,
  type AgentToolServices,
  agentToolRejected,
  callerAgent,
  orStoreRefusal,
} from "../agent-tools.js";
import { reactionNamed } from "../reaction-emoji.js";

export const REACT_TO_AGENT_REFUSAL = {
  UNREADABLE: "Not reacted: pass an agentId and an emoji name; nothing else is read.",
  NOT_AGENT: "Not reacted: only a coding agent reacts to another agent's message.",
  SELF: "Not reacted: that id is your own; react to a message another agent sent you.",
  NO_EMOJI: (name: string) => `Not reacted: no emoji is named ${name}.`,
  NO_MESSAGE:
    `Not reacted: that agent has sent you no message; react only to one that reached you with ` +
    `${AGENT_TOOL.MESSAGE_AGENT}.`,
} as const;

const REACT_TO_AGENT_INPUT = Schema.Struct({
  agentId: describeWire(wireUuidSchema, "The id of the agent whose message you react to."),
  name: describeWire(
    Schema.Trim.check(Schema.isNonEmpty()),
    "The emoji's Slack name without colons, such as `thumbsup`.",
  ),
  remove: Schema.optionalKey(describeWire(Schema.Boolean, "true to take yours off instead.")),
});

const readReaction = Schema.decodeUnknownResult(REACT_TO_AGENT_INPUT);

export const REACT_TO_AGENT_TOOL = {
  name: AGENT_TOOL.REACT_TO_AGENT,
  description:
    `React with an emoji to the newest message another agent sent you with ${AGENT_TOOL.MESSAGE_AGENT}, ` +
    "which wakes no one. Acknowledge a message that needs no answer with `thumbsup` here, never with a message.",
  inputSchema: REACT_TO_AGENT_INPUT,
} as const;

export function runReactToAgent(
  call: AgentCall,
  input: UnparsedWireValue,
): Effect.Effect<WireRecord, never, AgentToolServices> {
  const read = readReaction(input);

  if (Result.isFailure(read)) {
    return Effect.succeed(agentToolRejected(REACT_TO_AGENT_REFUSAL.UNREADABLE));
  }

  const { agentId, name, remove } = read.success;
  const reactor = callerAgent(call.caller);

  if (reactor === undefined) {
    return Effect.succeed(agentToolRejected(REACT_TO_AGENT_REFUSAL.NOT_AGENT));
  }

  if (agentId === reactor.id) return Effect.succeed(agentToolRejected(REACT_TO_AGENT_REFUSAL.SELF));
  const reaction = reactionNamed(name);

  if (reaction === undefined) {
    return Effect.succeed(agentToolRejected(REACT_TO_AGENT_REFUSAL.NO_EMOJI(name)));
  }

  return orStoreRefusal(
    Effect.gen(function* () {
      const line = yield* newestAgentLineFrom({
        userId: reactor.userId,
        conversationId: reactor.conversationId,
        senderAgentId: agentId,
      });

      if (Option.isNone(line)) return agentToolRejected(REACT_TO_AGENT_REFUSAL.NO_MESSAGE);

      yield* reactAgentMessage({
        senderAgentId: agentId,
        lineId: line.value,
        reactorAgentId: reactor.id,
        kind: reaction.name,
        emoji: reaction.emoji,
        reacted: remove !== true,
        now: yield* DateTime.nowAsDate,
      });

      return { status: ACTION_RESULT_STATUS.ACCEPTED, messageId: line.value };
    }),
  );
}
