import type { MachineState } from "@insforge/instabox-sdk";
import { Sailbox, type SailboxStatusFilter } from "@sailresearch/sdk";
import { Sandbox as VercelSandbox } from "@vercel/sandbox";
import type { ProviderInstance } from "computesdk";
import { Duration, Option, Schema } from "effect";
import type {
  SandboxSessionKeeper,
  SandboxSessionReader,
  SandboxStateReader,
  SnapshotCreatedReader,
} from "../compute-sandbox.js";
import { SANDBOX_STATUS, type SandboxStatus } from "../vocabulary.js";

const STATUS_OF_SAILBOX_STATE = {
  creating: SANDBOX_STATUS.RUNNING,
  running: SANDBOX_STATUS.RUNNING,
  sleeping: SANDBOX_STATUS.RUNNING,
  paused: SANDBOX_STATUS.STOPPED,
  failed: SANDBOX_STATUS.FAILED,
  terminating: SANDBOX_STATUS.STOPPED,
  terminated: SANDBOX_STATUS.STOPPED,
} as const satisfies Record<SailboxStatusFilter, SandboxStatus>;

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
  error: SANDBOX_STATUS.FAILED,
} as const satisfies Record<MachineState, SandboxStatus>;

const STATUS_OF_VERCEL_STATE = {
  pending: SANDBOX_STATUS.STARTING,
  running: SANDBOX_STATUS.RUNNING,
  stopping: SANDBOX_STATUS.STOPPING,
  snapshotting: SANDBOX_STATUS.STOPPING,
  stopped: SANDBOX_STATUS.STOPPED,
  failed: SANDBOX_STATUS.FAILED,
  aborted: SANDBOX_STATUS.FAILED,
} as const satisfies Record<VercelSandbox["status"], SandboxStatus>;

const VERCEL_SNAPSHOT_CREATED = "created";

const VERCEL_SESSION_RUNNING = "running";

const VERCEL_SESSION_EXTENSION = {
  LEAST: Duration.seconds(30),
  LONGEST_RUN: Duration.hours(24),
} as const;

const vercelSnapshotReported = Schema.decodeUnknownOption(Schema.Struct({ status: Schema.String }));

const instaboxReported = Schema.decodeUnknownOption(Schema.Struct({ state: Schema.String }));

function vercelSandboxOf(instance: ProviderInstance): VercelSandbox | undefined {
  const box: unknown = instance.getInstance();

  return box instanceof VercelSandbox ? box : undefined;
}

function isSailboxState(state: string): state is SailboxStatusFilter {
  return Object.hasOwn(STATUS_OF_SAILBOX_STATE, state);
}

function isInstaboxState(state: string): state is MachineState {
  return Object.hasOwn(STATUS_OF_INSTABOX_STATE, state);
}

export const sailStateOf: SandboxStateReader = (instance) => {
  const sailbox: unknown = instance.getInstance();

  if (!(sailbox instanceof Sailbox) || !isSailboxState(sailbox.status)) return undefined;

  return STATUS_OF_SAILBOX_STATE[sailbox.status];
};

export const instaboxStateOf: SandboxStateReader = (_instance, info) =>
  Option.getOrUndefined(
    instaboxReported(info.metadata).pipe(
      Option.map(({ state }) => state),
      Option.filter(isInstaboxState),
      Option.map((state) => STATUS_OF_INSTABOX_STATE[state]),
    ),
  );

export const vercelStateOf: SandboxStateReader = (instance) => {
  const box = vercelSandboxOf(instance);

  return box === undefined ? undefined : STATUS_OF_VERCEL_STATE[box.status];
};

export const vercelSessionOf: SandboxSessionReader = (instance) =>
  vercelSandboxOf(instance)?.currentSession().sessionId;

export const vercelSessionKept: SandboxSessionKeeper = async (instance, now, least, signal) => {
  const session = vercelSandboxOf(instance)?.currentSession();

  if (session === undefined || session.status !== VERCEL_SESSION_RUNNING) return;
  const startedAt = (session.startedAt ?? session.createdAt).getTime();

  const wanted = Math.min(
    now + Duration.toMillis(least),
    startedAt + Duration.toMillis(VERCEL_SESSION_EXTENSION.LONGEST_RUN),
  );

  const extension = wanted - (startedAt + session.timeout);

  if (extension > Duration.toMillis(VERCEL_SESSION_EXTENSION.LEAST)) {
    await session.extendTimeout(extension, { signal });
  }
};

export const vercelSnapshotCreated: SnapshotCreatedReader = (taken) =>
  Option.getOrUndefined(vercelSnapshotReported(taken.metadata))?.status === VERCEL_SNAPSHOT_CREATED;
