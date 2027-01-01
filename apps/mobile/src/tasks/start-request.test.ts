import { CONTEXT_WINDOW } from "@repo/features/agent-wire";
import { expect, it } from "vitest";
import { startRequest } from "./start-request.js";

it("starts on the context window picked", () => {
  const picked = {
    model: "cursor/grok-4.7",
    effort: "medium",
    contextWindow: CONTEXT_WINDOW.STANDARD,
  };

  expect(
    startRequest({
      taskId: "task",
      idempotencyKey: "key",
      prompt: "Go",
      attachments: undefined,
      picked,
      runsOn: undefined,
    }),
  ).toEqual({ taskId: "task", idempotencyKey: "key", prompt: "Go", ...picked });
});
