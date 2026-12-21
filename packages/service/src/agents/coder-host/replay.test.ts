import { it } from "@effect/vitest";
import { REPLAY_STEP_KIND, REPLAY_VALUE_FORM, type ReplayStep } from "@repo/features/agent-replay";
import { AGENT_TOOL, CLAUDE_CODE_TOOL, CODEX_TOOL } from "@repo/features/agent-tools";
import { AGENT_BOUNDS } from "@repo/features/agent-wire";
import { STEP_VIEW, stepView } from "@repo/features/replay-card-model";
import { TOOL_PART_STATE, toolPartType } from "@repo/wire/ui-messages";
import { Effect, Option } from "effect";
import { expect } from "vitest";
import type { StoredToolPart, WireValue } from "../../core.js";
import { callStep } from "./replay.js";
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
