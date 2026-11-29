/**
 * use-system-activity.ts -- the app tied into the system as native apps are: the screen standing advertised for Handoff, the member's tasks and Inbox threads held in Spotlight, and a continued activity or a tapped item opened on its screen.
 *
 * Each thread, task, agent, and pull request screen advertises its activity
 * while it is the one in front (`useScreenActivity`), named by its vespin.dev
 * page (`@repo/features/ios-system-activity`), so the member's Mac or another
 * iPhone or iPad picks it up. While an account is signed in, the chosen
 * workspace's tasks and threads stand in the app's Spotlight index, each
 * change to the lists sent alone and the whole index made anew once a launch
 * so nothing a closed app missed stays; a sign-out empties it, and choosing
 * another workspace lets the last one's items go. What the system hands back,
 * an activity another device handed over or an item tapped in Spotlight,
 * opens through the same routing a link takes, once an account is signed in,
 * and a link the app draws no screen for opens in Safari.
 */

import type { InboxAnyHolder, InboxGroup } from "@repo/features/inbox-list-model";
import {
  type ContinuedActivity,
  type IosActivity,
  iosContinuedRouteOf,
  type SpotlightItem,
  type SpotlightTask,
  spotlightIndexKeeper,
  spotlightItems,
} from "@repo/features/ios-system-activity";
import { OPENABLE_LINK, openableLinkOf } from "@repo/features/link-grammar";
import { TASK_LIVE_WINDOW_MILLIS } from "@repo/features/task-list-live";
import type { TaskSummary } from "@repo/features/task-wire";
import type { Workspace } from "@repo/features/workspace-wire";
import { selectInboxReader, selectWorkspaces } from "@repo/host/app-state-reads";
import { TASK_WINDOW } from "@repo/host/task-list-windows";
import type { Collection } from "@tanstack/react-db";
import { useQuery } from "@tanstack/react-query";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { appStateQuery } from "../host/app-state-query.js";
import { useTaskListCollections, useTaskListRowsSource } from "../host/host-provider.js";
import { useInboxGroupsIn } from "../inbox/inbox-groups.js";
import { openInSafari } from "../open-link.js";
import { useSplashReleased } from "../splash.js";
import { useOnTab } from "../tab-route.js";
import { useTaskWindow } from "../tasks/task-windows.js";
import { useTasksWorkspace } from "../tasks/use-tasks.js";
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

/** What the chosen workspace's Spotlight items are built from, as the document last answered it. */
interface SpotlightReads {
  readonly workspace: Workspace | undefined;
  readonly tasks: readonly SpotlightTask[];
  readonly groups: readonly InboxGroup<InboxAnyHolder>[];
  readonly readerId: string | undefined;
}

/** What a build reads beside the tasks, as the hook last heard it. */
type SpotlightLists = Omit<SpotlightReads, "tasks">;

/**
 * How long the Spotlight index waits after the lists first move before it is
 * built, and so how often at most. Note that it is built off the render and
 * after a pause, because a build reads every task and every thread's words
 * (639 threads on a real account), which at launch or on a workspace switch
 * would stand on the JS thread beside the first taps; Spotlight a second or
 * two behind costs no one.
 */
const SPOTLIGHT_SETTLE_MS = 2000;

/** The chosen workspace's tasks and Inbox threads as Spotlight finds them; none before the workspace is read. */
function spotlightItemsOf(read: SpotlightReads): readonly SpotlightItem[] {
  const { workspace, tasks, groups, readerId } = read;

  if (workspace === undefined) return NONE;
  const threads = groups.flatMap(({ holder, items }) => items.map((item) => ({ holder, item })));

  return spotlightItems({ workspace, tasks, threads, readerId });
}

/** The keeper of the app's Spotlight index for this launch. */
const spotlightIndex = spotlightIndexKeeper(systemActivityModule, refused("The Spotlight index"));

/** The chosen workspace's tasks as Spotlight lists them, read off the task list as they stand, in no order. */
function spotlightTasksOf(
  tasks: Collection<TaskSummary, string>,
  workspaceId: string,
): readonly SpotlightTask[] {
  const listed: SpotlightTask[] = [];

  for (const task of tasks.values()) {
    if (task.workspaceId !== workspaceId) continue;
    listed.push({
      id: task.id,
      name: task.name,
      status: task.status,
      workspaceId: task.workspaceId,
    });
  }

  return listed;
}

/** The tasks of a window as Spotlight lists them. */
function spotlightTasksOfRows(tasks: readonly TaskSummary[]): readonly SpotlightTask[] {
  return tasks.map((task) => ({
    id: task.id,
    name: task.name,
    status: task.status,
    workspaceId: task.workspaceId,
  }));
}

/**
 * Holds the app's Spotlight index to the chosen workspace's lists while an
 * account is signed in, built at most once each `SPOTLIGHT_SETTLE_MS` from
 * the lists as they then stand, and empties it at once when none is. Note
 * that its tasks are read only once the launch's first screen stands, and
 * only as a build runs, off the task list as it then stands, rather than
 * through a live query: a query held every one of the workspace's tasks and
 * took each delivery's moves through it, which at an account's size, the
 * launch's own deliveries among them, cost the JS thread more than the build
 * it fed. A move to the list only arms the next build. Where the list is
 * kept on disk, which no build reads whole, the tasks are the workspace's
 * live list (`TASK_WINDOW.LIVE`), the list the client's copy holds, read
 * through its window once the launch's first screen stands, each move of
 * it arming the next build alike.
 */
function useSpotlightIndex(signedIn: boolean): void {
  const workspace = useTasksWorkspace();
  const collections = useTaskListCollections();
  const { stored } = useTaskListRowsSource();
  const drawn = useSplashReleased();
  const groups = useInboxGroupsIn(workspace?.id);
  const [since] = useState(() => Date.now() - TASK_LIVE_WINDOW_MILLIS);

  const live = useTaskWindow(
    stored && signedIn && drawn && workspace !== undefined
      ? { kind: TASK_WINDOW.LIVE, workspaceId: workspace.id, since }
      : undefined,
  );

  const { data: readerId } = useQuery({ ...appStateQuery, select: selectInboxReader });
  const latest = useRef<SpotlightLists | undefined>(undefined);
  // Note that a build reads the live window as it stood at the last move, as it reads the client's copy as it stands.
  const liveRows = useRef(live);
  const settling = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => {
    if (!signedIn) {
      clearTimeout(settling.current);
      settling.current = undefined;
      spotlightIndex(false, NONE);

      return;
    }

    if (!drawn || workspace === undefined) return;
    latest.current = { workspace, groups, readerId };
    liveRows.current = live;

    // Note that a build already waiting takes the lists as they stand when it runs, so lists moving every second still build once each pause.
    const arm = () => {
      if (settling.current !== undefined) return;
      settling.current = setTimeout(() => {
        settling.current = undefined;
        const read = latest.current;

        if (read?.workspace === undefined) return;

        const tasks = stored
          ? spotlightTasksOfRows(liveRows.current)
          : spotlightTasksOf(collections.tasks, read.workspace.id);

        spotlightIndex(true, spotlightItemsOf({ ...read, tasks }));
      }, SPOTLIGHT_SETTLE_MS);
    };

    arm();

    // Note that the live window draws the hook again as it moves, which arms a build as any other move does.
    if (stored) return undefined;
    const moved = collections.tasks.subscribeChanges(arm);

    return () => moved.unsubscribe();
  }, [signedIn, drawn, workspace, groups, readerId, collections.tasks, stored, live]);
  useEffect(() => () => clearTimeout(settling.current), []);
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

/** Spotlight held to the member's lists and what the system hands back opened, for as long as the app stands. */
export function useSystemActivity(signedIn: boolean): void {
  useSpotlightIndex(signedIn);
  useContinuedActivities(signedIn);
}
