import {
  iosAgentRoute,
  iosAppRouteOf,
  iosPullRequestRoute,
  iosRouteOnTab,
} from "@repo/features/ios-app-links";
import { LINK_DESTINATION } from "@repo/features/link-grammar";
import { Redirect } from "expo-router";
import { useLayoutEffect } from "react";
import {
  launchAgent,
  launchPillField,
  launchPullRequest,
  launchSharePage,
} from "../../host/launch-arguments.js";
import { useInboxShown } from "../../inbox/inbox-shown.js";
import { holdSplashForLanding } from "../../splash.js";

const PILL_FIELD_ROUTE = "/pill-field";

const SHARE_PAGE_ROUTE = "/share-page";

function launchHref(inboxShown: boolean): string {
  if (launchPillField()) return PILL_FIELD_ROUTE;

  if (launchSharePage()) return SHARE_PAGE_ROUTE;
  const agent = launchAgent();

  if (agent === undefined) {
    return iosAppRouteOf({ kind: inboxShown ? LINK_DESTINATION.INBOX : LINK_DESTINATION.BOARD });
  }

  const number = launchPullRequest();

  const route = number === undefined ? iosAgentRoute(agent) : iosPullRequestRoute(agent, number);

  return iosRouteOnTab(route, undefined);
}

const INBOX_ROUTE = iosAppRouteOf({ kind: LINK_DESTINATION.INBOX });

export default function RootIndex() {
  const href = launchHref(useInboxShown());

  useLayoutEffect(() => {
    if (href === INBOX_ROUTE) holdSplashForLanding();
  }, [href]);

  return <Redirect href={href} withAnchor />;
}
