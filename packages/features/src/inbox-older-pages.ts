import type { AgentInboxOlderPageAnswer, AgentInboxOlderPageParams } from "./agent-view.js";
import type { SettledPageAsk } from "./settled-paging.js";

export function inboxOlderPageAsk(
  act: (page: AgentInboxOlderPageParams) => Promise<AgentInboxOlderPageAnswer>,
  workspaceOf: (scope: string) => string | undefined = () => undefined,
): SettledPageAsk<string> {
  return (scope, before) => {
    const workspaceId = workspaceOf(scope);

    return act({
      ...(before === undefined ? undefined : { before }),
      ...(workspaceId === undefined ? undefined : { workspaceId }),
    });
  };
}
