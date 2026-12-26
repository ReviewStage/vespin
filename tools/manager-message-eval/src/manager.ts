import type Anthropic from "@anthropic-ai/sdk";
import { RUNNER_HARNESS } from "@repo/agent-runner/protocol";
import type { Agent } from "@repo/database/models/agent-store";
import {
  AGENT_CREDENTIAL_SOURCE,
  AGENT_KIND,
  AGENT_MACHINE,
  CONTEXT_WINDOW,
} from "@repo/features/agent-wire";
import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import { agentCoderInstructions } from "@repo/service/agents/coder-host/instructions";
import { listedTool, loadsFirst, offeredTools } from "@repo/service/agents/tool-catalog/catalog";
import { type AgentStanding, TOOL_GATE } from "@repo/service/agents/tool-catalog/gates";
import type { WorkingStyle } from "@repo/settings";
import { Option } from "effect";

const MANAGER_NAME = "Release";

export const MEMBER_NAME = "Avery Quinn";

export const WORKSPACE = "acme";

const MANAGER: Agent = {
  id: "5b0d4c1e-8f2a-4c3b-9d1e-0a6f7e2b3c4d",
  userId: "eval-member",
  taskId: null,
  organizationId: "eval-workspace",
  automationId: null,
  automationOrigin: null,
  automationRunId: null,
  runAutomationId: null,
  startedFrom: null,
  startedByAgentId: null,
  conversationId: "eval-conversation",
  model: "anthropic/claude-opus-5.5",
  effort: "high",
  contextWindow: CONTEXT_WINDOW.STANDARD,
  descriptionSnapshot: null,
  prompt: null,
  repository: null,
  branch: null,
  homeRepository: null,
  homeBranch: null,
  startBranch: null,
  cwd: null,
  title: MANAGER_NAME,
  archivedAt: null,
  archivedBy: null,
  disabledServers: [],
  author: null,
  githubAccess: GITHUB_ACCESS.APP,
  kind: AGENT_KIND.MANAGER,
  credentialSource: AGENT_CREDENTIAL_SOURCE.OWNER,
  managerRole: null,
  isPrivate: false,
  privateManagerId: null,
  managerTemplate: null,
  instructions: null,
  createdAt: new Date("2026-12-01T15:00:00Z"),
  machine: AGENT_MACHINE.VERCEL,
};

const STANDING: AgentStanding = {
  agent: Option.some(MANAGER),
  open: new Set([
    TOOL_GATE.SANDBOX,
    TOOL_GATE.MANAGER,
    TOOL_GATE.UNMANAGED,
    TOOL_GATE.PREVIEW_LINKS,
  ]),
};

export function managerPrompt(workingStyle: WorkingStyle): string {
  return agentCoderInstructions(MANAGER, {
    authorship: undefined,
    workspace: WORKSPACE,
    developerName: MEMBER_NAME,
    standing: STANDING,
    workingStyle,
    harness: RUNNER_HARNESS.CLAUDE_CODE,
  });
}

export function managerTools(): readonly Anthropic.Tool[] {
  return offeredTools(STANDING)
    .filter((tool) => loadsFirst(tool, STANDING))
    .map((tool) => {
      const listed = listedTool(tool, STANDING);

      return {
        name: tool.name,
        description: listed.description,
        // SAFETY: listedTool emits a JSON Schema object for every tool's input, which is the shape the Messages API reads.
        input_schema: listed.inputSchema as Anthropic.Tool.InputSchema,
      };
    });
}
