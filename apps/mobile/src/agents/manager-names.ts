import type { ListedAgent } from "@repo/features/agent-wire";
import {
  holderDisplayName,
  holderName,
  type InboxAnyHolder,
} from "@repo/features/inbox-list-model";
import { managerGreeting } from "@repo/features/manager-greeting";
import { managerDisplayName } from "@repo/features/model-label";
import { agentSearchSubject } from "@repo/features/search-found-model";

export interface ManagerNames {
  readonly nameOf: typeof managerDisplayName;
  readonly holderNameOf: (holder: InboxAnyHolder) => string;
  readonly greetingOf: typeof managerGreeting;
  readonly searchSubjectOf: typeof agentSearchSubject;
}

const PERSONAL: ManagerNames = {
  nameOf: managerDisplayName,
  holderNameOf: holderDisplayName,
  greetingOf: managerGreeting,
  searchSubjectOf: agentSearchSubject,
};

const TITLED: ManagerNames = {
  nameOf: (agent) => managerDisplayName({ ...agent, personalName: null }),
  holderNameOf: holderName,
  greetingOf: (manager) => managerGreeting({ ...manager, personalName: null }),
  searchSubjectOf: (agent: ListedAgent, taskName) =>
    agentSearchSubject({ ...agent, personalName: null }, taskName),
};

export function managerNames(personal: boolean): ManagerNames {
  return personal ? PERSONAL : TITLED;
}
