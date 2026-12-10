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

export const MANAGER_MAKER = {
  MEMBER: "member",
  MANAGER: "manager",
} as const;

export type ManagerMaker = (typeof MANAGER_MAKER)[keyof typeof MANAGER_MAKER];

const INTRO_NAME = {
  CHIEF_OF_STAFF: "your Chief of Staff",
  UNTITLED: "your new Manager",
} as const;

function introName(agent: Pick<Agent, "managerRole" | "title">): string {
  if (agent.managerRole === MANAGER_ROLE.CHIEF_OF_STAFF) return INTRO_NAME.CHIEF_OF_STAFF;

  const title = agent.title?.trim() ?? "";

  return title === "" ? INTRO_NAME.UNTITLED : title;
}

const KICKOFF_DAYS = 30;

const KICKOFF_SCRIPT = {
  ASK: "What should I own first?",
  READ: "{one line on what you read, with its numbers}",
  CHARGE: "I'll be in charge of {one line on what your instructions have you own}.",
} as const;

function introductionScript(name: string, instructed: boolean): string[] {
  const greeting = `Hi, I'm ${name}.`;

  return [
    "Send exactly these as separate messages in your chat, filling in the braces:",
    ...(instructed ? [greeting, KICKOFF_SCRIPT.CHARGE] : [greeting]),
    `Call \`${AGENT_TOOL.SEND_TO_USER}\` once per line, in this order, each with no ask.`,
  ];
}

function jobScope(agent: Pick<Agent, "managerRole">, instructed: boolean): string[] {
  if (agent.managerRole === MANAGER_ROLE.CHIEF_OF_STAFF) {
    return [
      "Keep each job within what your instructions have you own, and make the first one to look through the user's repositories and set up a team of Managers.",
      "Where the workspace has no history to read, choose the jobs your instructions describe.",
    ];
  }

  if (instructed) {
    return [
      "Keep each job within what your instructions have you own.",
      "Where the workspace has no history to read, choose the jobs your instructions describe.",
    ];
  }

  return [
    "Where the workspace has no history to read, choose jobs most teams hand a Manager first, such as keeping the default branch green, landing stale pull requests, and triaging new issues.",
  ];
}

function kickoffScript(agent: Pick<Agent, "managerRole">, name: string, instructed: boolean) {
  return [
    `Before you write anything, read what this workspace did over the last ${KICKOFF_DAYS} days with the tools you already have: \`${AGENT_TOOL.LIST_AGENTS}\` and \`${AGENT_TOOL.LIST_TASKS}\` for the work its members ran, \`gh\` in its repositories for pull requests and CI runs, and the tools of each integration it connected.`,
    "From it, choose three jobs you could own from today, each a standing responsibility drawn from where work piled up, broke, or waited.",
    ...jobScope(agent, instructed),
    "Then send exactly these as separate messages in your chat, filling in the braces:",
    `Hi, I'm ${name}.`,
    KICKOFF_SCRIPT.READ,
    KICKOFF_SCRIPT.ASK,
    `Call \`${AGENT_TOOL.SEND_TO_USER}\` once per line, in this order. Send the first two with no ask, and the last with a decide ask whose three options are the jobs: each option's label names its job in a few words, and its detail is one line of the evidence you read for it. Recommend none; the member may also answer in their own words.`,
    "Send nothing else: no welcome, and no list of what you can do.",
  ];
}

function managerKickoff(
  agent: Pick<Agent, "managerRole" | "title" | "instructions">,
  maker: ManagerMaker,
): string {
  const instructed = (agent.instructions?.trim() ?? "") !== "";
  const name = introName(agent);

  const script =
    maker === MANAGER_MAKER.MANAGER
      ? introductionScript(name, instructed)
      : kickoffScript(agent, name, instructed);

  return script.join("\n");
}

const introducedManager = /* @__PURE__ */ Effect.fnUntraced(function* (
  agentSessions: Effect.Effect<
    AgentSessions<TypedTurn>,
    HostedRefusal,
    HttpClient.HttpClient | DatabaseServices
  >,
  agentId: string,
  userId: string,
  maker: ManagerMaker,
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
      text: managerKickoff(agent, maker),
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
  maker: ManagerMaker,
) {
  return catchAllButInterrupt(
    Effect.asVoid(introducedManager(agentSessions, agentId, userId, maker)),
    (cause) => Effect.logWarning(`a new Manager's kickoff was not sent: ${causeKind(cause)}`),
  );
}
