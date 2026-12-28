import type { AppManagerChat, AppManagerChatThread } from "@repo/host/app-state";
import { selectHeldChat, selectHeldChatThread } from "@repo/host/app-state-reads";
import { type HeldRead, heldRead } from "@repo/host/held-read";
import { POOL_INDEX, POOL_KIND } from "@repo/host/pool-rows";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import {
  managerChatQuery,
  managerChatThreadQuery,
  poolRowsQuery,
  poolThreadQuery,
  useHeld,
} from "../live-reads.js";
import { useAppStateSlice } from "../use-app-state.js";
import { useMessagesFromDevice } from "./thread-rows.js";

const notHeld = (): undefined => undefined;

export function useChatRead(agentId: string | undefined): HeldRead<AppManagerChat> {
  const fromDevice = useMessagesFromDevice();
  const onDevice = fromDevice ? agentId : undefined;
  const service = useHeld(managerChatQuery(fromDevice ? undefined : agentId));

  useQuery({
    ...poolRowsQuery(POOL_KIND.MESSAGE, POOL_INDEX.CHAT, onDevice),
    notifyOnChangeProps: [],
  });

  const read = useAppStateSlice(
    useMemo(() => (onDevice === undefined ? notHeld : selectHeldChat(onDevice)), [onDevice]),
  );

  const device = useMemo(() => heldRead(read), [read]);

  return fromDevice ? device : service;
}

export function useSoughtThread(
  agentId: string,
  messageId: string | undefined,
): HeldRead<AppManagerChatThread> {
  const fromDevice = useMessagesFromDevice();
  const onDevice = fromDevice ? messageId : undefined;
  const service = useHeld(managerChatThreadQuery(agentId, fromDevice ? undefined : messageId));

  useQuery({ ...poolThreadQuery(agentId, onDevice), notifyOnChangeProps: [] });

  const read = useAppStateSlice(
    useMemo(
      () => (onDevice === undefined ? notHeld : selectHeldChatThread(agentId, onDevice)),
      [agentId, onDevice],
    ),
  );

  const device = useMemo(() => heldRead(read), [read]);

  return fromDevice ? device : service;
}
