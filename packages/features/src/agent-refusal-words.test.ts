import { describe, expect, it } from "vitest";
import {
  callRefusalWords,
  keptRefusedAgent,
  messageFailureWords,
  messageRefusalWords,
  startFailureWords,
  startRefusalWords,
} from "./agent-refusal-words.js";
import { AGENT_CALL_FAILURE } from "./agent-view.js";
import { AGENT_RUNTIME } from "./agent-wire.js";
import { MODEL_PROVIDER } from "./models-wire.js";

describe("refusal words drawn with no Settings button beside them", () => {
  it.each([
    [
      "a start refused for an unreadable key",
      startRefusalWords({ failure: AGENT_CALL_FAILURE.AGENT_API_KEY_UNREADABLE }, null),
      "Your saved API key can't be read. Save it again in Settings to start an agent.",
    ],
    [
      "a start refused for a signed-out plan",
      startRefusalWords({ failure: AGENT_CALL_FAILURE.AGENT_PLAN_SIGNED_OUT }, null),
      "Your plan is signed out. Connect it again in Settings to start an agent.",
    ],
    [
      "a start refused for a credential of no named provider",
      startFailureWords(AGENT_CALL_FAILURE.AGENT_CREDENTIAL_MISSING),
      "Connect Claude, Codex, Gemini, or Grok Build in Settings to start an agent.",
    ],
    [
      "a message refused for the reader's own unreadable key",
      messageRefusalWords(
        { failure: AGENT_CALL_FAILURE.AGENT_API_KEY_UNREADABLE },
        { taskId: null },
        "reader",
      ),
      "Your saved API key can't be read. Save it again in Settings to message this agent.",
    ],
    [
      "a message to a Claude agent refused for a credential of no named provider",
      messageRefusalWords(
        { failure: AGENT_CALL_FAILURE.AGENT_CREDENTIAL_MISSING },
        { taskId: null, runtime: AGENT_RUNTIME.CLAUDE_CODE },
        "reader",
      ),
      "Connect Claude in Settings to message this agent.",
    ],
    [
      "a message refused for a named provider's credential, whatever the agent runs on",
      messageRefusalWords(
        {
          failure: AGENT_CALL_FAILURE.AGENT_CREDENTIAL_MISSING,
          provider: MODEL_PROVIDER.OPENAI,
        },
        { taskId: null, runtime: AGENT_RUNTIME.CLAUDE_CODE },
        "reader",
      ),
      "Connect Codex in Settings to message this agent.",
    ],
    [
      "a call to a teammate's agent refused for its starter's missing credential",
      callRefusalWords({ failure: AGENT_CALL_FAILURE.AGENT_CREDENTIAL_MISSING }, "Ada"),
      "Ada has no plan or API key connected for this agent. They connect one in Settings to unblock it.",
    ],
    [
      "a call to the reader's own agent refused for a missing credential",
      callRefusalWords({ failure: AGENT_CALL_FAILURE.AGENT_CREDENTIAL_MISSING }, undefined),
      "Connect Claude, Codex, Gemini, or Grok Build in Settings to call this agent.",
    ],
    [
      "a call to an agent that has ended",
      callRefusalWords({ failure: AGENT_CALL_FAILURE.AGENT_RETIRED }, undefined),
      "This agent has ended. Continue in a new one.",
    ],
  ])("%s says where to fix it", (_, words, expected) => {
    expect(words).toBe(expected);
  });
});

describe("a refused agent kept across deliveries", () => {
  const held = { taskId: "task-1", startedBy: { userId: "user-1", name: "Ada" } };

  it("keeps the held agent when a delivery rebuilds the same starter", () => {
    expect(
      keptRefusedAgent(held, { taskId: "task-1", startedBy: { userId: "user-1", name: "Ada" } }),
    ).toBe(held);
  });

  it("takes the new agent once its starter is renamed", () => {
    const built = { taskId: "task-1", startedBy: { userId: "user-1", name: "Ada L." } };

    expect(keptRefusedAgent(held, built)).toBe(built);
  });

  it("takes the new agent once it moves to another task", () => {
    const built = { ...held, taskId: "task-2" };

    expect(keptRefusedAgent(held, built)).toBe(built);
  });
});

describe("messageFailureWords", () => {
  it("blames the connection only when nothing answered", () => {
    expect(messageFailureWords(AGENT_CALL_FAILURE.UNANSWERED)).toBe(
      "Could not connect. Check your internet connection and try again.",
    );
    expect(messageFailureWords(AGENT_CALL_FAILURE.PERMISSION_MODE_REFUSED)).toBe(
      "The message could not be sent. Try again.",
    );
  });
});
