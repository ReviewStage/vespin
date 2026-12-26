import { Result } from "effect";
import type { Viewer } from "../viewer.js";
import type { OperationTable } from "./define-operations.js";
import {
  exposedByTool,
  inputNode,
  TOOL_DOOR,
  type ToolDefinition,
  type ToolHandlers,
  toolDispatcher,
} from "./exposed-tools.js";

type AgentViewer = typeof Viewer.cases.Agent.Type;

export function toAgentTools(table: OperationTable): readonly ToolDefinition[] {
  return [...exposedByTool(table, TOOL_DOOR.AGENT).values()].map((operation) => ({
    operation: operation.name,
    name: operation.expose.agentTool.name,
    description: operation.expose.agentTool.description,
    inputSchema: Result.try(() => inputNode(operation)),
  }));
}

export function agentToolDispatcher<
  const Table extends OperationTable,
  Handlers extends ToolHandlers<Table, typeof TOOL_DOOR.AGENT, AgentViewer, unknown, unknown>,
>(table: Table, handlers: Handlers) {
  return toolDispatcher<AgentViewer, Handlers>(exposedByTool(table, TOOL_DOOR.AGENT), handlers);
}
