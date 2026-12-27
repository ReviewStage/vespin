import { describe, expect, it } from "@effect/vitest";
import type { Harness } from "@repo/agent-runner/protocol";
import type { WireValue } from "@repo/wire";
import { Effect, Logger } from "effect";
import { RUN_EVENT } from "../../core.js";
import { claudeCodeMoments } from "./claude-code-moments.js";
import { codexMoments } from "./codex-moments.js";
import { geminiMoments } from "./gemini-moments.js";
import {
  NATIVE_ENDING,
  NATIVE_MOMENT,
  type NativeHeld,
  type NativeMoment,
} from "./native-moments.js";
import {
  activityTold,
  heldProjection,
  NATIVE_WRITE,
  type NativeProjection,
  projectMoments,
} from "./native-projection.js";

it.effect(
  "a saved projection that does not decode is logged by its field, and none saved is not",
  () => {
    const logged: string[] = [];

    return Effect.gen(function* () {
      expect(yield* heldProjection(null)).toEqual({});
      expect(logged).toEqual([]);

      expect(
        yield* heldProjection({ session: "session", keptAliveAt: "a member's words" }),
      ).toEqual({});
      expect(logged).toHaveLength(1);
      expect(logged[0]).toMatch(/^Error .*keptAliveAt/);
      expect(logged[0]).not.toContain("a member's words");
    }).pipe(
      Effect.provide(
        Logger.layer([
          Logger.make(({ logLevel, message }) => {
            logged.push(`${logLevel} ${[message].flat().map(String).join(" ")}`);
          }),
        ]),
      ),
    );
  },
);

const SESSION = "00000000-0000-4000-8000-000000000001";

const claudeDelta = (delta: WireValue) => ({
  type: "stream_event",
  parent_tool_use_id: null,
  event: { type: "content_block_delta", delta },
});

const claudeMessage = (type: string, block: WireValue) => ({
  type,
  parent_tool_use_id: null,
  message: { role: type, content: [block] },
});

const codexNotice = (method: string, params: Readonly<Record<string, WireValue>>) => ({
  method,
  params: { threadId: SESSION, turnId: "turn_1", ...params },
});

const codexCommand = (status: string) => ({
  item: { type: "commandExecution", id: "call_1", command: "pnpm test", cwd: "/repo", status },
});

const geminiUpdate = (update: WireValue) => ({
  jsonrpc: "2.0",
  method: "session/update",
  params: { sessionId: SESSION, update },
});

const geminiChunk = (sessionUpdate: string, text: string) =>
  geminiUpdate({ sessionUpdate, content: { type: "text", text } });

const geminiCall = (sessionUpdate: string, status: string) =>
  geminiUpdate({
    sessionUpdate,
    toolCallId: "call_1",
    kind: "execute",
    status,
    title: "pnpm test",
    rawInput: { CommandLine: "pnpm test", toolSummary: "run the tests" },
  });

interface Provider {
  readonly name: string;
  readonly harness: Harness;
  readonly read: (message: WireValue, held: NativeHeld) => readonly NativeMoment[];
  readonly running: string | null;
  readonly thinks: readonly WireValue[];
  readonly starts: WireValue;
  readonly settles: WireValue;
  readonly writes: WireValue;
}

const PROVIDERS: readonly Provider[] = [
  {
    name: "Claude Code",
    harness: "claude_code",
    read: claudeCodeMoments,
    running: "Run the tests",
    thinks: [
      claudeDelta({ type: "thinking_delta", thinking: "**Reading the" }),
      claudeDelta({ type: "thinking_delta", thinking: " store**\n\nI open it." }),
    ],
    starts: claudeMessage("assistant", {
      type: "tool_use",
      id: "call_1",
      name: "Bash",
      input: { command: "pnpm test", description: "Run the tests" },
    }),
    settles: claudeMessage("user", { type: "tool_result", tool_use_id: "call_1", content: "ok" }),
    writes: claudeDelta({ type: "text_delta", text: "Done." }),
  },
  {
    name: "Codex",
    harness: "codex",
    read: codexMoments,
    running: null,
    thinks: [
      codexNotice("item/reasoning/summaryTextDelta", { itemId: "r", delta: "**Reading the" }),
      codexNotice("item/reasoning/summaryTextDelta", { itemId: "r", delta: " store**" }),
    ],
    starts: codexNotice("item/started", codexCommand("inProgress")),
    settles: codexNotice("item/completed", codexCommand("completed")),
    writes: codexNotice("item/agentMessage/delta", { itemId: "m", delta: "Done." }),
  },
  {
    name: "Gemini",
    harness: "gemini",
    read: geminiMoments,
    running: "Run the tests",
    thinks: [
      geminiChunk("agent_thought_chunk", "**Reading the"),
      geminiChunk("agent_thought_chunk", " store**\n\nI open it."),
    ],
    starts: geminiCall("tool_call", "in_progress"),
    settles: geminiCall("tool_call_update", "completed"),
    writes: geminiChunk("agent_message_chunk", "Done."),
  },
];

function written(
  harness: Harness,
  batches: readonly ((held: NativeHeld) => readonly NativeMoment[])[],
) {
  let state: NativeProjection = { session: SESSION };

  return batches.flatMap((momentsOf, sequence) => {
    const calls = state.turn?.calls ?? {};

    const moments = momentsOf({
      callName: (callId) => calls[callId],
      session: SESSION,
      sequence,
      planLimited: false,
    });

    const projected = projectMoments(state, moments, {
      conversationId: SESSION,
      sequence,
      now: sequence,
      attempt: 1,
      queuedTurnId: SESSION,
      model: undefined,
      harness,
      ownKey: false,
      canonicalCalls: new Map(),
      registered: () => true,
      report: () => undefined,
    });

    const { state: next, writes } = activityTold(projected.state, SESSION);
    state = next;

    return [...projected.writes, ...writes].flatMap((write) =>
      write.kind === NATIVE_WRITE.EVENT ? [write.event] : [],
    );
  });
}

function told(...turn: Parameters<typeof written>) {
  return written(...turn).flatMap((event) =>
    event.kind === RUN_EVENT.ACTIVITY_CHANGED ? [event.activity] : [],
  );
}

function activities({ harness, read }: Provider, messages: readonly WireValue[]) {
  return told(
    harness,
    messages.map((message) => (held) => read(message, held)),
  );
}

describe("a turn's live activity", () => {
  it.each(PROVIDERS)(
    "$name: a heading as it closes, a running call by the model's own words alone, and none once it settles or writes",
    (provider) => {
      const { thinks, starts, settles, writes, running } = provider;

      const labeled = running === null ? [] : [running];

      expect(activities(provider, [...thinks, starts, settles, ...thinks, writes])).toEqual([
        "Reading the store",
        ...labeled,
        null,
        "Reading the store",
        null,
      ]);
      expect(activities(provider, [starts, ...thinks])).toEqual(labeled);
    },
  );

  it("Codex: a second summary part's heading replaces the first, which no newline ends", () => {
    const delta = (words: string) =>
      codexNotice("item/reasoning/summaryTextDelta", { itemId: "r", delta: words });

    const [, codex] = PROVIDERS;

    if (codex === undefined) throw new Error("no Codex provider");
    expect(
      activities(codex, [
        delta("**Reading the store**"),
        codexNotice("item/reasoning/summaryPartAdded", { itemId: "r", summaryIndex: 1 }),
        delta("**Fixing the write**"),
      ]),
    ).toEqual(["Reading the store", "Fixing the write"]);
  });

  it("adds no step to the transcript for thinking heard only for its heading", () => {
    const kinds = written("codex", [
      () => [{ kind: NATIVE_MOMENT.THINKING_HEARD, text: "\n" }],
      () => [{ kind: NATIVE_MOMENT.THINKING_HEARD, text: "**Reading the store**" }],
    ]).map(({ kind }) => kind);

    expect(kinds).toContain(RUN_EVENT.ACTIVITY_CHANGED);
    expect(kinds).not.toContain(RUN_EVENT.STEP_STARTED);
  });

  it("drops a stopped attempt's call, so taking the line again does not bring its words back", () => {
    const started: NativeMoment = {
      kind: NATIVE_MOMENT.TOOL_STARTED,
      callId: "call_1",
      name: "Bash",
      input: { command: "pnpm test" },
      summary: "Run the tests",
    };

    expect(
      told("claude_code", [
        () => [started],
        () => [
          { kind: NATIVE_MOMENT.SESSION_LOST },
          { kind: NATIVE_MOMENT.ENDED, ending: NATIVE_ENDING.FAILED },
        ],
        () => [{ kind: NATIVE_MOMENT.LINE_ACCEPTED, clientId: SESSION }],
      ]),
    ).toEqual(["Run the tests", null]);
  });
});
