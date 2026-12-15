export const STAYS_PAGE = { PARAM: "stays", PAGE: "page" } as const;

export const MANAGER_THREAD_ROUTE = "/agents/[id]/thread/[root]";

export const CHAT_ASK_FOCUS = { ASK: "ask", MESSAGE: "message" } as const;

export type ChatAskFocus = (typeof CHAT_ASK_FOCUS)[keyof typeof CHAT_ASK_FOCUS];

export type ChatAskPlace = {
  readonly agentId: string;
  readonly message: string;
  readonly root: string | undefined;
  readonly placed: boolean;
};

export type ThreadHref = {
  readonly pathname: string;
  readonly params: Readonly<Record<string, string>>;
};

export function managerThreadHref(chat: ChatAskPlace, focus: ChatAskFocus): ThreadHref {
  return {
    pathname: MANAGER_THREAD_ROUTE,
    params: { id: chat.agentId, root: chat.root ?? chat.message, [focus]: chat.message },
  };
}

export function inboxThreadHref(itemId: string, chat: ChatAskPlace | undefined): ThreadHref {
  if (chat?.placed === true) return managerThreadHref(chat, CHAT_ASK_FOCUS.MESSAGE);

  return {
    pathname: `/inbox/${encodeURIComponent(itemId)}`,
    params: { [STAYS_PAGE.PARAM]: STAYS_PAGE.PAGE },
  };
}
