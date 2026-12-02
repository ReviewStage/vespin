import {
  AGENT_BRIEF,
  AGENT_SENDER,
  AGENT_STATUS,
  type AgentSummary,
  type AgentTranscriptMessage,
} from "@repo/features/agent-wire";
import { MESSAGE_ROLE } from "@repo/wire";
import type { AppTranscript } from "./app-state.js";

const MINUTE = 60_000;

export const FIXTURE_DESCRIPTION_AGENT_ID = "eb754400-68d7-4d86-a13a-3610dceb64d5";

const TITLE = "Split ledger exports by currency";

function section(n: number): string {
  return [
    `## Part ${n}`,
    "",
    `- Group the export's rows by currency before totals are summed, for ledger ${n}.`,
    "- Keep each currency's rounding as the ledger settles it, never the report's.",
    "- Write one file per currency, named by its ISO code, beside the combined file.",
    "",
    `Part ${n} is done when its files reconcile with the ledger to the cent.`,
  ].join("\n");
}

const DESCRIPTION = [
  "# Split ledger exports by currency",
  "",
  "The monthly export sums every currency into one total, so a team billing in two currencies reads a number that matches neither ledger.",
  "",
  ...Array.from({ length: 12 }, (_, n) => section(n + 1)),
  "",
  "## Acceptance",
  "",
  "- Every currency's file reconciles with its ledger.",
].join("\n");

const ANSWER =
  "The export now writes one file per currency beside the combined one, and each reconciles with its ledger to the cent.";

export function fixtureDescriptionAgent(base: AgentSummary): AgentSummary {
  return {
    ...base,
    id: FIXTURE_DESCRIPTION_AGENT_ID,
    title: TITLE,
    status: AGENT_STATUS.COMPLETED,
    brief: AGENT_BRIEF.DESCRIPTION,
  };
}

export function fixtureDescriptionTranscript(
  startedAt: number,
  starter: { readonly userId: string; readonly name: string },
): AppTranscript {
  const messages: readonly AgentTranscriptMessage[] = [
    {
      id: "fixture-description-brief",
      role: MESSAGE_ROLE.USER,
      parts: [{ type: "text", text: DESCRIPTION }],
      sentAt: startedAt,
      sentBy: { kind: AGENT_SENDER.MEMBER, userId: starter.userId, name: starter.name },
    },
    {
      id: "fixture-description-answer",
      role: MESSAGE_ROLE.ASSISTANT,
      parts: [{ type: "step-start" }, { type: "text", text: ANSWER }],
      startedAt: startedAt + MINUTE,
      finishedAt: startedAt + 2 * MINUTE,
    },
  ];

  return {
    messages,
    cursor: `${messages.length}:0`,
    word: { status: AGENT_STATUS.COMPLETED, runStartedAt: startedAt, title: TITLE, caughtUp: true },
    pages: 1,
  };
}
