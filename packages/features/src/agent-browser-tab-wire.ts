import {
  AGENT_BROWSER_TAB_OPENER,
  type AgentBrowserTab,
  type AgentBrowserTabCursor,
  type AgentBrowserTabLine,
  BROWSER_SHOWN_MAX_CHARS,
  type BrowserTabsPlace,
} from "@repo/wire/agent-browser-tabs";

export {
  AGENT_BROWSER_TAB_OPENER,
  type AgentBrowserTab,
  type AgentBrowserTabCursor,
  type AgentBrowserTabLine,
  type AgentBrowserTabOpener,
  agentBrowserTabAnswerSchema,
  agentBrowserTabLineSchema,
  agentBrowserTabsAnswerSchema,
  type BrowserTabsPlace,
  browserTabsPlaceSchema,
} from "@repo/wire/agent-browser-tabs";

function cursorOfLine(line: AgentBrowserTabLine): AgentBrowserTabCursor | undefined {
  const { cursorX, cursorY, cursorKind, cursorViewportW, cursorViewportH, cursorAt } = line;

  if (cursorX === null || cursorY === null || cursorKind === null) return undefined;

  if (cursorViewportW === null || cursorViewportH === null || cursorAt === null) return undefined;

  return {
    x: cursorX,
    y: cursorY,
    kind: cursorKind,
    viewport: { width: cursorViewportW, height: cursorViewportH },
    at: cursorAt,
  };
}

export function agentBrowserTabOf(line: AgentBrowserTabLine, now: number): AgentBrowserTab {
  const driving =
    line.driverUserId !== null && line.heldUntil !== null && line.heldUntil > now
      ? { userId: line.driverUserId, heldUntil: line.heldUntil }
      : null;

  const cursor = cursorOfLine(line);

  return {
    id: line.id,
    agentId: line.agentId,
    address: line.address.slice(0, BROWSER_SHOWN_MAX_CHARS),
    title: line.title.slice(0, BROWSER_SHOWN_MAX_CHARS),
    openedBy:
      line.openedBy === AGENT_BROWSER_TAB_OPENER.MEMBER
        ? { kind: AGENT_BROWSER_TAB_OPENER.MEMBER, userId: line.openedByUserId }
        : { kind: AGENT_BROWSER_TAB_OPENER.AGENT },
    driver: driving,
    createdAt: line.createdAt,
    lastActedAt: line.lastActedAt,
    ...(cursor !== undefined && { cursor }),
  };
}

export function browserTabsPlaceId(place: BrowserTabsPlace): string {
  return "taskId" in place ? place.taskId : place.agentId;
}

export const BROWSER_TABS_PLACE = {
  TASK: "task",
  AGENT: "agent",
} as const;

export type BrowserTabsPlaceKind = (typeof BROWSER_TABS_PLACE)[keyof typeof BROWSER_TABS_PLACE];

export function browserTabsPlaceKind(place: BrowserTabsPlace): BrowserTabsPlaceKind {
  return "taskId" in place ? BROWSER_TABS_PLACE.TASK : BROWSER_TABS_PLACE.AGENT;
}
