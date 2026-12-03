import { AGENT_MACHINE, type AgentSummary, MANAGER_ROLE } from "@repo/features/agent-wire";
import type { CatalogModel } from "@repo/features/models-wire";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { ErrorState } from "@repo/ui";
import { unreadShown } from "../failure-report.js";
import { useTaskListCollections, useTaskListRowAs } from "../task-list-collections.js";
import { type ConnectFailure, unrunnableModel } from "./agent-model.js";
import { ConnectAgentBanner, NOTICE_LOOK } from "./connect-agent-banner.js";
import { NoRepositoriesBanner, useRepositoryMend } from "./no-repositories-banner.js";
import type { RepositoryChooser } from "./repository-chip.js";
import { useRepositoryChooser } from "./task-repository-menus.js";

/**
 * What the chat says where the models' read failed with none listed, with Retry, since nothing then tells whether an agent of the reader's can run it.
 * Note that it says Send waits, because that read is all that holds it, and a message sent past it would be refused with nothing to mend it here.
 */
const MODELS_UNREAD =
  "The models your Chief of Staff runs on could not be read. Send waits until they are.";

/** The models as the chat reads them: those listed, whether their read failed, and the press that reads them again. */
interface ChiefModels {
  readonly models: readonly CatalogModel[] | undefined;
  readonly failed: boolean;
  readonly read: () => void;
}

interface SetupLeft {
  readonly agent: ConnectFailure | undefined;
  /** Whether the models' read failed with none listed, for an agent they would pay for. */
  readonly unread: boolean;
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

/**
 * Whether the models' read failed before any listed them, for an agent off
 * the reader's devices, where nothing tells whether anything of theirs pays
 * for its model: the chat says so with Retry and holds Send, as it does for
 * an agent nothing of theirs can run (`agentLeftOf`).
 */
function modelsUnread(
  agent: Pick<AgentSummary, "machine">,
  catalog: Pick<ChiefModels, "models" | "failed">,
): boolean {
  return catalog.models === undefined && catalog.failed && agent.machine !== AGENT_MACHINE.DEVICE;
}

/** Whether the reader's Chief of Staff's Send may go: not while no agent of theirs can run it, nor while the models' read stands failed. */
export function chiefSendable(
  agent: Pick<AgentSummary, "model" | "machine">,
  catalog: Pick<ChiefModels, "models" | "failed">,
): boolean {
  return agentLeftOf(agent, catalog.models) === undefined && !modelsUnread(agent, catalog);
}

function useSetupLeft(
  agent: Pick<AgentSummary, "id" | "model" | "machine">,
  catalog: ChiefModels,
): SetupLeft {
  const { models } = catalog;
  const collections = useTaskListCollections();
  const workspaceId = useTaskListRowAs(collections.agents, agent.id, (row) => row?.workspaceId);
  const repositories = useRepositoryChooser(workspaceId);
  const repository = useRepositoryMend(repositories) !== undefined;

  return {
    agent: agentLeftOf(agent, models),
    unread: modelsUnread(agent, catalog),
    models,
    repositories,
    repository,
  };
}

export function ChiefSetupCards({
  agent,
  catalog,
}: {
  agent: Pick<AgentSummary, "id" | "model" | "machine">;
  catalog: ChiefModels;
}): React.JSX.Element | null {
  const left = useSetupLeft(agent, catalog);

  if (left.agent === undefined && !left.unread && !left.repository) return null;

  return (
    <div className="chief-setup flex min-w-0 flex-col gap-control-gap pb-page-section-gap">
      {left.unread ? (
        <ErrorState failure={unreadShown(FAILURE_SURFACE.MODELS_READ)} onRetry={catalog.read}>
          {MODELS_UNREAD}
        </ErrorState>
      ) : null}
      {left.agent === undefined || left.models === undefined ? null : (
        <ConnectAgentBanner models={left.models} unpaid={left.agent} look={NOTICE_LOOK.CHAT} />
      )}
      <NoRepositoriesBanner chooser={left.repositories} />
    </div>
  );
}
