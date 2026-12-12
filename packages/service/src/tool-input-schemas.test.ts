import { jsonSchemaGoldenRoot, settleJsonSchemaGolden } from "@repo/wire/testing";
import type { Schema } from "effect";
import { test } from "vitest";
import { CREATE_AUTOMATION_TOOL, UPDATE_AUTOMATION_TOOL } from "./agents/automation-tools.js";
import { RANK_INBOX_TOOL } from "./agents/coder-host/inbox-rank-tools.js";
import { EDIT_CHAT_TOOL } from "./agents/coder-host/manager-chat-tools.js";

const ROOT = jsonSchemaGoldenRoot(import.meta.url);

const TOOL_INPUTS: readonly (readonly [string, Schema.Top])[] = [
  ["manager-chat-tools-chat-edit", EDIT_CHAT_TOOL.inputSchema],
  ["inbox-rank-tools-rank-inbox", RANK_INBOX_TOOL.inputSchema],
  ["automation-tools-create-automation", CREATE_AUTOMATION_TOOL.inputSchema],
  ["automation-tools-update-automation", UPDATE_AUTOMATION_TOOL.inputSchema],
];

test.for(TOOL_INPUTS)("%s emits the recorded JSON Schema", async ([name, schema]) => {
  await settleJsonSchemaGolden(ROOT, name, schema);
});
