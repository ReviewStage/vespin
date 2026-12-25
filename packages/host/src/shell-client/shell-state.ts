import type { AccountSnapshot } from "@repo/credentials/snapshot";
import { LIVE_READ } from "@repo/features/live-wire";
import { IDLE_TASKS_VIEW } from "@repo/features/tasks-view";
import { Struct } from "effect";
import { type AppStateSnapshot, NO_LIVE_READS } from "../app-state.js";

const SHELL_SLICES = [
  "run",
  "settings",
  "update",
  "audio",
  "machineCommands",
  "notifications",
  "sessionReplay",
  "portForwarding",
  "mirrors",
  "voiceCall",
  "permissionCoach",
  "window",
  LIVE_READ.COMPUTER_USE_STATUS,
  LIVE_READ.THIS_MAC_HOST,
] as const satisfies readonly (keyof AppStateSnapshot)[];

type ShellSlices = Pick<AppStateSnapshot, (typeof SHELL_SLICES)[number]>;

export interface ShellState {
  readonly account: AccountSnapshot;
  readonly online: boolean;
  readonly slices: ShellSlices;
}

export function shellStateOf(state: AppStateSnapshot): ShellState {
  return {
    account: state.account,
    online: state.network.online,
    slices: Struct.pick(state, SHELL_SLICES),
  };
}

const NO_INBOX: AppStateSnapshot["inbox"] = { waiting: [], tasks: [], failedRuns: [] };

export function shellReadsOnly(state: AppStateSnapshot): AppStateSnapshot {
  return {
    ...state,
    ...NO_LIVE_READS,
    tasks: IDLE_TASKS_VIEW,
    inbox: NO_INBOX,
    [LIVE_READ.COMPUTER_USE_STATUS]: state[LIVE_READ.COMPUTER_USE_STATUS],
    [LIVE_READ.THIS_MAC_HOST]: state[LIVE_READ.THIS_MAC_HOST],
  };
}
