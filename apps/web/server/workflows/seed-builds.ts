import type { HostWorkspaceSeedKey } from "@repo/database/models/host-workspace-seeds";
import { HostSeedBuilds, seedBuilderName } from "@repo/service/agents/host-workspace-seed";
import { Effect, Layer } from "effect";
import { WORKFLOW_ID } from "./workflow-ids.js";
import { workflowStarted } from "./workflow-start.js";

const buildStarted = (key: HostWorkspaceSeedKey) =>
  workflowStarted({
    workflowId: WORKFLOW_ID.HOST_SEED_BUILD,
    args: [key],
    token: `host-seed:${seedBuilderName(key)}`,
    label: "a Mac's workspace seed build",
  }).pipe(Effect.asVoid, Effect.annotateLogs({ deviceId: key.deviceId }));

export const hostSeedBuildsLayer = Layer.succeed(HostSeedBuilds, { started: buildStarted });
