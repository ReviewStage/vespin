import { iosAgentRoute, iosPullRequestRoute, iosRouteOnTab } from "@repo/features/ios-app-links";
import { Redirect } from "expo-router";
import { useChiefOpening } from "../../agents/chief-opening.js";
import {
  launchAgent,
  launchCatchUp,
  launchPillField,
  launchPullRequest,
  launchSharePage,
  launchSwipeCard,
} from "../../host/launch-arguments.js";
import { useSplashKept } from "../../splash.js";

const PILL_FIELD_ROUTE = "/pill-field";

const SHARE_PAGE_ROUTE = "/share-page";

const SWIPE_CARD_ROUTE = "/swipe-card";

const CATCH_UP_ROUTE = "/inbox/catch-up";

function launchedHref(): string | undefined {
  if (launchPillField()) return PILL_FIELD_ROUTE;

  if (launchSharePage()) return SHARE_PAGE_ROUTE;

  if (launchSwipeCard()) return SWIPE_CARD_ROUTE;

  if (launchCatchUp()) return iosRouteOnTab(CATCH_UP_ROUTE, undefined);
  const agent = launchAgent();

  if (agent === undefined) return undefined;
  const number = launchPullRequest();

  const route = number === undefined ? iosAgentRoute(agent) : iosPullRequestRoute(agent, number);

  return iosRouteOnTab(route, undefined);
}

function ChiefOpening() {
  return <Redirect href={useChiefOpening()} withAnchor />;
}

export default function RootIndex() {
  useSplashKept();
  const launched = launchedHref();

  return launched === undefined ? <ChiefOpening /> : <Redirect href={launched} withAnchor />;
}
