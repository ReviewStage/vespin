import { CHAT_ASK, chatAskOf } from "@repo/features/manager-chat-ask";
import type { ManagerChatLine } from "@repo/features/manager-chat-view";
import { useEffect } from "react";
import type { ManagerAsks } from "./manager-chat-ask.js";

const awaited = new Set<string>();
const holders = new Map<string, number>();

function hold(agentId: string): void {
  holders.set(agentId, (holders.get(agentId) ?? 0) + 1);
}

function letGo(agentId: string): void {
  const left = (holders.get(agentId) ?? 1) - 1;

  if (left > 0) {
    holders.set(agentId, left);

    return;
  }

  holders.delete(agentId);
  queueMicrotask(() => {
    if (!holders.has(agentId)) awaited.delete(agentId);
  });
}

function asksReader(asks: ManagerAsks, messageId: string): boolean {
  const item = asks.byMessage.get(messageId);

  return item !== undefined && chatAskOf(item, asks.readerId)?.kind === CHAT_ASK.READER;
}

export function awaitKickoff(agentId: string): void {
  awaited.add(agentId);
}

export function kickoffRootOf(
  top: readonly ManagerChatLine[],
  asks: ManagerAsks | undefined,
): string | undefined {
  if (asks === undefined) return undefined;

  const asking = top.filter(({ message }) =>
    [message.id, ...(message.thread?.asked ?? [])].some((id) => asksReader(asks, id)),
  );

  return asking.toSorted((one, other) => one.message.createdAt - other.message.createdAt)[0]
    ?.message.id;
}

export function useKickoffLanding(
  agentId: string,
  shown: boolean,
  root: string | undefined,
  open: ((root: string) => void) | undefined,
): void {
  useEffect(() => {
    if (!shown) return undefined;
    hold(agentId);

    return () => letGo(agentId);
  }, [agentId, shown]);

  useEffect(() => {
    if (!shown || root === undefined || open === undefined || !awaited.has(agentId)) return;
    awaited.delete(agentId);
    open(root);
  }, [agentId, shown, root, open]);
}
