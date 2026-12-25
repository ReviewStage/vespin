import { AGENT_TOOL } from "@repo/features/agent-tools";
import {
  AGENT_MESSAGE_LEAD,
  AGENT_SENDER,
  AGENT_STATUS,
  type AgentSummary,
  type AgentTranscriptMessage,
  agentMessageReplyLine,
} from "@repo/features/agent-wire";
import { PAGE_SHOWER, type PageVersion } from "@repo/features/page-wire";
import { MESSAGE_CHANNEL, MESSAGE_ROLE } from "@repo/wire";
import type { AppTranscript } from "./app-state.js";

const MINUTE = 60_000;

export const FIXTURE_FALLBACKS_AGENT_ID = "3b9e6f12-7c4d-4a85-b1e0-9d2c8f4a6e17";

const TITLE = "Tidy the ledger's labels";

const MESSAGING_AGENT = {
  id: "6fc08203-4b7d-4e95-90bd-7c8d9eafb0c6",
  name: "Weekly digest email",
  model: "anthropic/claude-opus-5.5",
};

const WORDS = {
  ASKED: "Tidy the ledger's labels, and show me the settings page once it reads right.",
  DONE: "The labels are tidy, and the export reads them in one place now.",
} as const;

const DEFINITION_ALONE = "[ledger]: https://example.com/ledger";

export const FIXTURE_FALLBACKS_PAGE: PageVersion = {
  id: "c2d4e6f8-0a1b-4c3d-8e5f-6a7b8c9d0e1f",
  title: "Ledger settings",
  version: 1,
  at: Date.parse("2026-10-01T15:04:00Z"),
  shownBy: { kind: PAGE_SHOWER.AGENT, agentId: FIXTURE_FALLBACKS_AGENT_ID },
  html: [
    "<!doctype html><html><head><meta charset='utf-8'><title>Ledger settings</title><style>",
    "body{font:var(--app-text-size) / var(--app-text-leading) var(--app-font-sans);color:var(--app-foreground)}",
    "</style></head><body>",
    "<h1>Ledger settings</h1>",
    "<p>Every label the export reads, now kept in one place.</p>",
    "</body></html>",
  ].join(""),
};

const NEWER_TOOL_STATE = "output-denied";

export function fixtureFallbacksAgent(base: AgentSummary): AgentSummary {
  return { ...base, id: FIXTURE_FALLBACKS_AGENT_ID, title: TITLE, status: AGENT_STATUS.COMPLETED };
}

export function fixtureFallbacksTranscript(
  startedAt: number,
  starter: { readonly userId: string; readonly name: string },
): AppTranscript {
  const messages: readonly AgentTranscriptMessage[] = [
    {
      id: "fixture-fallbacks-asked",
      role: MESSAGE_ROLE.USER,
      parts: [{ type: "text", text: WORDS.ASKED }],
      sentAt: startedAt,
      sentBy: { kind: AGENT_SENDER.MEMBER, userId: starter.userId, name: starter.name },
    },
    {
      id: "fixture-fallbacks-turn",
      role: MESSAGE_ROLE.ASSISTANT,
      parts: [
        { type: "step-start" },
        {
          type: `tool-${AGENT_TOOL.BASH}`,
          toolCallId: "fixture-fallbacks-denied",
          state: NEWER_TOOL_STATE,
          input: { command: "rm -rf exports/", description: "Clear the old exports" },
        },
        {
          type: "tool-sync_labels",
          toolCallId: "fixture-fallbacks-sync",
          state: "output-available",
          input: {},
          output: { ok: true },
        },
        { type: "text", text: DEFINITION_ALONE },
        {
          type: `tool-${AGENT_TOOL.SHOW_MEDIA}`,
          toolCallId: "fixture-fallbacks-shown",
          state: "output-available",
          input: {
            images: [{ path: "/shots/ledger-settings.png", caption: "The ledger's settings" }],
          },
          output: { status: "accepted", pictures: [] },
        },
        {
          type: `tool-${AGENT_TOOL.SHOW_PAGE}`,
          toolCallId: "fixture-fallbacks-page",
          state: "output-available",
          input: { title: FIXTURE_FALLBACKS_PAGE.title, path: "/shots/ledger-settings.html" },
          output: {
            status: "accepted",
            page: {
              id: FIXTURE_FALLBACKS_PAGE.id,
              version: FIXTURE_FALLBACKS_PAGE.version,
              title: FIXTURE_FALLBACKS_PAGE.title,
            },
          },
        },
        { type: "text", text: WORDS.DONE },
      ],
      startedAt: startedAt + MINUTE,
      finishedAt: startedAt + 4 * MINUTE,
    },
    {
      id: "fixture-fallbacks-message",
      role: MESSAGE_ROLE.USER,
      parts: [
        {
          type: "text",
          text: [
            `${AGENT_MESSAGE_LEAD} · ${MESSAGING_AGENT.name} to you:`,
            agentMessageReplyLine(MESSAGING_AGENT.id),
          ].join("\n\n"),
        },
      ],
      metadata: { channel: MESSAGE_CHANNEL.AGENT_MESSAGE },
      sentAt: startedAt + 5 * MINUTE,
      sentBy: {
        name: MESSAGING_AGENT.name,
        agent: true,
        agentId: MESSAGING_AGENT.id,
        model: MESSAGING_AGENT.model,
      },
    },
  ];

  return {
    messages,
    cursor: `${messages.length}:0`,
    word: { status: AGENT_STATUS.COMPLETED, runStartedAt: startedAt, title: TITLE, caughtUp: true },
    pages: 1,
  };
}
