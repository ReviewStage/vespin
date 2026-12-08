import { Context } from "effect";
import type { SandboxService } from "./sandbox.js";

export type HostSandboxService = Omit<
  SandboxService,
  "sessionsOf" | "openInteractive" | "connectPty" | "updatePorts" | "snapshot"
>;

export class HostSandbox extends Context.Service<HostSandbox, HostSandboxService>()(
  "@repo/sandbox/HostSandbox",
) {}
