import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import type { AgentPart } from "./dev/agent-load.js";
import { launchStreamTurn } from "./host/launch-arguments.js";

function loadAgentLoad() {
  if (launchStreamTurn() === undefined) return undefined;

  const {
    countAgentDraw,
    measureAgentLoad,
  }: typeof import("./dev/agent-load.js") = require("./dev/agent-load.js");

  return { countAgentDraw, measureAgentLoad };
}

const agentLoad = loadAgentLoad();

export function rigAgentDrawn(part: AgentPart): void {
  agentLoad?.countAgentDraw(part);
}

export function useRigAgentLoad(): void {
  const client = useQueryClient();

  useEffect(() => agentLoad?.measureAgentLoad(client), [client]);
}
