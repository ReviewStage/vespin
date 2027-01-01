import { signedInAccountId } from "@repo/credentials/snapshot";
import type { MachineAskLine } from "@repo/features/machine-ask-live";
import { heldValue } from "@repo/host/held-read";
import { machineAsksQuery, useRead } from "@repo/host/react";
import { useMemo } from "react";
import { selectAccount, selectMachineCommands, useAppStateSlice } from "./use-app-state.js";

const NO_ASKS: readonly MachineAskLine[] = [];

export function useMachineAsks(): readonly MachineAskLine[] {
  const accountId = signedInAccountId(useAppStateSlice(selectAccount));
  const asks = heldValue(useRead(machineAsksQuery(accountId))) ?? NO_ASKS;

  return useMemo(() => asks.filter((ask) => ask.answer === undefined), [asks]);
}

export function useOtherMachinesAsks(): readonly MachineAskLine[] {
  const asks = useMachineAsks();
  const here = useAppStateSlice(selectMachineCommands)?.deviceId;

  return useMemo(() => asks.filter((ask) => ask.deviceId !== here), [asks, here]);
}
