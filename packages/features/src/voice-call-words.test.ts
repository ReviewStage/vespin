import { expect, test } from "vitest";
import { CALL_LINE, callLine } from "./voice-call-words.js";
import { VOICE_CALL_STAGE } from "./voice-wire.js";

const WORKING = { action: "pnpm test" };

test.each([
  {
    stage: VOICE_CALL_STAGE.CONNECTING,
    muted: false,
    agent: undefined,
    kind: CALL_LINE.CONNECTING,
    words: "Connecting…",
  },
  {
    stage: VOICE_CALL_STAGE.CONNECTING,
    muted: true,
    agent: WORKING,
    kind: CALL_LINE.CONNECTING,
    words: "Connecting…",
  },
  {
    stage: VOICE_CALL_STAGE.LIVE,
    muted: false,
    agent: undefined,
    kind: CALL_LINE.LIVE,
    words: "Listening",
  },
  {
    stage: VOICE_CALL_STAGE.LIVE,
    muted: false,
    agent: WORKING,
    kind: CALL_LINE.LIVE,
    words: "Working · pnpm test",
  },
  {
    stage: VOICE_CALL_STAGE.LIVE,
    muted: true,
    agent: WORKING,
    kind: CALL_LINE.MUTED,
    words: "Muted",
  },
  {
    stage: VOICE_CALL_STAGE.ENDING,
    muted: false,
    agent: WORKING,
    kind: CALL_LINE.ENDING,
    words: "Ending…",
  },
])(
  "a $stage call with microphone muted $muted reads $words",
  ({ stage, muted, agent, kind, words }) => {
    expect(callLine({ stage, microphoneMuted: muted }, agent)).toEqual({ kind, words });
  },
);
