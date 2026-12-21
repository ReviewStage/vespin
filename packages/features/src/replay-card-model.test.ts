import { cutMiddle } from "@repo/wire";
import { expect, test } from "vitest";
import { REPLAY_TOOL_STATE, REPLAY_VALUE_FORM, toolStep } from "./agent-replay.js";
import { AGENT_TOOL, CLAUDE_CODE_TOOL, CODEX_TOOL } from "./agent-tools.js";
import { AGENT_TODO_STATUS } from "./agent-wire.js";
import { replayTaskTodos, STEP_VIEW, stepView } from "./replay-card-model.js";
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

test("a call that started an agent still names it when its input was cut to text", () => {
  const step = toolStep({
    summary: "Used: start_agent",
    state: REPLAY_TOOL_STATE.DONE,
    tool: AGENT_TOOL.START_AGENT,
    input: '{"images":["a"…[9000 characters omitted]…"b"]}',
    inputForm: REPLAY_VALUE_FORM.TEXT,
    output: '{"agent":{"id":"agent-1","title":"Mic fix"}}',
    outputForm: REPLAY_VALUE_FORM.JSON,
  });

  expect(stepView(step)).toMatchObject({ agent: { id: "agent-1", title: "Mic fix" } });
});

test("a task list cut in its middle moves the tasks it still shows and drops none", () => {
  const ids = Array.from({ length: 100 }, (_, index) => index + 1);

  const call = (tool: string, input: string, output: string) =>
    toolStep({
      summary: `Used: ${tool}`,
      state: REPLAY_TOOL_STATE.DONE,
      tool,
      input,
      inputForm: REPLAY_VALUE_FORM.JSON,
      output,
      outputForm: REPLAY_VALUE_FORM.TEXT,
    });

  const made = ids.map((id) =>
    call(
      CLAUDE_CODE_TOOL.TASK_CREATE,
      JSON.stringify({ subject: `Step ${id}` }),
      `Task #${id} created successfully: Step ${id}`,
    ),
  );

  const list = ids.map((id) => `#${id} [completed] Step ${id}`).join("\n");
  const listing = call(CLAUDE_CODE_TOOL.TASK_LIST, "{}", cutMiddle(list, 1_000));
  const todos = replayTaskTodos([...made, listing]).get(made.length) ?? [];

  expect(todos.map((todo) => todo.content)).toEqual(ids.map((id) => `Step ${id}`));
  expect([todos[0], todos[49], todos[99]].map((todo) => todo?.status)).toEqual([
    AGENT_TODO_STATUS.DONE,
    AGENT_TODO_STATUS.PENDING,
    AGENT_TODO_STATUS.DONE,
  ]);
});
