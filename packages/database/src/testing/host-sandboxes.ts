import { randomUUID } from "node:crypto";
import { DEVICE_ARCH, DEVICE_CAPABILITY } from "@repo/features/device-agent-wire";
import { Effect } from "effect";
import { registerDevice } from "../models/device-store.js";
import type { HostSandbox } from "../models/host-sandboxes.js";
import { HOST_SANDBOX_KIND, HOST_SANDBOX_STATE } from "../schemas/host-sandbox.js";
import { DEVICE_LAYOUT } from "./devices.js";
import { openWorkspace } from "./workspaces.js";

interface TestHost {
  readonly userId: string;
  readonly deviceId: string;
  readonly organizationId: string;
}

export const openHost = (userId: string) =>
  Effect.gen(function* () {
    const deviceId = randomUUID();
    const organizationId = yield* openWorkspace(userId);
    yield* registerDevice(userId, {
      id: deviceId,
      name: "Studio",
      ...DEVICE_LAYOUT,
      capabilities: [DEVICE_CAPABILITY.RUNS_VMS],
    });

    return { userId, deviceId, organizationId } satisfies TestHost;
  });

export function hostSandboxOn(host: TestHost, tags: Readonly<Record<string, string>>): HostSandbox {
  return {
    ...host,
    name: `agent-${randomUUID()}`,
    kind: HOST_SANDBOX_KIND.AGENT,
    tags,
    imageDigest: "sha256:fixture",
    arch: DEVICE_ARCH.ARM64,
    desiredState: HOST_SANDBOX_STATE.RUNNING,
    lastUsedAt: new Date("2026-12-07T12:00:00Z"),
    startedAt: new Date("2026-12-07T12:00:00Z"),
    session: null,
  };
}
