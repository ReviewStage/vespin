import type { AppManagerChat, AppManagerChatThread } from "@repo/host/app-state";
import { selectHeldChat, selectHeldChatThread } from "@repo/host/app-state-reads";
import { type HeldRead, heldRead } from "@repo/host/held-read";
import { POOL_INDEX, POOL_KIND } from "@repo/host/pool-rows";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { poolRowsQuery, poolThreadQuery } from "../live-reads.js";
import { useAppStateSlice } from "../use-app-state.js";

const notHeld = (): undefined => undefined;

export function useChatRead(agentId: string | undefined): HeldRead<AppManagerChat> {
  useQuery({
    ...poolRowsQuery(POOL_KIND.MESSAGE, POOL_INDEX.CHAT, agentId),
    notifyOnChangeProps: [],
  });

  const read = useAppStateSlice(
    useMemo(() => (agentId === undefined ? notHeld : selectHeldChat(agentId)), [agentId]),
  );

  return useMemo(() => heldRead(read), [read]);
}

export function useSoughtThread(
  agentId: string,
  messageId: string | undefined,
): HeldRead<AppManagerChatThread> {
  useQuery({ ...poolThreadQuery(agentId, messageId), notifyOnChangeProps: [] });

  const read = useAppStateSlice(
    useMemo(
      () => (messageId === undefined ? notHeld : selectHeldChatThread(agentId, messageId)),
      [agentId, messageId],
    ),
  );

  return useMemo(() => heldRead(read), [read]);
}
