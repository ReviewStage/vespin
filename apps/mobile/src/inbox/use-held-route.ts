import { INBOX_SCOPE_KIND } from "@repo/features/agent-view";
import {
  CHAT_ASK_FOCUS,
  type ChatAskFocus,
  type ChatAskPlace,
  chatAskPlaceOf,
  chatAskRoute,
  heldRouteOnTab,
  inboxItemOfRoute,
  listedChatRoot,
} from "@repo/features/ios-chat-ask-route";
import { LIVE_READ } from "@repo/features/live-wire";
import { managerAskMessage } from "@repo/features/manager-chat-ask";
import { rootOfThreadRead } from "@repo/features/manager-chat-thread-read";
import type { AppStateSnapshot } from "@repo/host/app-state";
import {
  selectAccountId,
  selectManagerChat,
  selectManagerChatThread,
  selectManagerThreads,
} from "@repo/host/app-state-reads";
import { HELD_STANDING, heldRead, heldValue } from "@repo/host/held-read";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import { appStateQuery } from "../host/app-state-query.js";
import { useInboxRowsSource } from "../host/host-provider.js";
import { useOnTab } from "../tab-route.js";
import { useHeldAgentOf } from "../tasks/task-windows.js";

type ChatAskItem = {
  readonly id: string;
  readonly key: string;
  readonly agentId: string;
};

function heldItem(state: AppStateSnapshot, itemId: string): ChatAskItem | undefined {
  const rows = state[LIVE_READ.INBOX_ITEMS].rows ?? undefined;

  if (rows === undefined) return undefined;

  for (const list of [
    ...Object.values(rows.agents ?? {}),
    ...Object.values(rows[INBOX_SCOPE_KIND.TASK]),
  ]) {
    const found = list.find((item) => item.id === itemId);

    if (found !== undefined) return found;
  }

  return undefined;
}

function heldChatAskPlace(state: AppStateSnapshot, agentId: string, message: string): ChatAskPlace {
  const accountId = selectAccountId(state);

  const threads =
    accountId === undefined
      ? undefined
      : heldValue(heldRead(selectManagerThreads(accountId)(state)))?.threads;

  const chat = selectManagerChat(agentId)(state)?.rows?.messages;
  const listed = listedChatRoot(threads, chat, agentId, message);
  const sought = heldRead(selectManagerChatThread(agentId, message)(state));

  return chatAskPlaceOf(agentId, message, listed, {
    root: rootOfThreadRead(heldValue(sought)),
    settled:
      sought.standing === HELD_STANDING.LIVE || sought.standing === HELD_STANDING.NEVER_FAILED,
  });
}

export type ChatAskRouteOf = (
  itemId: string,
  focus: ChatAskFocus,
  item?: ChatAskItem | undefined,
) => string | undefined;

export function useChatAskRoute(): ChatAskRouteOf {
  const client = useQueryClient();
  const agentOf = useHeldAgentOf();
  const stored = useInboxRowsSource();

  return useCallback(
    (itemId, focus, item) => {
      const state = client.getQueryData(appStateQuery.queryKey);

      if (state === undefined) return undefined;
      const held = item ?? stored.row(itemId) ?? heldItem(state, itemId);

      if (held === undefined) return undefined;
      const message = managerAskMessage(held, agentOf(held.agentId)?.kind);

      if (message === undefined) return undefined;

      return chatAskRoute(itemId, heldChatAskPlace(state, held.agentId, message), focus);
    },
    [client, agentOf, stored],
  );
}

export function useHeldRoute(): (route: string) => string {
  const routeOf = useChatAskRoute();

  return useCallback(
    (route) => {
      const itemId = inboxItemOfRoute(route);

      return itemId === undefined ? route : (routeOf(itemId, CHAT_ASK_FOCUS.MESSAGE) ?? route);
    },
    [routeOf],
  );
}

export function useOnTabHeld(): (route: string) => string {
  const onTab = useOnTab();
  const heldRoute = useHeldRoute();

  return useCallback(
    (route) => {
      const placed = onTab(route);
      const held = heldRoute(route);

      return held === route ? placed : heldRouteOnTab(placed, held);
    },
    [onTab, heldRoute],
  );
}
