import { Context, Effect, Layer } from "effect";
import type { SandboxService } from "./sandbox.js";
import { SandboxUnavailable } from "./vocabulary.js";

export type HostSandboxService = Omit<
  SandboxService,
  "sessionsOf" | "openInteractive" | "connectPty" | "updatePorts" | "snapshot"
>;

export class HostSandbox extends Context.Service<HostSandbox, HostSandboxService>()(
  "@repo/sandbox/HostSandbox",
) {}

const unreachable = () =>
  Effect.fail(new SandboxUnavailable({ detail: "no host sandbox adapter is provided" }));

export const unavailableHostSandboxLayer = Layer.succeed(HostSandbox, {
  listTagged: unreachable,
  get: unreachable,
  driveStands: unreachable,
  ownDriveStands: unreachable,
  resume: unreachable,
  create: unreachable,
  getOrCreate: unreachable,
  delete: unreachable,
  deleteDrive: unreachable,
  stop: unreachable,
  updateTags: unreachable,
  run: unreachable,
  start: unreachable,
  writeStdin: unreachable,
  commandExit: unreachable,
  commandStderrTail: unreachable,
  kill: unreachable,
  writeFiles: unreachable,
  updateNetworkPolicy: unreachable,
  touch: unreachable,
});
