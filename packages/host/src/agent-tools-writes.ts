import type { AgentDefaultMachineAnswerView } from "@repo/features/agent-view";
import type { WorkspaceToolsAnswer } from "@repo/features/workspace-tools-wire";
import { Effect } from "effect";
import { type KeyedFetchedWrite, keyedFetchedKind } from "./fetch-beside.js";

export const AGENT_TOOLS_KIND = keyedFetchedKind<WorkspaceToolsAnswer>();

export interface DefaultMachinePick {
  readonly agentId: string;
  readonly machineId: string;
}

function routedTo(tools: WorkspaceToolsAnswer, machineId: string): WorkspaceToolsAnswer {
  const machine = tools.machines?.find((each) => each.id === machineId);
  const { runOnMac } = tools;

  if (machine === undefined || runOnMac === undefined) return tools;

  return { ...tools, runOnMac: { ...runOnMac, machine: { id: machine.id, name: machine.name } } };
}

export function defaultMachineSet(
  send: (pick: DefaultMachinePick) => Effect.Effect<AgentDefaultMachineAnswerView>,
): KeyedFetchedWrite<WorkspaceToolsAnswer, DefaultMachinePick, AgentDefaultMachineAnswerView> {
  return {
    kind: AGENT_TOOLS_KIND,
    keys: ({ agentId }) => [agentId],
    change: ({ agentId, machineId }) => ({
      key: agentId,
      change: (tools) => routedTo(tools, machineId),
    }),
    send: (pick) =>
      Effect.map(send(pick), (answer) =>
        "failure" in answer ? { refused: answer } : { answer, txid: undefined },
      ),
  };
}
