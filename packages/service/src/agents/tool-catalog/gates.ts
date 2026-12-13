import type { DatabaseServices } from "@repo/database/core/query";
import {
  type Agent,
  type AgentStoreEffect,
  hasRepository,
  readAgent,
  readAgentOfConversation,
} from "@repo/database/models/agent-store";
import { slackBotHeld } from "@repo/database/models/slack-installation-store";
import { workspaceOf } from "@repo/database/models/workspace-store";
import { AGENT_KIND } from "@repo/features/agent-wire";
import { isChiefOfStaff } from "@repo/features/workspace-managers-model";
import { managesWorkspace } from "@repo/features/workspace-role";
import { SANDBOX_CAPABILITY } from "@repo/sandbox";
import { Effect, Option } from "effect";
import { logStoreFailure } from "../../http/store-failure.js";
import { PageLinks } from "../../pages/page-links.js";
import { SLACK_REACH_REFUSAL } from "../../slack/slack-reach.js";
import { CODER_REFUSAL } from "../coder-host/bounds.js";
import { runsInSandbox, sandboxLacks } from "../machine/in-sandbox.js";
import type { AdmittedConversation } from "../sessions/admitted-conversation.js";
import {
  EXPERIMENT_OFF_REFUSAL,
  type ExperimentsOn,
  experimentsOnIn,
  NO_EXPERIMENT_ON,
} from "../workspace-experiment-on.js";

export const TOOL_GATE = {
  TASK: "task",
  REPOSITORY: "repository",
  SANDBOX: "sandbox",
  REPLY_BUTTONS: "reply-buttons",
  INBOX: "inbox",
  MANAGER: "manager",
  CHIEF_OF_STAFF: "chief-of-staff",
  UNMANAGED: "unmanaged",
  SLACK: "slack",
  SETUP_MANAGER: "setup-manager",
  PREVIEW_LINKS: "preview-links",
} as const;

export const SETUP_NOT_PERMITTED =
  "Not saved: this needs a workspace owner or admin. The member who started you is neither; " +
  "give them what you would save, to save in Settings › Cloud environment.";

export type ToolGate = (typeof TOOL_GATE)[keyof typeof TOOL_GATE];

export const OWN_THREAD_GATES = [TOOL_GATE.INBOX, TOOL_GATE.UNMANAGED] as const;

export function postsThreads(standing: AgentStanding): boolean {
  return OWN_THREAD_GATES.every((gate) => standing.open.has(gate));
}

interface GateFacts {
  readonly experiments: ExperimentsOn;
  readonly startedByManager: boolean;
  readonly slackBotHeld: boolean;
  readonly managesWorkspace: boolean;
  readonly previewLinks: boolean;
}

interface Gate {
  readonly opens: (agent: Agent, facts: GateFacts) => boolean;
  readonly refusal: string;
}

export const GATES: Readonly<Record<ToolGate, Gate>> = {
  [TOOL_GATE.TASK]: {
    opens: (agent) => agent.taskId !== null,
    refusal: "Not run: you work on no task, and this tool works only for an agent on one.",
  },
  [TOOL_GATE.REPOSITORY]: {
    opens: (agent) => hasRepository(agent),
    refusal: CODER_REFUSAL.NO_REPOSITORY,
  },
  [TOOL_GATE.SANDBOX]: {
    opens: (agent) => runsInSandbox(agent),
    refusal:
      "Not run: you run on the developer's own machine, where this tool is not offered; do it from your shell instead.",
  },
  [TOOL_GATE.REPLY_BUTTONS]: {
    opens: (_agent, { experiments }) => experiments.replyButtonsOn,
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
  [TOOL_GATE.CHIEF_OF_STAFF]: {
    opens: (agent) => isChiefOfStaff(agent),
    refusal: "Not run: only a member's Chief of Staff ranks that member's Inbox.",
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
  [TOOL_GATE.SETUP_MANAGER]: {
    opens: (_agent, { managesWorkspace }) => managesWorkspace,
    refusal: SETUP_NOT_PERMITTED,
  },
  [TOOL_GATE.PREVIEW_LINKS]: {
    opens: (agent, { previewLinks }) =>
      previewLinks || sandboxLacks(agent, SANDBOX_CAPABILITY.PORTS),
    refusal: "Not shared: this deployment has no preview links.",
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

function ownerManagesWorkspace(agent: Agent): Effect.Effect<boolean, never, DatabaseServices> {
  return workspaceOf(agent.userId, agent.organizationId).pipe(
    Effect.map(Option.exists(managesWorkspace)),
    Effect.tapError(logStoreFailure),
    Effect.orElseSucceed(() => true),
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
        ownerManagesWorkspace(agent.value),
        Effect.serviceOption(PageLinks),
      ],
      { concurrency: "unbounded" },
    ),
    ([experiments, managed, slack, manages, links]) => ({
      agent,
      open: new Set(
        Object.values(TOOL_GATE).filter((gate) =>
          GATES[gate].opens(agent.value, {
            experiments,
            startedByManager: managed,
            slackBotHeld: slack,
            managesWorkspace: manages,
            previewLinks: Option.exists(links, ({ sandbox }) => sandbox !== undefined),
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
