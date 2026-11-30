/**
 * use-system-activity.ts -- the app tied into the system as native apps are: the screen standing advertised for Handoff, and a continued activity or a tapped Spotlight item opened on its screen.
 *
 * Each thread, task, agent, and pull request screen advertises its activity
 * while it is the one in front (`useScreenActivity`), named by its vespin.dev
 * page (`@repo/features/ios-system-activity`), so the member's Mac or another
 * iPhone or iPad picks it up. The chosen workspace's tasks and threads stand
 * in the app's Spotlight index (`spotlight-index.tsx`). What the system hands back,
 * an activity another device handed over or an item tapped in Spotlight,
 * opens through the same routing a link takes, once an account is signed in,
 * and a link the app draws no screen for opens in Safari.
 */

import {
  type ContinuedActivity,
  type IosActivity,
  iosContinuedRouteOf,
} from "@repo/features/ios-system-activity";
import { OPENABLE_LINK, openableLinkOf } from "@repo/features/link-grammar";
import type { Workspace } from "@repo/features/workspace-wire";
import { selectWorkspaces } from "@repo/host/app-state-reads";
import { useQuery } from "@tanstack/react-query";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { appStateQuery } from "../host/app-state-query.js";
import { openInSafari } from "../open-link.js";
import { useOnTab } from "../tab-route.js";
import { systemActivityModule } from "./system-activity-module.js";

/** Nothing read or waiting yet. */
const NONE: readonly never[] = [];

/** Says on the console what the system did not take; the next change tries again. */
function refused(what: string): (cause: unknown) => void {
  return (error) => console.error(`${what} did not reach the system.`, error);
}

/**
 * Advertises the activity `of` builds over the account's workspaces for
 * Handoff while its screen is the one in front, and takes it back as the
 * screen goes or another stands over it; nothing while `of` builds none, as
 * before the screen has read what it shows. Note that a split view's detail
 * stands under its tab's root route, which loses focus as a page is pushed
 * on the tab's stack, so it advertises again as that page goes back.
 */
export function useScreenActivity(
  of: (workspaces: readonly Workspace[]) => IosActivity | undefined,
): void {
  const { data: workspaces = NONE } = useQuery({ ...appStateQuery, select: selectWorkspaces });
  const activity = of(workspaces);
  const title = activity?.title;
  const webpageUrl = activity?.webpageUrl;
  const pullRequest = activity?.pullRequest;
  useFocusEffect(
    useCallback(() => {
      const module = systemActivityModule;

      if (title === undefined || webpageUrl === undefined) return undefined;
      module
        .setCurrent({ title, webpageUrl, ...(pullRequest !== undefined && { pullRequest }) })
        .catch(refused("The screen's activity"));

      // Note that the activity is taken back by its page, so a screen going after the next one stood never takes back the next one's.
      return () => {
        module.clearCurrent(webpageUrl).catch(refused("The screen's activity"));
      };
    }, [title, webpageUrl, pullRequest]),
  );
}

/** Opens each continued activity or tapped item on its screen once an account is signed in, or in Safari where the app draws none. */
function useContinuedActivities(signedIn: boolean): void {
  const router = useRouter();
  const onTab = useOnTab();
  const [waiting, setWaiting] = useState<readonly ContinuedActivity[]>(NONE);
  useEffect(() => {
    const subscription = systemActivityModule.addListener("onContinue", (continued) =>
      setWaiting((held) => [...held, continued]),
    );

    return () => subscription.remove();
  }, []);
  useEffect(() => {
    if (!signedIn || waiting.length === 0) return;
    // Note that the waiting are let go first, so a later render never opens one twice.
    setWaiting(NONE);

    for (const continued of waiting) {
      const route = iosContinuedRouteOf(continued);

      if (route !== undefined) router.push(onTab(route));
      else if (openableLinkOf(continued.link) === OPENABLE_LINK.WEB) openInSafari(continued.link);
    }
  }, [signedIn, waiting, router, onTab]);
}

/** What the system hands back opened, for as long as the app stands. */
export function useSystemActivity(signedIn: boolean): void {
  useContinuedActivities(signedIn);
}
