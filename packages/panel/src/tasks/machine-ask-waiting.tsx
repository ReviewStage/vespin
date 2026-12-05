import { AGENT_TOOL } from "@repo/features/agent-tools";
import { TOOL_STATE, type ToolState } from "@repo/features/tool-call-block";
import { isMachineShellAsk, type MachineCommandAsk } from "@repo/host/app-state";
import { TIME_LOOK, Time } from "@repo/ui";
import { isRecord, type UnparsedWireValue } from "@repo/wire";
import { useQuery } from "@tanstack/react-query";
import { useContext } from "react";
import { appStateQuery, selectMachineCommands } from "../use-app-state.js";
import { TranscriptAgent } from "./transcript-agent.js";
import type { HeldCall } from "./transcript-blocks.js";

const WAITING = "Waiting for you";

function holds(
  ask: MachineCommandAsk,
  tool: string,
  input: UnparsedWireValue | undefined,
  agentId: string | undefined,
): boolean {
  if (isMachineShellAsk(ask)) {
    return tool === AGENT_TOOL.RUN_ON_MAC && isRecord(input) && input.command === ask.command;
  }

  return tool === AGENT_TOOL.COMPUTER && agentId !== undefined && ask.agentId === agentId;
}

export function useMachineAskHeld(call: {
  readonly tool: string;
  readonly state: ToolState;
  readonly input: UnparsedWireValue | undefined;
}): HeldCall | undefined {
  const asks = useQuery({ ...appStateQuery, select: selectMachineCommands }).data?.asks;
  const agentId = useContext(TranscriptAgent);
  const running = call.state === TOOL_STATE.INPUT_AVAILABLE;

  const ask = running
    ? asks?.find((each) => holds(each, call.tool, call.input, agentId))
    : undefined;

  if (ask === undefined) return undefined;

  return {
    status: (
      <>
        {WAITING} · <Time at={ask.expiresAt} look={TIME_LOOK.LEFT} />
      </>
    ),
    waiting: true,
    about: undefined,
    actions: undefined,
  };
}
