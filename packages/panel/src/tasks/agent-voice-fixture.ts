import { AsyncIteratorClass } from "@orpc/client";
import { LIVED_IN_ME, refOf } from "@repo/demo/people";
import { PICTURE_COMMENTS, PICTURE_COMMENTS_PATH } from "@repo/demo/picture-comments";
import { AGENT_SENDER, AGENT_STATUS, type AgentTranscriptMessage } from "@repo/features/agent-wire";
import type { AppTranscript } from "@repo/host/app-state";
import { MESSAGE_AUTHOR, MESSAGE_CHANNEL, MESSAGE_ROLE, type WireRecord } from "@repo/wire";
import { rendererPause } from "../renderer-runtime.js";
import { fixtureMoved } from "./fixture-moves.js";

const SECOND = 1_000;
const MINUTE = 60 * SECOND;

const CALL = {
  OWN: "3f1a7c2e-5b9d-4e6f-8a0c-2d4f6b8e0a1c",
  TEAMMATE: "4a2b8d3f-6c0e-4f7a-9b1d-3e5a7c9f1b2d",
  LIVE: "5b3c9e4a-7d1f-4a8b-8c2e-4f6b8d0a2c3e",
  OWN_AT_ONCE: "6c4d0f5b-8e2a-4b9c-9d3f-5a7c9e1b3d4f",
  TEAMMATE_AT_ONCE: "7d5e1a6c-9f3b-4cad-8e4a-6b8d0f2c4e5a",
} as const;

const MEMBER_ID = LIVED_IN_ME.userId;

const CHARLES = refOf("CHARLES");

const WORD_MS = 450;

const SPOKEN_WORD_MS = 380;

function spokenTimes(fromMs: number, text: string): WireRecord {
  return { from_ms: fromMs, to_ms: fromMs + text.split(" ").length * SPOKEN_WORD_MS };
}

const GROWING_WORDS =
  "Oh, and while it's in there, make the thread's header say which picture it is on and who drew the region".split(
    " ",
  );

function said(text: string): AgentTranscriptMessage["parts"] {
  return [{ type: "text", text }];
}

function callerLine(input: {
  readonly id: string;
  readonly call: string;
  readonly at: number;
  readonly fromMs: number;
  readonly text: string;
  readonly delegation?: string;
  readonly teammate?: true;
  readonly arrivedIn?: AgentTranscriptMessage["arrivedIn"];
}): AgentTranscriptMessage {
  const metadata: WireRecord = {
    author: MESSAGE_AUTHOR.DEVELOPER,
    channel: MESSAGE_CHANNEL.VOICE,
    voice_session_id: input.call,
    ...spokenTimes(input.fromMs, input.text),
    ...(input.delegation === undefined ? undefined : { delegation_id: input.delegation }),
  };

  return {
    id: input.id,
    role: MESSAGE_ROLE.USER,
    parts: said(input.text),
    metadata,
    sentAt: input.at,
    ...(input.teammate === undefined
      ? undefined
      : { sentBy: { kind: AGENT_SENDER.MEMBER, userId: CHARLES.userId, name: CHARLES.name } }),
    ...(input.arrivedIn === undefined ? undefined : { arrivedIn: input.arrivedIn }),
  };
}

function voiceLine(
  id: string,
  call: string,
  at: number,
  fromMs: number,
  text: string,
): AgentTranscriptMessage {
  return {
    id,
    role: MESSAGE_ROLE.ASSISTANT,
    parts: said(text),
    metadata: {
      author: MESSAGE_AUTHOR.VOICE_MODEL,
      channel: MESSAGE_CHANNEL.VOICE,
      voice_session_id: call,
      ...spokenTimes(fromMs, text),
    },
    sentAt: at,
  };
}

function toolPart(tool: string, callId: string, input: WireRecord, output: WireRecord) {
  return { type: `tool-${tool}`, toolCallId: callId, state: "output-available", input, output };
}

function journal(
  id: string,
  at: number,
  parts: AgentTranscriptMessage["parts"],
  running = false,
): AgentTranscriptMessage {
  return {
    id,
    role: MESSAGE_ROLE.ASSISTANT,
    parts: parts.flatMap((part) => [{ type: "step-start" }, part]),
    startedAt: at,
    ...(running ? undefined : { finishedAt: at + 2 * MINUTE }),
  };
}

function patch(id: string, file: string, from: string, to: string) {
  return toolPart(
    "apply_patch",
    id,
    { patchText: `*** Begin Patch\n*** Update File: ${file}\n@@\n-${from}\n+${to}\n*** End Patch` },
    { output: "Done." },
  );
}

function tests(id: string) {
  return toolPart(
    "bash",
    id,
    { command: PICTURE_COMMENTS.TEST_COMMAND, description: PICTURE_COMMENTS.TEST_WORDS },
    {
      stdout: " Test Files  8 passed (8)\n      Tests  98 passed (98)",
      stderr: "",
      exitCode: 0,
    },
  );
}

function settledCalls(at: number): readonly AgentTranscriptMessage[] {
  const own = (id: string, offset: number, text: string, delegation?: string) =>
    callerLine({
      id,
      call: CALL.OWN,
      at: at + offset,
      fromMs: offset,
      text,
      ...(delegation === undefined ? undefined : { delegation }),
    });

  const voice = (id: string, offset: number, text: string) =>
    voiceLine(id, CALL.OWN, at + offset, offset, text);

  const smallest = journal("voice-turn-smallest", at + 12 * SECOND, [
    patch(
      "voice-smallest-patch",
      PICTURE_COMMENTS_PATH.REGION,
      "const SMALLEST_REGION = 0.02;",
      "const SMALLEST_REGION = 0.05;",
    ),
    tests("voice-smallest-test"),
    {
      type: "text",
      text: "The smallest region is now a twentieth of the picture. The comment tests pass.",
    },
  ]);

  const startThread = journal("voice-turn-thread", at + 3 * MINUTE + 20 * SECOND, [
    patch(
      "voice-thread-patch",
      PICTURE_COMMENTS_PATH.REGION,
      "<Button>Comment</Button>",
      "<Button onClick={startThread}>Start a thread</Button>",
    ),
    patch(
      "voice-thread-mail",
      "packages/panel/src/comments/start-thread.ts",
      "notify: task.assignee,",
      "notify: picture.shownBy,",
    ),
    tests("voice-thread-test"),
    {
      type: "text",
      text: "The button reads **Start a thread** now, and a new thread goes to the agent that showed the picture, with the picture's name.",
    },
  ]);

  const rename = journal("voice-turn-rename", at + 6 * MINUTE + 10 * SECOND, [
    patch(
      "voice-rename-patch",
      PICTURE_COMMENTS_PATH.REGION,
      "const SMALLEST_REGION = 0.05;",
      "const MIN_REGION = 0.05;",
    ),
    { type: "text", text: "Renamed the constant to `MIN_REGION` everywhere it's read." },
  ]);

  return [
    own(
      "voice-ask-smallest",
      0,
      "Can you make the smallest region bigger? Tiny ones are hard to click.",
      "delegation-smallest",
    ),
    voice("voice-ack-smallest", 4 * SECOND, "Sure, I'll ask the agent to change that."),
    smallest,
    own("voice-small-talk", 30 * SECOND, "While it works: is the pull request still green?"),
    voice("voice-small-talk-answer", 33 * SECOND, "It is. Two approvals, and every check passed."),
    voice(
      "voice-retell-smallest",
      2 * MINUTE + 20 * SECOND,
      "Done. The smallest region is a twentieth of the picture now, and the tests pass.",
    ),
    voice(
      "voice-cut-off",
      2 * MINUTE + 34 * SECOND,
      "Anything else, or should I leave it to the merge queue, which should reach it in",
    ),
    own(
      "voice-monologue-1",
      2 * MINUTE + 41 * SECOND,
      "Sorry, one more thing on the region.",
      "delegation-thread",
    ),
    own(
      "voice-monologue-2",
      2 * MINUTE + 47 * SECOND,
      "The button should say start a thread,",
      "delegation-thread",
    ),
    own(
      "voice-monologue-3",
      2 * MINUTE + 55 * SECOND,
      "and the thread should go to the agent that showed the picture, not the task's assignee.",
      "delegation-thread",
    ),
    voice("voice-ack-thread", 3 * MINUTE + SECOND, "Got it. Passing that on."),
    startThread,
    {
      id: "voice-typed",
      role: MESSAGE_ROLE.USER,
      parts: said("Put the picture's name in that message, not its id."),
      sentAt: at + 3 * MINUTE + 50 * SECOND,
      arrivedIn: { journalId: startThread.id, afterStep: 2 },
    },
    voice(
      "voice-retell-thread",
      5 * MINUTE + 25 * SECOND,
      "That's in. The button starts a thread, and it goes to the agent that showed the picture, with the picture's name.",
    ),
    own("voice-edited-said", 5 * MINUTE + 40 * SECOND, "Rename the constant to min region."),
    own(
      "voice-edited-sent",
      6 * MINUTE + 5 * SECOND,
      "Rename the constant to MIN_REGION.",
      "delegation-rename",
    ),
    rename,
    voice("voice-retell-rename", 8 * MINUTE + 15 * SECOND, "Renamed. It's min region now."),
    own("voice-failed", 8 * MINUTE + 30 * SECOND, "And bump the version in the changelog."),
    voice(
      "voice-failed-said",
      8 * MINUTE + 36 * SECOND,
      "I couldn't reach the agent just now, so that didn't go through. Want me to try again?",
    ),
    own("voice-failed-leave", 8 * MINUTE + 42 * SECOND, "No, leave it. Thanks, bye."),
    voice("voice-bye", 8 * MINUTE + 45 * SECOND, "Bye!"),
    callerLine({
      id: "voice-teammate-ask",
      call: CALL.TEAMMATE,
      at: at + 70 * MINUTE,
      fromMs: 2 * SECOND,
      text: "Do comments work on videos too yet?",
      teammate: true,
    }),
    voiceLine(
      "voice-teammate-answer",
      CALL.TEAMMATE,
      at + 70 * MINUTE + 5 * SECOND,
      7 * SECOND,
      "Only on the first frame. Picking a later moment is the first follow-up in the agent's last reply.",
    ),
    callerLine({
      id: "voice-teammate-thanks",
      call: CALL.TEAMMATE,
      at: at + 71 * MINUTE + 2 * SECOND,
      fromMs: 64 * SECOND,
      text: "Okay, thanks.",
      teammate: true,
    }),
    ...atOnce(at + 3 * 60 * MINUTE),
  ];
}

function atOnce(at: number): readonly AgentTranscriptMessage[] {
  const line = (
    id: string,
    teammate: boolean,
    offset: number,
    text: string,
  ): AgentTranscriptMessage =>
    callerLine({
      id,
      call: teammate ? CALL.TEAMMATE_AT_ONCE : CALL.OWN_AT_ONCE,
      at: at + offset,
      fromMs: offset,
      text,
      ...(teammate ? { teammate: true as const } : undefined),
    });

  const voice = (id: string, teammate: boolean, offset: number, text: string) =>
    voiceLine(id, teammate ? CALL.TEAMMATE_AT_ONCE : CALL.OWN_AT_ONCE, at + offset, offset, text);

  return [
    line("at-once-dean-ask", false, 0, "Has the merge queue taken the pull request yet?"),
    line(
      "at-once-charles-ask",
      true,
      2 * SECOND,
      "Do old page comments still load after the change?",
    ),
    voice("at-once-dean-answer", false, 4 * SECOND, "Yes, it's second in the queue."),
    voice(
      "at-once-charles-answer",
      true,
      6 * SECOND,
      "Yes. A page's threads load the same way as before.",
    ),
    line("at-once-dean-bye", false, 9 * SECOND, "Great, thanks."),
    line("at-once-charles-bye", true, 12 * SECOND, "Perfect, that's all."),
  ];
}

export function voiceTranscript(base: AppTranscript, at: number): AppTranscript {
  return { ...base, messages: [...base.messages, ...settledCalls(at)] };
}

let spoken = 1;

const holds = new Set<object>();

let staged:
  | { readonly spoken: number; readonly base: AppTranscript; readonly transcript: AppTranscript }
  | undefined;

export function voiceLiveTranscript(base: AppTranscript, at: number): AppTranscript {
  if (staged?.spoken === spoken && staged.base === base) return staged.transcript;

  const turn = journal(
    "voice-live-turn",
    at + 6 * SECOND,
    [
      toolPart(
        "read_file",
        "voice-live-read",
        { filePath: PICTURE_COMMENTS_PATH.REGION },
        { content: "const SMALLEST_REGION = 0.02;" },
      ),
      patch(
        "voice-live-patch",
        PICTURE_COMMENTS_PATH.REGION,
        "const SMALLEST_REGION = 0.02;",
        "const SMALLEST_REGION = 0.05;",
      ),
    ],
    true,
  );

  const transcript: AppTranscript = {
    ...base,
    messages: [
      ...base.messages,
      callerLine({
        id: "voice-live-ask",
        call: CALL.LIVE,
        at,
        fromMs: SECOND,
        text: "Make the smallest region bigger, tiny ones are hard to click.",
        delegation: "delegation-live-smallest",
      }),
      voiceLine(
        "voice-live-ack",
        CALL.LIVE,
        at + 3 * SECOND,
        4 * SECOND,
        "On it. I've asked the agent.",
      ),
      turn,
      callerLine({
        id: "voice-live-queued",
        call: CALL.LIVE,
        at: at + 40 * SECOND,
        fromMs: 41 * SECOND,
        text: "And keep the outline while its thread is open.",
        delegation: "delegation-live-outline",
      }),
      voiceLine(
        "voice-live-queued-ack",
        CALL.LIVE,
        at + 44 * SECOND,
        45 * SECOND,
        "Added that to what it's doing.",
      ),
      callerLine({
        id: "voice-live-growing",
        call: CALL.LIVE,
        at: at + 52 * SECOND,
        fromMs: 53 * SECOND,
        text: GROWING_WORDS.slice(0, spoken).join(" "),
      }),
    ],
    word: {
      status: AGENT_STATUS.RUNNING,
      runStartedAt: at + 6 * SECOND,
      title: base.word?.title ?? PICTURE_COMMENTS.AGENT_TITLE,
      caughtUp: true,
      calls: [{ callId: CALL.LIVE, callerId: MEMBER_ID, startedAt: at }],
    },
  };

  staged = { spoken, base, transcript };

  return transcript;
}

export function voiceLiveHold(): AsyncIteratorClass<never, void> {
  const hold = {};
  let closed = false;

  return new AsyncIteratorClass<never, void>(
    async () => {
      if (!closed) holds.add(hold);

      while (!closed) {
        await rendererPause(WORD_MS);

        if (closed || holds.values().next().value !== hold || spoken >= GROWING_WORDS.length) {
          continue;
        }

        spoken += 1;
        fixtureMoved();
      }

      return { done: true, value: undefined };
    },
    async () => {
      closed = true;
      holds.delete(hold);
    },
  );
}
