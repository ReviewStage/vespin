import { AUTOMATION_PHONE_WORDS } from "@repo/features/automation-words";
import { CATCH_UP_WORDS } from "@repo/features/catch-up-model";
import { DRAFTS_AND_SENT_WORDS } from "@repo/features/drafts-sent-model";
import { HOME_TILE, type HomeTile, homeTiles } from "@repo/features/home-groups-model";
import { IOS_CATCH_UP_ROUTE, iosRouteOnTab } from "@repo/features/ios-app-links";
import { IOS_PLACE_WORDS } from "@repo/features/ios-place-words";
import { LIST_READ } from "@repo/features/list-read-model";
import { UNSENT_SEND_KIND } from "@repo/features/unsent-sends";
import { openTaskCount } from "@repo/host/open-task-count";
import { GLYPH, type HomeTileShown } from "@repo/ui-native";
import { useRouter } from "expo-router";
import { useMemo, useSyncExternalStore } from "react";
import { AUTOMATIONS_ROUTE } from "../automations/automation-routes.js";
import { useWorkspaceAutomations } from "../automations/use-automations.js";
import { DRAFTS_ROUTE } from "../drafts/drafts-routes.js";
import {
  useDraftsSentInboxItems,
  useWorkspaceDraftsCount,
  useWorkspaceUnsentSends,
} from "../drafts/use-drafts-sent.js";
import { useTaskListCollections } from "../host/host-provider.js";
import { useInboxShown } from "../inbox/inbox-shown.js";
import { useCatchUpCount } from "../inbox/use-inbox-feed.js";
import { useUnsentSends } from "../inbox/use-unsent-sends.js";
import { SPLIT_TAB } from "../split-route.js";
import { useOwnTab } from "../tab-route.js";
import { useListRead } from "./use-list-read.js";

interface TileOpens {
  readonly catchUp: (() => void) | undefined;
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
            accent: tile.count !== undefined && tile.count > 0,
            onPress: opens.catchUp,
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

const NO_OPEN_TASKS = { read: () => 0, listen: () => () => {} };

function useOpenTaskCount(workspaceId: string | undefined): number {
  const { tasks } = useTaskListCollections();

  const count = useMemo(
    () => (workspaceId === undefined ? NO_OPEN_TASKS : openTaskCount(tasks, workspaceId)),
    [tasks, workspaceId],
  );

  return useSyncExternalStore(count.listen, count.read);
}

export function useHomeTiles(workspaceId: string | undefined): readonly HomeTileShown[] {
  const router = useRouter();
  const own = useOwnTab();
  const activityShown = useInboxShown();
  const catchUp = useCatchUpCount();
  const automations = useWorkspaceAutomations(workspaceId).rows;
  const drafts = useWorkspaceDraftsCount(workspaceId);

  const unsentInbox = useUnsentSends().all.some(
    (send) => send.kind === UNSENT_SEND_KIND.INBOX_MESSAGE,
  );

  const inboxItems = useDraftsSentInboxItems(unsentInbox);
  const unsent = useWorkspaceUnsentSends(workspaceId, inboxItems);
  const tasksRead = useListRead();

  const openCount = useOpenTaskCount(workspaceId);

  const opens = useMemo((): TileOpens => {
    const pushOnOwn = (route: string) =>
      router.push(own === undefined ? iosRouteOnTab(route, undefined) : `/(${own})${route}`);

    return {
      catchUp: activityShown
        ? () =>
            router.push(
              own === undefined
                ? iosRouteOnTab(IOS_CATCH_UP_ROUTE, undefined)
                : `/(${own})${IOS_CATCH_UP_ROUTE}`,
            )
        : undefined,
      drafts: () => pushOnOwn(DRAFTS_ROUTE),
      automations: () => pushOnOwn(AUTOMATIONS_ROUTE),
      tasks: () => pushOnOwn(SPLIT_TAB.TASKS),
    };
  }, [router, own, activityShown]);

  return useMemo(() => {
    const openTasks = tasksRead === LIST_READ.READING ? undefined : openCount;

    return homeTiles({
      catchUp,
      drafts,
      unsent: unsent.totalCount,
      automations,
      tasks: openTasks,
    }).flatMap((tile) => {
      const shown = tileShown(tile, opens);

      return shown === undefined ? [] : [shown];
    });
  }, [opens, catchUp, drafts, unsent.totalCount, automations, openCount, tasksRead]);
}
