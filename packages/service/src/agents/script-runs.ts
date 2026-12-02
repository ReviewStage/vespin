import type { DatabaseServices } from "@repo/database/core/query";
import type { Agent } from "@repo/database/models/agent-store";
import { recordScriptRun } from "@repo/database/models/workspace-sandbox-script-run-store";
import {
  CLOUD_SETUP_SCRIPT,
  type CloudSetupScript,
} from "@repo/features/workspace-sandbox-setup-wire";
import { Effect } from "effect";

export const scriptRanIn = (
  agent: Pick<Agent, "id" | "organizationId" | "repository">,
  script: CloudSetupScript,
  exitCode: number,
  ranAt: Date,
): Effect.Effect<void, never, DatabaseServices> =>
  recordScriptRun({
    organizationId: agent.organizationId,
    script,
    repository: script === CLOUD_SETUP_SCRIPT.INSTALL ? null : agent.repository,
    agentId: agent.id,
    exitCode,
    ranAt,
  }).pipe(
    Effect.catch((failure) =>
      Effect.logWarning(`A cloud setup script's run was not recorded: ${failure._tag}`),
    ),
  );
