import type { DatabaseServices } from "@repo/database/core/query";
import { type Agent, readAgent } from "@repo/database/models/agent-store";
import { latestTurnsOf } from "@repo/database/models/message-reads";
import { APP_LINE_METADATA, storeWriter } from "@repo/database/models/writer";
import { AGENT_TOOL } from "@repo/features/agent-tools";
import { AGENT_KIND, MANAGER_ROLE } from "@repo/features/agent-wire";
import { resolvedManagerInstructions } from "@repo/features/manager-templates";
import { catchAllButInterrupt, causeKind } from "@repo/runtime/effect";
import { Effect, Option } from "effect";
import type * as HttpClient from "effect/http/HttpClient";
import { type HostedRefusal, hostedStoreOrUnavailable } from "../../http/http-effect.js";
import type { AgentSessions, TypedTurn } from "../sessions/agent-sessions.js";
import { experimentsOnIn } from "../workspace-experiment-on.js";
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

const KICKOFF_SEND = {
  ASK: "Send the first two with no ask, and the last with a decide ask whose three options are the jobs: each option's label names its job in a few words, and its detail is one line of the evidence you read for it. Recommend none; the member may also answer in their own words.",
  TEXT: "Send each with no ask, the last followed on its own lines by the three jobs, each a few words naming it and one line of the evidence you read for it, then a line inviting the member to pick one or say it in their own words.",
} as const;

const KICKOFF_ANSWER = [
  "When the member who made you answers, picking one of the jobs or naming one in their own words, that job is yours: set yourself up for it in that same turn, without asking first and with no line before these calls. Another member's answer is ordinary chat, not this setup.",
  `Write your own instructions with \`${AGENT_TOOL.UPDATE_AGENT}\` on your own agentId, the whole text, replacing any a template gave you: the job you now own and what stays outside it, how and when you report to the member, and whom you ask when a call is not yours to make.`,
  `Make one standing check for it with \`${AGENT_TOOL.CREATE_AUTOMATION}\`, its runs landing on your own agentId, on a schedule that fits the job, such as every weekday at 10 for a daily sweep, after \`${AGENT_TOOL.LIST_AUTOMATIONS}\` with your agentId shows none already does; give it your own model and effort, personal scope, and no Slack delivery.`,
  `Then reply in one \`${AGENT_TOOL.SEND_TO_USER}\` line naming the job and the check in plain words, as the tools accepted them, such as "I'll check every weekday at 10", and that they can change either in your settings or by telling you, and start the job's first pass at once. Where a call was refused, say what stands and what did not instead.`,
];

function kickoffScript(
  agent: Pick<Agent, "managerRole">,
  name: string,
  instructed: boolean,
  asks: boolean,
) {
  return [
    `Before you write anything, read what this workspace did over the last ${KICKOFF_DAYS} days with the tools you already have: \`gh\` in its repositories for pull requests and CI runs in that window, filtered by date, skipping any repository it cannot read; \`${AGENT_TOOL.LIST_AGENTS}\` and \`${AGENT_TOOL.LIST_TASKS}\` for what its members are working on, which carry no dates, so count nothing from them as recent; and the workspace's issue trackers and error monitors among its integrations, such as Linear or Sentry.`,
    "Never read a member's own mail, files, calendar, or notes for this, and quote nothing private: this chat is read by the workspace.",
    "From it, choose three jobs you could own from today, each a standing responsibility drawn from where work piled up, broke, or waited.",
    ...jobScope(agent, instructed),
    "Then send exactly these as separate messages in your chat, filling in the braces:",
    `Hi, I'm ${name}.`,
    KICKOFF_SCRIPT.READ,
    KICKOFF_SCRIPT.ASK,
    `Call \`${AGENT_TOOL.SEND_TO_USER}\` once per line, in this order. ${asks ? KICKOFF_SEND.ASK : KICKOFF_SEND.TEXT}`,
    "Send nothing else: no welcome, and no list of what you can do.",
    ...KICKOFF_ANSWER,
  ];
}

function managerKickoff(
  agent: Pick<Agent, "kind" | "managerRole" | "managerTemplate" | "title" | "instructions">,
  maker: ManagerMaker,
  asks: boolean,
): string {
  const instructed = (resolvedManagerInstructions(agent)?.trim() ?? "") !== "";
  const name = introName(agent);

  const script =
    maker === MANAGER_MAKER.MANAGER
      ? introductionScript(name, instructed)
      : kickoffScript(agent, name, instructed, asks);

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

  const { inboxOn } = yield* experimentsOnIn(agent);

  const outcome = yield* Effect.flatMap(agentSessions, (sessions) =>
    steerAgent(sessions, storeWriter({ tools: CODER_TOOL_SET }), userId, agent, {
      text: managerKickoff(agent, maker, inboxOn),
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
