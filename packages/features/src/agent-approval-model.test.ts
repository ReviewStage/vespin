import { expect, test } from "vitest";
import { answeredAsk, type HeldAsk } from "./agent-approval-model.js";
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
