import { expect, test } from "vitest";
import { HostedRefused, HostedUnanswered, hostedFailureFacts } from "./hosted-link.js";
import {
  FAILURE_KIND,
  type ShownFailureReport,
  type ShownFailureSentry,
  sendShownFailure,
} from "./shown-failure.js";
import { voiceCallFailureReport, voiceCallRefused } from "./voice-call-failure.js";
import {
  VOICE_CALL_FAILURE,
  type VoiceCallFailure,
  type VoiceCallPeerEvents,
  type VoiceCallSessionSeams,
  type VoiceCallState,
  voiceCallSession,
} from "./voice-call-session.js";
import { VOICE_CALL_STAGE } from "./voice-wire.js";

const CALL_ID = "0b6f3c2a-7d4e-4f1a-9c8b-2e3d4f5a6b7c";

const AGENT = { agentId: "agent-1", taskId: null } as const;

const SIGNED_IN = { network: { online: true }, account: { status: "signed-in" } } as const;

interface Steps {
  readonly open?: VoiceCallSessionSeams["open"];
  readonly answer?: () => Promise<void>;
}

function call(steps: Steps = {}) {
  const failures: VoiceCallFailure[] = [];
  const reports: ShownFailureReport[] = [];
  const said: (string | undefined)[] = [];
  const heardLive: (string | undefined)[] = [];
  let events: VoiceCallPeerEvents | undefined;
  let state: VoiceCallState | undefined;
  let answered: () => void = () => undefined;

  const connected = new Promise<void>((resolve) => {
    answered = resolve;
  });

  const session = voiceCallSession({
    connect: async (given) => {
      events = given;

      return {
        peer: {
          offer: async () => "offer",
          answer: steps.answer ?? (async () => answered()),
          channelOpen: () => true,
          send: () => undefined,
          closeChannel: () => undefined,
          silenceMicrophone: () => undefined,
          silenceSpeaker: () => undefined,
          release: () => undefined,
        },
      };
    },
    open: steps.open ?? (async () => ({ callId: CALL_ID, sdp: "answer" })),
    now: () => 1_000,
    onChange: (next) => {
      state = next;
    },
    onLive: () => heardLive.push(state?.stage),
    onFailure: (failure, cause, words) => {
      failures.push(failure);
      reports.push(voiceCallFailureReport(failure, cause, SIGNED_IN));
      said.push(words);
    },
  });

  session.start(AGENT);

  return {
    connected,
    hear: (type: string) => events?.onEvent(type),
    closeChannel: () => events?.onChannelClosed(),
    state: () => state,
    failures,
    reports,
    said,
    heardLive,
  };
}

test.each([
  {
    name: "GPT Live closes the session",
    end: (live: ReturnType<typeof call>) => live.hear("session.closed"),
  },
  { name: "the channel closes", end: (live: ReturnType<typeof call>) => live.closeChannel() },
])(
  "a call that ends before it is live says it could not be started when $name",
  async ({ end }) => {
    const live = call();
    await live.connected;
    end(live);

    expect(live.state()).toBeUndefined();
    expect(live.failures).toEqual([VOICE_CALL_FAILURE.NOT_STARTED]);
  },
);

test("a call says it is live once, then ends quietly when it closes", async () => {
  const live = call();
  await live.connected;

  expect(live.state()?.stage).toBe(VOICE_CALL_STAGE.CONNECTING);
  expect(live.heardLive).toEqual([]);
  live.hear("session.started");
  live.hear("session.started");

  expect(live.state()?.stage).toBe(VOICE_CALL_STAGE.LIVE);
  expect(live.heardLive).toEqual([VOICE_CALL_STAGE.LIVE]);
  live.hear("session.closed");

  expect(live.state()).toBeUndefined();
  expect(live.failures).toEqual([]);
});

function sentTo(reports: readonly ShownFailureReport[]) {
  const lines: { level: string; message: string }[] = [];
  const issues: string[] = [];

  const sentry: ShownFailureSentry = {
    captureException: (error, hint) => {
      issues.push(
        JSON.stringify([error.name, error.message, error.stack, String(error.cause), hint]),
      );

      return "";
    },
    logger: {
      warn: (message) => lines.push({ level: "warn", message }),
      error: (message) => lines.push({ level: "error", message }),
    },
    getActiveSpan: () => undefined,
    getCurrentScope: () => ({ getPropagationContext: () => ({ traceId: "0".repeat(32) }) }),
  };

  for (const report of reports) sendShownFailure(sentry, report);

  return { lines, issues };
}

test("a call the service could not open is an issue naming the service's refusal and its trace", async () => {
  const traceId = "a".repeat(32);

  const live = call({
    open: async () =>
      voiceCallRefused(
        {
          failure: "unanswered",
          cause: hostedFailureFacts(new HostedRefused({ refusal: "unavailable", traceId })),
        },
        undefined,
      ),
  });

  await expect.poll(() => live.failures).toEqual([VOICE_CALL_FAILURE.NOT_STARTED]);
  const { lines, issues } = sentTo(live.reports);

  expect(lines).toEqual([
    { level: "error", message: "A failure was shown on voice_call: unavailable" },
  ]);
  expect(issues).toHaveLength(1);
  expect(issues[0]).toContain(traceId);
});

test("a call WebRTC could not join is an issue naming the step, never the SDP line its error quotes", async () => {
  const live = call({
    answer: async () => {
      throw new TypeError(
        "Failed to parse SessionDescription. a=ice-pwd:hunter2 Invalid SDP line.",
      );
    },
  });

  await expect.poll(() => live.failures).toEqual([VOICE_CALL_FAILURE.NOT_STARTED]);
  const { lines, issues } = sentTo(live.reports);

  expect(lines).toEqual([{ level: "error", message: "A failure was shown on voice_call: answer" }]);
  expect(issues).toHaveLength(1);
  expect(issues[0]).toContain("TypeError");
  expect(issues[0]).not.toContain("hunter2");
});

test.each([
  {
    name: "an ended agent",
    refusal: { failure: "agent-retired" },
    words: "This agent has ended. Continue in a new one.",
    kind: FAILURE_KIND.REFUSED,
  },
  {
    name: "a lost network",
    refusal: {
      failure: "unanswered",
      cause: hostedFailureFacts(new HostedUnanswered({ fault: "network" })),
    },
    words: "Could not connect. Check your internet connection and try again.",
    kind: FAILURE_KIND.UNEXPECTED,
  },
] as const)(
  "a call stopped by $name says so and opens no issue",
  async ({ refusal, words, kind }) => {
    const live = call({ open: async () => voiceCallRefused(refusal, undefined) });

    await expect.poll(() => live.said).toEqual([words]);
    expect(live.reports.map((report) => report.kind)).toEqual([kind]);
    expect(sentTo(live.reports).issues).toEqual([]);
  },
);
