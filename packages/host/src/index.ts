/**
 * The app's runtime as one host: everything that executes, persists, schedules,
 * observes, or holds an account, composed once over an explicit state root
 * and reached only through the Gateway methods it answers. It draws nothing
 * and imports no Electron: what a window must learn leaves as a host event,
 * and what only the machine a client runs on can do arrives as a capability
 * asked of the native node by name. The desktop composes this in its own
 * process and calls it directly.
 *
 * This package's modules are not all public, which is what the hand-listed
 * barrel says: every name here has a client that reaches it, and a name a
 * client does not reach yet is added when one arrives.
 */

export { DrawsGaps, ReadsThreadsApart } from "./draws-gaps.js";

export { GATE_STEP, type GateStep, GateWatch, type WatchGate } from "./gate-watch.js";

export { LOOP_TICK_MS, LoopStalls } from "./loop-stalls.js";

export {
  appProcesses,
  type ElectronProcessName,
  type ProcessTableRow,
  readProcessTable,
} from "./mac-resources.js";

export { type RunMode, runModeFor, sentryReportingEnabled } from "./run-mode.js";

export { ServiceCallWatch, type WatchServiceCalls } from "./service-call-watch.js";

export {
  EncryptedStorageUnavailable,
  type SecretCipher,
  type TokenVault,
} from "./settings-store.js";
