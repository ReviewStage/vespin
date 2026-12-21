import { AsyncIteratorClass } from "@orpc/client";
import { LIVED_IN_ME, refOf } from "@repo/demo/people";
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
  "Oh, and while it's in there, make the reminder email say who sent the invite and how many days are left on it".split(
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
    { command: "pnpm test src/members", description: "Run the members tests" },
    {
      stdout: " ✓ src/members/invite.test.ts (2 tests)\n\n Tests  2 passed",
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

  const expiry = journal("voice-turn-expiry", at + 12 * SECOND, [
    patch(
      "voice-expiry-patch",
      "src/members/invite.ts",
      "export const INVITE_TTL_DAYS = 7;",
      "export const INVITE_TTL_DAYS = 3;",
    ),
    tests("voice-expiry-test"),
    { type: "text", text: "An invite now expires after three days. The members tests pass." },
  ]);

  const expiredPage = journal("voice-turn-expired-page", at + 3 * MINUTE + 20 * SECOND, [
    patch(
      "voice-expired-patch",
      "src/pages/invite.tsx",
      "<Button>Back to sign in</Button>",
      "<Button onClick={askAgain}>Ask for a new invite</Button>",
    ),
    patch(
      "voice-expired-mail",
      "src/members/invite-mail.ts",
      "to: workspace.owner.email,",
      "to: invite.invitedBy.email,",
    ),
    tests("voice-expired-test"),
    {
      type: "text",
      text: "The expired page's button reads **Ask for a new invite** now, and pressing it emails whoever sent the first invite, by name.",
    },
  ]);

  const rename = journal("voice-turn-rename", at + 6 * MINUTE + 10 * SECOND, [
    patch(
      "voice-rename-patch",
      "src/members/invite.ts",
      "export const INVITE_TTL_DAYS = 3;",
      "export const inviteTtlDays = 3;",
    ),
    { type: "text", text: "Renamed the setting to `inviteTtlDays` everywhere it's read." },
  ]);

  return [
    own(
      "voice-ask-expiry",
      0,
      "Can you make the invite expire after three days instead of seven?",
      "delegation-expiry",
    ),
    voice("voice-ack-expiry", 4 * SECOND, "Sure, I'll ask the agent to change that."),
    expiry,
    own("voice-small-talk", 30 * SECOND, "While it works: is the pull request still green?"),
    voice("voice-small-talk-answer", 33 * SECOND, "It is. Two approvals, and every check passed."),
    voice(
      "voice-retell-expiry",
      2 * MINUTE + 20 * SECOND,
      "Done. Invites now expire after three days, and the tests pass.",
    ),
    voice(
      "voice-cut-off",
      2 * MINUTE + 34 * SECOND,
      "Anything else, or should I leave it to the merge queue, which should reach it in",
    ),
    own(
      "voice-monologue-1",
      2 * MINUTE + 41 * SECOND,
      "Sorry, one more thing on the expired page.",
      "delegation-page",
    ),
    own(
      "voice-monologue-2",
      2 * MINUTE + 47 * SECOND,
      "The button should say ask for a new invite,",
      "delegation-page",
    ),
    own(
      "voice-monologue-3",
      2 * MINUTE + 55 * SECOND,
      "and it should email whoever sent the first invite, not the workspace owner.",
      "delegation-page",
    ),
    voice("voice-ack-page", 3 * MINUTE + SECOND, "Got it. Passing that on."),
    expiredPage,
    {
      id: "voice-typed",
      role: MESSAGE_ROLE.USER,
      parts: said("Use the inviter's name in that email, not their address."),
      sentAt: at + 3 * MINUTE + 50 * SECOND,
      arrivedIn: { journalId: expiredPage.id, afterStep: 2 },
    },
    voice(
      "voice-retell-page",
      5 * MINUTE + 25 * SECOND,
      "That's in. The expired page asks for a new invite, and the email goes to whoever sent the first one, by name.",
    ),
    own("voice-edited-said", 5 * MINUTE + 40 * SECOND, "Rename the flag to invite TTL days."),
    own(
      "voice-edited-sent",
      6 * MINUTE + 5 * SECOND,
      "Rename the setting to inviteTtlDays.",
      "delegation-rename",
    ),
    rename,
    voice("voice-retell-rename", 8 * MINUTE + 15 * SECOND, "Renamed. It's inviteTtlDays now."),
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
      text: "Is the invite email actually going out yet?",
      teammate: true,
    }),
    voiceLine(
      "voice-teammate-answer",
      CALL.TEAMMATE,
      at + 70 * MINUTE + 5 * SECOND,
      7 * SECOND,
      "Not yet. The agent only writes it to the log for now; wiring it up is the first follow-up in its last reply.",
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
    line("at-once-ada-ask", false, 0, "Has the merge queue taken the pull request yet?"),
    line("at-once-grace-ask", true, 2 * SECOND, "Do expired links still work after the change?"),
    voice("at-once-ada-answer", false, 4 * SECOND, "Yes, it's second in the queue."),
    voice(
      "at-once-grace-answer",
      true,
      6 * SECOND,
      "No. An expired link asks for a new invite now.",
    ),
    line("at-once-ada-bye", false, 9 * SECOND, "Great, thanks."),
    line("at-once-grace-bye", true, 12 * SECOND, "Perfect, that's all."),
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
        { filePath: "src/members/invite.ts" },
        { content: "export const INVITE_TTL_DAYS = 7;" },
      ),
      patch(
        "voice-live-patch",
        "src/members/invite.ts",
        "export const INVITE_TTL_DAYS = 7;",
        "export const INVITE_TTL_DAYS = 3;",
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
        text: "Make the invite expire after three days instead of seven.",
        delegation: "delegation-live-expiry",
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
        text: "And send a reminder the day before it expires.",
        delegation: "delegation-live-reminder",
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
      title: base.word?.title ?? "Add teammate invitations",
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
