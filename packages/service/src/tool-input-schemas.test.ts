import { jsonSchemaGoldenRoot, settleJsonSchemaGolden } from "@repo/wire/testing";
import type { Schema } from "effect";
import { test } from "vitest";
import { EDIT_CHAT_TOOL } from "./agents/coder-host/manager-chat-tools.js";

const ROOT = jsonSchemaGoldenRoot(import.meta.url);

const TOOL_INPUTS: readonly (readonly [string, Schema.Top])[] = [
  ["manager-chat-tools-chat-edit", EDIT_CHAT_TOOL.inputSchema],
];

test.for(TOOL_INPUTS)("%s emits the recorded JSON Schema", async ([name, schema]) => {
  await settleJsonSchemaGolden(ROOT, name, schema);
});
