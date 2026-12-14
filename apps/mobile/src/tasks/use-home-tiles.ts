import { AUTOMATION_PHONE_WORDS } from "@repo/features/automation-words";
import { CATCH_UP_WORDS } from "@repo/features/catch-up-model";
import { DRAFTS_AND_SENT_WORDS } from "@repo/features/drafts-sent-model";
import { HOME_TILE, type HomeTile, homeTiles } from "@repo/features/home-groups-model";
import { IOS_CATCH_UP_ROUTE, iosRouteOnTab } from "@repo/features/ios-app-links";
import { ACTIVITY_SCOPE, IOS_PLACE_WORDS } from "@repo/features/ios-place-words";
import { LATER_LIST_WORDS } from "@repo/features/later-list-words";
import { LIST_READ } from "@repo/features/list-read-model";
import { taskFinished } from "@repo/features/task-list-model";
import { TASK_WINDOW } from "@repo/host/task-list-windows";
import { GLYPH, type HomeTileShown } from "@repo/ui-native";
import { useRouter } from "expo-router";
import { useMemo } from "react";
import { AUTOMATIONS_ROUTE } from "../automations/automation-routes.js";
import { useWorkspaceAutomations } from "../automations/use-automations.js";
import { DRAFTS_ROUTE } from "../drafts/drafts-routes.js";
import { useWorkspaceDrafts } from "../drafts/use-drafts-sent.js";
import { useInboxShown } from "../inbox/inbox-shown.js";
import { ACTIVITY_SCOPE_PARAM } from "../inbox/inbox-view-choices.js";
import { useCatchUpCount } from "../inbox/use-inbox-feed.js";
import { useLaterRows } from "../later/use-later.js";
import { SPLIT_TAB } from "../split-route.js";
import { useOwnTab } from "../tab-route.js";
import { useTaskWindow } from "./task-windows.js";
import { useListRead } from "./use-list-read.js";

interface TileOpens {
  readonly catchUp: (() => void) | undefined;
  readonly later: (() => void) | undefined;
  readonly drafts: () => void;
  readonly automations: () => void;
  readonly tasks: () => void;
}

function tileShown(tile: HomeTile, opens: TileOpens): HomeTileShown | undefined {
  switch (tile.kind) {
    case HOME_TILE.CATCH_UP:
      return opens.catchUp === undefined
        ? undefined
        : {
            key: tile.kind,
            glyph: GLYPH.CATCH_UP,
            label: CATCH_UP_WORDS.TITLE,
            count: tile.count,
            accent: true,
            onPress: opens.catchUp,
          };
    case HOME_TILE.LATER:
      return opens.later === undefined
        ? undefined
        : {
            key: tile.kind,
            glyph: GLYPH.LATER,
            label: LATER_LIST_WORDS.TITLE,
            count: tile.count,
            onPress: opens.later,
          };
    case HOME_TILE.DRAFTS:
      return {
        key: tile.kind,
        glyph: GLYPH.DRAFTS_AND_SENT,
        label: DRAFTS_AND_SENT_WORDS,
        count: tile.count,
        onPress: opens.drafts,
      };
    case HOME_TILE.AUTOMATIONS:
      return {
        key: tile.kind,
        glyph: GLYPH.AUTOMATION,
        label: AUTOMATION_PHONE_WORDS.TITLE,
        count: tile.count,
        onPress: opens.automations,
      };
    case HOME_TILE.TASKS:
      return {
        key: tile.kind,
        glyph: GLYPH.TASK,
        label: IOS_PLACE_WORDS.TASKS,
        count: tile.count,
        onPress: opens.tasks,
      };
  }
}

export function useHomeTiles(workspaceId: string | undefined): readonly HomeTileShown[] {
  const router = useRouter();
  const own = useOwnTab();
  const activityShown = useInboxShown();
  const catchUp = useCatchUpCount();
  const later = useLaterRows();
  const automations = useWorkspaceAutomations(workspaceId).rows;
  const drafts = useWorkspaceDrafts(workspaceId).length;
  const tasksRead = useListRead();

  const tasks = useTaskWindow(
    workspaceId === undefined ? undefined : { kind: TASK_WINDOW.WORKSPACE, workspaceId },
  );

  return useMemo(() => {
    const pushOnOwn = (route: string) =>
      router.push(own === undefined ? iosRouteOnTab(route, undefined) : `/(${own})${route}`);

    const opens: TileOpens = {
      catchUp: activityShown
        ? () =>
            router.push(
              own === undefined
                ? iosRouteOnTab(IOS_CATCH_UP_ROUTE, undefined)
                : `/(${own})${IOS_CATCH_UP_ROUTE}`,
            )
        : undefined,
      later: activityShown
        ? () =>
            router.navigate({
              pathname: iosRouteOnTab(SPLIT_TAB.INBOX, undefined),
              params: { [ACTIVITY_SCOPE_PARAM]: ACTIVITY_SCOPE.LATER },
            })
        : undefined,
      drafts: () => pushOnOwn(DRAFTS_ROUTE),
      automations: () => pushOnOwn(AUTOMATIONS_ROUTE),
      tasks: () => pushOnOwn(SPLIT_TAB.TASKS),
    };

    const openTasks =
      tasksRead === LIST_READ.READING
        ? undefined
        : tasks.filter((task) => !taskFinished(task)).length;

    return homeTiles({ catchUp, later, drafts, automations, tasks: openTasks }).flatMap((tile) => {
      const shown = tileShown(tile, opens);

      return shown === undefined ? [] : [shown];
    });
  }, [router, own, activityShown, catchUp, later, drafts, automations, tasks, tasksRead]);
}
