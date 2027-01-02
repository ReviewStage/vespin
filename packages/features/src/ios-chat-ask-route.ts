import { LATER_SUBJECT, type LaterRow } from "@repo/wire/later";
import {
  iosAppRouteOf,
  iosCatchUpItemOf,
  iosChatThreadRoute,
  iosRouteOnTab,
  iosTabOfGroup,
} from "./ios-app-links.js";
import { LINK_DESTINATION } from "./link-grammar.js";
import type { ManagerChatLiveMessage } from "./manager-chat-live.js";
import { heldThreadRootOf, type ThreadRead, threadRootOf } from "./manager-chat-thread-read.js";
import type { ManagerThreadView } from "./manager-threads-live.js";

export const STAYS_PAGE = { PARAM: "stays", PAGE: "page" } as const;

const MANAGER_THREAD_ROUTE = "/agents/[id]/thread/[root]";

const AGENT_ROUTE = "/agents/";

const AGENT_MESSAGE_PARAM = "message";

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

export function heldCatchUpRoute(
  route: string,
  holds: (itemId: string) => boolean,
): string | undefined {
  const itemId = iosCatchUpItemOf(route);

  if (itemId === undefined) return undefined;

  return holds(itemId) ? route : iosAppRouteOf({ kind: LINK_DESTINATION.INBOX_ITEM, itemId });
}

export function heldRouteOnTab(placed: string, held: string): string {
  return iosRouteOnTab(held, iosTabOfGroup(placed.split("/")[1]));
}

export type AgentMessagePlace = {
  readonly agentId: string;
  readonly messageId: string;
};

export function agentMessageOfRoute(route: string): AgentMessagePlace | undefined {
  if (!route.startsWith(AGENT_ROUTE)) return undefined;
  const withoutHash = route.split("#")[0] ?? "";
  const queryAt = withoutHash.indexOf("?");

  if (queryAt === -1) return undefined;
  const step = withoutHash.slice(AGENT_ROUTE.length, queryAt);

  if (step === "" || step.includes("/")) return undefined;
  const messageId = new URLSearchParams(withoutHash.slice(queryAt + 1)).get(AGENT_MESSAGE_PARAM);

  if (messageId === null || messageId === "") return undefined;

  return { agentId: decodeURIComponent(step), messageId };
}

export type ReplyThreadSources = {
  readonly threads?: readonly ManagerThreadView[] | undefined;
  readonly chat?: readonly ManagerChatLiveMessage[] | undefined;
  readonly threadReads?: readonly (ThreadRead | undefined)[] | undefined;
  readonly soughtRoot?: string | undefined;
  readonly later?: readonly Pick<LaterRow, "subject">[] | undefined;
};

export function replyThreadRootOf(
  sources: ReplyThreadSources,
  agentId: string,
  messageId: string,
): string | undefined {
  const inChat = sources.chat?.find((each) => each.id === messageId);

  if (inChat !== undefined) {
    return inChat.threadRoot !== null && inChat.threadRoot !== messageId
      ? inChat.threadRoot
      : undefined;
  }

  const askedRoot = sources.chat?.find(
    (each) => each.thread?.asked.includes(messageId) === true,
  )?.id;

  if (askedRoot !== undefined && askedRoot !== messageId) return askedRoot;

  const listed = threadRootOf(sources.threads, agentId, messageId);

  if (listed !== undefined && listed !== messageId) return listed;

  for (const read of sources.threadReads ?? []) {
    if (read === undefined) continue;

    if (read.root?.id === messageId) return undefined;
    const found = read.messages.find((each) => each.id === messageId);

    if (found !== undefined) {
      return found.threadRoot !== null && found.threadRoot !== messageId
        ? found.threadRoot
        : undefined;
    }
  }

  if (sources.soughtRoot !== undefined && sources.soughtRoot !== messageId) {
    return sources.soughtRoot;
  }

  const saved = sources.later?.find(
    ({ subject }) =>
      subject.kind === LATER_SUBJECT.MESSAGE &&
      subject.agentId === agentId &&
      subject.chatId === messageId,
  )?.subject;

  if (
    saved !== undefined &&
    saved.kind === LATER_SUBJECT.MESSAGE &&
    saved.threadRoot !== null &&
    saved.threadRoot !== messageId
  ) {
    return saved.threadRoot;
  }

  return undefined;
}

export function chatMessageThreadRoute(
  agentId: string,
  messageId: string,
  root: string | undefined,
): string | undefined {
  if (root === undefined || root === messageId) return undefined;

  return iosChatThreadRoute(agentId, root, messageId);
}
