import { firstNameOf } from "./agent-starter.js";
import {
  AGENT_CREDENTIAL_SOURCE,
  type AgentCredentialSource,
  type ListedAgent,
} from "./agent-wire.js";
import { managesWorkspace } from "./workspace-role.js";
import type { Workspace } from "./workspace-wire.js";

export const MANAGER_USAGE_WORDS = {
  LABEL: "Usage",
  WORKSPACE: "Workspace",
  FAILED: "The usage setting was not saved.",
} as const;

const OWNER_WORDS = { YOU: "You", UNNAMED: "Owner" } as const;

interface ManagerUsageLine {
  readonly before: string;
  readonly ownerName?: string | undefined;
  readonly after?: string | undefined;
}

export interface ManagerUsage {
  readonly source: AgentCredentialSource;
  readonly ownerLabel: string;
  readonly ownerName: string | undefined;
  readonly line: ManagerUsageLine;
  readonly canChange: boolean;
}

function usageLine(
  source: AgentCredentialSource,
  yours: boolean,
  ownerName: string | undefined,
): ManagerUsageLine {
  if (source === AGENT_CREDENTIAL_SOURCE.WORKSPACE) {
    return { before: "Uses workspace API keys in Settings › Agents." };
  }

  if (yours) return { before: "Counts against your plans and keys." };

  if (ownerName === undefined) return { before: "Counts against the owner's plans and keys." };

  return { before: "Counts against ", ownerName, after: "'s plans and keys." };
}

export function managerUsage(
  agent: Pick<ListedAgent, "credentialSource" | "startedBy">,
  readerId: string | undefined,
  workspace: Workspace | undefined,
): ManagerUsage {
  const source = agent.credentialSource ?? AGENT_CREDENTIAL_SOURCE.OWNER;
  const yours = agent.startedBy === undefined || agent.startedBy.userId === readerId;
  const ownerName = yours ? undefined : firstNameOf(agent.startedBy?.name);

  return {
    source,
    ownerLabel: yours ? OWNER_WORDS.YOU : (ownerName ?? OWNER_WORDS.UNNAMED),
    ownerName,
    line: usageLine(source, yours, ownerName),
    canChange: yours || (workspace !== undefined && managesWorkspace(workspace)),
  };
}
