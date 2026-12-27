import { valueFromJsonText, type WireRecord, type WireValue } from "@repo/wire";
import { CANONICAL_TOOL, type CanonicalToolCall, canonicalCallsOf } from "@repo/wire/ui-messages";
import { describe, expect, it } from "vitest";
import {
  type Canonicalizer,
  claudeCodeCanonicalizer,
  codexCanonicalizer,
  cursorCanonicalizer,
  geminiCanonicalizer,
} from "./harness/canonical-calls.js";
import type { RunnerMessage } from "./protocol.js";

const ID = "call-1";

function canonicalOf(canonicalized: Canonicalizer, messages: readonly WireValue[]) {
  return messages.map((message) => {
    // SAFETY: each message below is one its harness sends, written in its JSON shape.
    const posted = canonicalized(message as RunnerMessage);

    return canonicalCallsOf(valueFromJsonText(JSON.stringify(posted)) ?? null);
  });
}

const BASH = { stdout: "ok", stderr: "", exitCode: 0 };

const DONE_TODOS = { todos: [{ content: "Ship", status: "done" }] };

const NOTES = "/repo/notes.md";

type Case = readonly [native: string, call: WireValue, answer: WireValue, CanonicalToolCall];

const claudeUse = (name: string, input: WireValue): WireValue => ({
  type: "assistant",
  parent_tool_use_id: null,
  message: { content: [{ type: "tool_use", id: ID, name, input }] },
});

const claudeResult = (content: WireValue, more: WireRecord = {}): WireRecord => ({
  type: "user",
  parent_tool_use_id: null,
  message: { content: [{ type: "tool_result", tool_use_id: ID, content, ...more }] },
});

const claude = (
  name: string,
  input: WireValue,
  tool: CanonicalToolCall["tool"],
  read: WireValue,
  output: WireValue,
): Case => [name, input, "ok", { tool, input: read, output, traits: { name } }];

const PATCH = {
  UPDATE: "*** Update File: /repo/notes.md\n@@\n-a\n+b",
  CELL: "*** Update File: /repo/notes.md\n@@ replace cell\n+b",
  DELETE: "*** Delete File: /repo/notes.md",
} as const;

describe("a Claude Code call's canonical shape", () => {
  it.each<Case>([
    claude("Bash", { command: "ls" }, CANONICAL_TOOL.BASH, { command: "ls" }, BASH),
    claude(
      "Monitor",
      { command: "tail -f log", description: "Watch" },
      CANONICAL_TOOL.BASH,
      { command: "tail -f log", description: "Watch" },
      BASH,
    ),
    claude(
      "Read",
      { file_path: NOTES },
      CANONICAL_TOOL.READ_FILE,
      { filePath: NOTES },
      { content: "ok" },
    ),
    claude(
      "Write",
      { file_path: NOTES, content: "b" },
      CANONICAL_TOOL.WRITE_FILE,
      { filePath: NOTES, content: "b" },
      "ok",
    ),
    claude(
      "Edit",
      { file_path: NOTES, old_string: "a", new_string: "b" },
      CANONICAL_TOOL.APPLY_PATCH,
      { patchText: PATCH.UPDATE },
      "ok",
    ),
    claude(
      "NotebookEdit",
      { notebook_path: NOTES, new_source: "b" },
      CANONICAL_TOOL.APPLY_PATCH,
      { patchText: PATCH.CELL },
      "ok",
    ),
    claude("Glob", { pattern: "*" }, CANONICAL_TOOL.GLOB, { pattern: "*" }, { content: "ok" }),
    claude("Grep", { pattern: "a" }, CANONICAL_TOOL.GREP, { pattern: "a" }, { content: "ok" }),
    claude(
      "WebFetch",
      { url: "https://example.com", prompt: "Read" },
      CANONICAL_TOOL.READ_WEB_PAGE,
      { url: "https://example.com" },
      { text: "ok" },
    ),
    claude("WebSearch", { query: "a" }, CANONICAL_TOOL.WEB_SEARCH, { query: "a" }, "ok"),
    claude(
      "TodoWrite",
      { todos: [{ content: "Ship", status: "completed", activeForm: "Shipping" }] },
      CANONICAL_TOOL.WRITE_TODOS,
      DONE_TODOS,
      "ok",
    ),
    claude("Skill", { skill: "pr" }, CANONICAL_TOOL.LOAD_SKILL, { skill: "pr" }, "ok"),
    claude(
      "Agent",
      { prompt: "Look", model: "opus" },
      CANONICAL_TOOL.SUBAGENT,
      { prompt: "Look", model: "anthropic/opus" },
      "ok",
    ),
    ...[
      "TaskCreate",
      "TaskUpdate",
      "TaskList",
      "TaskGet",
      "TaskStop",
      "SendMessage",
      "ScheduleWakeup",
      "AToolNamedLater",
    ].map((name) => claude(name, { to: "a" }, CANONICAL_TOOL.OTHER, { to: "a" }, "ok")),
    [
      "mcp__team__read_task",
      { taskId: "1" },
      [{ type: "text", text: "ok" }, { type: "image" }],
      {
        tool: CANONICAL_TOOL.MCP,
        input: { taskId: "1" },
        output: "ok",
        traits: { name: "read_task", server: "team" },
      },
    ],
  ])("%s", (name, input, answer, expected) => {
    const [started, settled] = canonicalOf(claudeCodeCanonicalizer(), [
      claudeUse(name, input),
      claudeResult(answer),
    ]);

    const { output: _output, ...running } = expected;
    expect(started?.get(ID)).toEqual(running);
    expect(settled?.get(ID)).toEqual(expected);
  });

  it("has no output where the call failed, and none at all for a tool the transcript leaves out", () => {
    const [, failed] = canonicalOf(claudeCodeCanonicalizer(), [
      claudeUse("Bash", { command: "ls" }),
      claudeResult("no such file", { is_error: true }),
    ]);

    const [unrecorded] = canonicalOf(claudeCodeCanonicalizer(), [claudeUse("ToolSearch", {})]);

    expect(failed?.get(ID)).toEqual({
      tool: CANONICAL_TOOL.BASH,
      input: { command: "ls" },
      traits: { name: "Bash" },
    });
    expect(unrecorded?.size).toBe(0);
  });

  it.each([
    { said: "its status", content: "Working", tool_use_result: { status: "async_launched" } },
    { said: "its words", content: "Async agent launched", tool_use_result: null },
  ])("settles a subagent launched in the background, by $said, with its notification", (launch) => {
    const { content, tool_use_result } = launch;

    const [, launched, ended] = canonicalOf(claudeCodeCanonicalizer(), [
      claudeUse("Agent", { prompt: "Look" }),
      { ...claudeResult(content), tool_use_result },
      {
        type: "system",
        subtype: "task_notification",
        tool_use_id: ID,
        status: "completed",
        summary: "Found it",
      },
    ]);

    expect(launched?.size).toBe(0);
    expect(ended?.get(ID)?.output).toBe("Found it");
  });
});

const THREAD = "thread-1";

const codexItem = (method: string, item: WireValue, threadId = THREAD): WireValue => ({
  method,
  params: { threadId, turnId: "turn-1", item },
});

describe("a Codex call's canonical shape", () => {
  it.each<readonly [Record<string, WireValue>, CanonicalToolCall]>([
    [
      {
        type: "commandExecution",
        command: "ls",
        cwd: "/repo",
        aggregatedOutput: "ok",
        exitCode: 0,
      },
      {
        tool: CANONICAL_TOOL.BASH,
        input: { command: "ls" },
        output: BASH,
        traits: { name: "commandExecution" },
      },
    ],
    [
      {
        type: "fileChange",
        changes: [{ path: NOTES, kind: { type: "update", move_path: null }, diff: "@@\n-a\n+b\n" }],
      },
      {
        tool: CANONICAL_TOOL.APPLY_PATCH,
        input: { patchText: PATCH.UPDATE },
        output: "completed",
        traits: { name: "fileChange" },
      },
    ],
    [
      { type: "webSearch", query: "a", action: null, results: null },
      {
        tool: CANONICAL_TOOL.WEB_SEARCH,
        input: { query: "a" },
        output: { query: "a", action: null, results: null },
        traits: { name: "webSearch" },
      },
    ],
    [
      { type: "imageView", path: "/repo/a.png" },
      {
        tool: CANONICAL_TOOL.READ_FILE,
        input: { filePath: "/repo/a.png" },
        output: { content: "[image]" },
        traits: { name: "imageView" },
      },
    ],
    [
      { type: "sleep", durationMs: 2000 },
      {
        tool: CANONICAL_TOOL.SLEEP,
        input: { seconds: 2 },
        output: { waitedSeconds: 2 },
        traits: { name: "sleep" },
      },
    ],
    [
      {
        type: "mcpToolCall",
        server: "linear",
        tool: "get_issue",
        arguments: { id: "1" },
        result: { content: [{ type: "text", text: "ok" }] },
        error: null,
      },
      {
        tool: CANONICAL_TOOL.MCP,
        input: { id: "1" },
        output: "ok",
        traits: { name: "get_issue", server: "linear" },
      },
    ],
    [
      {
        type: "collabAgentToolCall",
        tool: "wait",
        prompt: null,
        receiverThreadIds: ["thread-2"],
        agentsStates: { "thread-2": { status: "completed", message: "Found it" } },
      },
      {
        tool: CANONICAL_TOOL.OTHER,
        input: {
          tool: "wait",
          prompt: null,
          model: null,
          effort: null,
          receiverThreadIds: ["thread-2"],
        },
        output: {
          status: "completed",
          agentsStates: { "thread-2": { status: "completed", message: "Found it" } },
        },
        traits: { name: "wait" },
      },
    ],
  ])("$type", (native, expected) => {
    const [started, settled, failed] = canonicalOf(codexCanonicalizer(), [
      codexItem("item/started", { ...native, id: ID, status: "inProgress" }),
      codexItem("item/completed", { ...native, id: ID, status: "completed" }),
      codexItem("item/completed", { ...native, id: ID, status: "failed" }),
    ]);

    const { output: _output, ...running } = expected;
    expect(started?.get(ID)).toEqual(running);
    expect(settled?.get(ID)).toEqual(expected);
    expect(failed?.get(ID)).toEqual(running);
  });

  it("reads a plan as todos, under the plan's own name", () => {
    const [plan] = canonicalOf(codexCanonicalizer(), [
      {
        method: "turn/plan/updated",
        params: { threadId: THREAD, plan: [{ step: "Ship", status: "completed" }] },
      },
    ]);

    expect(plan?.get("todoList")).toEqual({
      tool: CANONICAL_TOOL.WRITE_TODOS,
      input: DONE_TODOS,
      traits: { name: "plan" },
    });
  });

  it("settles a spawned subagent when its thread's turn ends, and passes over that thread's calls", () => {
    const spawn = {
      type: "collabAgentToolCall",
      id: ID,
      tool: "spawnAgent",
      status: "completed",
      prompt: "Look",
      model: "gpt",
      reasoningEffort: "low",
      receiverThreadIds: ["thread-2"],
    };

    const [spawned, inside, ended] = canonicalOf(codexCanonicalizer(), [
      codexItem("item/completed", spawn),
      codexItem("item/started", { type: "sleep", id: "call-2", durationMs: 1 }, "thread-2"),
      { method: "turn/completed", params: { threadId: "thread-2", turn: { status: "completed" } } },
    ]);

    const running = {
      tool: CANONICAL_TOOL.SUBAGENT,
      input: { prompt: "Look", model: "openai/gpt", effort: "low" },
      traits: { name: "spawnAgent" },
    };

    expect(spawned?.get(ID)).toEqual(running);
    expect(inside?.size).toBe(0);
    expect(ended?.get(ID)).toEqual({ ...running, output: { status: "completed" } });
  });
});

describe("a Cursor call's canonical shape", () => {
  it.each<readonly [string, WireValue, WireValue, Omit<CanonicalToolCall, "traits">]>([
    [
      "shell",
      { command: "ls" },
      BASH,
      { tool: CANONICAL_TOOL.BASH, input: { command: "ls" }, output: BASH },
    ],
    [
      "read",
      { path: NOTES },
      { content: "ok", totalLines: 1 },
      { tool: CANONICAL_TOOL.READ_FILE, input: { filePath: NOTES }, output: { content: "ok" } },
    ],
    [
      "write",
      { path: NOTES, fileText: "b" },
      { linesCreated: 1 },
      {
        tool: CANONICAL_TOOL.WRITE_FILE,
        input: { filePath: NOTES, content: "b" },
        output: { linesCreated: 1 },
      },
    ],
    [
      "delete",
      { path: NOTES },
      { fileSize: 1 },
      {
        tool: CANONICAL_TOOL.APPLY_PATCH,
        input: { patchText: PATCH.DELETE },
        output: { fileSize: 1 },
      },
    ],
    [
      "glob",
      { globPattern: "*", targetDirectory: "/repo" },
      { files: ["a", "b"] },
      {
        tool: CANONICAL_TOOL.GLOB,
        input: { pattern: "*", path: "/repo" },
        output: { content: "a\nb" },
      },
    ],
    [
      "grep",
      { pattern: "a" },
      { workspaceResults: { "/repo": { output: { files: ["a"] } } } },
      { tool: CANONICAL_TOOL.GREP, input: { pattern: "a" }, output: { content: "a" } },
    ],
    [
      "updateTodos",
      { todos: [{ content: "Ship", status: "completed" }] },
      {},
      { tool: CANONICAL_TOOL.WRITE_TODOS, input: DONE_TODOS, output: {} },
    ],
    [
      "task",
      { prompt: "Look", description: "Look around", model: "grok" },
      { agentId: "a", resultSuffix: "Found it", conversationSteps: [] },
      {
        tool: CANONICAL_TOOL.SUBAGENT,
        input: { prompt: "Look", description: "Look around", model: "cursor/grok" },
        output: "Found it",
      },
    ],
    [
      "task",
      { prompt: "Look", description: "Look around" },
      { agentId: "a", isBackground: true, conversationSteps: [] },
      {
        tool: CANONICAL_TOOL.SUBAGENT,
        input: { prompt: "Look", description: "Look around" },
        output: { agentId: "a", isBackground: true },
      },
    ],
    ...["ls", "semSearch", "readLints", "webSearch", "webFetch", "createPlan", "namedLater"].map(
      (name) =>
        [
          name,
          { path: "/repo" },
          { found: 1 },
          { tool: CANONICAL_TOOL.OTHER, input: { path: "/repo" }, output: { found: 1 } },
        ] as const,
    ),
  ])("%s", (name, args, value, expected) => {
    const call = { type: "tool_call", call_id: ID, name, args };

    const [started, settled, failed] = canonicalOf(cursorCanonicalizer(), [
      { ...call, status: "running" },
      { ...call, status: "completed", result: { status: "success", value } },
      { ...call, status: "error", result: { status: "error", error: { message: "no" } } },
    ]);

    const { output: _output, ...running } = expected;
    expect(started?.get(ID)).toEqual({ ...running, traits: { name } });
    expect(settled?.get(ID)).toEqual({ ...expected, traits: { name } });
    expect(failed?.get(ID)).toEqual({ ...running, traits: { name } });
  });

  it("edit, whose patch comes with its answer", () => {
    const [settled] = canonicalOf(cursorCanonicalizer(), [
      {
        type: "tool_call",
        call_id: ID,
        name: "edit",
        status: "completed",
        args: { path: NOTES },
        result: { status: "success", value: { diffString: "--- a\n+++ b\n@@\n-a\n+b" } },
      },
    ]);

    expect(settled?.get(ID)?.tool).toBe(CANONICAL_TOOL.APPLY_PATCH);
    expect(settled?.get(ID)?.input).toEqual({ patchText: PATCH.UPDATE });
  });

  it.each([
    ["custom-user-tools", "mcp__team__read_task", "team", "read_task", "ok"],
    ["linear", "get_issue", "linear", "get_issue", "ok\n[image]"],
  ])("mcp, on %s", (providerIdentifier, toolName, server, name, output) => {
    const [settled] = canonicalOf(cursorCanonicalizer(), [
      {
        type: "tool_call",
        call_id: ID,
        name: "mcp",
        status: "completed",
        args: { providerIdentifier, toolName, args: { id: "1" } },
        result: { status: "success", value: { content: [{ text: { text: "ok" } }, {}] } },
      },
    ]);

    expect(settled?.get(ID)).toEqual({
      tool: CANONICAL_TOOL.MCP,
      input: { id: "1" },
      output,
      traits: { name, server },
    });
  });
});

const geminiUpdate = (update: WireValue): WireValue => ({
  method: "session/update",
  params: { sessionId: "session-1", update },
});

const GEMINI_DIFF = { type: "diff", path: NOTES, oldText: "a", newText: "b" };

describe("what an MCP server answered in several blocks", () => {
  const blocks = [{ type: "image" }, { type: "text", text: "ok" }, { type: "text", text: "more" }];

  it.each([
    ["team", "ok"],
    ["linear", "[image]\nok\nmore"],
  ])("%s, read alike in every harness", (server, output) => {
    const outputs = [
      canonicalOf(claudeCodeCanonicalizer(), [
        claudeUse(`mcp__${server}__look`, {}),
        claudeResult(blocks),
      ]),
      canonicalOf(codexCanonicalizer(), [
        codexItem("item/completed", {
          type: "mcpToolCall",
          id: ID,
          status: "completed",
          server,
          tool: "look",
          arguments: {},
          result: { content: blocks },
          error: null,
        }),
      ]),
      canonicalOf(cursorCanonicalizer(), [
        {
          type: "tool_call",
          call_id: ID,
          name: "mcp",
          status: "completed",
          args: { providerIdentifier: server, toolName: "look", args: {} },
          result: {
            status: "success",
            value: { content: [{}, { text: { text: "ok" } }, { text: { text: "more" } }] },
          },
        },
      ]),
      canonicalOf(geminiCanonicalizer(["linear"]), [
        geminiUpdate({
          sessionUpdate: "tool_call",
          toolCallId: ID,
          kind: "other",
          status: "completed",
          name: `mcp_${server}_look`,
          content: blocks.map((content) => ({ type: "content", content })),
        }),
      ]),
    ].map((posted) => posted.at(-1)?.get(ID)?.output);

    expect(outputs).toEqual([output, output, output, output]);
  });
});

describe("a Gemini call's canonical shape", () => {
  it.each<readonly [string, Record<string, WireValue>, CanonicalToolCall]>([
    [
      "execute",
      { name: "run_command", rawInput: { CommandLine: "ls" } },
      {
        tool: CANONICAL_TOOL.BASH,
        input: { command: "ls" },
        output: BASH,
        traits: { name: "run_command" },
      },
    ],
    [
      "read",
      { name: "view_file", locations: [{ path: NOTES }] },
      {
        tool: CANONICAL_TOOL.READ_FILE,
        input: { filePath: NOTES },
        output: { content: "ok" },
        traits: { name: "view_file" },
      },
    ],
    [
      "edit",
      { name: "replace_file_content", content: [GEMINI_DIFF] },
      {
        tool: CANONICAL_TOOL.APPLY_PATCH,
        input: { patchText: PATCH.UPDATE },
        output: "ok",
        traits: { name: "replace_file_content" },
      },
    ],
    [
      "delete",
      { name: "delete_file", locations: [{ path: NOTES }] },
      {
        tool: CANONICAL_TOOL.APPLY_PATCH,
        input: { patchText: PATCH.DELETE },
        output: "ok",
        traits: { name: "delete_file" },
      },
    ],
    [
      "move",
      { name: "move_file", locations: [{ path: NOTES }] },
      {
        tool: CANONICAL_TOOL.OTHER,
        input: { path: NOTES },
        output: "ok",
        traits: { name: "move_file" },
      },
    ],
    [
      "other",
      { name: "list_dir", rawInput: { path: "/repo" } },
      {
        tool: CANONICAL_TOOL.OTHER,
        input: { path: "/repo" },
        output: "ok",
        traits: { name: "list_dir" },
      },
    ],
    [
      "other",
      { name: "mcp_my_server_get_issue", rawInput: { id: "1", toolSummary: "Read" } },
      {
        tool: CANONICAL_TOOL.MCP,
        input: { id: "1" },
        output: "ok",
        traits: { name: "get_issue", server: "my_server" },
      },
    ],
    [
      "other",
      {
        name: "call_mcp_tool",
        rawInput: { ServerName: "team", ToolName: "read_task", Arguments: { taskId: "1" } },
      },
      {
        tool: CANONICAL_TOOL.MCP,
        input: { taskId: "1" },
        output: "ok",
        traits: { name: "read_task", server: "team" },
      },
    ],
  ])("%s: %o", (kind, native, expected) => {
    const answered = {
      sessionUpdate: "tool_call_update",
      toolCallId: ID,
      ...(kind === "execute" ? { rawOutput: { output: "ok", exit_code: 0 } } : undefined),
      content: [{ type: "content", content: { type: "text", text: "ok" } }],
    };

    const call = geminiUpdate({ sessionUpdate: "tool_call", toolCallId: ID, kind, ...native });

    const [started, progressed, settled] = canonicalOf(geminiCanonicalizer(["my_server"]), [
      call,
      geminiUpdate({ ...answered, status: "in_progress" }),
      geminiUpdate({ ...answered, status: "completed" }),
    ]);

    const [, failed] = canonicalOf(geminiCanonicalizer(["my_server"]), [
      call,
      geminiUpdate({ ...answered, status: "failed" }),
    ]);

    const { output: _output, ...running } = expected;
    expect(started?.get(ID)).toEqual(running);
    expect(progressed?.size).toBe(0);
    expect(settled?.get(ID)).toEqual(expected);
    expect(failed?.get(ID)).toEqual(running);
  });

  it.each([
    ["team", "ok"],
    ["my_server", "ok\n[Resource offloaded to file:///home/agent/media_0.jpg]"],
  ])("an offloaded resource's note in what %s answered", (server, output) => {
    const text = "ok\n[Resource offloaded to file:///home/agent/media_0.jpg]";

    const [settled] = canonicalOf(geminiCanonicalizer(["my_server"]), [
      geminiUpdate({
        sessionUpdate: "tool_call",
        toolCallId: ID,
        kind: "other",
        status: "completed",
        name: `mcp_${server}_look`,
        content: [{ type: "content", content: { type: "text", text } }],
      }),
    ]);

    expect(settled?.get(ID)?.output).toBe(output);
  });

  it("reads a plan as todos, under the plan's own name", () => {
    const [plan] = canonicalOf(geminiCanonicalizer([]), [
      geminiUpdate({
        sessionUpdate: "plan",
        entries: [{ content: "Ship", status: "completed", priority: "high" }],
      }),
    ]);

    expect(plan?.get("geminiPlan")).toEqual({
      tool: CANONICAL_TOOL.WRITE_TODOS,
      input: DONE_TODOS,
      traits: { name: "plan" },
    });
  });
});
