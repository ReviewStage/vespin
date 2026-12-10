import type { InboxItem } from "@repo/features/inbox-wire";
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

export const KICKOFF_LANDING = {
  WAITING: "waiting",
  OPEN: "open",
  SETTLED: "settled",
} as const;

export type KickoffLanding =
  | { readonly kind: typeof KICKOFF_LANDING.WAITING }
  | { readonly kind: typeof KICKOFF_LANDING.OPEN; readonly root: string }
  | { readonly kind: typeof KICKOFF_LANDING.SETTLED };

const WAITING: KickoffLanding = { kind: KICKOFF_LANDING.WAITING };

const SETTLED: KickoffLanding = { kind: KICKOFF_LANDING.SETTLED };

function itemsOf(asks: ManagerAsks, line: ManagerChatLine): readonly InboxItem[] {
  return [line.message.id, ...(line.message.thread?.asked ?? [])].flatMap((id) => {
    const item = asks.byMessage.get(id);

    return item === undefined ? [] : [item];
  });
}

export function awaitKickoff(agentId: string): void {
  awaited.add(agentId);
}

export function kickoffLandingOf(
  top: readonly ManagerChatLine[],
  asks: ManagerAsks | undefined,
): KickoffLanding {
  if (asks === undefined) return WAITING;

  const first = top
    .filter((line) => itemsOf(asks, line).length > 0)
    .toSorted((one, other) => one.message.createdAt - other.message.createdAt)[0];

  if (first === undefined) return WAITING;

  const open = itemsOf(asks, first).some(
    (item) => chatAskOf(item, asks.readerId)?.kind === CHAT_ASK.READER,
  );

  return open ? { kind: KICKOFF_LANDING.OPEN, root: first.message.id } : SETTLED;
}

export function useKickoffLanding(
  agentId: string,
  shown: boolean,
  landing: KickoffLanding,
  open: ((root: string) => void) | undefined,
): void {
  const root = landing.kind === KICKOFF_LANDING.OPEN ? landing.root : undefined;
  const settled = landing.kind === KICKOFF_LANDING.SETTLED;

  useEffect(() => {
    if (!shown) return undefined;
    hold(agentId);

    return () => letGo(agentId);
  }, [agentId, shown]);

  useEffect(() => {
    if (!shown || !awaited.has(agentId)) return;

    if (settled) {
      awaited.delete(agentId);

      return;
    }

    if (root === undefined || open === undefined) return;
    awaited.delete(agentId);
    open(root);
  }, [agentId, shown, root, settled, open]);
}
