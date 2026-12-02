import {
  type AgentBrowserTab,
  agentBrowserTabLineSchema,
  agentBrowserTabOf,
} from "./agent-browser-tab-wire.js";
import { refuses } from "./contract/base.js";
import { LIVE_MODE, LIVE_PARAM, liveRead, liveRows, ORDER, orderedLiveRows } from "./live-read.js";
import { LIVE_USER_QUERY } from "./live-wire.js";
import { HOSTED_SERVICE_PATH } from "./service-paths.js";
import { HOSTED_API_ERROR } from "./service-wire.js";

const TABS = liveRows({
  row: agentBrowserTabLineSchema,
  key: "id",
  order: [
    ["createdAt", ORDER.ASC],
    ["id", ORDER.ASC],
  ],
});

export const TASK_BROWSER_TABS_READ = liveRead({
  name: "taskBrowserTabs",
  path: HOSTED_SERVICE_PATH.LIVE_TASK_BROWSER_TABS,
  params: { id: LIVE_PARAM.ID, [LIVE_USER_QUERY]: LIVE_PARAM.USER },
  mode: LIVE_MODE.SNAPSHOT,
  parts: { tabs: TABS },
  refuses: refuses(HOSTED_API_ERROR.NOT_FOUND),
});

export const AGENT_BROWSER_TABS_READ = liveRead({
  name: "agentBrowserTabs",
  path: HOSTED_SERVICE_PATH.LIVE_AGENT_BROWSER_TABS,
  params: { id: LIVE_PARAM.ID, [LIVE_USER_QUERY]: LIVE_PARAM.USER },
  mode: LIVE_MODE.SNAPSHOT,
  parts: { tabs: TABS },
  refuses: refuses(HOSTED_API_ERROR.NOT_FOUND),
});

type BrowserTabsLiveRows = typeof TASK_BROWSER_TABS_READ.rows.Type;

export function browserTabsOfLiveRows(
  rows: BrowserTabsLiveRows,
  now: number,
): readonly AgentBrowserTab[] {
  return orderedLiveRows(TABS, rows.tabs).map((line) => agentBrowserTabOf(line, now));
}

export function nextBrowserTabLapse(rows: BrowserTabsLiveRows, now: number): number | undefined {
  const lapses = rows.tabs.flatMap(({ driverUserId, heldUntil }) =>
    driverUserId !== null && heldUntil !== null && heldUntil > now ? [heldUntil] : [],
  );

  return lapses.length === 0 ? undefined : Math.min(...lapses);
}
