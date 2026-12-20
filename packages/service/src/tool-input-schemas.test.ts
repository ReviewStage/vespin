import { jsonSchemaGoldenRoot, settleJsonSchemaGolden } from "@repo/wire/testing";
import type { Schema } from "effect";
import { test } from "vitest";
import { SAVE_AUTOMATION_TOOL } from "./agents/automation-tools.js";
import { RANK_INBOX_TOOL } from "./agents/coder-host/inbox-rank-tools.js";
import { EDIT_CHAT_TOOL } from "./agents/coder-host/manager-chat-tools.js";
import { CALL_TOOL_TOOL, SEARCH_TOOLS_TOOL } from "./integrations/tool-gateway.js";

const ROOT = jsonSchemaGoldenRoot(import.meta.url);

const TOOL_INPUTS: readonly (readonly [string, Schema.Top])[] = [
  ["manager-chat-tools-chat-edit", EDIT_CHAT_TOOL.inputSchema],
  ["inbox-rank-tools-rank-inbox", RANK_INBOX_TOOL.inputSchema],
  ["automation-tools-save-automation", SAVE_AUTOMATION_TOOL.inputSchema],
  ["tool-gateway-search-tools", SEARCH_TOOLS_TOOL.inputSchema],
  ["tool-gateway-call-tool", CALL_TOOL_TOOL.inputSchema],
];

test.for(TOOL_INPUTS)("%s emits the recorded JSON Schema", async ([name, schema]) => {
  await settleJsonSchemaGolden(ROOT, name, schema);
});
