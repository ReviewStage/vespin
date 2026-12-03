import type { DatabaseServices } from "@repo/database/core/query";
import { type Agent, readAgent } from "@repo/database/models/agent-store";
import { latestTurnsOf } from "@repo/database/models/message-reads";
import { APP_LINE_METADATA, storeWriter } from "@repo/database/models/writer";
import { AGENT_TOOL } from "@repo/features/agent-tools";
import { AGENT_KIND, MANAGER_ROLE } from "@repo/features/agent-wire";
import { catchAllButInterrupt, causeKind } from "@repo/runtime/effect";
import { Effect, Option } from "effect";
import type * as HttpClient from "effect/http/HttpClient";
import { type HostedRefusal, hostedStoreOrUnavailable } from "../../http/http-effect.js";
import type { AgentSessions, TypedTurn } from "../sessions/agent-sessions.js";
import { MANAGER_INTRO_KEY } from "./manager-intro-key.js";
import { agentLineSender, STEER_OUTCOME, steerAgent } from "./steer.js";
import { CODER_TOOL_SET } from "./tool-set.js";

const INTRO_NAME = {
  CHIEF_OF_STAFF: "your Chief of Staff",
  UNTITLED: "your new Manager",
} as const;

function introName(agent: Pick<Agent, "managerRole" | "title">): string {
  if (agent.managerRole === MANAGER_ROLE.CHIEF_OF_STAFF) return INTRO_NAME.CHIEF_OF_STAFF;

  const title = agent.title?.trim() ?? "";

  return title === "" ? INTRO_NAME.UNTITLED : title;
}

function managerKickoff(agent: Pick<Agent, "managerRole" | "title" | "instructions">): string {
  const name = introName(agent);
  const instructed = (agent.instructions?.trim() ?? "") !== "";

  const script = instructed
    ? [
        `Hi, I'm ${name}.`,
        "I'll be in charge of {one line on what your instructions have you own}.",
        "How should I get started? I can {suggestion 1}, {suggestion 2}, or {suggestion 3}.",
      ]
    : [`Hi, I'm ${name}.`, "What do you want me to be in charge of?"];

  const closing = instructed
    ? `Call \`${AGENT_TOOL.SEND_TO_USER}\` once per line, in this order. Send the first two with no ask, and the last with a decide ask whose options are its three suggestions, recommending none.`
    : `Call \`${AGENT_TOOL.SEND_TO_USER}\` once per line, in this order, each with no ask.`;

  const firstSuggestion =
    instructed && agent.managerRole === MANAGER_ROLE.CHIEF_OF_STAFF
      ? [
          "For your first suggestion, offer to look through the user's repositories and set up a team of Managers.",
        ]
      : [];

  return [
    "Send exactly these as separate messages in your chat, filling in the braces:",
    ...script,
    closing,
    ...firstSuggestion,
  ].join("\n");
}

const introducedManager = /* @__PURE__ */ Effect.fnUntraced(function* (
  agentSessions: Effect.Effect<
    AgentSessions<TypedTurn>,
    HostedRefusal,
    HttpClient.HttpClient | DatabaseServices
  >,
  agentId: string,
  userId: string,
) {
  const read = yield* hostedStoreOrUnavailable(readAgent(userId, agentId));

  if (Option.isNone(read)) return false;
  const agent = read.value;

  if (agent.kind !== AGENT_KIND.MANAGER || agent.archivedAt !== null || agent.userId !== userId) {
    return false;
  }

  const turns = yield* hostedStoreOrUnavailable(latestTurnsOf(userId, [agent.conversationId]));

  if (turns.size > 0) return false;

  const outcome = yield* Effect.flatMap(agentSessions, (sessions) =>
    steerAgent(sessions, storeWriter({ tools: CODER_TOOL_SET }), userId, agent, {
      text: managerKickoff(agent),
      clientKey: MANAGER_INTRO_KEY,
      sender: agentLineSender(agent),
      metadata: APP_LINE_METADATA,
    }),
  );

  return outcome === STEER_OUTCOME.SENT || outcome === STEER_OUTCOME.QUEUED;
});

export function introduceMadeManager(
  agentSessions: Effect.Effect<
    AgentSessions<TypedTurn>,
    HostedRefusal,
    HttpClient.HttpClient | DatabaseServices
  >,
  agentId: string,
  userId: string,
) {
  return catchAllButInterrupt(
    Effect.asVoid(introducedManager(agentSessions, agentId, userId)),
    (cause) => Effect.logWarning(`a new Manager's kickoff was not sent: ${causeKind(cause)}`),
  );
}
