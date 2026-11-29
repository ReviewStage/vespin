// thread-box-claims.ts -- the Manager chat threads whose own page stands now, by the Manager and the thread's root, so an Inbox feed card of one stands its reply press rather than a second box over the same thread.

import { heldValue, useHeldValue } from "@repo/ui-native";
import { useEffect } from "react";

/** How many of each thread's own pages stand, by the Manager and then the thread's root. */
const claims = heldValue<ReadonlyMap<string, ReadonlyMap<string, number>>>(new Map());

/** Moves the count of the thread's pages standing by `by`, letting a thread go once none stands. */
function count(agentId: string, root: string, by: 1 | -1): void {
  const held = claims.read();
  const roots = new Map(held.get(agentId));
  const next = (roots.get(root) ?? 0) + by;

  if (next > 0) roots.set(root, next);
  else roots.delete(root);

  const agents = new Map(held);

  if (roots.size > 0) agents.set(agentId, roots);
  else agents.delete(agentId);
  claims.set(agents);
}

/**
 * Tells every feed card that the thread `root` of the Manager `agentId`
 * stands on its own page while this one stands, so the thread's one box is
 * the page's. Note that a Manager thread's box keeps its words in its own
 * state (`useAgentComposer`), so two boxes over one thread would each keep
 * a copy; one standing at a time keeps one.
 */
export function useClaimThreadBox(agentId: string, root: string): void {
  useEffect(() => {
    if (agentId === "" || root === "") return undefined;
    count(agentId, root, 1);

    return () => count(agentId, root, -1);
  }, [agentId, root]);
}

/** Whether the thread `root` of the Manager `agentId` stands on its own page now. */
export function useThreadBoxClaimed(agentId: string, root: string): boolean {
  return useHeldValue(claims, (held) => (held.get(agentId)?.get(root) ?? 0) > 0);
}
