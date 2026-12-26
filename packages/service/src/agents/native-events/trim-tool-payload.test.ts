import { Buffer } from "node:buffer";
import { RUNNER_HARNESS } from "@repo/agent-runner/protocol";
import { agentPart } from "@repo/features/agent-parts";
import {
  AGENT_TOOL,
  CLAUDE_CODE_TOOL,
  CODEX_TOOL,
  CURSOR_TOOL,
  GEMINI_TOOL,
} from "@repo/features/agent-tools";
import { TOOL_BLOCK } from "@repo/features/tool-call-block";
import { TOOL_TARGET, toolCallView, toolTarget } from "@repo/features/tool-call-model";
import { CALL_KIND } from "@repo/features/turn-rows";
import {
  RUN_EVENT,
  TOOL_CALL_SETTLEMENT,
  type ToolCallSettlement,
  toolPartType,
} from "@repo/features/turn-run";
import { ACTION_RESULT_STATUS, isRecord, isWireArray, isWireString } from "@repo/wire";
import { TOOL_PART_STATE, USAGE_LIMIT_AGENT } from "@repo/wire/ui-messages";
import { wellFormedText } from "@repo/wire/well-formed";
import { describe, expect, it } from "vitest";
import { callEntry } from "../coder-host/replay.js";
import { NATIVE_MOMENT } from "./native-moments.js";
import { projectMoments } from "./native-projection.js";
import {
  capToolText,
  MAX_PERSISTED_TOOL_BYTES,
  trimToolInput,
  trimToolSettlement,
} from "./trim-tool-payload.js";

function repeatedLines(prefix: string, count: number): string {
  return Array.from({ length: count }, (_, index) => `${prefix} line ${index + 1}`).join("\n");
}

function okSettlement(
  output: ToolCallSettlement["output"],
  extra?: Partial<Pick<ToolCallSettlement, "pictures" | "status">>,
): ToolCallSettlement {
  return {
    state: TOOL_CALL_SETTLEMENT.OUTPUT_AVAILABLE,
    output,
    ...extra,
  };
}

describe("write-time tool payload trimming", () => {
  it("strips file-read output bodies on success across harnesses and preserves errorText on failure", () => {
    const body = repeatedLines("const value = 'alpha';", 1200);
    const bodyBytes = Buffer.byteLength(body, "utf8");

    const claudeRead = trimToolSettlement(CLAUDE_CODE_TOOL.READ, okSettlement(body));

    expect(claudeRead.output).toEqual({ lineCount: 1200, bytes: bodyBytes });

    const geminiRead = trimToolSettlement(GEMINI_TOOL.READ, okSettlement(body));

    expect(geminiRead.output).toEqual({ lineCount: 1200, bytes: bodyBytes });

    const cursorRead = trimToolSettlement(
      CURSOR_TOOL.READ,
      okSettlement({
        path: "src/app.ts",
        startLine: 1,
        endLine: 1200,
        totalLines: 1500,
        content: body,
      }),
    );

    expect(cursorRead.output).toEqual({
      path: "src/app.ts",
      startLine: 1,
      endLine: 1200,
      totalLines: 1500,
      lineCount: 1200,
      bytes: bodyBytes,
    });

    const nativeRead = trimToolSettlement(
      AGENT_TOOL.READ_FILE,
      okSettlement({ filePath: "src/index.ts", truncated: true, content: body }),
    );

    expect(nativeRead.output).toEqual({
      filePath: "src/index.ts",
      truncated: true,
      lineCount: 1200,
      bytes: bodyBytes,
    });

    const failedRead = trimToolSettlement(CLAUDE_CODE_TOOL.READ, {
      state: TOOL_CALL_SETTLEMENT.OUTPUT_ERROR,
      output: "ENOENT: no such file",
      errorText: "ENOENT: no such file",
      status: ACTION_RESULT_STATUS.REJECTED,
    });

    expect(failedRead.state).toBe(TOOL_CALL_SETTLEMENT.OUTPUT_ERROR);

    if (failedRead.state === TOOL_CALL_SETTLEMENT.OUTPUT_ERROR) {
      expect(failedRead.errorText).toBe("ENOENT: no such file");
    }
  });

  it("drops read_page HTML body on success while keeping page metadata for UI rendering and links", () => {
    const html = `<article>${"paragraph ".repeat(4000)}</article>`;

    const settled = trimToolSettlement(
      AGENT_TOOL.READ_PAGE,
      okSettlement({
        status: ACTION_RESULT_STATUS.ACCEPTED,
        page: {
          id: "page-1",
          title: "Architecture notes",
          version: 3,
          newestVersion: 3,
          task: { id: "task-1", name: "Improve sync" },
          isYourTask: true,
          html,
          leftOutChars: 0,
        },
      }),
    );

    expect(settled.output).toEqual({
      status: ACTION_RESULT_STATUS.ACCEPTED,
      page: {
        id: "page-1",
        title: "Architecture notes",
        version: 3,
        newestVersion: 3,
        task: { id: "task-1", name: "Improve sync" },
        isYourTask: true,
        leftOutChars: 0,
      },
    });

    const view = toolCallView({
      tool: AGENT_TOOL.READ_PAGE,
      input: { pageId: "page-1", version: 3 },
      output: settled.output,
    });

    expect(view.kind).toBe(CALL_KIND.READ_PAGE);
    expect(view.subject).toBe("Architecture notes");

    expect(
      toolTarget({
        tool: AGENT_TOOL.READ_PAGE,
        callId: "call-read-page",
        input: { pageId: "page-1", version: 3 },
        output: settled.output,
      }),
    ).toEqual({ kind: TOOL_TARGET.PAGE, page: "page-1" });

    const refused = trimToolSettlement(
      AGENT_TOOL.READ_PAGE,
      okSettlement({ status: ACTION_RESULT_STATUS.REJECTED, reason: "Page not found" }),
    );

    expect(refused.output).toEqual({
      status: ACTION_RESULT_STATUS.REJECTED,
      reason: "Page not found",
    });
  });

  it("caps inline tool outputs above 4 KB head+tail and leaves outputs at or below 4 KB untouched", () => {
    const exact = "a".repeat(MAX_PERSISTED_TOOL_BYTES);

    expect(capToolText(exact)).toBe(exact);

    const huge = `START-MARKER\n${"x".repeat(20_000)}\nEND-MARKER`;
    const capped = capToolText(huge);

    expect(capped.startsWith("START-MARKER\n")).toBe(true);
    expect(capped.endsWith("\nEND-MARKER")).toBe(true);
    expect(capped).toContain("bytes omitted) …");
    expect(Buffer.byteLength(capped, "utf8")).toBeLessThan(MAX_PERSISTED_TOOL_BYTES + 128);

    const emojiRun = "🚀".repeat(2000);
    const cappedEmoji = capToolText(emojiRun);

    expect(wellFormedText(cappedEmoji)).toBe(cappedEmoji);
    expect(cappedEmoji).toContain("bytes omitted) …");

    const command = trimToolSettlement(
      CODEX_TOOL.COMMAND_EXECUTION,
      okSettlement({ output: huge, exitCode: 0 }),
    );

    expect(isRecord(command.output) && command.output.exitCode).toBe(0);
    expect(isRecord(command.output) && isWireString(command.output.output)).toBe(true);
    expect(
      isRecord(command.output) &&
        isWireString(command.output.output) &&
        command.output.output.includes("bytes omitted) …"),
    ).toBe(true);

    const globFiles = Array.from(
      { length: 400 },
      (_, index) => `packages/service/src/file-${index}.ts`,
    );

    const glob = trimToolSettlement(CURSOR_TOOL.GLOB, okSettlement({ files: globFiles }));

    expect(isRecord(glob.output) && isWireArray(glob.output.files)).toBe(true);
    expect(Buffer.byteLength(JSON.stringify(glob.output), "utf8")).toBeLessThanOrEqual(
      MAX_PERSISTED_TOOL_BYTES + 256,
    );

    const mcpRows = Array.from({ length: 300 }, (_, index) => ({
      id: `item-${index}`,
      summary: `Row payload number ${index} with detail`,
    }));

    const mcp = trimToolSettlement("github_search_issues", okSettlement({ items: mcpRows }));

    expect(Buffer.byteLength(JSON.stringify(mcp.output), "utf8")).toBeLessThanOrEqual(
      MAX_PERSISTED_TOOL_BYTES + 256,
    );

    const failedCmd = trimToolSettlement(CLAUDE_CODE_TOOL.BASH, {
      state: TOOL_CALL_SETTLEMENT.OUTPUT_ERROR,
      output: huge,
      errorText: huge,
      status: ACTION_RESULT_STATUS.REJECTED,
    });

    expect(failedCmd.state).toBe(TOOL_CALL_SETTLEMENT.OUTPUT_ERROR);

    if (failedCmd.state === TOOL_CALL_SETTLEMENT.OUTPUT_ERROR) {
      expect(failedCmd.errorText).toContain("bytes omitted) …");
      expect(failedCmd.errorText.startsWith("START-MARKER\n")).toBe(true);
      expect(failedCmd.errorText.endsWith("\nEND-MARKER")).toBe(true);
    }
  });

  it("preserves pictures, usageLimit, and structured control markers intact", () => {
    const pictures = [
      {
        id: "pic-1",
        mediaType: "image/png",
        width: 100,
        height: 100,
        byteCount: 1024,
        name: "shot.png",
      },
    ] as const;

    const readWithPicture = trimToolSettlement(
      GEMINI_TOOL.READ,
      okSettlement("a".repeat(20_000), { pictures }),
    );

    expect(readWithPicture.pictures).toEqual(pictures);

    const usageLimit = {
      usageLimit: { agent: USAGE_LIMIT_AGENT.CLAUDE, resetsAt: null },
    };

    expect(trimToolSettlement(CLAUDE_CODE_TOOL.AGENT, okSettlement(usageLimit)).output).toEqual(
      usageLimit,
    );

    const notRun = {
      status: "not-run",
      why: "offline",
      reason: "The Mac is offline.",
      machine: {
        id: "device-1",
        name: "Studio Mac",
        owner: { userId: "user-1", name: "Alex" },
      },
    };

    expect(trimToolSettlement(AGENT_TOOL.RUN_ON_MAC, okSettlement(notRun)).output).toEqual(notRun);
  });

  it("caps oversized tool input string fields while preserving metadata and edit diff rendering", () => {
    const heredoc = `cat <<'EOF' > script.sh\n${"echo hello\n".repeat(4000)}EOF`;

    const trimmedCmd = trimToolInput({
      command: heredoc,
      cwd: "/workspace/repository",
    });

    expect(isRecord(trimmedCmd) && trimmedCmd.cwd).toBe("/workspace/repository");
    expect(
      isRecord(trimmedCmd) &&
        isWireString(trimmedCmd.command) &&
        trimmedCmd.command.includes("bytes omitted) …"),
    ).toBe(true);

    const bigOld = repeatedLines("old", 6000);
    const bigNew = repeatedLines("new", 6000);

    const trimmedEdit = trimToolInput({
      diffs: [{ path: "packages/service/src/large.ts", oldText: bigOld, newText: bigNew }],
    });

    expect(Buffer.byteLength(JSON.stringify(trimmedEdit), "utf8")).toBeLessThan(12_000);

    const part = agentPart({
      type: toolPartType(GEMINI_TOOL.EDIT),
      toolCallId: "edit-1",
      state: TOOL_PART_STATE.OUTPUT_AVAILABLE,
      input: trimmedEdit ?? null,
      output: "ok",
    });

    expect(part.kind).toBe("tool");

    if (part.kind === "tool") {
      const view = toolCallView({
        tool: part.tool,
        input: part.input,
        output: part.output,
      });

      expect(view.kind).toBe(CALL_KIND.EDIT);
      expect(view.files).toEqual(["packages/service/src/large.ts"]);
      expect(view.input.kind).toBe(TOOL_BLOCK.PATCH);
      expect(view.input.text).toContain("*** Update File: packages/service/src/large.ts");
      expect(view.input.text).toContain("bytes omitted) …");
    }

    expect(
      callEntry({
        type: toolPartType(GEMINI_TOOL.EDIT),
        toolCallId: "edit-1",
        state: TOOL_PART_STATE.OUTPUT_AVAILABLE,
        input: trimmedEdit,
        output: "ok",
      }),
    ).toBe("Edited: packages/service/src/large.ts");

    const multiFileDiffs = Array.from({ length: 20 }, (_, index) => ({
      path: `packages/service/src/file-${index}.ts`,
      oldText: repeatedLines(`old-${index}`, 500),
      newText: repeatedLines(`new-${index}`, 500),
    }));

    const trimmedMultiEdit = trimToolInput({ diffs: multiFileDiffs });

    expect(Buffer.byteLength(JSON.stringify(trimmedMultiEdit), "utf8")).toBeLessThan(12_000);
    expect(
      callEntry({
        type: toolPartType(GEMINI_TOOL.EDIT),
        toolCallId: "edit-20",
        state: TOOL_PART_STATE.OUTPUT_AVAILABLE,
        input: trimmedMultiEdit,
        output: "ok",
      }),
    ).toContain("packages/service/src/file-19.ts");

    const bigShell = trimToolSettlement(
      AGENT_TOOL.RUN_ON_MAC,
      okSettlement({
        status: ACTION_RESULT_STATUS.ACCEPTED,
        stdout: repeatedLines("out", 2000),
        stderr: repeatedLines("err", 2000),
        exitCode: 1,
      }),
    );

    expect(isRecord(bigShell.output) && bigShell.output.exitCode).toBe(1);
    expect(isRecord(bigShell.output) && bigShell.output.status).toBe(ACTION_RESULT_STATUS.ACCEPTED);
    expect(Buffer.byteLength(JSON.stringify(bigShell.output), "utf8")).toBeLessThan(
      MAX_PERSISTED_TOOL_BYTES + 512,
    );

    const manyFields = Object.fromEntries([
      ["status", ACTION_RESULT_STATUS.ACCEPTED],
      ...Array.from({ length: 25 }, (_, index) => [`field_${index}`, "x".repeat(1000)]),
    ]);

    const boundedRecord = trimToolSettlement(AGENT_TOOL.LIST_TASKS, okSettlement(manyFields));

    expect(isRecord(boundedRecord.output) && boundedRecord.output.status).toBe(
      ACTION_RESULT_STATUS.ACCEPTED,
    );
    expect(Buffer.byteLength(JSON.stringify(boundedRecord.output), "utf8")).toBeLessThan(
      MAX_PERSISTED_TOOL_BYTES * 2,
    );
  });

  it("trims tool inputs and outputs at write time through projectMoments", () => {
    const bigCommand = `cat <<'EOF'\n${"line\n".repeat(5000)}EOF`;
    const bigOutput = repeatedLines("stdout", 2000);

    const projected = projectMoments(
      {},
      [
        {
          kind: NATIVE_MOMENT.TOOL_STARTED,
          callId: "cmd-1",
          name: CODEX_TOOL.COMMAND_EXECUTION,
          input: { command: bigCommand, cwd: "/repo" },
        },
        {
          kind: NATIVE_MOMENT.TOOL_SETTLED,
          callId: "cmd-1",
          input: { command: bigCommand, cwd: "/repo" },
          settlement: okSettlement({ output: bigOutput, exitCode: 0 }),
        },
        {
          kind: NATIVE_MOMENT.TOOL_STARTED,
          callId: "read-1",
          name: CLAUDE_CODE_TOOL.READ,
          input: { file_path: "src/main.ts", offset: 1, limit: 200 },
        },
        {
          kind: NATIVE_MOMENT.TOOL_SETTLED,
          callId: "read-1",
          settlement: okSettlement(repeatedLines("code", 1000)),
        },
      ],
      {
        conversationId: "conv-1",
        sequence: 1,
        now: 1_700_000_000_000,
        attempt: 1,
        queuedTurnId: "turn-1",
        model: "openai/gpt-5",
        harness: RUNNER_HARNESS.CODEX,
        ownKey: false,
        registered: () => true,
        report: () => {},
      },
    );

    const events = projected.writes.flatMap((write) =>
      write.kind === "event" ? [write.event] : [],
    );

    const cmdStarted = events.find(
      (event) => event.kind === RUN_EVENT.TOOL_CALL_STARTED && event.callId === "cmd-1",
    );

    const cmdSettled = events.find(
      (event) => event.kind === RUN_EVENT.TOOL_CALL_SETTLED && event.callId === "cmd-1",
    );

    const readSettled = events.find(
      (event) => event.kind === RUN_EVENT.TOOL_CALL_SETTLED && event.callId === "read-1",
    );

    expect(cmdStarted?.kind).toBe(RUN_EVENT.TOOL_CALL_STARTED);

    if (cmdStarted?.kind === RUN_EVENT.TOOL_CALL_STARTED) {
      expect(isRecord(cmdStarted.input) && cmdStarted.input.cwd).toBe("/repo");
      expect(
        isRecord(cmdStarted.input) &&
          isWireString(cmdStarted.input.command) &&
          cmdStarted.input.command.includes("bytes omitted) …"),
      ).toBe(true);
    }

    expect(cmdSettled?.kind).toBe(RUN_EVENT.TOOL_CALL_SETTLED);

    if (cmdSettled?.kind === RUN_EVENT.TOOL_CALL_SETTLED) {
      expect(isRecord(cmdSettled.settlement.output) && cmdSettled.settlement.output.exitCode).toBe(
        0,
      );
      expect(
        isRecord(cmdSettled.settlement.output) &&
          isWireString(cmdSettled.settlement.output.output) &&
          cmdSettled.settlement.output.output.includes("bytes omitted) …"),
      ).toBe(true);
    }

    expect(readSettled?.kind).toBe(RUN_EVENT.TOOL_CALL_SETTLED);

    if (readSettled?.kind === RUN_EVENT.TOOL_CALL_SETTLED) {
      expect(readSettled.settlement.output).toEqual({
        lineCount: 1000,
        bytes: Buffer.byteLength(repeatedLines("code", 1000), "utf8"),
      });
    }
  });
});
