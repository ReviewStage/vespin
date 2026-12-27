import { it } from "@effect/vitest";
import { REPLAY_STEP_KIND, REPLAY_VALUE_FORM, type ReplayStep } from "@repo/features/agent-replay";
import {
  AGENT_TOOL,
  CLAUDE_CODE_TOOL,
  CODEX_TOOL,
  CURSOR_TOOL,
  GEMINI_TOOL,
} from "@repo/features/agent-tools";
import { AGENT_BOUNDS } from "@repo/features/agent-wire";
import { STEP_VIEW, stepView } from "@repo/features/replay-card-model";
import { TOOL_PART_STATE, toolPartType } from "@repo/wire/ui-messages";
import { Effect, Option } from "effect";
import { expect } from "vitest";
import type { StoredToolPart, WireValue } from "../../core.js";
import { callEntry, callStep } from "./replay.js";
import { fitReplay } from "./replay-summary.js";

const OMITTED = /…\[\d+ characters omitted\]…/u;

const BASE64_COMMAND = `echo ${"QUJD".repeat(8_750)} | base64 -d > /tmp/out.bin`;

function answered(tool: string, input: WireValue, output: WireValue): StoredToolPart {
  return {
    type: toolPartType(tool),
    toolCallId: "call",
    state: TOOL_PART_STATE.OUTPUT_AVAILABLE,
    input,
    output,
  };
}

it("a short call keeps its input and output whole, each in the form it was stored in", () => {
  expect(callStep(answered(CLAUDE_CODE_TOOL.BASH, { command: "ls" }, "a.ts"))).toMatchObject({
    input: '{"command":"ls"}',
    inputForm: REPLAY_VALUE_FORM.JSON,
    output: "a.ts",
    outputForm: REPLAY_VALUE_FORM.TEXT,
  });
});

it.each<[string, WireValue, string]>([
  [CLAUDE_CODE_TOOL.READ, { file_path: "src/a.ts" }, "Read: src/a.ts"],
  [
    CLAUDE_CODE_TOOL.EDIT,
    { file_path: "src/a.ts", old_string: "a", new_string: "b" },
    "Edited: src/a.ts",
  ],
  [CODEX_TOOL.IMAGE_VIEW, { path: "shot.png" }, "Read: shot.png"],
  [
    CODEX_TOOL.FILE_CHANGE,
    {
      changes: [
        { path: "a.ts", kind: { type: "update", move_path: "b.ts" }, diff: "@@\n-a\n+b" },
        { path: "c.ts", kind: { type: "delete" }, diff: "c" },
      ],
    },
    "Edited: a.ts, b.ts, c.ts",
  ],
  [CODEX_TOOL.MCP_TOOL_CALL, { server: "linear", tool: "get_issue" }, "Used: linear.get_issue"],
  [CURSOR_TOOL.DELETE, { path: "src/a.ts" }, "Deleted: src/a.ts"],
  [CURSOR_TOOL.LS, { path: "src" }, "Listed: src"],
  [CURSOR_TOOL.SEM_SEARCH, { query: "where turns end" }, "Searched: where turns end"],
  [CURSOR_TOOL.WEB_SEARCH, { searchTerm: "effect 4" }, "Searched the web for: effect 4"],
  [CURSOR_TOOL.WEB_FETCH, { url: "https://a.test" }, "Fetched: https://a.test"],
  [GEMINI_TOOL.EDIT, { diffs: [{ path: "a.ts", oldText: "a", newText: "b" }] }, "Edited: a.ts"],
  [GEMINI_TOOL.MOVE, { path: "a.ts" }, "Moved: a.ts"],
])("a %s call's entry says what it did and to what", (tool, input, entry) => {
  expect(callEntry(answered(tool, input, ""))).toBe(entry);
});

it("a huge command and its output are cut in the middle and still draw as that command", () => {
  const stdout = `first line\n${"x".repeat(50_000)}\nlast line`;

  const step = callStep(
    answered(AGENT_TOOL.BASH, { command: BASE64_COMMAND }, { stdout, stderr: "", exitCode: 1 }),
  );

  for (const [words = "", form] of [
    [step.input, step.inputForm],
    [step.output, step.outputForm],
  ]) {
    expect(form).toBe(REPLAY_VALUE_FORM.JSON);
    expect(words.length).toBeLessThanOrEqual(AGENT_BOUNDS.MAX_PART_CHARS);
    expect(words.length).toBeGreaterThan(AGENT_BOUNDS.MAX_PART_CHARS - 100);
  }

  const drawn = stepView(step);
  expect(drawn.kind).toBe(STEP_VIEW.CALL);

  if (drawn.kind !== STEP_VIEW.CALL) return;
  expect(drawn.view.subject).toMatch(/^echo QUJD/u);
  expect(drawn.view.input.text).toMatch(OMITTED);
  expect(drawn.view.input.text).toMatch(/> \/tmp\/out\.bin$/u);
  expect(drawn.view.output?.text).toMatch(/^first line\n/u);
  expect(drawn.view.output?.text).toMatch(/\nlast line\nexit 1$/u);
});

it("a long error is cut in the middle, keeping its last words", () => {
  const step = callStep({
    type: toolPartType(AGENT_TOOL.BASH),
    toolCallId: "call",
    state: TOOL_PART_STATE.OUTPUT_ERROR,
    input: { command: "make" },
    errorText: `make failed\n${"x".repeat(50_000)}\nmissing separator`,
  });

  expect(step.output?.length).toBeLessThanOrEqual(AGENT_BOUNDS.MAX_PART_CHARS);
  expect(step.output).toMatch(OMITTED);
  expect(step.output).toMatch(/^make failed\n/u);
  expect(step.output).toMatch(/\nmissing separator$/u);
});

it("an input long for its many small values is cut as text and keeps its summary", () => {
  const changes = Array.from({ length: 500 }, (_, index) => ({ path: `src/${index}.ts` }));
  const step = callStep(answered(CODEX_TOOL.FILE_CHANGE, { changes }, { status: "completed" }));

  expect(step.inputForm).toBe(REPLAY_VALUE_FORM.TEXT);
  expect(step.input?.length).toBeLessThanOrEqual(AGENT_BOUNDS.MAX_PART_CHARS);
  expect(step.input).toMatch(OMITTED);
  expect(stepView(step)).toMatchObject({
    view: { subject: expect.stringMatching(/^src\/0\.ts, src\/1\.ts/u) },
  });
});

it.effect("a run of huge calls leaves room in a replay for the steps before it", () =>
  Effect.gen(function* () {
    const said: readonly ReplayStep[] = Array.from({ length: 300 }, (_, index) => ({
      kind: REPLAY_STEP_KIND.SAID,
      summary: `Said: step ${index}`,
      words: `step ${index}`,
    }));

    const calls = Array.from({ length: 8 }, () =>
      callStep(answered(AGENT_TOOL.BASH, { command: BASE64_COMMAND }, { exitCode: 0 })),
    );

    const steps = [...said, ...calls];

    const fitted = yield* fitReplay(steps, undefined, 100_000, () => Effect.succeed(Option.none()));

    expect(fitted.kept.length).toBe(steps.length);
  }),
);
