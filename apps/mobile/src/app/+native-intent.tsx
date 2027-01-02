import {
  IOS_TAB,
  iosAppRouteOf,
  iosHostConnectCode,
  iosRouteOnTab,
  iosRouteRenamed,
  iosRouteTab,
  iosTabOfGroup,
} from "@repo/features/ios-app-links";
import { iosChiefAskOf } from "@repo/features/ios-chief-ask-link";
import { readShownLink } from "@repo/features/link-grammar";
import { openURL } from "expo-linking";
import { router } from "expo-router";
import { askChief } from "../agents/chief-ask.js";
import { tellDroppedOpen } from "../dropped-open-count.js";
import { deepLinkDropped, UNREADABLE_LINK } from "../dropped-opens.js";
import { askLandTasksRead, landsTasksRead } from "../host/land-tasks-read-link.js";
import { launchHoldsTasksRead } from "../host/launch-arguments.js";
import { appState } from "../host/use-app-state.js";
import { handHostConnect } from "../host-connect-link.js";
import { heldMessageRoute } from "../inbox/use-held-route.js";
import { ON_TAB_ANCHORED } from "../open-link.js";
import { appSidebarNow } from "../sidebar-shown.js";

const HOME = "/";

const WEB_ADDRESS = /^https?:\/\//iu;

const SCHEME_PREFIX = /^[a-z][a-z0-9+.-]*:\/\//iu;

function onOwnTab(path: string, initial: boolean): string | null {
  const written = `/${path.replace(SCHEME_PREFIX, "").replace(/^\/+/u, "")}`;
  const route = heldMessageRoute(iosRouteRenamed(written), appState.now());

  const kept = route === written ? path : route;
  const grouped = iosTabOfGroup(route.split("/")[1]) !== undefined;

  if (!grouped && iosRouteTab(route) === undefined) return kept;

  const onTab = grouped
    ? route
    : appSidebarNow()
      ? iosRouteOnTab(route, undefined)
      : `/(${IOS_TAB.AGENTS})${route}`;

  if (initial) return grouped ? kept : onTab;
  router.push(onTab, ON_TAB_ANCHORED);

  return null;
}

export function redirectSystemPath({
  path,
  initial,
}: {
  readonly path: string;
  readonly initial: boolean;
}): string | null {
  try {
    if (launchHoldsTasksRead() && landsTasksRead(path)) {
      askLandTasksRead();

      return initial ? HOME : null;
    }

    const chiefAsk = iosChiefAskOf(path);

    if (chiefAsk !== undefined) {
      askChief(chiefAsk);

      return initial ? HOME : null;
    }

    const code = iosHostConnectCode(path);

    if (code !== undefined) {
      handHostConnect(code);

      return initial ? HOME : null;
    }

    const read = readShownLink(path);

    if (read === undefined && !WEB_ADDRESS.test(path)) {
      tellDroppedOpen(deepLinkDropped(path));

      return onOwnTab(path, initial);
    }

    const route =
      read !== undefined && "workspace" in read
        ? iosAppRouteOf(read.place, read.workspace)
        : undefined;

    if (route !== undefined) return onOwnTab(route, initial);
    tellDroppedOpen(deepLinkDropped(path));
    openURL(path).catch((cause: unknown) => console.error("The link did not open.", cause));

    return initial ? HOME : null;
  } catch (error) {
    console.error("The link could not be read.", error);
    tellDroppedOpen(UNREADABLE_LINK);

    return initial ? HOME : null;
  }
}
