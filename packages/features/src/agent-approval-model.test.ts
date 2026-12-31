import { expect, test } from "vitest";
import {
  type AgentAsks,
  answeredAsk,
  type HeldAsk,
  heldWith,
  markedIn,
  settledIn,
  sortedAsks,
} from "./agent-approval-model.js";
import {
  type AgentPendingApproval,
  APPROVAL_ANSWER,
  APPROVAL_STATUS,
  type ApprovalAnswer,
} from "./agent-approval-wire.js";
import { AGENT_CALL_FAILURE } from "./agent-view.js";

const APPROVAL: AgentPendingApproval = {
  id: "0b0e0f0a-0000-4000-8000-000000000001",
  toolUseId: "call-1",
  toolName: "Bash",
  title: "Run a command",
  input: { command: "ls" },
  askedAt: 1,
};

const PRESSED: HeldAsk<ApprovalAnswer, string> = {
  approval: APPROVAL,
  answering: APPROVAL_ANSWER.ALLOW,
};

const failed = ({ failure }: { readonly failure: string }): HeldAsk<ApprovalAnswer, string> => ({
  approval: APPROVAL,
  error: failure,
});

test("an answered ask settles to the approval's status", () => {
  const answered = { approval: { id: APPROVAL.id, status: APPROVAL_STATUS.ALLOWED } };

  expect(answeredAsk(PRESSED, answered, failed)).toEqual({
    approval: APPROVAL,
    settled: "Allowed",
  });
});

test("a refusal carrying the standing status settles to it, and one without goes to the client", () => {
  const refusal = { failure: AGENT_CALL_FAILURE.NOT_FOUND };

  expect(
    answeredAsk(PRESSED, { ...refusal, approvalStatus: APPROVAL_STATUS.DENIED }, failed),
  ).toEqual({ approval: APPROVAL, settled: "Denied" });

  expect(answeredAsk(PRESSED, refusal, failed)).toEqual({
    approval: APPROVAL,
    error: AGENT_CALL_FAILURE.NOT_FOUND,
  });
});

const LATER: AgentPendingApproval = { ...APPROVAL, id: "approval-2", askedAt: 2 };

const ASKS: AgentAsks<ApprovalAnswer, string> = {
  agentId: "agent-1",
  held: new Map([
    [LATER.id, { approval: LATER }],
    [APPROVAL.id, { approval: APPROVAL }],
  ]),
};

test("settling changes the one ask, and leaves another agent's asks and an unknown ask as they were", () => {
  const press = (ask: HeldAsk<ApprovalAnswer, string>) => ({ ...ask, settled: "Allowed" });
  const settled = settledIn(ASKS, "agent-1", APPROVAL.id, press);

  expect(settled.held.get(APPROVAL.id)).toEqual({ approval: APPROVAL, settled: "Allowed" });
  expect(settled.held.get(LATER.id)).toBe(ASKS.held.get(LATER.id));
  expect(ASKS.held.get(APPROVAL.id)).toEqual({ approval: APPROVAL });

  expect(settledIn(ASKS, "agent-2", APPROVAL.id, press)).toBe(ASKS);
  expect(settledIn(ASKS, "agent-1", "gone", press)).toBe(ASKS);
});

test("an ask a message was sent over reads as denied once it goes, and as answered elsewhere if the message failed", () => {
  const marked = markedIn(ASKS, "agent-1", [APPROVAL.id, "gone"], true, true);
  const left = { ...marked, held: heldWith(marked.held, [LATER], true) };

  expect([...marked.held.keys()]).toEqual([...ASKS.held.keys()]);
  expect(marked.held.get(LATER.id)).toBe(ASKS.held.get(LATER.id));
  expect(left.held.get(APPROVAL.id)?.settled).toBe("Denied");

  const settledWhen = (running: boolean) =>
    markedIn(left, "agent-1", [APPROVAL.id], false, running).held.get(APPROVAL.id)?.settled;

  expect(settledWhen(true)).toBe("Answered elsewhere");
  expect(settledWhen(false)).toBe("Expired");
});

test("a message to another agent marks nothing", () => {
  expect(markedIn(ASKS, "agent-2", [APPROVAL.id], true, true)).toBe(ASKS);
});

test("asks are sorted oldest first", () => {
  expect(sortedAsks(ASKS.held).map((ask) => ask.approval.id)).toEqual([APPROVAL.id, LATER.id]);
});
