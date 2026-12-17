import { AGENT_TOOL } from "@repo/features/agent-tools";
import {
  AGENT_MESSAGE_LEAD,
  AGENT_SENDER,
  AGENT_STATUS,
  type AgentStatus,
  type AgentTranscriptMessage,
  type AgentTurn,
  agentMessageReplyLine,
} from "@repo/features/agent-wire";
import type { InboxAnswers } from "@repo/features/inbox-wire";
import { MESSAGE_CHANNEL, MESSAGE_ROLE, TURN_STATUS, type WireRecord } from "@repo/wire";
import type { AppTranscript } from "./app-state.js";
import { runningPart, toolPart } from "./fixture-agent-transcript.js";
import { WITHDRAW_RULE, type WithdrawRule } from "./fixture-pull-requests.js";

const SECOND = 1_000;

const RUN_CUE = /\b(?:ship|invit\w*|ledger|rounding|flake)\b/iu;

const RUN_AT = {
  AGENTS: 2 * SECOND,
  READ: 3.5 * SECOND,
  PATCH: 5 * SECOND,
  TEST: 6.5 * SECOND,
  PASSED: 8 * SECOND,
  ASK: 9.5 * SECOND,
  ROUNDING_DONE: 12 * SECOND,
} as const;

const ANSWER_AT = {
  PATCH: 1.5 * SECOND,
  TEST: 3 * SECOND,
  PASSED: 5 * SECOND,
  DONE: 6.5 * SECOND,
} as const;

const MERGE_AT = { WRAP: 1.5 * SECOND } as const;

interface DemoRunAnswer {
  readonly rule: WithdrawRule;
  readonly answers: InboxAnswers;
  readonly at: number;
}

interface DemoRun {
  readonly kickoff: string;
  readonly startedAt: number;
  readonly answer: DemoRunAnswer | undefined;
  readonly mergedAt: number | undefined;
}

let run: DemoRun | undefined;

export function demoRunStarts(
  sent: { readonly clientKey: string; readonly text: string },
  at: number,
): boolean {
  if (run !== undefined || !RUN_CUE.test(sent.text)) return false;
  run = { kickoff: sent.clientKey, startedAt: at, answer: undefined, mergedAt: undefined };

  return true;
}

export function demoRunKickoff(): string | undefined {
  return run?.kickoff;
}

export function demoRunAnswered(rule: WithdrawRule, answers: InboxAnswers, at: number): boolean {
  if (run === undefined || run.answer !== undefined) return false;
  run = { ...run, answer: { rule, answers, at } };

  return true;
}

export function demoRunMerged(at: number): void {
  if (run?.answer === undefined || run.mergedAt !== undefined) return;
  run = { ...run, mergedAt: at };
}

function passed(marks: Readonly<Record<string, number>>, since: number): number {
  return Math.max(0, ...Object.values(marks).filter((mark) => mark <= since));
}

function lastMark(marks: Readonly<Record<string, number>>): number {
  return Math.max(...Object.values(marks));
}

export interface DemoRunMoment {
  readonly startedAt: number;
  readonly since: number;
  readonly answer: (DemoRunAnswer & { readonly since: number }) | undefined;
  readonly merged: { readonly at: number; readonly since: number } | undefined;
}

let held: { readonly run: DemoRun; readonly moment: DemoRunMoment } | undefined;

function sameMoment(a: DemoRunMoment, b: DemoRunMoment): boolean {
  return (
    a.since === b.since &&
    a.answer?.since === b.answer?.since &&
    a.merged?.since === b.merged?.since
  );
}

export function demoRunMoment(now: number): DemoRunMoment | undefined {
  if (run === undefined) return undefined;
  const { answer, mergedAt } = run;

  const moment: DemoRunMoment = {
    startedAt: run.startedAt,
    since: passed(RUN_AT, now - run.startedAt),
    answer:
      answer === undefined ? undefined : { ...answer, since: passed(ANSWER_AT, now - answer.at) },
    merged:
      mergedAt === undefined
        ? undefined
        : { at: mergedAt, since: passed(MERGE_AT, now - mergedAt) },
  };

  if (held?.run === run && sameMoment(held.moment, moment)) return held.moment;
  held = { run, moment };

  return moment;
}

export function demoRunTicking(now: number): boolean {
  if (run === undefined) return false;
  const { startedAt, answer, mergedAt } = run;

  return (
    now - startedAt <= lastMark(RUN_AT) ||
    (answer !== undefined && now - answer.at <= lastMark(ANSWER_AT)) ||
    (mergedAt !== undefined && now - mergedAt <= lastMark(MERGE_AT))
  );
}

export function demoRunShows(moment: DemoRunMoment | undefined): moment is DemoRunMoment {
  return moment !== undefined && moment.since >= RUN_AT.AGENTS;
}

export function demoRunBegunAt(moment: DemoRunMoment): number {
  return moment.startedAt + RUN_AT.AGENTS;
}

export function demoRunAskedAt(moment: DemoRunMoment | undefined): number | undefined {
  return moment === undefined || moment.since < RUN_AT.ASK
    ? undefined
    : moment.startedAt + RUN_AT.ASK;
}

export function demoRunReady(moment: DemoRunMoment | undefined): boolean {
  return moment?.answer !== undefined && moment.answer.since >= ANSWER_AT.PASSED;
}

export function demoRunRule(moment: DemoRunMoment | undefined): WithdrawRule | undefined {
  return moment?.answer === undefined || moment.answer.since < ANSWER_AT.PATCH
    ? undefined
    : moment.answer.rule;
}

export const DEMO_RUN_AGENT = {
  INVITES: "invites",
  ROUNDING: "rounding",
} as const;

export type DemoRunAgent = (typeof DEMO_RUN_AGENT)[keyof typeof DEMO_RUN_AGENT];

export const DEMO_RUN_TITLE = {
  [DEMO_RUN_AGENT.INVITES]: "Ship teammate invitations",
  [DEMO_RUN_AGENT.ROUNDING]: "Fix the ledger rounding flake",
} as const satisfies Record<DemoRunAgent, string>;

export function demoRunStatus(moment: DemoRunMoment, agent: DemoRunAgent): AgentStatus {
  if (agent === DEMO_RUN_AGENT.ROUNDING) {
    return moment.since >= RUN_AT.ROUNDING_DONE ? AGENT_STATUS.COMPLETED : AGENT_STATUS.RUNNING;
  }

  if (moment.answer !== undefined) {
    return moment.answer.since >= ANSWER_AT.DONE ? AGENT_STATUS.COMPLETED : AGENT_STATUS.RUNNING;
  }

  return moment.since >= RUN_AT.ASK ? AGENT_STATUS.COMPLETED : AGENT_STATUS.RUNNING;
}

export function demoRunRanFrom(moment: DemoRunMoment, agent: DemoRunAgent): number {
  return agent === DEMO_RUN_AGENT.INVITES && moment.answer !== undefined
    ? moment.answer.at
    : moment.startedAt + RUN_AT.AGENTS;
}

const RUN_TURN = {
  INVITES: {
    FIRST: "3b9e4c1a-7d52-4f08-9e61-2a4c5b6d7e81",
    ANSWERED: "8c2d5e3f-1a64-4b97-8d20-5e6f7a8b9c02",
  },
  ROUNDING: {
    FIRST: "6f1a2b3c-4d5e-4f60-8a71-9b0c1d2e3f43",
    ANSWERED: "6f1a2b3c-4d5e-4f60-8a71-9b0c1d2e3f43",
  },
} as const;

export function demoRunTurn(moment: DemoRunMoment, agent: DemoRunAgent): AgentTurn {
  const ids = agent === DEMO_RUN_AGENT.INVITES ? RUN_TURN.INVITES : RUN_TURN.ROUNDING;
  const answered = agent === DEMO_RUN_AGENT.INVITES && moment.answer !== undefined;

  return {
    id: answered ? ids.ANSWERED : ids.FIRST,
    queuedAt: demoRunRanFrom(moment, agent),
    status:
      demoRunStatus(moment, agent) === AGENT_STATUS.RUNNING
        ? TURN_STATUS.RUNNING
        : TURN_STATUS.SETTLED,
  };
}

export function demoRunMovedAt(moment: DemoRunMoment, agent: DemoRunAgent): number {
  const ran = moment.startedAt + moment.since;

  if (agent === DEMO_RUN_AGENT.ROUNDING || moment.answer === undefined) return ran;

  return moment.answer.at + moment.answer.since;
}

const RULE_WORDS = {
  [WITHDRAW_RULE.SENDER]: "only the member who sent an invite can withdraw it",
  [WITHDRAW_RULE.ADMIN]: "any admin can withdraw a pending invite",
  [WITHDRAW_RULE.BOTH]: "the member who sent an invite, or any admin, can withdraw it",
} as const satisfies Record<WithdrawRule, string>;

const ASKS = {
  [DEMO_RUN_AGENT.INVITES]:
    "Ship teammate invitations: finish #128 so a member can invite a teammate by email and withdraw a pending invite. Ask me if a rule is unclear.",
  [DEMO_RUN_AGENT.ROUNDING]:
    "Fix the ledger rounding flake: `totals.test.ts` fails about one run in twenty on CI.",
} as const satisfies Record<DemoRunAgent, string>;

interface Chief {
  readonly id: string;
  readonly name: string;
}

function chiefAsked(id: string, at: number, chief: Chief, words: string): AgentTranscriptMessage {
  return {
    id,
    role: MESSAGE_ROLE.USER,
    parts: [
      {
        type: "text",
        text: [
          `${AGENT_MESSAGE_LEAD} · ${chief.name} to you:`,
          words,
          agentMessageReplyLine(chief.id),
        ].join("\n\n"),
      },
    ],
    metadata: { channel: MESSAGE_CHANNEL.AGENT_MESSAGE },
    sentAt: at,
    sentBy: { name: chief.name, agent: true, agentId: chief.id },
  };
}

function working(
  id: string,
  at: number,
  parts: readonly WireRecord[],
  finishedAt: number | undefined,
): AgentTranscriptMessage {
  return {
    id,
    role: MESSAGE_ROLE.ASSISTANT,
    parts: [{ type: "step-start" }, ...parts],
    startedAt: at,
    ...(finishedAt === undefined ? undefined : { finishedAt }),
  };
}

function testRun(callId: string, command: string, done: boolean, stdout: string): WireRecord {
  const input = { command, description: "Run the tests" };

  return done
    ? toolPart(AGENT_TOOL.BASH, callId, input, { stdout, stderr: "", exitCode: 0 })
    : runningPart(AGENT_TOOL.BASH, callId, input);
}

function step<Part>(reached: boolean, part: Part): readonly Part[] {
  return reached ? [part] : [];
}

function invitesBefore(moment: DemoRunMoment): readonly WireRecord[] {
  const { since } = moment;

  return [
    { type: "text", text: "Picking up #128. Reading where an invite lives first." },
    ...step(
      since >= RUN_AT.READ,
      toolPart(
        AGENT_TOOL.READ_FILE,
        "demo-run-invites-read",
        { filePath: "src/invites/invite.ts" },
        {
          content:
            "export async function invite(member: Member, email: string): Promise<Invite> {…}",
        },
      ),
    ),
    ...step(
      since >= RUN_AT.PATCH,
      toolPart(
        AGENT_TOOL.APPLY_PATCH,
        "demo-run-invites-patch",
        {
          patchText:
            "*** Begin Patch\n*** Update File: src/invites/invite.ts\n*** Add File: src/invites/invite.test.ts\n*** End Patch",
        },
        { output: "Done." },
      ),
    ),
    ...step(
      since >= RUN_AT.TEST,
      testRun(
        "demo-run-invites-test",
        "pnpm vitest run src/invites",
        since >= RUN_AT.PASSED,
        " ✓ src/invites/invite.test.ts (9 tests)\n ✓ src/invites/resend.test.ts (3 tests)\n\n Test Files  2 passed (2)\n      Tests  12 passed (12)",
      ),
    ),
    ...step(since >= RUN_AT.ASK, {
      type: "text",
      text: "Inviting works and its tests pass. One call isn't mine to make: who may withdraw a pending invite. I've asked in your Inbox and I'll pick it up from your answer.",
    }),
  ];
}

function invitesAfter(answer: NonNullable<DemoRunMoment["answer"]>): readonly WireRecord[] {
  const { since, rule } = answer;

  return [
    { type: "text", text: `Writing the rule: ${RULE_WORDS[rule]}.` },
    ...step(
      since >= ANSWER_AT.PATCH,
      toolPart(
        AGENT_TOOL.APPLY_PATCH,
        "demo-run-invites-withdraw",
        {
          patchText:
            "*** Begin Patch\n*** Add File: src/invites/withdraw.ts\n*** Add File: src/invites/withdraw.test.ts\n*** End Patch",
        },
        { output: "Done." },
      ),
    ),
    ...step(
      since >= ANSWER_AT.TEST,
      testRun(
        "demo-run-invites-retest",
        "pnpm vitest run src/invites",
        since >= ANSWER_AT.PASSED,
        " ✓ src/invites/invite.test.ts (9 tests)\n ✓ src/invites/resend.test.ts (3 tests)\n ✓ src/invites/withdraw.test.ts (3 tests)\n\n Test Files  3 passed (3)\n      Tests  15 passed (15)",
      ),
    ),
    ...step(since >= ANSWER_AT.DONE, {
      type: "text",
      text: "Pushed to #128. Its checks pass, so it's ready for you to merge.",
    }),
  ];
}

function roundingParts(moment: DemoRunMoment): readonly WireRecord[] {
  const { since } = moment;

  return [
    { type: "text", text: "Reading how the ledger adds up a total." },
    ...step(
      since >= RUN_AT.READ,
      toolPart(
        AGENT_TOOL.READ_FILE,
        "demo-run-rounding-read",
        { filePath: "src/ledger/totals.ts" },
        {
          content:
            "export const total = (lines: Line[]) => lines.reduce((sum, line) => sum + line.amount, 0);",
        },
      ),
    ),
    ...step(since >= RUN_AT.PATCH, {
      type: "text",
      text: "Found it: the total sums floats, so `0.1 + 0.2` drifts. Summing whole cents fixes it.",
    }),
    ...step(
      since >= RUN_AT.PATCH,
      toolPart(
        AGENT_TOOL.APPLY_PATCH,
        "demo-run-rounding-patch",
        { patchText: "*** Begin Patch\n*** Update File: src/ledger/totals.ts\n*** End Patch" },
        { output: "Done." },
      ),
    ),
    ...step(
      since >= RUN_AT.TEST,
      testRun(
        "demo-run-rounding-test",
        "pnpm vitest run src/ledger --repeat 50",
        since >= RUN_AT.ROUNDING_DONE,
        " ✓ src/ledger/totals.test.ts (4 tests) × 50 runs\n\n Test Files  1 passed (1)\n      Tests  200 passed (200)",
      ),
    ),
    ...step(since >= RUN_AT.ROUNDING_DONE, {
      type: "text",
      text: "Fixed. Totals now sum in whole cents, and the test passed 50 runs in a row. It's pushed to `agent/ledger-rounding`.",
    }),
  ];
}

function messagesOf(
  moment: DemoRunMoment,
  agent: DemoRunAgent,
  chief: Chief,
  person: { readonly userId: string; readonly name: string },
): readonly AgentTranscriptMessage[] {
  const begun = moment.startedAt + RUN_AT.AGENTS;
  const asked = chiefAsked(`demo-run-${agent}-ask`, begun, chief, ASKS[agent]);

  if (agent === DEMO_RUN_AGENT.ROUNDING) {
    const done =
      moment.since >= RUN_AT.ROUNDING_DONE ? moment.startedAt + RUN_AT.ROUNDING_DONE : undefined;

    return [asked, working("demo-run-rounding-work", begun, roundingParts(moment), done)];
  }

  const askedAt = moment.since >= RUN_AT.ASK ? moment.startedAt + RUN_AT.ASK : undefined;
  const before = [asked, working("demo-run-invites-work", begun, invitesBefore(moment), askedAt)];
  const { answer } = moment;

  if (answer === undefined) return before;

  const answered: AgentTranscriptMessage = {
    id: "demo-run-invites-answer",
    role: MESSAGE_ROLE.USER,
    parts: [
      { type: "text", text: `Answered in Inbox: ${answer.answers.choices?.join(", ") ?? ""}` },
    ],
    sentAt: answer.at,
    sentBy: { kind: AGENT_SENDER.MEMBER, userId: person.userId, name: person.name },
  };

  const done = answer.since >= ANSWER_AT.DONE ? answer.at + ANSWER_AT.DONE : undefined;

  return [
    ...before,
    answered,
    working("demo-run-invites-resumed", answer.at, invitesAfter(answer), done),
  ];
}

export function demoRunTranscript(
  moment: DemoRunMoment,
  agent: DemoRunAgent,
  chief: Chief,
  person: { readonly userId: string; readonly name: string },
): AppTranscript {
  const messages = messagesOf(moment, agent, chief, person);

  return {
    messages,
    cursor: `${String(messages.length)}:0`,
    word: {
      status: demoRunStatus(moment, agent),
      runStartedAt: moment.startedAt + RUN_AT.AGENTS,
      title: DEMO_RUN_TITLE[agent],
      caughtUp: true,
    },
    pages: 1,
  };
}

const DEMO_RUN_LINE = {
  ROUNDING: "demo-run-rounding",
  READY: "demo-run-ready",
  MERGED: "demo-run-merged",
} as const;

export interface DemoRunLine {
  readonly id: string;
  readonly at: number;
  readonly text: string;
}

export function demoRunLines(
  moment: DemoRunMoment | undefined,
  links: {
    readonly pullRequest: string;
    readonly inbox: string;
    readonly invites: string;
    readonly rounding: string;
  },
): readonly DemoRunLine[] {
  if (moment === undefined) return [];
  const { answer, merged } = moment;

  return [
    ...step(moment.since >= RUN_AT.ROUNDING_DONE, {
      id: DEMO_RUN_LINE.ROUNDING,
      at: moment.startedAt + RUN_AT.ROUNDING_DONE + SECOND,
      text: `${links.rounding} fixed the flake: totals now sum in whole cents, and the test passed 50 runs in a row. ${links.invites} waits on one call from you in ${links.inbox}.`,
    }),
    ...step(answer !== undefined && answer.since >= ANSWER_AT.DONE, {
      id: DEMO_RUN_LINE.READY,
      at: (answer?.at ?? 0) + ANSWER_AT.DONE + SECOND,
      text: `Thanks. ${links.invites} wrote the rule you picked into ${links.pullRequest}, and its checks pass. It's ready for you to merge.`,
    }),
    ...step(merged !== undefined && merged.since >= MERGE_AT.WRAP, {
      id: DEMO_RUN_LINE.MERGED,
      at: (merged?.at ?? 0) + MERGE_AT.WRAP,
      text: "Merged, and Teammate invitations is done. That's the loop: you asked once, made one call, and pressed merge. The agents did the rest.",
    }),
  ];
}

export function demoRunReply(links: {
  readonly invites: string;
  readonly rounding: string;
}): string {
  return `On it. I started two agents in parallel: ${links.invites} to finish the invitations pull request, and ${links.rounding} to chase the flake. I'll come back when something needs your call.`;
}
