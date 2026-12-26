import { Sandbox } from "@insforge/instabox-sdk";
import type { SandboxFinder } from "../compute-sandbox.js";
import { SANDBOX_STATUS, type SandboxStatus, UP_STATUSES } from "../vocabulary.js";

export const INSTABOX_STATUS_OF_STATE: ReadonlyMap<string, SandboxStatus> = new Map([
  ["creating", SANDBOX_STATUS.STARTING],
  ["starting", SANDBOX_STATUS.STARTING],
  ["resuming", SANDBOX_STATUS.STARTING],
  ["running", SANDBOX_STATUS.RUNNING],
  ["stopping", SANDBOX_STATUS.STOPPING],
  ["suspending", SANDBOX_STATUS.STOPPING],
  ["stopped", SANDBOX_STATUS.STOPPED],
  ["suspended", SANDBOX_STATUS.STOPPED],
  ["error", SANDBOX_STATUS.FAILED],
]);

export const INSTABOX_DEPARTED_STATES: ReadonlySet<string> = new Set(["deleting", "deleted"]);

export const instaboxFound: SandboxFinder = async (name) => {
  const { sandboxId, state, startedAt, archiveAt, machine } = await Sandbox.getInfo(name);

  if (INSTABOX_DEPARTED_STATES.has(state)) return undefined;
  const status = INSTABOX_STATUS_OF_STATE.get(state);
  const createdAt = startedAt.getTime();

  return {
    name: sandboxId,
    status,
    createdAt,
    vcpus: machine.spec.vcpus,
    ...(archiveAt === undefined ? undefined : { endsBy: archiveAt.getTime() }),
    ...(UP_STATUSES.has(status) ? { running: String(createdAt) } : undefined),
  };
};
