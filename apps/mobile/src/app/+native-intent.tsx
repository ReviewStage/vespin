import {
  iosAppRouteOf,
  iosHostConnectCode,
  iosRouteOnTab,
  iosRouteTab,
} from "@repo/features/ios-app-links";
import { iosChiefAskOf } from "@repo/features/ios-chief-ask-link";
import { readShownLink } from "@repo/features/link-grammar";
import { openURL } from "expo-linking";
import { askChief } from "../agents/chief-ask.js";
import { askLandTasksRead, landsTasksRead } from "../host/land-tasks-read-link.js";
import { launchHoldsTasksRead } from "../host/launch-arguments.js";
import { handHostConnect } from "../host-connect-link.js";
import { inboxShownKept, standingWithoutInbox } from "../inbox/inbox-shown.js";

const HOME = "/";

const WEB_ADDRESS = /^https?:\/\//iu;

const SCHEME_PREFIX = /^[a-z][a-z0-9+.-]*:\/\//iu;

function onOwnTab(path: string): string {
  const route = `/${path.replace(SCHEME_PREFIX, "").replace(/^\/+/u, "")}`;

  return iosRouteTab(route) === undefined
    ? path
    : iosRouteOnTab(route, standingWithoutInbox(undefined, inboxShownKept()));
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

    if (read === undefined && !WEB_ADDRESS.test(path)) return onOwnTab(path);

    const route =
      read !== undefined && "workspace" in read
        ? iosAppRouteOf(read.place, read.workspace)
        : undefined;

    if (route !== undefined) return onOwnTab(route);
    openURL(path).catch((cause: unknown) => console.error("The link did not open.", cause));

    return initial ? HOME : null;
  } catch (error) {
    console.error("The link could not be read.", error);

    return initial ? HOME : null;
  }
}
