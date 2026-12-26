import { AGENT_TOOL } from "@repo/features/agent-tools";
import { TIME_LOOK } from "@repo/features/time-look";
import { isMachineShellAsk, type MachineCommandAsk } from "@repo/host/app-state";
import { isRecord, type UnparsedWireValue } from "@repo/wire";
import { TOOL_PART_STATE, type ToolPartState } from "@repo/wire/ui-messages";
import { useContext } from "react";
import { Time } from "../time.js";
import { selectMachineCommands, useAppStateSlice } from "../use-app-state.js";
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
  readonly state: ToolPartState;
  readonly input: UnparsedWireValue | undefined;
}): HeldCall | undefined {
  const asks = useAppStateSlice(selectMachineCommands)?.asks;
  const agentId = useContext(TranscriptAgent);
  const running = call.state === TOOL_PART_STATE.INPUT_AVAILABLE;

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
    confirmation: undefined,
  };
}
