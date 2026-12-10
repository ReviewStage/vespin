import { MESSAGE_ROLE } from "@repo/wire";
import { describe, expect, it } from "vitest";
import type { AgentTranscriptMessage } from "./agent-wire.js";
import { appsInUse } from "./apps-in-use.js";

const MAIL = { name: "Mail", bundleId: "com.apple.mail" } as const;

const TURN: readonly AgentTranscriptMessage[] = [
  {
    id: "ask",
    role: MESSAGE_ROLE.USER,
    parts: [{ type: "text", text: "Check the digest draft in Mail." }],
    sentAt: 1,
  },
  {
    id: "turn",
    role: MESSAGE_ROLE.ASSISTANT,
    parts: [
      { type: "step-start" },
      {
        type: "tool-computer",
        toolCallId: "read-mail",
        state: "output-available",
        input: { action: "get_app_state", app: MAIL.name },
        output: { status: "ran", app: MAIL, elements: "1 button Send", truncated: false },
      },
    ],
    startedAt: 2,
    finishedAt: 3,
  },
];

describe("appsInUse", () => {
  it("names the apps of the turn only while the agent works", () => {
    expect(appsInUse(TURN, true)?.apps.map((app) => app.name)).toEqual([MAIL.name]);
    expect(appsInUse(TURN, false)).toBeUndefined();
  });
});
