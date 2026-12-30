import {
  IOS_AGENTS_ROUTE,
  IOS_CATCH_UP_ROUTE,
  IOS_TAB,
  iosAgentRoute,
  iosPullRequestRoute,
  iosRouteOnTab,
} from "@repo/features/ios-app-links";
import { Redirect } from "expo-router";
import {
  launchAgent,
  launchCatchUp,
  launchMediaComments,
  launchPillField,
  launchPullRequest,
  launchSharePage,
  launchSwipeCard,
} from "../../host/launch-arguments.js";
import { appSidebarNow } from "../../sidebar-shown.js";
import { useSplashKept } from "../../splash.js";
import { SPLIT_TAB } from "../../split-route.js";

const PILL_FIELD_ROUTE = "/pill-field";

const SHARE_PAGE_ROUTE = "/share-page";

const SWIPE_CARD_ROUTE = "/swipe-card";

const MEDIA_COMMENTS_ROUTE = "/media-comments";

function homeRoute(): string {
  return appSidebarNow()
    ? iosRouteOnTab(SPLIT_TAB.TASKS, IOS_TAB.TASKS)
    : iosRouteOnTab(IOS_AGENTS_ROUTE, IOS_TAB.AGENTS);
}

function launchedHref(): string | undefined {
  if (launchPillField()) return PILL_FIELD_ROUTE;

  if (launchSharePage()) return SHARE_PAGE_ROUTE;

  if (launchSwipeCard()) return SWIPE_CARD_ROUTE;

  if (launchMediaComments() !== undefined) return MEDIA_COMMENTS_ROUTE;

  if (launchCatchUp()) return iosRouteOnTab(IOS_CATCH_UP_ROUTE, undefined);
  const agent = launchAgent();

  if (agent === undefined) return undefined;
  const number = launchPullRequest();

  const route = number === undefined ? iosAgentRoute(agent) : iosPullRequestRoute(agent, number);

  return iosRouteOnTab(route, undefined);
}

export default function RootIndex() {
  useSplashKept();

  return <Redirect href={launchedHref() ?? homeRoute()} withAnchor />;
}
