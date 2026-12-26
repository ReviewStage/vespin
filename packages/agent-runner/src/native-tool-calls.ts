import { isRecord, isWireArray, isWireNumber, isWireString, type WireValue } from "@repo/wire";
import { MODEL_PROVIDER } from "@repo/wire/agents";
import { CANONICAL_TOOL } from "@repo/wire/ui-messages";
import { CLAUDE_CODE_TOOL, CODEX_TOOL, CURSOR_TOOL, GEMINI_TOOL } from "./protocol.js";

const TODO_STATUS = { IN_PROGRESS: "in_progress", DONE: "done" } as const;

export interface DrawnCall {
  readonly tool: string;
  readonly input: WireValue | undefined;
  readonly output: WireValue | undefined;
}

type NativeCallReading = (call: DrawnCall) => DrawnCall;

function answerWords(output: WireValue | undefined): string | undefined {
  return isWireString(output) ? output : undefined;
}

function wordsUnder(output: WireValue | undefined, key: string): WireValue | undefined {
  const words = answerWords(output);

  return words === undefined ? output : { [key]: words };
}

function terminalAnswer(output: WireValue | undefined): WireValue | undefined {
  const words = answerWords(output);

  return words === undefined ? output : { stdout: words, stderr: "", exitCode: 0 };
}

function inputString(input: WireValue | undefined, key: string): string | undefined {
  return isRecord(input) && isWireString(input[key]) ? input[key] : undefined;
}

function withMaker(input: WireValue | undefined, maker: string): WireValue | undefined {
  const model = inputString(input, "model");

  if (!isRecord(input) || model === undefined || model.includes("/")) return input;

  return { ...input, model: `${maker}/${model}` };
}

function patchLines(mark: string, words: string | undefined): readonly string[] {
  if (words === undefined || words === "") return [];
  const lines = words.split("\n");

  if (words.endsWith("\n")) lines.pop();

  return lines.map((line) => `${mark}${line}`);
}

function patchOf(path: string, hunk: string, removed: readonly string[], added: readonly string[]) {
  return [`*** Update File: ${path}`, hunk, ...removed, ...added].join("\n");
}

function todoStatus(status: WireValue | undefined): WireValue | undefined {
  return status === "completed" ? TODO_STATUS.DONE : status;
}

function todosInput(input: WireValue | undefined): WireValue | undefined {
  const todos = isRecord(input) ? input.todos : undefined;

  if (!isWireArray(todos)) return input;

  return {
    todos: todos.map((todo) =>
      isRecord(todo)
        ? { content: todo.content ?? "", status: todoStatus(todo.status) ?? "" }
        : todo,
    ),
  };
}

function watched(input: WireValue | undefined): string {
  const socket = isRecord(input) ? input.ws : undefined;

  return inputString(input, "command") ?? inputString(socket, "url") ?? "";
}

const CLAUDE_CODE_CALLS: Record<
  (typeof CLAUDE_CODE_TOOL)[keyof typeof CLAUDE_CODE_TOOL],
  NativeCallReading
> = {
  [CLAUDE_CODE_TOOL.BASH]: ({ input, output }) => ({
    tool: CANONICAL_TOOL.BASH,
    input,
    output: terminalAnswer(output),
  }),
  [CLAUDE_CODE_TOOL.MONITOR]: ({ input, output }) => ({
    tool: CANONICAL_TOOL.BASH,
    input: { command: watched(input), description: inputString(input, "description") ?? "" },
    output: terminalAnswer(output),
  }),
  [CLAUDE_CODE_TOOL.READ]: ({ input, output }) => ({
    tool: CANONICAL_TOOL.READ_FILE,
    input: { filePath: inputString(input, "file_path") ?? "" },
    output: wordsUnder(output, "content"),
  }),
  [CLAUDE_CODE_TOOL.WRITE]: ({ input, output }) => ({
    tool: CANONICAL_TOOL.WRITE_FILE,
    input: {
      filePath: inputString(input, "file_path") ?? "",
      content: inputString(input, "content") ?? "",
    },
    output,
  }),
  [CLAUDE_CODE_TOOL.EDIT]: ({ input, output }) => ({
    tool: CANONICAL_TOOL.APPLY_PATCH,
    input: {
      patchText: patchOf(
        inputString(input, "file_path") ?? "",
        isRecord(input) && input.replace_all === true ? "@@ every occurrence" : "@@",
        patchLines("-", inputString(input, "old_string")),
        patchLines("+", inputString(input, "new_string")),
      ),
    },
    output,
  }),
  [CLAUDE_CODE_TOOL.NOTEBOOK_EDIT]: ({ input, output }) => {
    const mode = inputString(input, "edit_mode") ?? "replace";
    const cell = inputString(input, "cell_id");

    return {
      tool: CANONICAL_TOOL.APPLY_PATCH,
      input: {
        patchText: patchOf(
          inputString(input, "notebook_path") ?? "",
          cell === undefined ? `@@ ${mode} cell` : `@@ ${mode} cell ${cell}`,
          [],
          mode === "delete" ? [] : patchLines("+", inputString(input, "new_source")),
        ),
      },
      output,
    };
  },
  [CLAUDE_CODE_TOOL.GLOB]: ({ input, output }) => ({
    tool: CANONICAL_TOOL.GLOB,
    input,
    output: wordsUnder(output, "content"),
  }),
  [CLAUDE_CODE_TOOL.GREP]: ({ input, output }) => ({
    tool: CANONICAL_TOOL.GREP,
    input,
    output: wordsUnder(output, "content"),
  }),
  [CLAUDE_CODE_TOOL.WEB_FETCH]: ({ input, output }) => ({
    tool: CANONICAL_TOOL.READ_WEB_PAGE,
    input: { url: inputString(input, "url") ?? "" },
    output: wordsUnder(output, "text"),
  }),
  [CLAUDE_CODE_TOOL.WEB_SEARCH]: ({ input, output }) => ({
    tool: CANONICAL_TOOL.WEB_SEARCH,
    input: { query: inputString(input, "query") ?? "" },
    output,
  }),
  [CLAUDE_CODE_TOOL.TODO_WRITE]: ({ input, output }) => ({
    tool: CANONICAL_TOOL.WRITE_TODOS,
    input: todosInput(input),
    output,
  }),
  [CLAUDE_CODE_TOOL.SKILL]: ({ input, output }) => ({
    tool: CANONICAL_TOOL.LOAD_SKILL,
    input: { skill: inputString(input, "skill") ?? "" },
    output,
  }),
  [CLAUDE_CODE_TOOL.SCHEDULE_WAKEUP]: (call) => call,
  [CLAUDE_CODE_TOOL.TASK_CREATE]: (call) => call,
  [CLAUDE_CODE_TOOL.TASK_UPDATE]: (call) => call,
  [CLAUDE_CODE_TOOL.TASK_LIST]: (call) => call,
  [CLAUDE_CODE_TOOL.TASK_GET]: (call) => call,
  [CLAUDE_CODE_TOOL.TASK_STOP]: (call) => call,
  [CLAUDE_CODE_TOOL.SEND_MESSAGE]: (call) => call,
  [CLAUDE_CODE_TOOL.AGENT]: (call) => ({
    ...call,
    input: withMaker(call.input, MODEL_PROVIDER.ANTHROPIC),
  }),
};

function codexTerminalAnswer(output: WireValue | undefined): WireValue | undefined {
  if (!isRecord(output) || !isWireString(output.output)) return output;
  const exitCode = isWireNumber(output.exitCode) ? output.exitCode : 0;

  return { stdout: output.output, stderr: "", exitCode };
}

const CODEX_CHANGE_HEADER: ReadonlyMap<string, string> = new Map([
  ["add", "Add"],
  ["delete", "Delete"],
  ["update", "Update"],
]);

function codexFilePatch(change: WireValue): readonly string[] {
  const path = inputString(change, "path") ?? "";
  const kind = isRecord(change) ? change.kind : undefined;
  const type = inputString(kind, "type") ?? "update";
  const diff = inputString(change, "diff");
  const header = `*** ${CODEX_CHANGE_HEADER.get(type) ?? "Update"} File: ${path}`;

  if (type === "add") return [header, ...patchLines("+", diff)];

  if (type === "delete") return [header, ...patchLines("-", diff)];
  const moved = inputString(kind, "move_path");

  return [
    header,
    ...(moved === undefined ? [] : [`*** Move to: ${moved}`]),
    ...patchLines("", diff),
  ];
}

function codexPatch(input: WireValue | undefined): WireValue | undefined {
  const changes = isRecord(input) ? input.changes : undefined;

  if (!isWireArray(changes)) return input;

  return { patchText: changes.flatMap(codexFilePatch).join("\n") };
}

function codexStepStatus(status: WireValue | undefined): WireValue | undefined {
  if (status === "inProgress") return TODO_STATUS.IN_PROGRESS;

  if (status === "completed") return TODO_STATUS.DONE;

  return status;
}

function codexTodosInput(input: WireValue | undefined): WireValue | undefined {
  const plan = isRecord(input) ? input.plan : undefined;

  if (!isWireArray(plan)) return input;

  return {
    todos: plan.map((step) =>
      isRecord(step)
        ? { content: step.step ?? "", status: codexStepStatus(step.status) ?? "" }
        : step,
    ),
  };
}

const CODEX_SUBAGENT_DOING: ReadonlyMap<string, string> = new Map([
  ["wait", "Wait for subagents"],
  ["closeAgent", "Close a subagent"],
  ["resumeAgent", "Resume a subagent"],
]);

const CODEX_SPAWN_AGENT = "spawnAgent";

function codexSpawnInput(input: WireValue | undefined): WireValue | undefined {
  const model = inputString(input, "model");
  const effort = inputString(input, "effort");

  return withMaker(
    {
      prompt: inputString(input, "prompt") ?? "",
      ...(model === undefined ? undefined : { model }),
      ...(effort === undefined ? undefined : { effort }),
    },
    MODEL_PROVIDER.OPENAI,
  );
}

function codexSubagentInput(input: WireValue | undefined): WireValue | undefined {
  if (!isRecord(input)) return input;
  const prompt = inputString(input, "prompt") ?? "";
  const tool = inputString(input, "tool") ?? "";

  return prompt.trim() === ""
    ? { prompt, description: CODEX_SUBAGENT_DOING.get(tool) ?? tool }
    : { prompt };
}

function codexSubagentAnswer(output: WireValue | undefined): WireValue | undefined {
  const states = isRecord(output) ? output.agentsStates : undefined;

  if (!isRecord(states)) return output;

  const words = Object.values(states).flatMap((state) => {
    const message = inputString(state, "message")?.trim();

    return message === undefined || message === "" ? [] : [message];
  });

  return words.length > 0 ? words.join("\n\n") : (inputString(output, "status") ?? output);
}

const MS_PER_SECOND = 1000;

function codexSleptSeconds(value: WireValue | undefined): number | undefined {
  const durationMs = isRecord(value) ? value.durationMs : undefined;

  return isWireNumber(durationMs) ? durationMs / MS_PER_SECOND : undefined;
}

function codexSleepInput(input: WireValue | undefined): WireValue | undefined {
  const seconds = codexSleptSeconds(input);

  return seconds === undefined ? input : { seconds };
}

function codexSleepAnswer(output: WireValue | undefined): WireValue | undefined {
  const waitedSeconds = codexSleptSeconds(output);

  return waitedSeconds === undefined ? output : { waitedSeconds };
}

const CODEX_CALLS: Record<(typeof CODEX_TOOL)[keyof typeof CODEX_TOOL], NativeCallReading> = {
  [CODEX_TOOL.COMMAND_EXECUTION]: ({ input, output }) => ({
    tool: CANONICAL_TOOL.BASH,
    input: { command: inputString(input, "command") ?? "" },
    output: codexTerminalAnswer(output),
  }),
  [CODEX_TOOL.FILE_CHANGE]: ({ input, output }) => ({
    tool: CANONICAL_TOOL.APPLY_PATCH,
    input: codexPatch(input),
    output: inputString(output, "status") ?? output,
  }),
  [CODEX_TOOL.WEB_SEARCH]: ({ input, output }) => ({
    tool: CANONICAL_TOOL.WEB_SEARCH,
    input: { query: inputString(input, "query") ?? "" },
    output,
  }),
  [CODEX_TOOL.IMAGE_VIEW]: ({ input, output }) => ({
    tool: CANONICAL_TOOL.READ_FILE,
    input: { filePath: inputString(input, "path") ?? "" },
    output: wordsUnder(output, "content"),
  }),
  [CODEX_TOOL.SLEEP]: ({ input, output }) => ({
    tool: CANONICAL_TOOL.SLEEP,
    input: codexSleepInput(input),
    output: codexSleepAnswer(output),
  }),
  [CODEX_TOOL.TODO_LIST]: ({ input, output }) => ({
    tool: CANONICAL_TOOL.WRITE_TODOS,
    input: codexTodosInput(input),
    output,
  }),
  [CODEX_TOOL.MCP_TOOL_CALL]: ({ input, output }) => ({
    tool: `${inputString(input, "server") ?? ""}.${inputString(input, "tool") ?? ""}`,
    input: isRecord(input) ? input.arguments : input,
    output,
  }),
  [CODEX_TOOL.SUBAGENT]: ({ input, output }) =>
    inputString(input, "tool") === CODEX_SPAWN_AGENT
      ? {
          tool: CLAUDE_CODE_TOOL.AGENT,
          input: codexSpawnInput(input),
          output: codexSubagentAnswer(output),
        }
      : {
          tool: CODEX_TOOL.SUBAGENT,
          input: codexSubagentInput(input),
          output: codexSubagentAnswer(output),
        },
};

const CURSOR = "cursor";

function answerRecord(output: WireValue | undefined) {
  return isRecord(output) ? output : undefined;
}

function cursorTerminalAnswer(output: WireValue | undefined): WireValue | undefined {
  const value = answerRecord(output);

  if (value === undefined) return output;

  return {
    stdout: inputString(value, "stdout") ?? "",
    stderr: inputString(value, "stderr") ?? "",
    exitCode: isWireNumber(value.exitCode) ? value.exitCode : 0,
  };
}

function diffBody(diff: string | undefined): readonly string[] {
  return patchLines("", diff).filter(
    (line) => !line.startsWith("--- ") && !line.startsWith("+++ "),
  );
}

function grepLine(match: WireValue): string {
  const file = inputString(match, "file") ?? "";
  const line = inputString(match, "line");
  const number = isRecord(match) && isWireNumber(match.lineNumber) ? `:${match.lineNumber}` : "";

  return line === undefined ? file : `${file}${number}: ${line}`;
}

function cursorGrepAnswer(output: WireValue | undefined): WireValue | undefined {
  const results = answerRecord(answerRecord(output)?.workspaceResults);

  if (results === undefined) return output;

  const lines = Object.values(results).flatMap((result) => {
    const found = answerRecord(answerRecord(result)?.output);
    const listed = found?.matches ?? found?.files ?? found?.counts;

    return isWireArray(listed)
      ? listed.map((each) =>
          isWireString(each)
            ? each
            : isRecord(each) && "count" in each
              ? `${inputString(each, "file") ?? ""}: ${String(each.count)}`
              : grepLine(each),
        )
      : [];
  });

  return { content: lines.join("\n") };
}

function cursorGlobAnswer(output: WireValue | undefined): WireValue | undefined {
  const files = answerRecord(output)?.files;

  if (!isWireArray(files)) return output;

  return { content: files.filter(isWireString).join("\n") };
}

function cursorTodoStatus(status: WireValue | undefined): WireValue | undefined {
  if (status === "inProgress") return TODO_STATUS.IN_PROGRESS;

  if (status === "completed") return TODO_STATUS.DONE;

  return status;
}

function cursorTodosInput(input: WireValue | undefined): WireValue | undefined {
  const todos = isRecord(input) ? input.todos : undefined;

  if (!isWireArray(todos)) return input;

  return {
    todos: todos.map((todo) =>
      isRecord(todo)
        ? { content: todo.content ?? "", status: cursorTodoStatus(todo.status) ?? "" }
        : todo,
    ),
  };
}

function cursorTaskInput(input: WireValue | undefined): WireValue | undefined {
  const model = inputString(input, "model");

  return withMaker(
    {
      prompt: inputString(input, "prompt") ?? "",
      description: inputString(input, "description") ?? "",
      ...(model === undefined ? undefined : { model }),
    },
    CURSOR,
  );
}

function cursorTaskAnswer(output: WireValue | undefined): WireValue | undefined {
  return inputString(output, "resultSuffix") ?? output;
}

const CURSOR_CALLS: Record<(typeof CURSOR_TOOL)[keyof typeof CURSOR_TOOL], NativeCallReading> = {
  [CURSOR_TOOL.SHELL]: ({ input, output }) => ({
    tool: CANONICAL_TOOL.BASH,
    input: { command: inputString(input, "command") ?? "" },
    output: cursorTerminalAnswer(output),
  }),
  [CURSOR_TOOL.READ]: ({ input, output }) => ({
    tool: CANONICAL_TOOL.READ_FILE,
    input: { filePath: inputString(input, "path") ?? "" },
    output:
      inputString(output, "content") === undefined
        ? output
        : { content: inputString(output, "content") ?? "" },
  }),
  [CURSOR_TOOL.WRITE]: ({ input, output }) => ({
    tool: CANONICAL_TOOL.WRITE_FILE,
    input: {
      filePath: inputString(input, "path") ?? "",
      content: inputString(input, "fileText") ?? "",
    },
    output,
  }),
  [CURSOR_TOOL.EDIT]: ({ input, output }) => ({
    tool: CANONICAL_TOOL.APPLY_PATCH,
    input: {
      patchText: [
        `*** Update File: ${inputString(input, "path") ?? ""}`,
        ...diffBody(inputString(output, "diffString")),
      ].join("\n"),
    },
    output,
  }),
  [CURSOR_TOOL.DELETE]: ({ input, output }) => ({
    tool: CANONICAL_TOOL.APPLY_PATCH,
    input: { patchText: `*** Delete File: ${inputString(input, "path") ?? ""}` },
    output,
  }),
  [CURSOR_TOOL.GLOB]: ({ input, output }) => {
    const path = inputString(input, "targetDirectory");

    return {
      tool: CANONICAL_TOOL.GLOB,
      input: {
        pattern: inputString(input, "globPattern") ?? "",
        ...(path === undefined ? undefined : { path }),
      },
      output: cursorGlobAnswer(output),
    };
  },
  [CURSOR_TOOL.GREP]: ({ input, output }) => ({
    tool: CANONICAL_TOOL.GREP,
    input,
    output: cursorGrepAnswer(output),
  }),
  [CURSOR_TOOL.UPDATE_TODOS]: ({ input, output }) => ({
    tool: CANONICAL_TOOL.WRITE_TODOS,
    input: cursorTodosInput(input),
    output,
  }),
  [CURSOR_TOOL.TASK]: ({ input, output }) => ({
    tool: CLAUDE_CODE_TOOL.AGENT,
    input: cursorTaskInput(input),
    output: cursorTaskAnswer(output),
  }),
  [CURSOR_TOOL.MCP]: ({ input, output }) => ({
    tool: `${inputString(input, "providerIdentifier") ?? ""}.${inputString(input, "toolName") ?? ""}`,
    input: isRecord(input) ? input.args : input,
    output,
  }),
  [CURSOR_TOOL.LS]: (call) => call,
  [CURSOR_TOOL.SEM_SEARCH]: (call) => call,
  [CURSOR_TOOL.READ_LINTS]: (call) => call,
  [CURSOR_TOOL.WEB_SEARCH]: (call) => call,
  [CURSOR_TOOL.WEB_FETCH]: (call) => call,
  [CURSOR_TOOL.CREATE_PLAN]: (call) => call,
};

const GEMINI_AGY = "agy";

function geminiTerminalAnswer(output: WireValue | undefined): WireValue | undefined {
  if (!isRecord(output)) return terminalAnswer(output);

  return {
    stdout: inputString(output, "output") ?? "",
    stderr: "",
    exitCode: isWireNumber(output.exitCode) ? output.exitCode : 0,
  };
}

function geminiDiffPatch(diff: WireValue): string {
  const path = inputString(diff, "path") ?? "";
  const before = inputString(diff, "oldText");

  if (before === undefined) {
    return [`*** Add File: ${path}`, ...patchLines("+", inputString(diff, "newText"))].join("\n");
  }

  return patchOf(
    path,
    "@@",
    patchLines("-", before),
    patchLines("+", inputString(diff, "newText")),
  );
}

function geminiEditInput(input: WireValue | undefined): WireValue | undefined {
  const diffs = isRecord(input) ? input.diffs : undefined;

  if (!isWireArray(diffs)) return input;

  return { patchText: diffs.map(geminiDiffPatch).join("\n") };
}

const GEMINI_CALLS: Record<(typeof GEMINI_TOOL)[keyof typeof GEMINI_TOOL], NativeCallReading> = {
  [GEMINI_TOOL.COMMAND]: ({ input, output }) => ({
    tool: CANONICAL_TOOL.BASH,
    input: { command: inputString(input, "command") ?? "" },
    output: geminiTerminalAnswer(output),
  }),
  [GEMINI_TOOL.READ]: ({ input, output }) => ({
    tool: CANONICAL_TOOL.READ_FILE,
    input: { filePath: inputString(input, "path") ?? "" },
    output: wordsUnder(output, "content"),
  }),
  [GEMINI_TOOL.EDIT]: ({ input, output }) => ({
    tool: CANONICAL_TOOL.APPLY_PATCH,
    input: geminiEditInput(input),
    output,
  }),
  [GEMINI_TOOL.DELETE]: ({ input, output }) => ({
    tool: CANONICAL_TOOL.APPLY_PATCH,
    input: { patchText: `*** Delete File: ${inputString(input, "path") ?? ""}` },
    output,
  }),
  [GEMINI_TOOL.PLAN]: ({ input, output }) => ({
    tool: CANONICAL_TOOL.WRITE_TODOS,
    input: todosInput(input),
    output,
  }),
  [GEMINI_TOOL.MOVE]: (call) => call,
  [GEMINI_TOOL.TOOL]: ({ input, output }) => ({
    tool: `${GEMINI_AGY}.${inputString(input, "name") ?? ""}`,
    input: isRecord(input) ? input.input : input,
    output,
  }),
};

const NATIVE_TOOL_CALLS: ReadonlyMap<string, NativeCallReading> = new Map([
  ...Object.entries(CLAUDE_CODE_CALLS),
  ...Object.entries(CODEX_CALLS),
  ...Object.entries(CURSOR_CALLS),
  ...Object.entries(GEMINI_CALLS),
]);

export function drawnCall(call: DrawnCall): DrawnCall {
  return NATIVE_TOOL_CALLS.get(call.tool)?.(call) ?? call;
}
