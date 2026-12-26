import { HOST_SANDBOX_STATE, type HostSandboxState } from "@repo/database/schemas/host-sandbox";
import { SANDBOX_VM_STATE } from "@repo/features/sandbox-request-wire";
import { type ListedSandbox, SANDBOX_STATUS, type SandboxStatus } from "@repo/sandbox";

export const SANDBOX_KNOWN = { UP: "up", DOWN: "down", UNKNOWN: "unknown" } as const;

export const DOWN_CAUSE = {
  STOPPING: "stopping",
  STOPPED: "stopped",
  FAILED: "failed",
  GONE: "gone",
} as const;

type DownCause = (typeof DOWN_CAUSE)[keyof typeof DOWN_CAUSE];

export type SandboxState =
  | {
      readonly kind: typeof SANDBOX_KNOWN.UP;
      readonly starting: boolean;
      readonly running: string | undefined;
    }
  | { readonly kind: typeof SANDBOX_KNOWN.DOWN; readonly cause: DownCause }
  | { readonly kind: typeof SANDBOX_KNOWN.UNKNOWN };

export const PROVIDER_ANSWER = { UNREAD: "unread", MISSING: "missing" } as const;

export type ProviderAnswer =
  | (typeof PROVIDER_ANSWER)[keyof typeof PROVIDER_ANSWER]
  | Pick<ListedSandbox, "status" | "running">;

export const STORED_SANDBOX = {
  CREATING: "creating",
  STANDING: "standing",
  PAUSED: "paused",
  SAVED: "saved",
  SAVED_AND_DELETED: "saved-and-deleted",
  DELETED: "deleted",
} as const;

export type StoredSandbox = (typeof STORED_SANDBOX)[keyof typeof STORED_SANDBOX];

const UNKNOWN: SandboxState = { kind: SANDBOX_KNOWN.UNKNOWN };

const down = (cause: DownCause): SandboxState => ({ kind: SANDBOX_KNOWN.DOWN, cause });

const CAUSE_OF_STATUS = {
  [SANDBOX_STATUS.STOPPING]: DOWN_CAUSE.STOPPING,
  [SANDBOX_STATUS.STOPPED]: DOWN_CAUSE.STOPPED,
  [SANDBOX_STATUS.FAILED]: DOWN_CAUSE.FAILED,
} as const satisfies Partial<Record<SandboxStatus, DownCause>>;

const UNREAD_STATE = {
  [STORED_SANDBOX.STANDING]: UNKNOWN,
  [STORED_SANDBOX.PAUSED]: down(DOWN_CAUSE.STOPPED),
  [STORED_SANDBOX.SAVED]: UNKNOWN,
} as const;

const MISSING_STATE = {
  [STORED_SANDBOX.STANDING]: down(DOWN_CAUSE.GONE),
  [STORED_SANDBOX.PAUSED]: down(DOWN_CAUSE.GONE),
  [STORED_SANDBOX.SAVED]: down(DOWN_CAUSE.STOPPED),
} as const;

export function listedState({
  status,
  running,
}: Pick<ListedSandbox, "status" | "running">): SandboxState {
  switch (status) {
    case undefined:
      return UNKNOWN;
    case SANDBOX_STATUS.STARTING:
    case SANDBOX_STATUS.RUNNING:
      return {
        kind: SANDBOX_KNOWN.UP,
        starting: status === SANDBOX_STATUS.STARTING,
        running,
      };
    default:
      return down(CAUSE_OF_STATUS[status]);
  }
}

export function sandboxState(answer: ProviderAnswer, stored: StoredSandbox): SandboxState {
  switch (stored) {
    case STORED_SANDBOX.DELETED:
      return down(DOWN_CAUSE.GONE);
    case STORED_SANDBOX.SAVED_AND_DELETED:
      return down(DOWN_CAUSE.STOPPED);
    case STORED_SANDBOX.CREATING:
      return answer === PROVIDER_ANSWER.MISSING ? down(DOWN_CAUSE.GONE) : UNKNOWN;
    default:
      if (answer === PROVIDER_ANSWER.UNREAD) return UNREAD_STATE[stored];

      return answer === PROVIDER_ANSWER.MISSING ? MISSING_STATE[stored] : listedState(answer);
  }
}

export function storedSessionSandbox(recorded: {
  readonly savedAs: string | undefined;
  readonly deleted: boolean;
}): StoredSandbox {
  if (recorded.savedAs === undefined) return STORED_SANDBOX.STANDING;

  return recorded.deleted ? STORED_SANDBOX.SAVED_AND_DELETED : STORED_SANDBOX.SAVED;
}

export const STORED_HOST_SANDBOX = {
  [HOST_SANDBOX_STATE.CREATING]: STORED_SANDBOX.CREATING,
  [HOST_SANDBOX_STATE.RUNNING]: STORED_SANDBOX.STANDING,
  [HOST_SANDBOX_STATE.STOPPED]: STORED_SANDBOX.PAUSED,
  [HOST_SANDBOX_STATE.DELETED]: STORED_SANDBOX.DELETED,
} as const satisfies Record<HostSandboxState, StoredSandbox>;

export function hostVmAnswer(
  vm: (typeof SANDBOX_VM_STATE)[keyof typeof SANDBOX_VM_STATE],
  running: string,
): ProviderAnswer {
  if (vm === SANDBOX_VM_STATE.MISSING) return PROVIDER_ANSWER.MISSING;

  return vm === SANDBOX_VM_STATE.RUNNING
    ? { status: SANDBOX_STATUS.RUNNING, running }
    : { status: SANDBOX_STATUS.STOPPED };
}

export function hasEnded(state: SandboxState): boolean {
  return (
    state.kind === SANDBOX_KNOWN.DOWN &&
    (state.cause === DOWN_CAUSE.STOPPED || state.cause === DOWN_CAUSE.FAILED)
  );
}

export function isAwaitingResume(state: SandboxState): boolean {
  return state.kind === SANDBOX_KNOWN.UP ? state.starting : hasEnded(state) || isStopping(state);
}

function isStopping(state: SandboxState): boolean {
  return state.kind === SANDBOX_KNOWN.DOWN && state.cause === DOWN_CAUSE.STOPPING;
}

export function isGone(state: SandboxState): boolean {
  return state.kind === SANDBOX_KNOWN.DOWN && state.cause === DOWN_CAUSE.GONE;
}

export function servingSession(state: SandboxState): string | undefined {
  return state.kind === SANDBOX_KNOWN.UP && !state.starting ? state.running : undefined;
}
