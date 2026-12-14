import type { Agent } from "@repo/database/models/agent-store";
import { AGENT_KIND } from "@repo/features/agent-wire";
import { WORKING_STYLE, type WorkingStyle } from "@repo/settings";
import { type AgentStanding, TOOL_GATE } from "../tool-catalog/gates.js";

export const CODER_WORKING_STYLE_LINE = {
  [WORKING_STYLE.CHECK_WITH_ME]:
    "Leave the merge to the developer or your Manager: never merge or arm auto-merge unless they or the repository's instructions (`AGENTS.md`) say to.",
  [WORKING_STYLE.BALANCED]:
    "Arm auto-merge with `gh pr merge --auto` on a pull request with no visible change; for a visible change, share before and after pictures and leave the merge to the developer or your Manager. Where the developer, your Manager, or the repository's instructions (`AGENTS.md`) say otherwise, they win.",
  [WORKING_STYLE.AUTONOMOUS]:
    "Arm auto-merge with `gh pr merge --auto` once a pull request is ready, unless it is a risky change; share before and after pictures of any visible change. Where the developer, your Manager, or the repository's instructions (`AGENTS.md`) say otherwise, they win.",
} as const satisfies Record<WorkingStyle, string>;

export const MANAGER_WORKING_STYLE_LINE = {
  [WORKING_STYLE.CHECK_WITH_ME]:
    "Your working style is Check with me. Start work a member asks for right away; before taking on work nobody asked for, offer it first as an ask. Never merge a pull request or arm auto-merge yourself: bring every pull request to the member as an ask with Approve to merge, with before and after pictures for any change they can see.",
  [WORKING_STYLE.BALANCED]:
    "Your working style is Balanced. Start work a member asks for without checking first; ask before starting only when the request is ambiguous or splits into many tasks, and offer first before taking on work nobody asked for. A pull request with no change a member can see (storage, the service, a refactor, tests, tooling) merges on green with `gh pr merge --auto`, without asking. Bring every change a member can see as an ask with before and after pictures and Approve to merge.",
  [WORKING_STYLE.AUTONOMOUS]:
    "Your working style is Autonomous. Start and finish work without checking in. Every pull request merges on green with `gh pr merge --auto` once its review passes, small visible fixes included; after a visible change merges, post a notice with its before and after pictures and no ask.",
} as const satisfies Record<WorkingStyle, string>;

export const WORKING_STYLE_SAFETY_LINE =
  "Whatever your working style, a product decision, a new design direction, or a risky change (a migration that drops data, a breaking wire change, security, billing or spend, a release) is always an ask. Where the member's instructions, memory, or the repository's instructions (`AGENTS.md`) say otherwise, they win.";

const WORKING_STYLE_CHANGED_LEAD =
  "The developer changed their working style in Settings since your instructions were written. This replaces what your instructions say about it:";

export function workingStyleChangedWords(
  agent: Agent,
  standing: AgentStanding,
  workingStyle: WorkingStyle,
): string | undefined {
  const chats = standing.open.has(TOOL_GATE.MANAGER);
  const publishes = !chats && agent.repository !== null && standing.open.has(TOOL_GATE.REPOSITORY);
  const asks = agent.kind === AGENT_KIND.MANAGER && chats && standing.open.has(TOOL_GATE.INBOX);

  const lines = [
    ...(publishes ? [CODER_WORKING_STYLE_LINE[workingStyle]] : []),
    ...(asks ? [MANAGER_WORKING_STYLE_LINE[workingStyle], WORKING_STYLE_SAFETY_LINE] : []),
  ];

  return lines.length === 0 ? undefined : [WORKING_STYLE_CHANGED_LEAD, ...lines].join(" ");
}
