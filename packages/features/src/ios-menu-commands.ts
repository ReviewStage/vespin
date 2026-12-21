import {
  GITHUB_PAGE,
  gitHubPageLink,
  LINK_DESTINATION,
  linkOf,
  pageOnAgentTask,
} from "./link-grammar.js";

export const MENU_COMMAND = {
  SETTINGS: "settings",
  SWITCH_WORKSPACE: "switchWorkspace",
  SIGN_OUT: "signOut",
  MESSAGE_CHIEF: "messageChief",
  NEW_AGENT: "newAgent",
  TASKS: "tasks",
  SEARCH: "search",
  SIDEBAR: "sidebar",
  BACK: "back",
  PREVIOUS_ITEM: "previousItem",
  NEXT_ITEM: "nextItem",
  MARK_DONE: "markDone",
  RESOLVE: "resolve",
  STOP_AGENT: "stopAgent",
  TOGGLE_READ: "toggleRead",
  PIN: "pin",
  LATER_SET_ASIDE: "laterSetAside",
  LATER_HOUR: "laterHour",
  LATER_TOMORROW: "laterTomorrow",
  LATER_NEXT_WEEK: "laterNextWeek",
  LATER_PICK: "laterPick",
  LATER_REMOVE: "laterRemove",
  OPEN_IN_BROWSER: "openInBrowser",
  HELP: "help",
  FEEDBACK: "feedback",
} as const;

export type MenuCommand = (typeof MENU_COMMAND)[keyof typeof MENU_COMMAND];

export const MENU_SUBJECT = {
  NONE: "none",
  THREAD: "thread",
  TASK: "task",
  AGENT: "agent",
} as const;

export type MenuSubject = (typeof MENU_SUBJECT)[keyof typeof MENU_SUBJECT];

export type MenuFocus =
  | { readonly kind: typeof MENU_SUBJECT.NONE }
  | {
      readonly kind: Exclude<MenuSubject, typeof MENU_SUBJECT.NONE>;
      readonly id: string;
    };

const NOTHING: MenuFocus = { kind: MENU_SUBJECT.NONE };

const MENU_ROUTE = {
  AGENTS: "agents",
  INBOX: "inbox",
  TASKS: "tasks",
  PAGE: "page",
  HISTORY: "history",
  VERSION: "version",
  PULL: "pull",
} as const;

export type MenuRouteParams = {
  readonly selected?: string | undefined;
  readonly task?: string | undefined;
  readonly agent?: string | undefined;
  readonly page?: string | undefined;
  readonly workspace?: string | undefined;
};

export const MENU_OWN_PAGE = {
  PULL_REQUEST: "pull-request",
  TASK_PAGE: "task-page",
  AGENT_PAGE: "agent-page",
} as const;

export type MenuOwnPage =
  | {
      readonly kind: typeof MENU_OWN_PAGE.PULL_REQUEST;
      readonly repository: string;
      readonly number: number;
    }
  | {
      readonly kind: typeof MENU_OWN_PAGE.TASK_PAGE;
      readonly taskId: string;
      readonly pageId: string;
      readonly workspaceId: string | undefined;
    }
  | {
      readonly kind: typeof MENU_OWN_PAGE.AGENT_PAGE;
      readonly agentId: string;
      readonly pageId: string;
    };

function segmentsOf(pathname: string): readonly string[] {
  return pathname.split("/").filter((segment) => segment !== "");
}

function given(value: string | undefined): string | undefined {
  return value === undefined || value === "" ? undefined : value;
}

function focusOn(
  kind: Exclude<MenuSubject, typeof MENU_SUBJECT.NONE>,
  id: string | undefined,
): MenuFocus {
  return id === undefined ? NOTHING : { kind, id };
}

export function menuFocusOf(pathname: string, params: MenuRouteParams): MenuFocus {
  const [tab, first, second] = segmentsOf(pathname);

  if (tab === MENU_ROUTE.INBOX)
    return focusOn(MENU_SUBJECT.THREAD, first ?? given(params.selected));

  if (tab === MENU_ROUTE.AGENTS) return focusOn(MENU_SUBJECT.AGENT, first);

  if (tab !== MENU_ROUTE.TASKS) return NOTHING;

  switch (first) {
    case MENU_ROUTE.PULL:
      return focusOn(MENU_SUBJECT.AGENT, given(params.agent));
    case MENU_ROUTE.HISTORY:
    case MENU_ROUTE.VERSION:
      return focusOn(MENU_SUBJECT.TASK, second);
    case MENU_ROUTE.PAGE:
      return focusOn(MENU_SUBJECT.TASK, given(params.task));
    default:
      return focusOn(MENU_SUBJECT.TASK, first ?? given(params.selected));
  }
}

export function menuOwnPageOf(pathname: string, params: MenuRouteParams): MenuOwnPage | undefined {
  const [tab, first, second, third, fourth, fifth] = segmentsOf(pathname);
  const pageId = given(params.page);

  if (tab === MENU_ROUTE.AGENTS) {
    return first !== undefined && second === MENU_ROUTE.PAGE && pageId !== undefined
      ? { kind: MENU_OWN_PAGE.AGENT_PAGE, agentId: first, pageId }
      : undefined;
  }

  if (tab !== MENU_ROUTE.TASKS) return undefined;

  if (first === MENU_ROUTE.PULL) {
    const number = Number(fifth);

    return third === undefined || fourth === undefined || !Number.isInteger(number)
      ? undefined
      : { kind: MENU_OWN_PAGE.PULL_REQUEST, repository: `${third}/${fourth}`, number };
  }

  const taskId = given(params.task);

  return first === MENU_ROUTE.PAGE && second !== undefined && taskId !== undefined
    ? {
        kind: MENU_OWN_PAGE.TASK_PAGE,
        taskId,
        pageId: second,
        workspaceId: given(params.workspace),
      }
    : undefined;
}

export function menuOwnPageLink(
  page: MenuOwnPage,
  at: { readonly workspaceId: string | undefined; readonly agentTaskId: string | undefined },
  stepOf: (workspaceId: string | undefined) => string | undefined,
): string | undefined {
  switch (page.kind) {
    case MENU_OWN_PAGE.PULL_REQUEST:
      return gitHubPageLink({
        kind: GITHUB_PAGE.PULL_REQUEST,
        repository: page.repository,
        number: page.number,
      });
    case MENU_OWN_PAGE.TASK_PAGE: {
      const step = stepOf(page.workspaceId ?? at.workspaceId);

      const place = {
        kind: LINK_DESTINATION.PAGE,
        taskId: page.taskId,
        pageId: page.pageId,
      } as const;

      return step === undefined ? undefined : linkOf(place, step);
    }

    case MENU_OWN_PAGE.AGENT_PAGE: {
      const step = stepOf(at.workspaceId);

      const place = pageOnAgentTask(
        { kind: LINK_DESTINATION.PAGE, agentId: page.agentId, pageId: page.pageId },
        () => at.agentTaskId,
      );

      return step === undefined ? undefined : linkOf(place, step);
    }
  }
}
