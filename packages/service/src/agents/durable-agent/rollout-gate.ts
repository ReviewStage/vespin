import { AGENT_PLACE, agentPlaceOf } from "@repo/database/models/agent-place";
import type { Agent } from "@repo/database/models/agent-store";
import { FEATURE_FLAG } from "@repo/features/feature-flags";
import { featureEnabled } from "../../providers/feature-flags.js";

export const durableAfterTurnOn = (
  agent: Pick<Agent, "machine" | "deviceId" | "userId" | "organizationId">,
) =>
  featureEnabled(
    agentPlaceOf(agent).kind === AGENT_PLACE.CLOUD
      ? FEATURE_FLAG.DURABLE_AFTER_TURN_CLOUD
      : FEATURE_FLAG.DURABLE_AFTER_TURN_MAC,
    agent.userId,
    agent.organizationId,
  );
