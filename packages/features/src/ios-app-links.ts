import { HOST_WIRE } from "./host-wire.js";
import { IOS_OAUTH_CALLBACK_PATH } from "./ios-sign-in-wire.js";
import {
  GITHUB_PAGE,
  gitHubPageLink,
  LINK_DESTINATION,
  type LinkDestination,
  pageOfPlace,
  pullRequestAddressOf,
  readLink,
  readShownLink,
  taskNumberOf,
} from "./link-grammar.js";
import { MESSAGE_HIT_OPENING, type MessageHitOpening } from "./message-search-model.js";

export interface AppLinkComponent {
  readonly "/": string;
  readonly "?"?: Readonly<Record<string, string>>;
  readonly exclude?: true;
  readonly comment: string;
}

export const IOS_APP_LINK_COMPONENTS: readonly AppLinkComponent[] = [
  { "/": IOS_OAUTH_CALLBACK_PATH, comment: "The sign-in's return." },
  {
    "/": `${HOST_WIRE.CONNECT_PATH}/*`,
    comment: "A machine's pairing, which Settings › Your machines approves or denies.",
  },
  { "/": "/*/task/*/inbox/*", comment: "A thread on a task's Inbox." },
  { "/": "/*/agent/*/inbox/*", comment: "A thread on an agent's Inbox." },
  { "/": "/*/agent/*/page/*", comment: "A page an older link names under its agent." },
  {
    "/": "/*/agent/*/message/*",
    comment: "A message of an agent's, such as one of a Manager's chat, landed on in its page.",
  },
  {
    "/": "/*/agent/*/files/*",
    "?": { comment: "?*" },
    comment: "A comment on a picture or video of an agent with no task.",
  },
  {
    "/": "/*/agent/*/*",
    exclude: true,
    comment: "An agent's workers and changes, which the web draws.",
  },
  { "/": "/*/agent/*", comment: "An agent, under its task or its workspace." },
  { "/": "/*/task/*/page/*", comment: "A page an agent showed on a task." },
  {
    "/": "/*/task/*/agent/*/message/*",
    comment: "A message of an agent on a task, landed on in its page.",
  },
  { "/": "/*/task/*/agent/*", comment: "An agent on a task." },
  {
    "/": "/*/task/*/files/*",
    "?": { comment: "?*" },
    comment: "A comment on a picture or video of a task's.",
  },
  {
    "/": "/*/task/*/*",
    exclude: true,
    comment: "A task's versions, which the web draws.",
  },
  { "/": "/*/task/*", comment: "A task." },
  { "/": "/*/tasks", comment: "The task list." },
  {
    "/": "/*/person/*",
    comment: "A person's page in a workspace, or one of their machines on it.",
  },
  {
    "/": "/*/automation/*",
    comment: "An automation, or one of its runs, which opens every run it made.",
  },
  { "/": "/*/inbox", comment: "The Inbox." },
  { "/": "/*/inbox/*", comment: "A thread, or a task's threads, on the Inbox." },
];

const IOS_ROUTE = {
  AGENTS: "/agents",
  INBOX: "/inbox",
  CATCH_UP: "/inbox/catch-up",
  TASKS: "/tasks",
  NEW_AGENT: "/tasks/new-agent",
  PAGE: "/tasks/page",
  AGENT_PAGE: "page",
  PULL_REQUEST: "pull",
  REPOSITORY_PULL_REQUEST: "/tasks/pull",
  PULL_REQUEST_FILES: "files",
  PULL_REQUEST_CHECKS: "checks",
  PULL_REQUEST_CHAPTERS: "chapters",
  PULL_REQUEST_THREAD: "thread",
  PULL_REQUEST_FILE: "file",
  PULL_REQUEST_LINE_COMMENT: "line-comment",
  PERSON: "/tasks/person",
  CHAT_THREAD: "thread",
  WORKER: "worker",
  AUTOMATION: "/automations",
  AUTOMATION_RUNS: "runs",
  DRAFTS: "/drafts",
} as const;

type IosRoutedPlace = Extract<
  LinkDestination,
  {
    readonly kind:
      | typeof LINK_DESTINATION.INBOX
      | typeof LINK_DESTINATION.INBOX_ITEM
      | typeof LINK_DESTINATION.BOARD
      | typeof LINK_DESTINATION.TASK
      | typeof LINK_DESTINATION.PAGE
      | typeof LINK_DESTINATION.AGENT
      | typeof LINK_DESTINATION.MESSAGE
      | typeof LINK_DESTINATION.PERSON
      | typeof LINK_DESTINATION.AUTOMATION
      | typeof LINK_DESTINATION.AUTOMATION_RUN;
  }
>;

function addressPath(address: string): string {
  return (address.split(/[?#]/u)[0] ?? "").replace(/\/$/u, "");
}

const IOS_TASK_WORKSPACE_PARAM = "workspace";

function taskRoute(taskId: string, workspace: string | undefined): string {
  const route = `${IOS_ROUTE.TASKS}/${encodeURIComponent(taskId)}`;
  const numbered = taskNumberOf({ kind: LINK_DESTINATION.TASK, taskId }) !== undefined;

  return numbered && workspace !== undefined
    ? `${route}?${new URLSearchParams({ [IOS_TASK_WORKSPACE_PARAM]: workspace })}`
    : route;
}

export const IOS_PAGE_PARAM = {
  TASK: "task",
  WORKSPACE: "workspace",
  PAGE: "page",
  SECTION: "section",
} as const;

function iosPageRoute(
  place: Extract<LinkDestination, { readonly kind: typeof LINK_DESTINATION.PAGE }>,
  workspace: string | undefined,
): string {
  if ("agentId" in place) {
    const query = new URLSearchParams({ [IOS_PAGE_PARAM.PAGE]: place.pageId });

    if (place.anchor !== undefined) query.set(IOS_PAGE_PARAM.SECTION, place.anchor);

    return `${iosAgentRoute(place.agentId)}/${IOS_ROUTE.AGENT_PAGE}?${query}`;
  }

  const numbered =
    taskNumberOf({ kind: LINK_DESTINATION.TASK, taskId: place.taskId }) !== undefined;

  const query = new URLSearchParams({ [IOS_PAGE_PARAM.TASK]: place.taskId });

  if (numbered && workspace !== undefined) query.set(IOS_PAGE_PARAM.WORKSPACE, workspace);

  if (place.anchor !== undefined) query.set(IOS_PAGE_PARAM.SECTION, place.anchor);

  return `${IOS_ROUTE.PAGE}/${encodeURIComponent(place.pageId)}?${query}`;
}

export function iosAppRouteOf(place: IosRoutedPlace, workspace?: string): string;
export function iosAppRouteOf(place: LinkDestination, workspace?: string): string | undefined;
export function iosAppRouteOf(place: LinkDestination, workspace?: string): string | undefined {
  switch (place.kind) {
    case LINK_DESTINATION.INBOX:
      return IOS_ROUTE.CATCH_UP;
    case LINK_DESTINATION.INBOX_ITEM:
      return place.messageId === undefined
        ? `${IOS_ROUTE.INBOX}/${encodeURIComponent(place.itemId)}`
        : iosInboxMessageRoute(place.itemId, place.messageId);
    case LINK_DESTINATION.BOARD:
      return IOS_ROUTE.TASKS;
    case LINK_DESTINATION.TASK:
      return taskRoute(place.taskId, workspace);
    case LINK_DESTINATION.PAGE:
      return iosPageRoute(place, workspace);
    case LINK_DESTINATION.COMMENT: {
      const page = pageOfPlace(place);

      if (page !== undefined) return iosPageRoute(page, workspace);

      return "taskId" in place ? taskRoute(place.taskId, workspace) : iosAgentRoute(place.agentId);
    }

    case LINK_DESTINATION.AGENT:
      return iosAgentRoute(place.agentId);
    case LINK_DESTINATION.MESSAGE:
      return iosAgentMessageRoute(place.agentId, place.messageId);
    case LINK_DESTINATION.PERSON:
      return iosPersonRoute(place.userId);
    case LINK_DESTINATION.AUTOMATION:
    case LINK_DESTINATION.AUTOMATION_RUN:
      return iosAutomationRoute(place, workspace);
    default:
      return undefined;
  }
}

export function iosHostConnectCode(address: string): string | undefined {
  const read = readShownLink(address);

  return read === undefined || "workspace" in read ? undefined : read.place.code;
}

function iosPersonRoute(userId: string): string {
  return `${IOS_ROUTE.PERSON}/${encodeURIComponent(userId)}`;
}

const IOS_AUTOMATION_WORKSPACE_PARAM = "workspace";

function iosAutomationRoute(
  place: Extract<
    LinkDestination,
    {
      readonly kind: typeof LINK_DESTINATION.AUTOMATION | typeof LINK_DESTINATION.AUTOMATION_RUN;
    }
  >,
  workspace: string | undefined,
): string {
  const own = `${IOS_ROUTE.AUTOMATION}/${encodeURIComponent(place.automationId)}`;

  const route =
    place.kind === LINK_DESTINATION.AUTOMATION_RUN ? `${own}/${IOS_ROUTE.AUTOMATION_RUNS}` : own;

  return workspace === undefined
    ? route
    : `${route}?${new URLSearchParams({ [IOS_AUTOMATION_WORKSPACE_PARAM]: workspace })}`;
}

export const IOS_NEW_AGENT_ROUTE = IOS_ROUTE.NEW_AGENT;

export const IOS_AGENTS_ROUTE = IOS_ROUTE.AGENTS;

const IOS_CATCH_UP_ITEM_PARAM = "item";

export const IOS_INBOX_ROUTE = IOS_ROUTE.INBOX;

export const IOS_CATCH_UP_ROUTE = IOS_ROUTE.CATCH_UP;

export function iosCatchUpRoute(itemId?: string): string {
  return itemId === undefined
    ? IOS_ROUTE.CATCH_UP
    : `${IOS_ROUTE.CATCH_UP}?${new URLSearchParams({ [IOS_CATCH_UP_ITEM_PARAM]: itemId })}`;
}

export function iosCatchUpItemOf(route: string): string | undefined {
  const [path, query] = route.split("?");

  return path === IOS_ROUTE.CATCH_UP
    ? (new URLSearchParams(query).get(IOS_CATCH_UP_ITEM_PARAM) ?? undefined)
    : undefined;
}

const IOS_INBOX_MESSAGE_PARAM = "message";

export function iosInboxMessageRoute(itemId: string, messageId: string): string {
  const query = new URLSearchParams({ [IOS_INBOX_MESSAGE_PARAM]: messageId });

  return `${IOS_ROUTE.INBOX}/${encodeURIComponent(itemId)}?${query}`;
}

export const IOS_DRAFTS_ROUTE = IOS_ROUTE.DRAFTS;

export function iosAgentRoute(agentId: string): string {
  return `${IOS_ROUTE.AGENTS}/${encodeURIComponent(agentId)}`;
}

const IOS_AGENT_MESSAGE_PARAM = "message";

export function iosChatThreadRoute(agentId: string, root: string, messageId?: string): string {
  const base = `${iosAgentRoute(agentId)}/${IOS_ROUTE.CHAT_THREAD}/${encodeURIComponent(root)}`;

  return messageId === undefined
    ? base
    : `${base}?${new URLSearchParams({ [IOS_AGENT_MESSAGE_PARAM]: messageId })}`;
}

function iosAgentMessageRoute(agentId: string, messageId: string): string {
  const query = new URLSearchParams({ [IOS_AGENT_MESSAGE_PARAM]: messageId });

  return `${iosAgentRoute(agentId)}?${query}`;
}

export function iosPullRequestRoute(agentId: string, number: number): string {
  return `${iosAgentRoute(agentId)}/${IOS_ROUTE.PULL_REQUEST}/${number}`;
}

export function iosAgentPullRequestOf(
  agent: { readonly workspaceId: string; readonly repository: string | null } | undefined,
  listed: { readonly number: number; readonly url: string } | undefined,
  number: number,
):
  | { readonly workspaceId: string; readonly repository: string; readonly number: number }
  | undefined {
  if (agent === undefined) return undefined;
  const named = listed?.number === number ? pullRequestAddressOf(listed.url) : undefined;
  const repository = named?.repository ?? agent.repository;

  return repository === null ? undefined : { workspaceId: agent.workspaceId, repository, number };
}

const IOS_PULL_REQUEST_AGENT_PARAM = "agent";

export function iosRepositoryPullRequestRoute(
  pullRequest: {
    readonly workspaceId: string;
    readonly repository: string;
    readonly number: number;
  },
  agentId?: string,
): string {
  const [owner = "", name = ""] = pullRequest.repository.split("/");
  const steps = [pullRequest.workspaceId, owner, name].map(encodeURIComponent);
  const route = `${IOS_ROUTE.REPOSITORY_PULL_REQUEST}/${steps.join("/")}/${pullRequest.number}`;

  return agentId === undefined
    ? route
    : `${route}?${new URLSearchParams({ [IOS_PULL_REQUEST_AGENT_PARAM]: agentId })}`;
}

export function iosPullRequestFilesRoute(pullRequest: {
  readonly workspaceId: string;
  readonly repository: string;
  readonly number: number;
}): string {
  return `${iosRepositoryPullRequestRoute(pullRequest)}/${IOS_ROUTE.PULL_REQUEST_FILES}`;
}

export function iosPullRequestChecksRoute(pullRequest: {
  readonly workspaceId: string;
  readonly repository: string;
  readonly number: number;
}): string {
  return `${iosRepositoryPullRequestRoute(pullRequest)}/${IOS_ROUTE.PULL_REQUEST_CHECKS}`;
}

export function iosPullRequestChaptersRoute(pullRequest: {
  readonly workspaceId: string;
  readonly repository: string;
  readonly number: number;
}): string {
  return `${iosRepositoryPullRequestRoute(pullRequest)}/${IOS_ROUTE.PULL_REQUEST_CHAPTERS}`;
}

export function iosPullRequestThreadRoute(
  pullRequest: {
    readonly workspaceId: string;
    readonly repository: string;
    readonly number: number;
  },
  threadId: string,
): string {
  return `${iosRepositoryPullRequestRoute(pullRequest)}/${IOS_ROUTE.PULL_REQUEST_THREAD}/${encodeURIComponent(threadId)}`;
}

const IOS_PULL_REQUEST_FILE_PARAM = "path";

export function iosPullRequestFileRoute(
  pullRequest: {
    readonly workspaceId: string;
    readonly repository: string;
    readonly number: number;
  },
  path: string,
): string {
  const query = new URLSearchParams({ [IOS_PULL_REQUEST_FILE_PARAM]: path });

  return `${iosRepositoryPullRequestRoute(pullRequest)}/${IOS_ROUTE.PULL_REQUEST_FILE}?${query}`;
}

const IOS_PULL_REQUEST_LINE_COMMENT_PARAM = {
  PATH: "path",
  LINE: "line",
  SIDE: "side",
  HEAD: "head",
} as const;

export function iosPullRequestLineCommentRoute(
  pullRequest: {
    readonly workspaceId: string;
    readonly repository: string;
    readonly number: number;
  },
  target: {
    readonly path: string;
    readonly line: number;
    readonly side: string;
    readonly head: string | undefined;
  },
): string {
  const query = new URLSearchParams({
    [IOS_PULL_REQUEST_LINE_COMMENT_PARAM.PATH]: target.path,
    [IOS_PULL_REQUEST_LINE_COMMENT_PARAM.LINE]: String(target.line),
    [IOS_PULL_REQUEST_LINE_COMMENT_PARAM.SIDE]: target.side,
  });

  if (target.head !== undefined) query.set(IOS_PULL_REQUEST_LINE_COMMENT_PARAM.HEAD, target.head);

  return `${iosRepositoryPullRequestRoute(pullRequest)}/${IOS_ROUTE.PULL_REQUEST_LINE_COMMENT}?${query}`;
}

export const IOS_TAB = {
  AGENTS: "agents",
  TASKS: "tasks",
  AUTOMATIONS: "automations",
  SEARCH: "search",
} as const;

export type IosTab = (typeof IOS_TAB)[keyof typeof IOS_TAB];

const INBOX_SEGMENT = "inbox";

function tabNamed(name: string | undefined): IosTab | undefined {
  return Object.values(IOS_TAB).find((tab) => tab === name);
}

function routeOwnTab(segment: string | undefined): IosTab | undefined {
  return segment === INBOX_SEGMENT ? IOS_TAB.AGENTS : tabNamed(segment);
}

export function iosTabOfGroup(segment: string | undefined): IosTab | undefined {
  const group = /^\(([^()]+)\)$/u.exec(segment ?? "")?.[1];

  return tabNamed(group);
}

export function iosRouteTab(route: string): IosTab | undefined {
  return routeOwnTab(route.split(/[/?#]/u).find((segment) => segment !== ""));
}

const UNLISTED_ROUTES: readonly string[] = [IOS_ROUTE.PERSON, IOS_ROUTE.NEW_AGENT];

function splitViewLists(route: string): boolean {
  const path = route.split(/[?#]/u)[0] ?? "";

  return !UNLISTED_ROUTES.some((unlisted) => path === unlisted || path.startsWith(`${unlisted}/`));
}

export function iosRouteStanding(
  route: string,
  standing: IosTab | undefined,
  compact: boolean,
): IosTab | undefined {
  return compact || !splitViewLists(route) ? standing : undefined;
}

export function iosRouteOnTab(route: string, standing: IosTab | undefined): string {
  const [first, second] = route.split(/[/?#]/u).filter((segment) => segment !== "");
  const own = routeOwnTab(first);

  if (own === undefined) return route;
  const tab = second !== undefined && standing !== undefined ? standing : own;

  return `/(${tab})${route}`;
}

export function iosRouteHidesTabs(pathname: string): boolean {
  const [tab, first, second] = pathname.split("/").filter((segment) => segment !== "");
  const route = `/${tab ?? ""}`;

  if (route === IOS_ROUTE.INBOX) return first !== undefined;

  if (`${route}/${first ?? ""}` === IOS_ROUTE.REPOSITORY_PULL_REQUEST) return second !== undefined;

  if (`${route}/${first ?? ""}` === IOS_ROUTE.NEW_AGENT) return true;

  if (route !== IOS_ROUTE.AGENTS || first === undefined) return false;

  return (
    second === undefined ||
    second === IOS_ROUTE.PULL_REQUEST ||
    second === IOS_ROUTE.CHAT_THREAD ||
    second === IOS_ROUTE.WORKER
  );
}

export function iosRouteAgent(pathname: string): string | undefined {
  const [tab, agentId, under] = pathname.split("/").filter((segment) => segment !== "");

  if (`/${tab ?? ""}` !== IOS_ROUTE.AGENTS || under !== undefined) return undefined;

  return agentId;
}

const RENAMED_ROUTES: readonly { readonly was: RegExp; readonly now: string }[] = [
  { was: /^(\/\([^()/]+\))?\/tasks\/agent(?=[/?#]|$)/u, now: `$1${IOS_ROUTE.AGENTS}` },
  { was: /^\/\(dms\)(?=[/?#]|$)/u, now: `/(${IOS_TAB.AGENTS})` },
  { was: /^(\/\([^()/]+\))?\/dms(?=[?#]|\/?$)/u, now: `$1${IOS_ROUTE.AGENTS}` },
  { was: /^\/\(inbox\)(?=[/?#]|$)/u, now: `/(${IOS_TAB.AGENTS})` },
  { was: /^(\/\([^()/]+\))?\/inbox\/?(?=[?#]|$)/u, now: `$1${IOS_ROUTE.CATCH_UP}` },
  {
    was: /^(\/\([^()/]+\))?\/settings\/integrations(?=\/?(?:[?#]|$))/u,
    now: "$1/settings/connected-accounts",
  },
];

export function iosRouteRenamed(route: string): string {
  return RENAMED_ROUTES.reduce((renamed, { was, now }) => renamed.replace(was, now), route);
}

export function iosAppRouteOfAddress(
  address: string,
  workspaceId: string | undefined,
): string | undefined {
  const read = readLink(address);

  if (read !== undefined) return iosAppRouteOf(read.place, read.workspace);
  const named = pullRequestAddressOf(address);

  if (named === undefined) return undefined;
  const own = gitHubPageLink({ kind: GITHUB_PAGE.PULL_REQUEST, ...named });

  if (workspaceId === undefined || addressPath(address).toLowerCase() !== own.toLowerCase()) {
    return undefined;
  }

  return iosRepositoryPullRequestRoute({ workspaceId, ...named });
}

export function iosMessageHitRoute(opening: MessageHitOpening): string {
  switch (opening.kind) {
    case MESSAGE_HIT_OPENING.CHAT:
      return iosAgentMessageRoute(opening.agentId, opening.messageId);
    case MESSAGE_HIT_OPENING.THREAD:
      return iosChatThreadRoute(opening.agentId, opening.threadRoot, opening.messageId);
    case MESSAGE_HIT_OPENING.INBOX:
      return opening.messageId === undefined
        ? iosAppRouteOf({ kind: LINK_DESTINATION.INBOX_ITEM, itemId: opening.itemId })
        : iosInboxMessageRoute(opening.itemId, opening.messageId);
    case MESSAGE_HIT_OPENING.TASK:
      return taskRoute(opening.taskId, undefined);
  }
}
