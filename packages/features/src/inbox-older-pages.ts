import type { AgentInboxOlderPageAnswer, AgentInboxOlderPageParams } from "./agent-view.js";
import type { SettledPageAsk } from "./settled-paging.js";

export function inboxOlderPageAsk(
  act: (page: AgentInboxOlderPageParams) => Promise<AgentInboxOlderPageAnswer>,
): SettledPageAsk<string> {
  return (_accountId, before) => act(before === undefined ? {} : { before });
}
