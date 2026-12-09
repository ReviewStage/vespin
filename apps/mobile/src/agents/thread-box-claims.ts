import { heldValue, useHeldValue } from "@repo/ui-native";
import { useFocusEffect } from "expo-router";
import { useCallback } from "react";

const claims = heldValue<ReadonlyMap<string, ReadonlyMap<string, number>>>(new Map());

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

export function useClaimThreadBox(agentId: string, root: string): void {
  useFocusEffect(
    useCallback(() => {
      if (agentId === "" || root === "") return undefined;
      count(agentId, root, 1);

      return () => count(agentId, root, -1);
    }, [agentId, root]),
  );
}

export function useThreadBoxClaimed(agentId: string, root: string): boolean {
  return useHeldValue(claims, (held) => (held.get(agentId)?.get(root) ?? 0) > 0);
}
