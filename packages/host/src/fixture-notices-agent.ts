/**
 * fixture-notices-agent.ts -- the Inbox fixture's agent whose transcript holds one of each quiet notice a coding agent's harness leaves between its stretches of work: compacted, a lost connection restored and one still waited on, a goal set, judged, paused, resumed, and met, a move to a Mac, and a new session.
 *
 * The Inbox fixture stages it on the rounding task, answering its page and
 * laying its transcript where the host holds one (`LIVE_READ.TRANSCRIPT`),
 * but lists it in no task's agents, so every list the fixture stages counts
 * as it did. Every word, name, and number here is invented.
 */

import { AGENT_TOOL } from "@repo/features/agent-tools";
import {
  AGENT_RUNTIME,
  AGENT_SENDER,
  AGENT_STATUS,
  type AgentSummary,
  type AgentTranscriptMessage,
} from "@repo/features/agent-wire";
import { MESSAGE_ROLE, TURN_STATUS, type WireRecord } from "@repo/wire";
import { GOAL_EVENT, GOAL_PART, type GoalNotice } from "@repo/wire/ui-messages";
import type { AppTranscript } from "./app-state.js";

const MINUTE = 60_000;

/** The agent's id, which a fixture run opens its page by (`-agent <id>`). */
export const FIXTURE_NOTICES_AGENT_ID = "7cce5db7-d11b-47b2-8dea-066b80cb21f8";

/** The agent's title, as its page names it in the bar. */
const TITLE = "Speed up the members page";

/** The goal the developer sets the agent, whose condition each of its notices names. */
const CONDITION = "the members page loads in under 200 ms with 5,000 pending invites";

/** One move of the goal, as its harness said it. */
function goal(event: GoalNotice["event"], said: Partial<GoalNotice> = {}): WireRecord {
  return {
    type: GOAL_PART,
    data: {
      event,
      condition: CONDITION,
      reason: null,
      turns: null,
      tokens: null,
      tokenBudget: null,
      ...said,
    },
  };
}

/** A finished command the agent ran. */
function ran(callId: string, command: string, stdout: string, description = command): WireRecord {
  return {
    type: `tool-${AGENT_TOOL.BASH}`,
    toolCallId: callId,
    state: "output-available",
    input: { command, description },
    output: { stdout, stderr: "", exitCode: 0 },
  };
}

/** A line `starter` sent, `at` epoch milliseconds. */
function said(
  id: string,
  at: number,
  text: string,
  starter: { readonly userId: string; readonly name: string },
): AgentTranscriptMessage {
  return {
    id,
    role: MESSAGE_ROLE.USER,
    parts: [{ type: "text", text }],
    sentAt: at,
    sentBy: { kind: AGENT_SENDER.MEMBER, userId: starter.userId, name: starter.name },
  };
}

/** The agent as its page reads it, from the fields `base` holds of any fixture agent: its own id and title, still at work. */
export function fixtureNoticesAgent(base: AgentSummary): AgentSummary {
  return {
    ...base,
    id: FIXTURE_NOTICES_AGENT_ID,
    title: TITLE,
    status: AGENT_STATUS.RUNNING,
    model: "openai/gpt-6.1-sol",
    runtime: AGENT_RUNTIME.CODEX,
    taskId: null,
    turnId: "5e1f7a2b-9c3d-4e8f-a1b2-c3d4e5f60718",
    turn: {
      id: "5e1f7a2b-9c3d-4e8f-a1b2-c3d4e5f60718",
      queuedAt: Date.now() - 3 * MINUTE,
      status: TURN_STATUS.RUNNING,
    },
    runStartedAt: Date.now() - 20_000,
  };
}

/**
 * The agent's transcript, its instants counted from `startedAt`: a first
 * turn that compacts and loses its connection for a minute; a goal
 * `starter` sets, judged not met once, the agent moving to their Mac,
 * paused and resumed, then met; and a last turn on a new session, waiting
 * on its connection still.
 */
export function fixtureNoticesTranscript(
  startedAt: number,
  starter: { readonly userId: string; readonly name: string },
): AppTranscript {
  const messages: readonly AgentTranscriptMessage[] = [
    said(
      "fixture-notices-ask",
      startedAt,
      "The members page is slow on workspaces with a lot of pending invites. Find where the time goes.",
      starter,
    ),
    {
      id: "fixture-notices-profile",
      role: MESSAGE_ROLE.ASSISTANT,
      parts: [
        { type: "step-start" },
        ran(
          "fixture-notices-profile-run",
          "pnpm bench src/members --invites 5000",
          "members page   p50 1,840 ms\n  list memberships   1,310 ms\n  count active         412 ms",
          "Benchmark the members page",
        ),
        {
          type: "text",
          text: "Most of the time is the members list reading every membership row, pending invites included, then filtering them in JavaScript.",
        },
      ],
      startedAt: startedAt + MINUTE,
      finishedAt: startedAt + 6 * MINUTE,
    },
    said("fixture-notices-goal-ask", startedAt + 9 * MINUTE, `/goal ${CONDITION}`, starter),
    {
      id: "fixture-notices-goal",
      role: MESSAGE_ROLE.ASSISTANT,
      parts: [
        goal(GOAL_EVENT.SET, { tokens: 0, tokenBudget: 400_000 }),
        { type: "step-start" },
        ran(
          "fixture-notices-filter-run",
          "pnpm bench src/members --invites 5000",
          "members page   p50 420 ms\n  list memberships     236 ms\n  count active         171 ms",
          "Benchmark again with invites filtered in SQL",
        ),
        goal(GOAL_EVENT.NOT_MET, {
          reason: "420 ms: the count of active members still scans the table.",
          tokens: 118_400,
          tokenBudget: 400_000,
        }),
        {
          type: "text",
          text: "Filtering pending invites in SQL brought the page to 420 ms. Next, an index on `memberships (workspace_id, state)` for the count.",
        },
        { type: "step-start" },
        ran(
          "fixture-notices-index-run",
          "pnpm drizzle-kit generate --name memberships_state_index",
          "1 migration written: 0042_memberships_state_index.sql",
          "Add the index on memberships",
        ),
      ],
      startedAt: startedAt + 9 * MINUTE,
    },
  ];

  return {
    messages,
    cursor: `${messages.length}:0`,
    word: {
      status: AGENT_STATUS.RUNNING,
      runStartedAt: Date.now() - 20_000,
      title: TITLE,
      caughtUp: true,
    },
    pages: 1,
  };
}
