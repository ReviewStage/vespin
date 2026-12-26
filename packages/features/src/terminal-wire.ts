export {
  type RunActionOutputAnswer,
  type ShellExit,
  TERMINAL_SANDBOX_STATE as SANDBOX_STATE,
  type TerminalSandboxState as SandboxState,
  type TerminalSummary,
  type TerminalsAnswer,
} from "@repo/wire/agents";

export const RUN_ACTION_OUTPUT = {
  TAIL_BYTES: 256 * 1024,
  READ_MAX_BYTES: 256 * 1024,
} as const;
