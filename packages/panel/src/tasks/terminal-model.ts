import {
  MIRROR_FAILURE,
  MIRROR_STANDING,
  type MirrorFailure,
  type MirrorStanding,
} from "@repo/features/mirror-steps";
import { SHELL_EXITED_WORDS, VERB } from "@repo/features/words";

export const TERMINAL_STATE = {
  CONNECTING: "connecting",
  ATTACHED: "attached",
  RECONNECTING: "reconnecting",
  IDLE: "idle",
  STOPPED: "stopped",
  STARTING: "starting",
  EXITED: "exited",
  UNREACHABLE: "unreachable",
} as const;

type TerminalStateKind = (typeof TERMINAL_STATE)[keyof typeof TERMINAL_STATE];

export const TERMINAL_UNREACHED = {
  SERVICE: "service",
  SANDBOX: "sandbox",
  SNAPSHOT_GONE: "snapshot-gone",
  NOT_FOUND: "not-found",
  RELAY: "relay",
  MIRROR: "mirror",
  SHELL: "shell",
} as const;

type TerminalUnreached = (typeof TERMINAL_UNREACHED)[keyof typeof TERMINAL_UNREACHED];

export type TerminalState =
  | {
      readonly kind: Exclude<
        TerminalStateKind,
        typeof TERMINAL_STATE.EXITED | typeof TERMINAL_STATE.UNREACHABLE
      >;
    }
  | { readonly kind: typeof TERMINAL_STATE.EXITED; readonly code: number | undefined }
  | { readonly kind: typeof TERMINAL_STATE.UNREACHABLE; readonly why: TerminalUnreached };

export const TERMINAL_ACTION = {
  RETRY: "retry",
} as const;

export type TerminalAction = (typeof TERMINAL_ACTION)[keyof typeof TERMINAL_ACTION];

export interface TerminalBar {
  readonly words: string;
  readonly action?: { readonly kind: TerminalAction; readonly label: string } | undefined;
  readonly busy: boolean;
  readonly late: boolean;
}

export interface TerminalLook {
  readonly words: string;
  readonly bar: TerminalBar | undefined;
  readonly phoneBar: TerminalBar | undefined;
  readonly dim: boolean;
}

const RETRY = { kind: TERMINAL_ACTION.RETRY, label: `${VERB.TRY_AGAIN} now` } as const;

const UNREACHED_WORDS = {
  [TERMINAL_UNREACHED.SERVICE]: "Could not connect. Check your internet connection.",
  [TERMINAL_UNREACHED.SANDBOX]: "The agent’s sandbox didn’t answer.",
  [TERMINAL_UNREACHED.SNAPSHOT_GONE]:
    "This sandbox shut down after being idle. Send the agent a message to start a fresh one.",
  [TERMINAL_UNREACHED.NOT_FOUND]: "Could not find this agent’s shell.",
  [TERMINAL_UNREACHED.RELAY]: "The terminal service isn’t set up on this deployment.",
  [TERMINAL_UNREACHED.MIRROR]: "Could not mirror this agent’s files on this Mac.",
  [TERMINAL_UNREACHED.SHELL]: "Could not open a shell in this agent’s files.",
} as const satisfies Record<TerminalUnreached, string>;

function exitedBar(code: number | undefined): TerminalBar {
  const status = code === undefined ? "" : ` with code ${code}`;

  return {
    words: `Process exited${status}. Press any key for a new shell.`,
    busy: false,
    late: false,
  };
}

const MIRROR_FAILURE_WORDS = {
  [MIRROR_FAILURE.UNREACHABLE]: "Could not connect",
  [MIRROR_FAILURE.REFUSED]: "The mirror was refused",
  [MIRROR_FAILURE.NOT_RUNNING]: "The agent’s sandbox is not running",
  [MIRROR_FAILURE.UNAVAILABLE]: "The agent’s sandbox did not answer",
  [MIRROR_FAILURE.CLOSED]: "The connection to the agent’s sandbox closed",
  [MIRROR_FAILURE.NO_REPOSITORY]: "The agent has no repository",
  [MIRROR_FAILURE.EXITED]: "Git failed",
  [MIRROR_FAILURE.TIMED_OUT]: "Git took too long",
} as const satisfies Record<MirrorFailure, string>;

function mirrorLook(standing: MirrorStanding): TerminalLook {
  const look = (words: string, sentence: string): TerminalLook => {
    const bar = { words: sentence, busy: true, late: true };

    return { words, bar, phoneBar: bar, dim: false };
  };

  switch (standing.kind) {
    case MIRROR_STANDING.WAITING:
      return look("waiting for sandbox", "Waiting for the agent’s sandbox…");
    case MIRROR_STANDING.CLONING:
      return look("cloning repository", "Cloning the repository on this Mac…");
    case MIRROR_STANDING.PREPARING:
      return look("preparing files", "Preparing the agent’s files on this Mac…");
    case MIRROR_STANDING.FAILED: {
      const code = standing.code === undefined ? "" : ` (code ${standing.code})`;

      return look("retrying", `${MIRROR_FAILURE_WORDS[standing.failure]}${code}. Trying again…`);
    }
  }
}

export function terminalLook(state: TerminalState, mirror?: MirrorStanding): TerminalLook {
  switch (state.kind) {
    case TERMINAL_STATE.CONNECTING:
      if (mirror !== undefined) return mirrorLook(mirror);

      return {
        words: "connecting…",
        bar: undefined,
        phoneBar: { words: "Connecting…", busy: true, late: true },
        dim: false,
      };
    case TERMINAL_STATE.ATTACHED:
      return {
        words: "connected",
        bar: undefined,
        phoneBar: undefined,
        dim: false,
      };
    case TERMINAL_STATE.RECONNECTING:
      return {
        words: "reconnecting…",
        bar: { words: "Connection lost. Reconnecting…", action: RETRY, busy: true, late: true },
        phoneBar: undefined,
        dim: true,
      };
    case TERMINAL_STATE.IDLE:
      return {
        words: "disconnected",
        bar: {
          words: "Disconnected. Press any key to reconnect.",
          busy: false,
          late: false,
        },
        phoneBar: undefined,
        dim: true,
      };
    case TERMINAL_STATE.STOPPED:
      return {
        words: "sandbox stopped",
        bar: undefined,
        phoneBar: undefined,
        dim: true,
      };
    case TERMINAL_STATE.STARTING:
      return {
        words: "waiting for sandbox",
        bar: { words: "Waiting for the agent to open its sandbox…", busy: true, late: false },
        phoneBar: undefined,
        dim: false,
      };
    case TERMINAL_STATE.EXITED:
      return {
        words: SHELL_EXITED_WORDS,
        bar: exitedBar(state.code),
        phoneBar: undefined,
        dim: false,
      };
    case TERMINAL_STATE.UNREACHABLE:
      return {
        words: "unreachable",
        bar: { words: UNREACHED_WORDS[state.why], action: RETRY, busy: false, late: false },
        phoneBar: undefined,
        dim: true,
      };
  }
}

const READ_ONLY_ENDED_BAR: TerminalBar = {
  words: "This run action’s terminal ended. Run the action to start it again.",
  busy: false,
  late: false,
};

export function readOnlyTerminalLook(state: TerminalState): TerminalLook {
  const look = terminalLook(state);

  return state.kind === TERMINAL_STATE.EXITED ? { ...look, bar: READ_ONLY_ENDED_BAR } : look;
}
