import { AGENT_MACHINE, type AgentSummary, MANAGER_ROLE } from "@repo/features/agent-wire";
import type { CatalogModel } from "@repo/features/models-wire";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { ErrorState } from "@repo/ui";
import { useState } from "react";
import { unreadShown } from "../failure-report.js";
import { COMPOSER_DOCK_CLASS } from "./agent-composer.js";
import { type ConnectFailure, unrunnableModel } from "./agent-model.js";

const MODELS_UNREAD =
  "Couldn't load the models your Chief of Staff runs on. Send waits until they load.";

interface ChiefBox {
  readonly sendable: boolean;
  readonly unread: boolean;
  readonly unpaid: ConnectFailure | undefined;
}

export function isOwnChiefOfStaff(
  agent: Pick<AgentSummary, "managerRole" | "startedBy">,
  readerId: string | undefined,
): boolean {
  return (
    agent.managerRole === MANAGER_ROLE.CHIEF_OF_STAFF &&
    readerId !== undefined &&
    agent.startedBy?.userId === readerId
  );
}

export function agentLeftOf(
  agent: Pick<AgentSummary, "model" | "machine">,
  models: readonly CatalogModel[] | undefined,
): ConnectFailure | undefined {
  if (models === undefined || agent.machine === AGENT_MACHINE.DEVICE) return undefined;

  return unrunnableModel(models, agent.model);
}

export function useChiefBox(
  agent: Pick<AgentSummary, "model" | "machine">,
  models: readonly CatalogModel[] | undefined,
  failed: boolean,
): ChiefBox {
  const listed = models !== undefined;
  const failedNow = !listed && failed;
  const [failedBefore, setFailedBefore] = useState(false);

  if (failedNow && !failedBefore) setFailedBefore(true);

  if (listed && failedBefore) setFailedBefore(false);
  const onDevice = agent.machine === AGENT_MACHINE.DEVICE;
  const unpaid = agentLeftOf(agent, models);

  return {
    sendable: onDevice || (listed && unpaid === undefined),
    unread: !onDevice && (failedNow || failedBefore),
    unpaid,
  };
}

export function ChiefModelsUnread({
  box,
  read,
}: {
  box: ChiefBox;
  read: () => void;
}): React.JSX.Element | null {
  if (!box.unread) return null;

  return (
    <div className={`chief-models-unread ${COMPOSER_DOCK_CLASS}`}>
      <ErrorState failure={unreadShown(FAILURE_SURFACE.MODELS_READ)} onRetry={read}>
        {MODELS_UNREAD}
      </ErrorState>
    </div>
  );
}
