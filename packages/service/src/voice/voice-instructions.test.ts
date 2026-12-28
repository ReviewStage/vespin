import { expect, test } from "vitest";
import { MESSAGE_AUTHOR, MESSAGE_ROLE, type StoredUIMessage } from "../core.js";
import { LIVE_INPUT } from "./live-session.js";
import { voiceHistory } from "./voice-instructions.js";
import { tokensOf } from "./voice-tokens.js";

const reply = (id: string, text: string): StoredUIMessage => ({
  id,
  role: MESSAGE_ROLE.ASSISTANT,
  parts: [{ type: "text", text }],
  metadata: { author: MESSAGE_AUTHOR.MODEL },
});

const OPENAI_FRAME_TOKENS = { user: 4, assistant: 4, developer: 7 } as const;

const spent = (history: ReturnType<typeof voiceHistory>) =>
  history.reduce((sum, { role, text }) => sum + tokensOf(text) + OPENAI_FRAME_TOKENS[role], 0);

test("a call's history keeps whole messages up to OpenAI's token limit, not its byte size", () => {
  const texts = ["First", "Second", "Third"].map((word) =>
    `${word} ${"the suite passes ".repeat(600)}`.trim(),
  );

  const history = voiceHistory(
    texts.map((text, index) => reply(`message_${index}`, text)),
    "Ada",
  );

  expect(history.slice(0, -1).map((message) => message.text)).toEqual(texts);
  expect(spent(history)).toBeLessThanOrEqual(LIVE_INPUT.MAX_TOKENS);
});

test("the message the limit falls in is cut to the room left", () => {
  const history = voiceHistory([reply("message_1", "the suite passes ".repeat(9_000))], "Ada");

  expect(history).toHaveLength(2);
  expect(history[0]?.text).toMatch(/…$/u);
  expect(spent(history)).toBeLessThanOrEqual(LIVE_INPUT.MAX_TOKENS);
  expect(spent(history)).toBeGreaterThan(LIVE_INPUT.MAX_TOKENS - 10);
});
