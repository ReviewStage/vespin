import { AGENT_TOOL } from "@repo/features/agent-tools";
import {
  AGENT_SENDER,
  AGENT_STATUS,
  type AgentSummary,
  type AgentTranscriptMessage,
} from "@repo/features/agent-wire";
import { MESSAGE_ROLE, type WireRecord } from "@repo/wire";
import type { AppTranscript } from "./app-state.js";

const MINUTE = 60_000;

export const FIXTURE_ORCHESTRATOR_AGENT_ID = "d637f97a-b2e3-4f0c-a7ce-e3f4051627d3";

const TITLE = "Coordinate the invites digest";

const CALLED = {
  INVITES: { id: "5ebf7192-3a6c-4d84-8fac-6b7c8d9eafb5", title: "Build teammate invitations" },
  DIGEST: { id: "6fc08203-4b7d-4e95-90bd-7c8d9eafb0c6", title: "Send the weekly digest" },
} as const;

function toolPart(tool: string, callId: string, input: WireRecord, output: WireRecord): WireRecord {
  return { type: `tool-${tool}`, toolCallId: callId, state: "output-available", input, output };
}

function answeredAgent(agent: { readonly id: string; readonly title: string }): WireRecord {
  return { status: "accepted", agent: { ...agent, onYourTask: false } };
}

const MESSAGE =
  "The digest will count pending invites apart from members.\n\nDoes an invite keep its id when it's resent? The digest keys its count on it.";

const START = {
  PROMPT:
    "Summarize what merged and what is still open this week, and post it to the team's digest.",
  NOTE: "Count pending invites apart from members, as the invitations agent settles them.",
} as const;

export function fixtureOrchestratorAgent(base: AgentSummary): AgentSummary {
  return {
    ...base,
    id: FIXTURE_ORCHESTRATOR_AGENT_ID,
    title: TITLE,
    status: AGENT_STATUS.COMPLETED,
  };
}

export function fixtureOrchestratorTranscript(
  startedAt: number,
  starter: { readonly userId: string; readonly name: string },
): AppTranscript {
  const messages: readonly AgentTranscriptMessage[] = [
    {
      id: "fixture-orchestrator-ask",
      role: MESSAGE_ROLE.USER,
      parts: [
        {
          type: "text",
          text: "Get this week's digest out, and make sure it counts pending invites right.",
        },
      ],
      sentAt: startedAt,
      sentBy: { kind: AGENT_SENDER.MEMBER, userId: starter.userId, name: starter.name },
    },
    {
      id: "fixture-orchestrator-work",
      role: MESSAGE_ROLE.ASSISTANT,
      parts: [
        { type: "step-start" },
        { type: "text", text: "First, where the invitations work stands." },
        toolPart(
          AGENT_TOOL.READ_AGENT,
          "fixture-orchestrator-read",
          { agentId: CALLED.INVITES.id },
          answeredAgent(CALLED.INVITES),
        ),
        { type: "text", text: "It's on resending, so I'll ask it how a resend keeps its id." },
        toolPart(
          AGENT_TOOL.MESSAGE_AGENT,
          "fixture-orchestrator-message",
          { agentId: CALLED.INVITES.id, text: MESSAGE },
          answeredAgent(CALLED.INVITES),
        ),
        { type: "text", text: "Meanwhile an agent can write the digest." },
        toolPart(
          AGENT_TOOL.START_AGENT,
          "fixture-orchestrator-start",
          { taskId: "fixture-digest-task", prompt: START.PROMPT, note: START.NOTE },
          answeredAgent(CALLED.DIGEST),
        ),
        {
          type: "text",
          text: "The digest agent is writing it, and the invitations agent has the question.",
        },
      ],
      startedAt: startedAt + MINUTE,
      finishedAt: startedAt + 3 * MINUTE,
    },
  ];

  return {
    messages,
    cursor: `${messages.length}:0`,
    word: { status: AGENT_STATUS.COMPLETED, runStartedAt: startedAt, title: TITLE, caughtUp: true },
    pages: 1,
  };
}
