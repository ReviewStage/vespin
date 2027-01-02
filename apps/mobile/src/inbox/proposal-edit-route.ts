import { holderWorkspaceId } from "@repo/features/inbox-list-model";
import { setupItemAsked } from "@repo/features/setup-card-model";
import {
  type AutomationProposal,
  type ManagerProposal,
  SETUP_PROPOSAL_KIND,
  type SetupProposal,
  setupProposalOf,
} from "@repo/features/setup-proposal-wire";
import { proposedAutomationRoute } from "../automations/automation-editor-route.js";
import { SETTINGS_ROUTE } from "../settings-routes.js";
import { type ProposedCustomMcp, proposedCustomMcpOf } from "./proposed-custom-mcp.js";
import { useInboxThread } from "./use-inbox.js";

export const NEW_MANAGER_ROUTE = "/new-manager";

export interface Proposed<Proposal extends AutomationProposal | ManagerProposal> {
  readonly subject: string;
  readonly workspaceId: string;
  readonly request: Proposal["request"];
}

export function proposalEditRoute(kind: SetupProposal["kind"], itemId: string) {
  return kind === SETUP_PROPOSAL_KIND.AUTOMATION
    ? proposedAutomationRoute(itemId)
    : ({ pathname: NEW_MANAGER_ROUTE, params: { proposal: itemId } } as const);
}

export function proposedCustomMcpRoute(itemId: string) {
  return { pathname: SETTINGS_ROUTE.CUSTOM_MCP_SERVER, params: { proposal: itemId } } as const;
}

export function useProposedCustomMcp(itemId: string): ProposedCustomMcp | undefined {
  const { listed } = useInboxThread(itemId);

  return listed === undefined ? undefined : proposedCustomMcpOf(listed);
}

function useProposalIn(itemId: string) {
  const { listed } = useInboxThread(itemId);
  const asked = listed === undefined ? undefined : setupItemAsked(listed.item);
  const proposal = asked === undefined ? undefined : setupProposalOf(asked.ask);
  const subject = asked?.ask.subject;

  return listed === undefined || proposal === undefined || subject === undefined
    ? undefined
    : { subject, proposal, workspaceId: holderWorkspaceId(listed.holder) };
}

export function useProposedAutomation(itemId: string): Proposed<AutomationProposal> | undefined {
  const read = useProposalIn(itemId);

  return read?.proposal.kind === SETUP_PROPOSAL_KIND.AUTOMATION
    ? { subject: read.subject, workspaceId: read.workspaceId, request: read.proposal.request }
    : undefined;
}

export function useProposedManager(itemId: string): Proposed<ManagerProposal> | undefined {
  const read = useProposalIn(itemId);

  return read?.proposal.kind === SETUP_PROPOSAL_KIND.MANAGER
    ? { subject: read.subject, workspaceId: read.workspaceId, request: read.proposal.request }
    : undefined;
}
