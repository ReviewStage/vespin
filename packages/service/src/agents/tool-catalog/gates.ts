import type { DatabaseServices } from "@repo/database/core/query";
import {
  type Agent,
  type AgentStoreEffect,
  hasRepository,
  readAgent,
  readAgentOfConversation,
} from "@repo/database/models/agent-store";
import { slackBotHeld } from "@repo/database/models/slack-installation-store";
import { AGENT_KIND, AGENT_MACHINE } from "@repo/features/agent-wire";
import { Effect, Option } from "effect";
import { logStoreFailure } from "../../http/store-failure.js";
import { SLACK_REACH_REFUSAL } from "../../slack/slack-reach.js";
import { CODER_REFUSAL } from "../coder-host/bounds.js";
import type { AdmittedConversation } from "../sessions/admitted-conversation.js";
import {
  EXPERIMENT_OFF_REFUSAL,
  type ExperimentsOn,
  experimentsOnIn,
  NO_EXPERIMENT_ON,
} from "../workspace-experiment-on.js";

export const TOOL_GATE = {
  TASK: "task",
  PAGE_OWNER: "page-owner",
  REPOSITORY: "repository",
  SANDBOX: "sandbox",
  REPLY_BUTTONS: "reply-buttons",
  COMPUTER_USE: "computer-use",
  INBOX: "inbox",
  MANAGER: "manager",
  UNMANAGED: "unmanaged",
  SLACK: "slack",
} as const;

export type ToolGate = (typeof TOOL_GATE)[keyof typeof TOOL_GATE];

export const OWN_THREAD_GATES = [TOOL_GATE.INBOX, TOOL_GATE.UNMANAGED] as const;

export function postsThreads(standing: AgentStanding): boolean {
  return OWN_THREAD_GATES.every((gate) => standing.open.has(gate));
}

interface GateFacts {
  readonly experiments: ExperimentsOn;
  readonly startedByManager: boolean;
  readonly slackBotHeld: boolean;
}

interface Gate {
  readonly opens: (agent: Agent, facts: GateFacts) => boolean;
  readonly refusal: string;
}

const NO_TASK_REFUSAL =
  "Not run: you work on no task, and this tool works only for an agent on one.";

export const GATES: Readonly<Record<ToolGate, Gate>> = {
  [TOOL_GATE.TASK]: {
    opens: (agent) => agent.taskId !== null,
    refusal: NO_TASK_REFUSAL,
  },
  [TOOL_GATE.PAGE_OWNER]: {
    opens: (agent) => agent.taskId !== null || agent.kind === AGENT_KIND.MANAGER,
    refusal: NO_TASK_REFUSAL,
  },
  [TOOL_GATE.REPOSITORY]: {
    opens: (agent) => hasRepository(agent),
    refusal: CODER_REFUSAL.NO_REPOSITORY,
  },
  [TOOL_GATE.SANDBOX]: {
    opens: (agent) => agent.machine !== AGENT_MACHINE.DEVICE,
    refusal:
      "Not run: you run on the developer's own machine, where this tool is not offered; do it from your shell instead.",
  },
  [TOOL_GATE.REPLY_BUTTONS]: {
    opens: (_agent, { experiments }) => experiments.replyButtonsOn,
    refusal: EXPERIMENT_OFF_REFUSAL,
  },
  [TOOL_GATE.COMPUTER_USE]: {
    opens: (_agent, { experiments }) => experiments.computerUseOn,
    refusal: EXPERIMENT_OFF_REFUSAL,
  },
  [TOOL_GATE.INBOX]: {
    opens: (_agent, { experiments }) => experiments.inboxOn,
    refusal: EXPERIMENT_OFF_REFUSAL,
  },
  [TOOL_GATE.MANAGER]: {
    opens: (agent) => agent.kind === AGENT_KIND.MANAGER,
    refusal: "Not run: only a Manager has a chat to send to; reach people with your threads.",
  },
  [TOOL_GATE.UNMANAGED]: {
    opens: (_agent, { startedByManager }) => !startedByManager,
    refusal:
      "Not run: a Manager started you, and you reach people through it alone; send questions and reports to it with message_agent.",
  },
  [TOOL_GATE.SLACK]: {
    opens: (_agent, { slackBotHeld }) => slackBotHeld,
    refusal: SLACK_REACH_REFUSAL.NOT_CONNECTED,
  },
};

function startedByManager(agent: Agent): Effect.Effect<boolean, never, DatabaseServices> {
  if (agent.startedByAgentId === null) return Effect.succeed(false);

  return readAgent(agent.userId, agent.startedByAgentId).pipe(
    Effect.map(
      Option.exists(
        (starter) =>
          starter.kind === AGENT_KIND.MANAGER &&
          starter.archivedAt === null &&
          starter.organizationId === agent.organizationId,
      ),
    ),
    Effect.tapError(logStoreFailure),
    Effect.orElseSucceed(() => false),
  );
}

function workspaceSlackBotHeld(agent: Agent): Effect.Effect<boolean, never, DatabaseServices> {
  return slackBotHeld(agent.organizationId).pipe(
    Effect.tapError(logStoreFailure),
    Effect.orElseSucceed(() => false),
  );
}

export interface AgentStanding {
  readonly agent: Option.Option<Agent>;
  readonly open: ReadonlySet<ToolGate>;
  readonly experiments: ExperimentsOn;
}

export function standingOfAgent(
  agent: Option.Option<Agent>,
): Effect.Effect<AgentStanding, never, DatabaseServices> {
  if (Option.isNone(agent)) {
    return Effect.succeed({ agent, open: new Set(), experiments: NO_EXPERIMENT_ON });
  }

  return Effect.map(
    Effect.all(
      [
        experimentsOnIn(agent.value),
        startedByManager(agent.value),
        workspaceSlackBotHeld(agent.value),
      ],
      { concurrency: "unbounded" },
    ),
    ([experiments, managed, slack]) => ({
      agent,
      open: new Set(
        Object.values(TOOL_GATE).filter((gate) =>
          GATES[gate].opens(agent.value, {
            experiments,
            startedByManager: managed,
            slackBotHeld: slack,
          }),
        ),
      ),
      experiments,
    }),
  );
}

export function standingOf(admitted: AdmittedConversation): AgentStoreEffect<AgentStanding> {
  const { userId, conversationId } = admitted.target;

  return Effect.flatMap(readAgentOfConversation(userId, conversationId), standingOfAgent);
}
