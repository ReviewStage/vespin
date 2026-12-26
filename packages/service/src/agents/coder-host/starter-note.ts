import type { Agent } from "@repo/database/models/agent-store";
import { AGENT_TOOL } from "@repo/features/agent-tools";
import { AGENT_KIND } from "@repo/features/agent-wire";
import { agentName } from "@repo/features/model-label";

function agentIntroduction(agent: Agent): string {
  const working = agent.homeRepository === null ? "" : `, working in ${agent.homeRepository}`;

  return `"${agentName(agent)}" (agent id ${agent.id})${working}`;
}

function reportsTo(starter: Agent): string {
  return (
    `Message it with ${AGENT_TOOL.MESSAGE_AGENT}, its agentId ${starter.id}, ` +
    "when you finish, with what you did, what you published, and what you need of it, and whenever " +
    "you need something from it; if your turn fails, it is told." +
    (starter.kind === AGENT_KIND.MANAGER
      ? ` It is a Manager, and you post no threads and send no Slack message: send your questions and reports to it with ${AGENT_TOOL.MESSAGE_AGENT}, and it reaches people for you. ` +
        `To hand it a picture, show the file with ${AGENT_TOOL.SHOW_MEDIA} and put the picture ids it answers in your message, never a sandbox path.`
      : "")
  );
}

function withNote(lead: string, note: string | undefined): string {
  return note === undefined ? lead : `${lead}\n\n${note}`;
}

export function startedByNote(starter: Agent, note: string | undefined): string {
  return withNote(
    `You were started by another agent of your workspace, ${agentIntroduction(starter)}, ` +
      `not by the developer. ${reportsTo(starter)}`,
    note,
  );
}

export function managersAgentNote(manager: Agent, note: string | undefined): string {
  return withNote(
    `The developer started you from the Manager ${agentIntroduction(manager)}, as one of its agents: ` +
      `the task you work on is under it, and it has not read the developer's words above. ${reportsTo(manager)}`,
    note,
  );
}
