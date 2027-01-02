import type { CustomMcpSetupProposal } from "@repo/features/custom-mcp-wire";
import { holderWorkspaceId } from "@repo/features/inbox-list-model";
import { customMcpSetupOf, setupItemAsked } from "@repo/features/setup-card-model";
import type { InboxThreadHeld } from "./use-inbox.js";

export interface ProposedCustomMcp {
  readonly workspaceId: string;
  readonly proposal: CustomMcpSetupProposal;
}

export function proposedCustomMcpOf({
  holder,
  item,
}: InboxThreadHeld): ProposedCustomMcp | undefined {
  const asked = setupItemAsked(item);
  const proposal = asked === undefined ? undefined : customMcpSetupOf(asked.ask);

  return proposal === undefined ? undefined : { workspaceId: holderWorkspaceId(holder), proposal };
}
