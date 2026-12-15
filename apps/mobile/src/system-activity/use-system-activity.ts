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
import { useHeldRoute } from "../inbox/use-held-route.js";
import { ON_TAB_ANCHORED, openInSafari } from "../open-link.js";
import { useOnTab } from "../tab-route.js";
import { systemActivityModule } from "./system-activity-module.js";

const NONE: readonly never[] = [];

function refused(what: string): (cause: unknown) => void {
  return (error) => console.error(`${what} did not reach the system.`, error);
}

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

      return () => {
        module.clearCurrent(webpageUrl).catch(refused("The screen's activity"));
      };
    }, [title, webpageUrl, pullRequest]),
  );
}

function useContinuedActivities(signedIn: boolean): void {
  const router = useRouter();
  const onTab = useOnTab();
  const heldRoute = useHeldRoute();
  const [waiting, setWaiting] = useState<readonly ContinuedActivity[]>(NONE);
  useEffect(() => {
    const subscription = systemActivityModule.addListener("onContinue", (continued) =>
      setWaiting((held) => [...held, continued]),
    );

    return () => subscription.remove();
  }, []);
  useEffect(() => {
    if (!signedIn || waiting.length === 0) return;
    setWaiting(NONE);

    for (const continued of waiting) {
      const route = iosContinuedRouteOf(continued);

      if (route !== undefined) router.push(onTab(heldRoute(route)), ON_TAB_ANCHORED);
      else if (openableLinkOf(continued.link) === OPENABLE_LINK.WEB) openInSafari(continued.link);
    }
  }, [signedIn, waiting, router, onTab, heldRoute]);
}

export function useSystemActivity(signedIn: boolean): void {
  useContinuedActivities(signedIn);
}
