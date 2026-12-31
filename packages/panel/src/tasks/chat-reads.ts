import type { AppManagerChat, AppManagerChatThread } from "@repo/host/app-state";
import { selectHeldChat, selectHeldChatThread } from "@repo/host/app-state-reads";
import { type HeldRead, heldRead } from "@repo/host/held-read";
import { POOL_INDEX, POOL_KIND } from "@repo/host/pool-rows";
import { poolRowsQuery, poolThreadQuery, useReadHold } from "@repo/host/react";
import { useMemo } from "react";
import { useAppStateSlice } from "../use-app-state.js";

const notHeld = (): undefined => undefined;

export function useChatRead(agentId: string | undefined): HeldRead<AppManagerChat> {
  useReadHold(poolRowsQuery(POOL_KIND.MESSAGE, POOL_INDEX.CHAT, agentId));

  const read = useAppStateSlice(
    useMemo(() => (agentId === undefined ? notHeld : selectHeldChat(agentId)), [agentId]),
  );

  return useMemo(() => heldRead(read), [read]);
}

export function useSoughtThread(
  agentId: string,
  messageId: string | undefined,
): HeldRead<AppManagerChatThread> {
  useReadHold(poolThreadQuery(agentId, messageId));

  const read = useAppStateSlice(
    useMemo(
      () => (messageId === undefined ? notHeld : selectHeldChatThread(agentId, messageId)),
      [agentId, messageId],
    ),
  );

  return useMemo(() => heldRead(read), [read]);
}
