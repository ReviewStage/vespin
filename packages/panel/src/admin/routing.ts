import {
  ADMIN_DAY_PARAM,
  ADMIN_METRICS_SCOPE,
  ADMIN_METRICS_SCOPE_PARAM,
  ADMIN_METRICS_WINDOW,
  ADMIN_METRICS_WINDOW_DEFAULT,
  ADMIN_METRICS_WINDOW_PARAM,
  ADMIN_MONTH_PARAM,
  ADMIN_PAGE_PATH,
  ADMIN_RELIABILITY_WINDOWS,
  ADMIN_USER_ID_PARAM,
  ADMIN_USERS_SEARCH_MAX_LENGTH,
  ADMIN_USERS_SEARCH_PARAM,
  ADMIN_WORKSPACE_ID_PARAM,
  ADMIN_WORKSPACES_KIND,
  ADMIN_WORKSPACES_KIND_PARAM,
  type AdminBillingQuery,
  type AdminDayQuery,
  type AdminMetricsWindow,
  type AdminUserQuery,
  type AdminUsersQuery,
  type AdminWindowedQuery,
  type AdminWorkspaceQuery,
  type AdminWorkspacesQuery,
  isUtcDayKey,
} from "@repo/features/admin-wire";
import { ADMIN_LINK_SECTION, type AdminLinkSection } from "@repo/features/link-grammar";
import { formatDayHeading } from "@repo/features/time-format";

/**
 * The page's own addresses, distinct from the API's parameters so a pasted
 * dashboard link and an API call never read as each other. Both ride the
 * query string because the page is served at `/admin` alone — a path segment
 * would need its own route — and the account id goes back into the detail
 * endpoint's gate, never into anything rendered.
 */
const ACCOUNT_VIEW_PARAM = "user";

const WORKSPACE_VIEW_PARAM = "workspace";

const DAY_VIEW_PARAM = "day";

const TAB_PARAM = "view";

const WINDOW_VIEW_PARAM = "days";

const SEARCH_VIEW_PARAM = "q";

/**
 * Long enough that a typed word coalesces into one roster read, short enough
 * that the searched answer still feels like the box's own.
 */
export const SEARCH_DEBOUNCE_MS = 250;

/**
 * The sidebar's destinations, in the order it lists them, each the view it
 * opens and the address's `view` value naming it (the Overview names none);
 * an open account highlights Users, and an open workspace Workspaces.
 */
export const ADMIN_TAB = {
  DASHBOARD: "dashboard",
  COST: "cost",
  BILLING: "billing",
  RELIABILITY: "reliability",
  AGENTS: "agents",
  TOOLS: "tools",
  PROMPTS: "prompts",
  WORKSPACES: "workspaces",
  USERS: "users",
  LIMITS: "limits",
} as const;

export type AdminTab = (typeof ADMIN_TAB)[keyof typeof ADMIN_TAB];

/** The pages under a section, each opened from one of its rows rather than the sidebar. */
export const ADMIN_PAGE = {
  ACCOUNT: "account",
  WORKSPACE: "workspace",
  DAY: "day",
} as const;

/** What each section is called, by the tab it opens: the sidebar's row, and the name the window's history gives a step on it. */
export const ADMIN_SECTION_WORDS = {
  [ADMIN_TAB.DASHBOARD]: "Overview",
  [ADMIN_TAB.COST]: "Cost",
  [ADMIN_TAB.BILLING]: "Billing",
  [ADMIN_TAB.RELIABILITY]: "Reliability",
  [ADMIN_TAB.AGENTS]: "Agents",
  [ADMIN_TAB.TOOLS]: "Tools",
  [ADMIN_TAB.PROMPTS]: "Prompts",
  [ADMIN_TAB.WORKSPACES]: "Workspaces",
  [ADMIN_TAB.USERS]: "Users",
  [ADMIN_TAB.LIMITS]: "Limits",
} as const satisfies { readonly [Tab in AdminTab]: string };

/** What an account's and a workspace's page are called until what they show is read, and in the window's history, which reads neither. */
export const ADMIN_PAGE_WORDS = {
  [ADMIN_PAGE.ACCOUNT]: "Account",
  [ADMIN_PAGE.WORKSPACE]: "Workspace",
} as const;

/** Which of the page's views the address bar names. */
export type AdminView =
  | { kind: AdminTab }
  | { kind: typeof ADMIN_PAGE.ACCOUNT; id: string }
  | { kind: typeof ADMIN_PAGE.WORKSPACE; id: string }
  | { kind: typeof ADMIN_PAGE.DAY; day: string };

/** Whether a view is one of the place's sections, rather than an account's, a workspace's, or a day's page under one. */
export function adminSection(view: AdminView): boolean {
  return Object.values(ADMIN_TAB).some((tab) => tab === view.kind);
}

/** The view a section opens on. */
export function adminSectionView(tab: AdminTab): AdminView {
  return { kind: tab };
}

/** The section a view stands under: an account's page under Users, a workspace's under Workspaces, a day's under the Overview. */
export function adminSectionOf(view: AdminView): AdminTab {
  if (view.kind === ADMIN_PAGE.ACCOUNT) return ADMIN_TAB.USERS;

  if (view.kind === ADMIN_PAGE.WORKSPACE) return ADMIN_TAB.WORKSPACES;

  if (view.kind === ADMIN_PAGE.DAY) return ADMIN_TAB.DASHBOARD;

  return view.kind;
}

/** What a view is called under the place's name, as the window's history and ⌃Tab's cards list it: a section by its name, an account's or a workspace's page by the word for one, and a day's page by its day. */
export function adminViewWords(view: AdminView): string {
  if (view.kind === ADMIN_PAGE.ACCOUNT || view.kind === ADMIN_PAGE.WORKSPACE) {
    return ADMIN_PAGE_WORDS[view.kind];
  }

  if (view.kind === ADMIN_PAGE.DAY) return formatDayHeading(view.day);

  return ADMIN_SECTION_WORDS[view.kind];
}

export function viewFromLocation(): AdminView {
  const params = new URLSearchParams(window.location.search);
  const id = params.get(ACCOUNT_VIEW_PARAM);

  if (id) return { kind: ADMIN_PAGE.ACCOUNT, id };
  const workspaceId = params.get(WORKSPACE_VIEW_PARAM);

  if (workspaceId) return { kind: ADMIN_PAGE.WORKSPACE, id: workspaceId };
  // An address naming no real UTC day is the plain dashboard rather than a
  // broken page, the same reading an out-of-set window gets.
  const day = params.get(DAY_VIEW_PARAM);

  if (day !== null && isUtcDayKey(day)) return { kind: ADMIN_PAGE.DAY, day };
  const tab = params.get(TAB_PARAM);

  return { kind: Object.values(ADMIN_TAB).find((each) => each === tab) ?? ADMIN_TAB.DASHBOARD };
}

/**
 * The window the address bar names, so a 90-day view is shareable and survives
 * a reload. An address naming no window, or one outside the set, is the
 * default view rather than a broken page — a link is the reader's, not a
 * request the API gets to refuse.
 */
export function windowFromLocation(): AdminMetricsWindow {
  const value = new URLSearchParams(window.location.search).get(WINDOW_VIEW_PARAM);

  return (
    Object.values(ADMIN_METRICS_WINDOW).find((candidate) => String(candidate) === value) ??
    ADMIN_METRICS_WINDOW_DEFAULT
  );
}

/**
 * The window the Reliability screen reads: the shared one where the screen
 * offers it, and the longest it offers otherwise, so a 90-day address opens
 * the month rather than a read the endpoint refuses.
 */
export function reliabilityWindow(windowDays: AdminMetricsWindow): AdminMetricsWindow {
  return ADMIN_RELIABILITY_WINDOWS.includes(windowDays)
    ? windowDays
    : (ADMIN_RELIABILITY_WINDOWS.at(-1) ?? ADMIN_METRICS_WINDOW_DEFAULT);
}

/**
 * The search the address bar names, so a searched roster is shareable and
 * survives a reload. An address naming a term past the API's length bound is
 * clipped to it rather than refused — a link is the reader's — and matches
 * the bound the input below enforces on typing.
 */
export function searchFromLocation(): string {
  const value = new URLSearchParams(window.location.search).get(SEARCH_VIEW_PARAM) ?? "";

  return value.slice(0, ADMIN_USERS_SEARCH_MAX_LENGTH);
}

/**
 * The current address with the search set or cleared. Typing rewrites the
 * entry in place rather than pushing one, so the back button walks views,
 * not keystrokes.
 */
export function searchHref(query: string): string {
  const params = new URLSearchParams(window.location.search);

  if (query) params.set(SEARCH_VIEW_PARAM, query);
  else params.delete(SEARCH_VIEW_PARAM);
  const queryString = params.toString();

  return queryString ? `${window.location.pathname}?${queryString}` : window.location.pathname;
}

/** The term a typed query asks the service to search for: none when blank. */
export function searchTerm(query: string): string | undefined {
  const term = query.trim();

  return term.length === 0 ? undefined : term;
}

/**
 * A page address from its own params, carrying the window the address bar
 * currently names, so navigating between views keeps the chosen window. The
 * default window rides as no param at all, keeping the plain addresses plain.
 */
function hrefWithWindow(params: URLSearchParams): string {
  const windowDays = windowFromLocation();

  if (windowDays !== ADMIN_METRICS_WINDOW_DEFAULT) {
    params.set(WINDOW_VIEW_PARAM, String(windowDays));
  }

  const query = params.toString();

  return query ? `${window.location.pathname}?${query}` : window.location.pathname;
}

/**
 * An account's page of the dashboard from anywhere on the origin, at the
 * default window: where a maintainer's sign-in as that account ends.
 */
export function accountPageHref(id: string): string {
  const params = new URLSearchParams();
  params.set(ACCOUNT_VIEW_PARAM, id);

  return `${ADMIN_PAGE_PATH}?${params.toString()}`;
}

export function accountHref(id: string): string {
  const params = new URLSearchParams();
  params.set(ACCOUNT_VIEW_PARAM, id);

  return hrefWithWindow(params);
}

export function workspaceHref(id: string): string {
  const params = new URLSearchParams();
  params.set(WORKSPACE_VIEW_PARAM, id);

  return hrefWithWindow(params);
}

function dayHref(day: string): string {
  const params = new URLSearchParams();
  params.set(DAY_VIEW_PARAM, day);

  return hrefWithWindow(params);
}

export function tabHref(tab: AdminTab): string {
  const params = new URLSearchParams();

  if (tab !== ADMIN_TAB.DASHBOARD) params.set(TAB_PARAM, tab);

  return hrefWithWindow(params);
}

export function windowHref(windowDays: AdminMetricsWindow): string {
  const params = new URLSearchParams(window.location.search);

  if (windowDays === ADMIN_METRICS_WINDOW_DEFAULT) params.delete(WINDOW_VIEW_PARAM);
  else params.set(WINDOW_VIEW_PARAM, String(windowDays));
  const query = params.toString();

  return query ? `${window.location.pathname}?${query}` : window.location.pathname;
}

/**
 * Whether a click on a link is asking this page to navigate, or asking the
 * browser for its own gesture — a new tab, a window, a download — which the
 * real anchor underneath must keep answering.
 */
export function plainLeftClick(event: React.MouseEvent): boolean {
  return event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
}

/** A windowed read's query: the default scope and window ride as no params. */
export function windowedReadQuery(
  hideAdmins: boolean,
  windowDays: AdminMetricsWindow,
): AdminWindowedQuery {
  return {
    ...(hideAdmins ? undefined : { [ADMIN_METRICS_SCOPE_PARAM]: ADMIN_METRICS_SCOPE.ALL }),
    ...(windowDays === ADMIN_METRICS_WINDOW_DEFAULT
      ? undefined
      : { [ADMIN_METRICS_WINDOW_PARAM]: String(windowDays) }),
  };
}

/** The roster read's query: a windowed read's, and the search where one rides. */
export function usersReadQuery(
  hideAdmins: boolean,
  windowDays: AdminMetricsWindow,
  search: string | undefined,
): AdminUsersQuery {
  return {
    ...windowedReadQuery(hideAdmins, windowDays),
    ...(search === undefined ? undefined : { [ADMIN_USERS_SEARCH_PARAM]: search }),
  };
}

/** One account's read query, with the default window riding as no param. */
export function accountReadQuery(id: string, windowDays: AdminMetricsWindow): AdminUserQuery {
  return {
    [ADMIN_USER_ID_PARAM]: id,
    ...(windowDays === ADMIN_METRICS_WINDOW_DEFAULT
      ? undefined
      : { [ADMIN_METRICS_WINDOW_PARAM]: String(windowDays) }),
  };
}

/** The Billing read's query: the current month rides as no param. */
export function billingReadQuery(month: string | undefined): AdminBillingQuery {
  return month === undefined ? {} : { [ADMIN_MONTH_PARAM]: month };
}

/** One workspace's read query. */
export function workspaceReadQuery(id: string): AdminWorkspaceQuery {
  return { [ADMIN_WORKSPACE_ID_PARAM]: id };
}

/** The day read's query: one day, with the default scope riding as no param. */
export function dayReadQuery(day: string, hideAdmins: boolean): AdminDayQuery {
  return {
    [ADMIN_DAY_PARAM]: day,
    ...(hideAdmins ? undefined : { [ADMIN_METRICS_SCOPE_PARAM]: ADMIN_METRICS_SCOPE.ALL }),
  };
}

/**
 * The Workspaces read's query: the default scope, the shared-only list, and
 * no search ride as no params. It reads no window, because its activity
 * counts are always the trailing week.
 */
export function workspacesReadQuery(
  hideAdmins: boolean,
  sharedOnly: boolean,
  search: string | undefined,
): AdminWorkspacesQuery {
  return {
    ...(hideAdmins ? undefined : { [ADMIN_METRICS_SCOPE_PARAM]: ADMIN_METRICS_SCOPE.ALL }),
    ...(sharedOnly ? undefined : { [ADMIN_WORKSPACES_KIND_PARAM]: ADMIN_WORKSPACES_KIND.ALL }),
    ...(search === undefined ? undefined : { [ADMIN_USERS_SEARCH_PARAM]: search }),
  };
}

type AdminLinkFieldsResult = {
  readonly section?: AdminLinkSection;
  readonly userId?: string;
  readonly workspaceId?: string;
  readonly day?: string;
};

/** The Admin place's link fields for a view: the Overview none, a section its name, an account's, a workspace's, or a day's page its own. */
export function adminLinkFields(view: AdminView): AdminLinkFieldsResult {
  switch (view.kind) {
    case ADMIN_PAGE.ACCOUNT:
      return { userId: view.id };
    case ADMIN_PAGE.WORKSPACE:
      return { workspaceId: view.id };
    case ADMIN_PAGE.DAY:
      return { day: view.day };
    case ADMIN_TAB.COST:
      return { section: ADMIN_LINK_SECTION.COST };
    case ADMIN_TAB.BILLING:
      return { section: ADMIN_LINK_SECTION.BILLING };
    case ADMIN_TAB.RELIABILITY:
      return { section: ADMIN_LINK_SECTION.RELIABILITY };
    case ADMIN_TAB.AGENTS:
      return { section: ADMIN_LINK_SECTION.AGENTS };
    case ADMIN_TAB.TOOLS:
      return { section: ADMIN_LINK_SECTION.TOOLS };
    case ADMIN_TAB.PROMPTS:
      return { section: ADMIN_LINK_SECTION.PROMPTS };
    case ADMIN_TAB.WORKSPACES:
      return { section: ADMIN_LINK_SECTION.WORKSPACES };
    case ADMIN_TAB.USERS:
      return { section: ADMIN_LINK_SECTION.USERS };
    case ADMIN_TAB.LIMITS:
      return { section: ADMIN_LINK_SECTION.LIMITS };
    default:
      return {};
  }
}

/** The view an Admin link names, or none where it names only the place, which opens on its Overview with its list standing. */
export function adminViewOfLink(fields: {
  readonly section?: AdminLinkSection | undefined;
  readonly userId?: string | undefined;
  readonly workspaceId?: string | undefined;
  readonly day?: string | undefined;
}): AdminView | undefined {
  if (fields.userId !== undefined) return { kind: ADMIN_PAGE.ACCOUNT, id: fields.userId };

  if (fields.workspaceId !== undefined)
    return { kind: ADMIN_PAGE.WORKSPACE, id: fields.workspaceId };

  if (fields.day !== undefined) return { kind: ADMIN_PAGE.DAY, day: fields.day };

  return fields.section === undefined ? undefined : { kind: fields.section };
}

/** The address of a view, carrying the window the address bar names: what opening it pushes. */
export function viewHref(view: AdminView): string {
  if (view.kind === ADMIN_PAGE.ACCOUNT) return accountHref(view.id);

  if (view.kind === ADMIN_PAGE.WORKSPACE) return workspaceHref(view.id);

  if (view.kind === ADMIN_PAGE.DAY) return dayHref(view.day);

  return tabHref(view.kind);
}
