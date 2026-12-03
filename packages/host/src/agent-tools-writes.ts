/**
 * agent-tools-writes.ts -- an agent's default machine set at once over the read the host fetches of where its `run_on_mac` goes.
 *
 * The agent's tools are fetched whole by the agent (`heldFetch`) and stand
 * beside the pool by its id (`besidePoolByKey`), so a default machine set
 * is drawn over that agent's answer the moment it is asked, by the name the
 * same answer lists the machine under, stands until the service answers,
 * and is taken back where the service refused it, its caller hearing the
 * refusal as it did before. The service answers the tools as they then
 * stand, which the send lays on the read before the write stands down.
 */

import type { AgentDefaultMachineAnswerView } from "@repo/features/agent-view";
import type { WorkspaceToolsAnswer } from "@repo/features/workspace-tools-wire";
import { Effect } from "effect";
import { type KeyedFetchedWrite, keyedFetchedKind } from "./fetch-beside.js";

/** An agent's tools, as their fetched read stands beside the pool by the agent. */
export const AGENT_TOOLS_KIND = keyedFetchedKind<WorkspaceToolsAnswer>();

/** A default machine asked of an agent. */
export interface DefaultMachinePick {
  readonly agentId: string;
  readonly machineId: string;
}

/** `tools` with their calls going to `machineId`, where they list it; as they were where they do not, since its name is unknown. */
function routedTo(tools: WorkspaceToolsAnswer, machineId: string): WorkspaceToolsAnswer {
  const machine = tools.machines?.find((each) => each.id === machineId);
  const { runOnMac } = tools;

  if (machine === undefined || runOnMac === undefined) return tools;

  return { ...tools, runOnMac: { ...runOnMac, machine: { id: machine.id, name: machine.name } } };
}

/** An agent's default machine set, drawn at once, sent as `send` asks, which lays the service's answer on the read. */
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
