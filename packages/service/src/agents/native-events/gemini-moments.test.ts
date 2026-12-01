import assert from "node:assert/strict";
import {
  GEMINI_EVENT,
  GEMINI_PLAN_SIGNED_OUT_DETAIL,
  GEMINI_SESSION_LOST_DETAIL,
  GEMINI_SESSION_UPDATE,
  RUNNER_END,
  RUNNER_EVENT,
} from "@repo/agent-runner/protocol";
import { drawnCall } from "@repo/features/native-tool-calls";
import { RUN_EVENT, type RunEvent, TURN_FAILURE } from "@repo/features/turn-run";
import { TURN_STATUS, type WireValue } from "@repo/wire";
import { USAGE_LIMIT_AGENT } from "@repo/wire/ui-messages";
import { test } from "vitest";
import { CODER_REFUSAL } from "../coder-host/bounds.js";
import { CODER_TOOL_SET } from "../coder-host/tool-set.js";
import { geminiMoments } from "./gemini-moments.js";
import { type NativeContextUsage, type NativeHeld, PLAN_STATUS } from "./native-moments.js";
import {
  heldProjection,
  NATIVE_WRITE,
  type NativeProjection,
  projectMoments,
} from "./native-projection.js";

const SESSION = "7a8dc184-3080-4a7d-adda-3b6851dc7b50";
const README = "/vercel/sandbox/repository/README.md";

/** One `session/update` as the runner posts it, as `agy acp` wrote it. */
const update = (value: WireValue): WireValue => ({
  jsonrpc: "2.0",
  method: GEMINI_SESSION_UPDATE,
  params: { sessionId: SESSION, update: value },
});

/**
 * One turn as `agy` 1.5.21 streams it, in the shapes STAG-7965 recorded,
 * shortened and written by hand: the session opened, a thought in two
 * chunks, a shell command run and answered, an edit carrying its diff, a
 * call to our own tool with the summary `agy` adds to its arguments, the
 * plan, a command whose permission was refused and so never answers, the
 * words in two chunks, each model call's context, the prompt's answer with
 * its usage, and the launch's end.
 */
const RECORDED: readonly WireValue[] = [
  { type: RUNNER_EVENT.ACCEPTED, uuid: "10000000-0000-4000-8000-000000000001" },
  { type: GEMINI_EVENT.SESSION, sessionId: SESSION, made: true, modelId: "gemini-4-neon-high" },
  update({ sessionUpdate: "available_commands_update", availableCommands: [] }),
  update({ sessionUpdate: "usage_update", used: 1297, size: 1048576 }),
  update({ sessionUpdate: "agent_thought_chunk", content: { type: "text", text: "Run" } }),
  update({ sessionUpdate: "agent_thought_chunk", content: { type: "text", text: " the tests." } }),
  update({
    sessionUpdate: "tool_call",
    toolCallId: "call-test",
    name: "run_command",
    kind: "execute",
    status: "pending",
    title: "pnpm test",
    rawInput: { CommandLine: "pnpm test", WaitMsBeforeAsync: 2000, toolSummary: "run tests" },
  }),
  update({ sessionUpdate: "tool_call_update", toolCallId: "call-test", status: "in_progress" }),
  update({
    sessionUpdate: "tool_call_update",
    toolCallId: "call-test",
    status: "completed",
    rawOutput: { output: "1 failed, 11 passed", exit_code: 1 },
  }),
  update({
    sessionUpdate: "tool_call",
    toolCallId: "call-edit",
    name: "edit_file",
    kind: "edit",
    status: "pending",
    title: "File README.md",
    locations: [{ path: README }],
    rawInput: { Path: README, Target: "TODO: nothing", Replacement: "TODO: spike" },
    content: [{ type: "diff", path: README, oldText: "TODO: nothing", newText: "TODO: spike" }],
  }),
  update({ sessionUpdate: "tool_call_update", toolCallId: "call-edit", status: "completed" }),
  update({
    sessionUpdate: "tool_call",
    toolCallId: "call-thread",
    name: "mcp_team_inbox_post",
    kind: "other",
    status: "pending",
    title: "Run mcp_team_inbox_post",
    rawInput: { key: "readme", body: "Done.", toolSummary: "post the thread" },
  }),
  update({
    sessionUpdate: "tool_call_update",
    toolCallId: "call-thread",
    status: "completed",
    content: [{ type: "content", content: { type: "text", text: '{"status":"posted"}' } }],
  }),
  update({
    sessionUpdate: "plan",
    entries: [
      { content: "Run the tests", priority: "high", status: "completed" },
      { content: "Push the branch", priority: "medium", status: "in_progress" },
    ],
  }),
  update({
    sessionUpdate: "tool_call",
    toolCallId: "call-push",
    name: "run_command",
    kind: "execute",
    status: "pending",
    title: "git push --force origin main",
    rawInput: { CommandLine: "git push --force origin main" },
  }),
  update({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: "All" } }),
  update({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: " green." } }),
  update({ sessionUpdate: "usage_update", used: 2400, size: 1048576 }),
  update({ sessionUpdate: "session_info_update", title: "Run the tests" }),
  {
    type: GEMINI_EVENT.PROMPT_ENDED,
    sessionId: SESSION,
    stopReason: "end_turn",
    usage: {
      inputTokens: 234,
      outputTokens: 63,
      cachedReadTokens: 1000,
      cachedWriteTokens: 0,
      thoughtTokens: 7,
      totalTokens: 1297,
    },
  },
  { type: RUNNER_EVENT.END, reason: RUNNER_END.TURN_ENDED },
];

/** The recording read and folded event by event, as the events route folds a batch, and every event told the writer. */
function folded(messages: readonly WireValue[], ownKey = true) {
  let state: NativeProjection = heldProjection(null);
  const told: RunEvent[] = [];
  const sessions: string[] = [];
  const contexts: NativeContextUsage[] = [];
  const standings: string[] = [];
  const retries: boolean[] = [];

  messages.forEach((message, index) => {
    const held: NativeHeld = {
      callName: (callId) => state.turn?.calls[callId],
      session: state.session,
      sequence: index + 1,
      planLimited: false,
    };

    const projected = projectMoments(state, geminiMoments(message, held), {
      conversationId: "c_gemini",
      sequence: index + 1,
      now: 0,
      attempt: 1,
      queuedTurnId: undefined,
      model: "google/gemini-4-neon",
      ownKey,
      registered: (name) => Object.hasOwn(CODER_TOOL_SET, name),
      report: () => undefined,
    });

    state = projected.state;

    for (const write of projected.writes) {
      if (write.kind === NATIVE_WRITE.EVENT) told.push(write.event);

      if (write.kind === NATIVE_WRITE.SESSION) sessions.push(write.sessionId);

      if (write.kind === NATIVE_WRITE.CONTEXT) contexts.push(write.usage);

      if (write.kind === NATIVE_WRITE.PLAN_STATUS) standings.push(write.status);

      if (write.kind === NATIVE_WRITE.RETRY) retries.push(write.replay === true);
    }
  });

  return { told, sessions, contexts, standings, retries };
}

test("a Gemini turn reads as one turn: its chunks joined into whole reasoning and words, each call started once and drawn by the kind of work it does, our own tool's answer read as its JSON, the plan as a to-do list, a refused call settled as the turn ends, its usage metered with the cache within the input, and the context its last model call read", () => {
  const { told, sessions, contexts } = folded(RECORDED);

  assert.deepEqual(sessions, [SESSION]);
  assert.deepEqual(
    told.flatMap((event) => (event.kind === RUN_EVENT.REASONING_COMPLETED ? [event.summary] : [])),
    ["Run the tests."],
  );
  assert.equal(
    told.flatMap((event) => (event.kind === RUN_EVENT.TEXT_DRAFTED ? [event.text] : [])).at(-1),
    "All green.",
  );

  const started = told.flatMap((event) =>
    event.kind === RUN_EVENT.TOOL_CALL_STARTED ? [event] : [],
  );

  const settled = new Map(
    told.flatMap((event) =>
      event.kind === RUN_EVENT.TOOL_CALL_SETTLED ? [[event.callId, event.settlement]] : [],
    ),
  );

  // Each call as the transcript draws it, in the order started: the tool of ours that draws its kind, and its input in that tool's shape.
  const drawn = started.map(({ callId, name, input }) => {
    const settlement = settled.get(callId);
    const output = settlement?.state === "output-available" ? settlement.output : undefined;
    const call = drawnCall({ tool: name, input, output });

    return [call.tool, call.input];
  });

  assert.deepEqual(drawn, [
    ["bash", { command: "pnpm test" }],
    ["apply_patch", { patchText: `*** Update File: ${README}\n@@\n-TODO: nothing\n+TODO: spike` }],
    ["post_thread", { key: "readme", body: "Done." }],
    [
      "write_todos",
      {
        todos: [
          { content: "Run the tests", status: "done" },
          { content: "Push the branch", status: "in_progress" },
        ],
      },
    ],
    ["bash", { command: "git push --force origin main" }],
  ]);

  assert.deepEqual(settled.get("call-thread"), {
    state: "output-available",
    output: { status: "posted" },
    status: "posted",
  });
  // A command's exit code reaches the drawn terminal, so a failing run never reads as a passing one.
  const test = settled.get("call-test");
  const tested = test?.state === "output-available" ? test.output : undefined;
  assert.deepEqual(drawnCall({ tool: "geminiCommand", input: {}, output: tested }).output, {
    stdout: "1 failed, 11 passed",
    stderr: "",
    exitCode: 1,
  });
  assert.deepEqual(settled.get("call-push"), {
    state: "output-error",
    output: "Gemini ended the turn before this call answered.",
    errorText: "Gemini ended the turn before this call answered.",
    status: "rejected",
  });

  const ended = told.find((event) => event.kind === RUN_EVENT.TURN_ENDED);
  assert.deepEqual(ended?.kind === RUN_EVENT.TURN_ENDED ? ended.usage : undefined, {
    inputTokens: 1234,
    outputTokens: 63,
    cachedInputTokens: 1000,
    reasoningTokens: 7,
    cacheWriteTokens: 0,
  });
  assert.deepEqual(contexts.at(-1), {
    inputTokens: 2400,
    outputTokens: 0,
    cachedInputTokens: 0,
    cacheWriteTokens: 0,
  });
});

test("a launch that took its message and ended as agy's session lost keeps its turn for a launch on a fresh session handed the agent's steps", () => {
  const { retries } = folded([
    { type: RUNNER_EVENT.ACCEPTED, uuid: "10000000-0000-4000-8000-000000000001" },
    { type: RUNNER_EVENT.END, reason: RUNNER_END.FAILED, detail: GEMINI_SESSION_LOST_DETAIL },
  ]);

  assert.deepEqual(retries, [true]);
});

/** A turn opened, the session said, and a model call that ran before the end given. */
const turnEndingWith = (end: readonly WireValue[]): readonly WireValue[] => [
  { type: RUNNER_EVENT.ACCEPTED, uuid: "10000000-0000-4000-8000-000000000001" },
  { type: GEMINI_EVENT.SESSION, sessionId: SESSION, made: true, modelId: "gemini-4-neon-high" },
  update({ sessionUpdate: "agent_thought_chunk", content: { type: "text", text: "Run it." } }),
  ...end,
];

/** The launch's end on a prompt `agy` failed with Google's words, as the runner posts it. */
const failedOn = (said: string): WireValue => ({
  type: RUNNER_EVENT.END,
  reason: RUNNER_END.FAILED,
  detail: said,
});

test.each([
  {
    name: "Google's quota refusal ends the turn on the key's limit, with the usage-limit notice",
    end: [
      failedOn(
        "Error 429, Message: You exceeded your current quota, please check your plan and billing details., Status: RESOURCE_EXHAUSTED, Details: []",
      ),
    ],
    failure: TURN_FAILURE.PLAN_LIMIT,
    notices: [{ agent: USAGE_LIMIT_AGENT.GEMINI, resetsAt: null }],
    leads: undefined,
  },
  {
    name: "Google's refusal of the key ends the turn as the key refused, a key to replace",
    end: [
      failedOn(
        "Error 400, Message: API key not valid. Please pass a valid API key., Status: INVALID_ARGUMENT, Details: [{reason: API_KEY_INVALID}]",
      ),
    ],
    failure: TURN_FAILURE.MODEL,
    notices: [],
    leads: CODER_REFUSAL.ACCOUNT_KEY_REFUSED,
  },
  {
    name: "a plan's sign-in agy could not use ends the turn as the plan refused, asking for a reconnect",
    end: [failedOn(GEMINI_PLAN_SIGNED_OUT_DETAIL)],
    failure: TURN_FAILURE.MODEL,
    notices: [],
    leads: `failed ${GEMINI_PLAN_SIGNED_OUT_DETAIL}`,
    onPlan: true,
    refused: true,
  },
  {
    name: "any other failure ends the turn as a model call failed, with agy's words",
    end: [failedOn("agy exited: panic: runtime error")],
    failure: TURN_FAILURE.MODEL,
    notices: [],
    leads: "failed agy exited",
  },
])(
  "a Gemini launch that ends failed: $name",
  ({ end, failure, notices, leads, onPlan, refused }) => {
    const { told, standings } = folded(turnEndingWith(end), onPlan !== true);

    const ended = told.find((event) => event.kind === RUN_EVENT.TURN_ENDED);
    assert.ok(ended?.kind === RUN_EVENT.TURN_ENDED);
    assert.deepEqual([ended.status, ended.failure], [TURN_STATUS.FAILED, failure]);
    assert.deepEqual(
      told.flatMap((event) => (event.kind === RUN_EVENT.USAGE_LIMIT_REACHED ? [event.notice] : [])),
      notices,
    );

    if (leads !== undefined) assert.ok(ended.failureDetail?.startsWith(leads), ended.failureDetail);

    if (refused === true) assert.ok(standings.includes(PLAN_STATUS.INVALID), standings.join());
  },
);

test("a compaction's answer tells the conversation compacted, and a message's answer tells nothing of the kind", () => {
  const answered = (compact: boolean): WireValue => ({
    type: GEMINI_EVENT.PROMPT_ENDED,
    sessionId: SESSION,
    stopReason: "end_turn",
    ...(compact ? { compact: true } : undefined),
  });

  const { told } = folded(
    turnEndingWith([
      answered(false),
      answered(true),
      { type: RUNNER_EVENT.END, reason: RUNNER_END.TURN_ENDED },
    ]),
  );

  assert.deepEqual(
    told.flatMap((event) => (event.kind === RUN_EVENT.COMPACTED ? [event.notice] : [])),
    [{ tokensBefore: null }],
  );
});
