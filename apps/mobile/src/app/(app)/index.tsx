import {
  IOS_AGENTS_ROUTE,
  IOS_TAB,
  iosAgentRoute,
  iosPullRequestRoute,
  iosRouteOnTab,
} from "@repo/features/ios-app-links";
import { Redirect } from "expo-router";
import { useEffect, useLayoutEffect, useState } from "react";
import { useChiefOfStaff } from "../../agents/use-managers.js";
import {
  launchAgent,
  launchPillField,
  launchPullRequest,
  launchSharePage,
} from "../../host/launch-arguments.js";
import { holdSplashForLanding, releaseSplashForLanding } from "../../splash.js";
import { useTasksWorkspace } from "../../tasks/use-tasks.js";

const PILL_FIELD_ROUTE = "/pill-field";

const SHARE_PAGE_ROUTE = "/share-page";

const AGENTS_ROUTE = iosRouteOnTab(IOS_AGENTS_ROUTE, IOS_TAB.AGENTS);

const CHIEF_READ_WAIT_MS = 3_000;

function launchedHref(): string | undefined {
  if (launchPillField()) return PILL_FIELD_ROUTE;

  if (launchSharePage()) return SHARE_PAGE_ROUTE;
  const agent = launchAgent();

  if (agent === undefined) return undefined;
  const number = launchPullRequest();

  const route = number === undefined ? iosAgentRoute(agent) : iosPullRequestRoute(agent, number);

  return iosRouteOnTab(route, undefined);
}

function useWaited(ms: number): boolean {
  const [waited, setWaited] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setWaited(true), ms);

    return () => clearTimeout(timer);
  }, [ms]);

  return waited;
}

function useChiefOpening(): string | undefined {
  const workspaceId = useTasksWorkspace()?.id;
  const { agent, read } = useChiefOfStaff(workspaceId);
  const waited = useWaited(CHIEF_READ_WAIT_MS);

  if (agent !== undefined) return iosRouteOnTab(iosAgentRoute(agent.id), IOS_TAB.AGENTS);

  return waited || (read && workspaceId !== undefined) ? AGENTS_ROUTE : undefined;
}

function ChiefOpening() {
  const href = useChiefOpening();

  useLayoutEffect(holdSplashForLanding, []);

  useLayoutEffect(() => {
    if (href === AGENTS_ROUTE) releaseSplashForLanding();
  }, [href]);

  return href === undefined ? null : <Redirect href={href} withAnchor />;
}

export default function RootIndex() {
  const launched = launchedHref();

  return launched === undefined ? <ChiefOpening /> : <Redirect href={launched} withAnchor />;
}
