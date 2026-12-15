import { iosChatThreadRoute, iosRouteOnTab, iosTabOfGroup } from "./ios-app-links.js";
import type { ManagerChatLiveMessage } from "./manager-chat-live.js";
import { heldThreadRootOf, threadRootOf } from "./manager-chat-thread-read.js";
import type { ManagerThreadView } from "./manager-threads-live.js";

export const STAYS_PAGE = { PARAM: "stays", PAGE: "page" } as const;

const MANAGER_THREAD_ROUTE = "/agents/[id]/thread/[root]";

const INBOX_ROUTE = "/inbox/";

const CATCH_UP_STEP = "catch-up";

export const OPENED_ITEM = { PARAM: "opened" } as const;

export const CHAT_ASK_FOCUS = { ASK: "ask", MESSAGE: "message" } as const;

export type ChatAskFocus = (typeof CHAT_ASK_FOCUS)[keyof typeof CHAT_ASK_FOCUS];

export type ChatAskPlace = {
  readonly agentId: string;
  readonly message: string;
  readonly root: string | undefined;
  readonly placed: boolean;
};

export type ChatThreadSought = {
  readonly root: string | undefined;
  readonly settled: boolean;
};

export type ThreadHref = {
  readonly pathname: string;
  readonly params: Readonly<Record<string, string>>;
};

export function listedChatRoot(
  threads: readonly ManagerThreadView[] | undefined,
  chat: readonly ManagerChatLiveMessage[] | undefined,
  agentId: string,
  message: string,
): string | undefined {
  return (
    threadRootOf(threads, agentId, message) ??
    (threads?.some((each) => each.agentId === agentId && each.rootId === message)
      ? message
      : undefined) ??
    heldThreadRootOf(chat, message)
  );
}

export function chatAskPlaceOf(
  agentId: string,
  message: string,
  listed: string | undefined,
  sought: ChatThreadSought,
): ChatAskPlace {
  return {
    agentId,
    message,
    root: listed ?? sought.root,
    placed: listed !== undefined || sought.root !== undefined || sought.settled,
  };
}

export function managerThreadHref(chat: ChatAskPlace, focus: ChatAskFocus): ThreadHref {
  return {
    pathname: MANAGER_THREAD_ROUTE,
    params: { id: chat.agentId, root: chat.root ?? chat.message, [focus]: chat.message },
  };
}

export function chatAskRoute(
  itemId: string,
  chat: ChatAskPlace | undefined,
  focus: ChatAskFocus,
): string | undefined {
  if (chat?.placed !== true) return undefined;
  const query = new URLSearchParams({ [focus]: chat.message, [OPENED_ITEM.PARAM]: itemId });

  return `${iosChatThreadRoute(chat.agentId, chat.root ?? chat.message)}?${query}`;
}

export function inboxThreadHref(itemId: string, chat: ChatAskPlace | undefined): ThreadHref {
  if (chat?.placed === true) {
    const { pathname, params } = managerThreadHref(chat, CHAT_ASK_FOCUS.MESSAGE);

    return { pathname, params: { ...params, [OPENED_ITEM.PARAM]: itemId } };
  }

  return {
    pathname: `/inbox/${encodeURIComponent(itemId)}`,
    params: { [STAYS_PAGE.PARAM]: STAYS_PAGE.PAGE },
  };
}

export function inboxItemOfRoute(route: string): string | undefined {
  if (!route.startsWith(INBOX_ROUTE)) return undefined;
  const step = route.slice(INBOX_ROUTE.length).split(/[?#]/u)[0] ?? "";

  if (step === "" || step === CATCH_UP_STEP || step.includes("/")) return undefined;

  return decodeURIComponent(step);
}

export function heldRouteOnTab(placed: string, held: string): string {
  return iosRouteOnTab(held, iosTabOfGroup(placed.split("/")[1]));
}
