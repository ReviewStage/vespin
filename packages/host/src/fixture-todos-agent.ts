import { CLAUDE_CODE_TOOL } from "@repo/features/agent-tools";
import {
  AGENT_SENDER,
  AGENT_STATUS,
  type AgentSummary,
  type AgentTranscriptMessage,
} from "@repo/features/agent-wire";
import { MESSAGE_ROLE, type WireRecord } from "@repo/wire";
import type { AppTranscript } from "./app-state.js";

const MINUTE = 60_000;

export const FIXTURE_TODOS_AGENT_ID = "c21c56c4-87a7-470c-b9bb-96008c107766";

const TITLE = "Resend expired invites";

const TASKS = [
  { id: "1", subject: "Mint a fresh link when an invite is resent" },
  { id: "2", subject: "Keep the old link working until the new one is sent" },
  { id: "3", subject: "Count pending invites in the weekly digest" },
] as const;

function claudeCall(tool: string, callId: string, input: WireRecord, output: string): WireRecord {
  return { type: `tool-${tool}`, toolCallId: callId, state: "output-available", input, output };
}

function created(task: (typeof TASKS)[number]): WireRecord {
  return claudeCall(
    CLAUDE_CODE_TOOL.TASK_CREATE,
    `fixture-todos-create-${task.id}`,
    { subject: task.subject, description: task.subject },
    `Task #${task.id} created successfully: ${task.subject}`,
  );
}

function updated(taskId: string, status: string): WireRecord {
  return claudeCall(
    CLAUDE_CODE_TOOL.TASK_UPDATE,
    `fixture-todos-update-${taskId}`,
    { taskId, status },
    `Updated task #${taskId} status`,
  );
}

const WRITTEN = claudeCall(
  CLAUDE_CODE_TOOL.TODO_WRITE,
  "fixture-todos-write",
  {
    todos: [
      {
        content: "Answer an invite to an existing member",
        status: "completed",
        activeForm: "Answering an invite to an existing member",
      },
      {
        content: "Resend an expired invite",
        status: "in_progress",
        activeForm: "Resending an expired invite",
      },
      {
        content: "Count pending invites in the digest",
        status: "pending",
        activeForm: "Counting pending invites in the digest",
      },
      {
        content: "Withdraw an invite from the member list",
        status: "pending",
        activeForm: "Withdrawing an invite from the member list",
      },
    ],
  },
  "Todos have been modified successfully.",
);

export function fixtureTodosAgent(base: AgentSummary): AgentSummary {
  return { ...base, id: FIXTURE_TODOS_AGENT_ID, title: TITLE, status: AGENT_STATUS.RUNNING };
}

export function fixtureTodosTranscript(
  startedAt: number,
  starter: { readonly userId: string; readonly name: string },
): AppTranscript {
  const messages: readonly AgentTranscriptMessage[] = [
    {
      id: "fixture-todos-ask",
      role: MESSAGE_ROLE.USER,
      parts: [{ type: "text", text: "Resend expired invites, and keep a list of what's left." }],
      sentAt: startedAt,
      sentBy: { kind: AGENT_SENDER.MEMBER, userId: starter.userId, name: starter.name },
    },
    {
      id: "fixture-todos-work",
      role: MESSAGE_ROLE.ASSISTANT,
      parts: [
        { type: "step-start" },
        { type: "text", text: "Here's what's left on invites." },
        WRITTEN,
        { type: "text", text: "I'll keep the resend's steps on the task list." },
        ...TASKS.map(created),
        updated("1", "completed"),
        updated("2", "in_progress"),
      ],
      startedAt: startedAt + MINUTE,
    },
  ];

  return {
    messages,
    cursor: `${messages.length}:0`,
    word: { status: AGENT_STATUS.RUNNING, runStartedAt: startedAt, title: TITLE, caughtUp: true },
    pages: 1,
  };
}
