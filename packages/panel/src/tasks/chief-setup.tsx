import { AGENT_MACHINE, type AgentSummary, MANAGER_ROLE } from "@repo/features/agent-wire";
import type { CatalogModel } from "@repo/features/models-wire";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { ErrorState } from "@repo/ui";
import { useState } from "react";
import { unreadShown } from "../failure-report.js";
import { useTaskListCollections, useTaskListRowAs } from "../task-list-collections.js";
import { COMPOSER_DOCK_CLASS } from "./agent-composer.js";
import { type ConnectFailure, unrunnableModel } from "./agent-model.js";
import { ConnectAgentBanner, NOTICE_LOOK } from "./connect-agent-banner.js";
import { NoRepositoriesBanner, useRepositoryMend } from "./no-repositories-banner.js";
import type { RepositoryChooser } from "./repository-chip.js";
import { useRepositoryChooser } from "./task-repository-menus.js";

const MODELS_UNREAD =
  "The models your Chief of Staff runs on could not be read. Send waits until they are.";

interface ChiefBox {
  readonly sendable: boolean;
  readonly unread: boolean;
}

interface SetupLeft {
  readonly agent: ConnectFailure | undefined;
  readonly models: readonly CatalogModel[] | undefined;
  readonly repositories: RepositoryChooser;
  readonly repository: boolean;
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

function agentLeftOf(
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

  return {
    sendable: onDevice || (listed && agentLeftOf(agent, models) === undefined),
    unread: !onDevice && (failedNow || failedBefore),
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

function useSetupLeft(
  agent: Pick<AgentSummary, "id" | "model" | "machine">,
  models: readonly CatalogModel[] | undefined,
): SetupLeft {
  const collections = useTaskListCollections();
  const workspaceId = useTaskListRowAs(collections.agents, agent.id, (row) => row?.workspaceId);
  const repositories = useRepositoryChooser(workspaceId);
  const repository = useRepositoryMend(repositories) !== undefined;

  return { agent: agentLeftOf(agent, models), models, repositories, repository };
}

export function ChiefSetupCards({
  agent,
  models,
}: {
  agent: Pick<AgentSummary, "id" | "model" | "machine">;
  models: readonly CatalogModel[] | undefined;
}): React.JSX.Element | null {
  const left = useSetupLeft(agent, models);

  if (left.agent === undefined && !left.repository) return null;

  return (
    <div className="chief-setup flex min-w-0 flex-col gap-control-gap pb-page-section-gap">
      {left.agent === undefined || left.models === undefined ? null : (
        <ConnectAgentBanner models={left.models} unpaid={left.agent} look={NOTICE_LOOK.CHAT} />
      )}
      <NoRepositoriesBanner chooser={left.repositories} />
    </div>
  );
}
