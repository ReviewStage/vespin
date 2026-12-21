import { expect, test } from "vitest";
import { REPLAY_TOOL_STATE, REPLAY_VALUE_FORM, toolStep } from "./agent-replay.js";
import { CODEX_TOOL } from "./agent-tools.js";
import { STEP_VIEW, stepView } from "./replay-card-model.js";
import { TOOL_BLOCK } from "./tool-call-block.js";
import { CALL_KIND } from "./turn-rows.js";

test("a call whose input was cut to text keeps its summary's files, shows the text, and draws its result as the tool does", () => {
  const input = '{"changes":[{"path":"a.ts"…[9000 characters omitted]…{"path":"b.ts"}]}';

  const step = toolStep({
    summary: "Edited: a.ts, b.ts",
    state: REPLAY_TOOL_STATE.DONE,
    tool: CODEX_TOOL.FILE_CHANGE,
    input,
    inputForm: REPLAY_VALUE_FORM.TEXT,
    output: '{"status":"completed"}',
    outputForm: REPLAY_VALUE_FORM.JSON,
  });

  expect(stepView(step)).toMatchObject({
    kind: STEP_VIEW.CALL,
    view: {
      kind: CALL_KIND.EDIT,
      subject: "a.ts, b.ts",
      input: { kind: TOOL_BLOCK.TEXT, text: input },
      output: { text: "completed" },
    },
  });
});
