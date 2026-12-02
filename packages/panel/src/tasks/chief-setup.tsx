/**
 * chief-setup.tsx -- what setup is left before the reader's Chief of Staff can work, and the cards heading its chat that say so.
 *
 * A new account's first page is its Chief of Staff's chat, so what Home's
 * cards said over New task's composer the chat says now, as its first item,
 * scrolling with it: a card asking for an agent where nothing of the
 * account's pays for the model the Chief of Staff runs on
 * (`ConnectAgentBanner`), then one asking for a repository where the
 * workspace reaches none (`NoRepositoriesBanner`), each worded for the
 * Chief of Staff and standing until what it asks for is done. What is left
 * is read in one place (`useSetupLeft`), apart from New task's own
 * plumbing: the models the window last read, and the repository listing
 * the repository chip reads. A Chief of Staff run on a Mac runs on that
 * Mac's own sign-in, which the window cannot read, so it is asked for no
 * agent. While an agent is asked for, the chat's box holds Send, since a
 * message would only wait on a turn that cannot run.
 */

import { AGENT_MACHINE, type AgentSummary, MANAGER_ROLE } from "@repo/features/agent-wire";
import type { CatalogModel } from "@repo/features/models-wire";
import { useTaskListCollections, useTaskListRowAs } from "../task-list-collections.js";
import { type ConnectFailure, unrunnableModel } from "./agent-model.js";
import { ConnectAgentBanner, NOTICE_LOOK } from "./connect-agent-banner.js";
import { NoRepositoriesBanner, useRepositoryMend } from "./no-repositories-banner.js";
import type { RepositoryChooser } from "./repository-chip.js";
import { useRepositoryChooser } from "./task-repository-menus.js";

/** What setup is left before a Chief of Staff can work, as its chat reads it. */
interface SetupLeft {
  /** Why the model the Chief of Staff runs on cannot run, and the harness that would; none once something pays for it, while the models are unread, or where it runs on a Mac. */
  readonly agent: ConnectFailure | undefined;
  /** The models as last read, which the agent's card reads. */
  readonly models: readonly CatalogModel[] | undefined;
  /** The repository chip's listing for the Chief of Staff's workspace, which the repository's card reads. */
  readonly repositories: RepositoryChooser;
  /** Whether the workspace reaches no repository, as far as its listing has said. */
  readonly repository: boolean;
}

/** Whether `agent` is the reader's own Chief of Staff, the one Manager whose chat says what setup is left. */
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

/** Why `agent`, a Chief of Staff, cannot run on `models`, the catalog as last read, which holds its chat's Send; none where it can, the models are unread, or it runs on a Mac. */
export function agentLeftOf(
  agent: Pick<AgentSummary, "model" | "machine">,
  models: readonly CatalogModel[] | undefined,
): ConnectFailure | undefined {
  if (models === undefined || agent.machine === AGENT_MACHINE.DEVICE) return undefined;

  return unrunnableModel(models, agent.model);
}

/** What setup is left before `agent`, a Chief of Staff, can work, read against `models`, the catalog as last read. */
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

/** The cards heading the Chief of Staff's chat, the agent's first, since it holds Send and a repository does not; nothing once nothing is left. */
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
