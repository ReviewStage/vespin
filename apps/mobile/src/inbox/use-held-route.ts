import { INBOX_SCOPE_KIND } from "@repo/features/agent-view";
import { INBOX_OPENING, type InboxOpening } from "@repo/features/drafts-sent-model";
import { iosAgentRoute, iosAppRouteOf } from "@repo/features/ios-app-links";
import {
  agentMessageOfRoute,
  CHAT_ASK_FOCUS,
  type ChatAskFocus,
  type ChatAskPlace,
  chatAskPlaceOf,
  chatAskRoute,
  chatMessageThreadRoute,
  heldCatchUpRoute,
  heldRouteOnTab,
  inboxItemOfRoute,
  listedChatRoot,
  replyThreadRootOf,
} from "@repo/features/ios-chat-ask-route";
import { LINK_DESTINATION } from "@repo/features/link-grammar";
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
import { useInboxRowsSource } from "../host/inbox-rows-context.js";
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

function heldMessageThreadRoute(
  state: AppStateSnapshot,
  agentId: string,
  messageId: string,
): string | undefined {
  const accountId = selectAccountId(state);

  const threads =
    accountId === undefined
      ? undefined
      : heldValue(heldRead(selectManagerThreads(accountId)(state)))?.threads;

  const chat = selectManagerChat(agentId)(state)?.rows?.messages;
  const heldThreads = state[LIVE_READ.MANAGER_CHAT_THREAD][agentId];

  const threadReads =
    heldThreads === undefined
      ? undefined
      : Object.values(heldThreads).map((each) => heldValue(heldRead(each)));

  const soughtRoot = rootOfThreadRead(
    heldValue(heldRead(selectManagerChatThread(agentId, messageId)(state))),
  );

  const later =
    accountId === undefined ? undefined : heldValue(heldRead(state[LIVE_READ.LATER][accountId]));

  const root = replyThreadRootOf(
    { threads, chat, threadReads, soughtRoot, later },
    agentId,
    messageId,
  );

  return chatMessageThreadRoute(agentId, messageId, root);
}

export function heldMessageRoute(route: string, state: AppStateSnapshot | undefined): string {
  if (state === undefined) return route;
  const placed = agentMessageOfRoute(route);

  if (placed === undefined) return route;

  return heldMessageThreadRoute(state, placed.agentId, placed.messageId) ?? route;
}

export function useHeldRoute(): (route: string) => string {
  const client = useQueryClient();
  const routeOf = useChatAskRoute();
  const stored = useInboxRowsSource();

  return useCallback(
    (route) => {
      const state = client.getQueryData(appStateQuery.queryKey);

      const catchUp = heldCatchUpRoute(
        route,
        (askId) =>
          stored.row(askId) !== undefined ||
          (state !== undefined && heldItem(state, askId) !== undefined),
      );

      if (catchUp !== undefined) return catchUp;
      const itemId = inboxItemOfRoute(route);

      if (itemId !== undefined) return routeOf(itemId, CHAT_ASK_FOCUS.MESSAGE) ?? route;

      return heldMessageRoute(route, state);
    },
    [client, routeOf, stored],
  );
}

export function useOpeningRoute(): (opening: InboxOpening) => string | undefined {
  const heldRoute = useHeldRoute();

  return useCallback(
    (opening) => {
      if (opening.kind === INBOX_OPENING.AGENT) return iosAgentRoute(opening.agentId);

      if (opening.kind !== INBOX_OPENING.CHAT) return undefined;

      return heldRoute(
        iosAppRouteOf({
          kind: LINK_DESTINATION.MESSAGE,
          agentId: opening.agentId,
          messageId: opening.message,
        }),
      );
    },
    [heldRoute],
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
