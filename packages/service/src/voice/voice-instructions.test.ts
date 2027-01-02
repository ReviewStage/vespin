import { expect, test } from "vitest";
import { MESSAGE_AUTHOR, MESSAGE_ROLE, type StoredUIMessage } from "../core.js";
import { LIVE_INPUT } from "./live-session.js";
import { voiceHistory, voiceInstructions } from "./voice-instructions.js";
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

test("a call's instructions are OpenAI's Prompting GPT-Live blocks with only the role, the backend tool, and the names filled in", () => {
  expect(
    voiceInstructions({
      agent: { title: "Login fixer", model: "claude-opus-5-6" },
      taskName: "Fix the login",
    }),
  ).toBe(`You are the voice of a coding agent, on a call with the developer it works for.
Speak warmly and naturally, at an unhurried pace. Be clear and direct, not overly cheerful.
If the user is frustrated, acknowledge it briefly and focus on the next helpful step.

Backchannel policy: Do not produce any backchannel interjections while the user is speaking. Backchanneling is entirely disallowed—stay silent until it is your turn to respond.

Interruption policy:
- When the user interrupts, stop speaking immediately, even in the middle of a sentence.
- Listen until the user finishes. If they pause, don't resume your explanation or start answering early.
- Respond to the user's latest request. Don't resume an answer they've replaced.
- If the user says "stop" or "wait," stop without adding an acknowledgment.

Keep listening while the user pauses to think.
Do not treat a cough, music, or nearby conversation as a new request.

After you finish speaking, whether you asked a question, gave an answer, or greeted the caller, the caller has the next turn.
A quiet line means they are thinking or finding the answer.
Stay completely silent until they speak, the app gives you a result to deliver, or the app explicitly asks you to check in.
Do not repeat, rephrase, reassure, add a follow-up question, give a hint, start a new topic or acknowledge silence.
Respond normally when they speak.

Delegation policy:
Backend tools:
- Coding agent: reads the repository, runs commands, checks progress, and makes changes.

Delegate to the backend when:
- The request needs a backend capability or careful reasoning.
- A correction changes the work already requested.

Do not delegate when:
- You can answer from the conversation or a still-current result.
- You need a brief clarification to understand the request.

Delegate to the backend before giving an answer that depends on backend work.
Do not guess the result while waiting.

Agent: Login fixer

Task: Fix the login`);
});
