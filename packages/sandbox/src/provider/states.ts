import type { MachineState } from "@insforge/instabox-sdk";
import { Option, Schema } from "effect";
import type { SandboxStateReader } from "../compute-sandbox.js";
import { SANDBOX_STATUS, type SandboxStatus } from "../vocabulary.js";

const STATUS_OF_INSTABOX_STATE = {
  creating: SANDBOX_STATUS.RUNNING,
  starting: SANDBOX_STATUS.RUNNING,
  running: SANDBOX_STATUS.RUNNING,
  suspending: SANDBOX_STATUS.RUNNING,
  suspended: SANDBOX_STATUS.RUNNING,
  resuming: SANDBOX_STATUS.RUNNING,
  stopping: SANDBOX_STATUS.STOPPED,
  stopped: SANDBOX_STATUS.STOPPED,
  deleting: SANDBOX_STATUS.STOPPED,
  deleted: SANDBOX_STATUS.STOPPED,
  error: SANDBOX_STATUS.STOPPED,
} as const satisfies Record<MachineState, SandboxStatus>;

const instaboxReported = Schema.decodeUnknownOption(Schema.Struct({ state: Schema.String }));

function isInstaboxState(state: string): state is MachineState {
  return Object.hasOwn(STATUS_OF_INSTABOX_STATE, state);
}

export const instaboxStateOf: SandboxStateReader = (_instance, info) =>
  Option.getOrUndefined(
    instaboxReported(info.metadata).pipe(
      Option.map(({ state }) => state),
      Option.filter(isInstaboxState),
      Option.map((state) => STATUS_OF_INSTABOX_STATE[state]),
    ),
  );
