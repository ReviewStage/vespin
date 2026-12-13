import { AUTOMATION_PHONE_WORDS } from "@repo/features/automation-words";
import { iosRouteOnTab } from "@repo/features/ios-app-links";
import { ACTIVITY_SCOPE, IOS_PLACE_WORDS } from "@repo/features/ios-place-words";
import { LATER_LIST_WORDS } from "@repo/features/later-list-words";
import { LIST_READ } from "@repo/features/list-read-model";
import { taskFinished } from "@repo/features/task-list-model";
import { TASK_WINDOW } from "@repo/host/task-list-windows";
import {
  GLYPH,
  type Glyph,
  LIST_LOOK,
  ListSection,
  PlaceRow,
  RowList,
  Screen,
} from "@repo/ui-native";
import { Stack, useRouter } from "expo-router";
import { useMemo } from "react";
import { AUTOMATIONS_ROUTE } from "../automations/automation-routes.js";
import { useWorkspaceAutomations } from "../automations/use-automations.js";
import { useInboxShown } from "../inbox/inbox-shown.js";
import { ACTIVITY_SCOPE_PARAM } from "../inbox/inbox-view-choices.js";
import { useLaterRows } from "../later/use-later.js";
import { TitledBarLead, useRailSwitcher } from "../settings-button.js";
import { SPLIT_TAB } from "../split-route.js";
import { useOwnTab } from "../tab-route.js";
import { useTaskWindow } from "../tasks/task-windows.js";
import { useListRead } from "../tasks/use-list-read.js";
import { useTasksWorkspace } from "../tasks/use-tasks.js";
import { useWorkspaceSwitcher } from "../workspace-switcher.js";

const MORE_PLACE = {
  TASKS: "more-tasks",
  LATER: "more-later",
  AUTOMATIONS: "more-automations",
} as const;

type MorePlaceId = (typeof MORE_PLACE)[keyof typeof MORE_PLACE];

interface MorePlace {
  readonly id: MorePlaceId;
  readonly symbol: Glyph;
  readonly label: string;
  readonly count: number | undefined;
  readonly onPress: () => void;
}

const MORE_BAR = { headerLargeTitleEnabled: false, title: "" } as const;

export function MoreScreen() {
  const router = useRouter();
  const own = useOwnTab();
  const switcher = useWorkspaceSwitcher();
  const railSwitcher = useRailSwitcher(switcher);
  const workspaceId = useTasksWorkspace()?.id;
  const inboxShown = useInboxShown();
  const later = useLaterRows();
  const automations = useWorkspaceAutomations(workspaceId).rows;
  const tasksRead = useListRead();

  const tasks = useTaskWindow(
    workspaceId === undefined ? undefined : { kind: TASK_WINDOW.WORKSPACE, workspaceId },
  );

  const places = useMemo<readonly MorePlace[]>(() => {
    const pushOnOwn = (route: string) =>
      router.push(own === undefined ? iosRouteOnTab(route, undefined) : `/(${own})${route}`);

    const openLater = () =>
      router.navigate({
        pathname: iosRouteOnTab(SPLIT_TAB.INBOX, undefined),
        params: { [ACTIVITY_SCOPE_PARAM]: ACTIVITY_SCOPE.LATER },
      });

    const openTasks =
      tasksRead === LIST_READ.READING
        ? undefined
        : tasks.filter((task) => !taskFinished(task)).length;

    const openLaterCount = later?.filter((item) => item.completedAt === null).length;

    return [
      {
        id: MORE_PLACE.TASKS,
        symbol: GLYPH.TASK,
        label: IOS_PLACE_WORDS.TASKS,
        count: openTasks,
        onPress: () => pushOnOwn(SPLIT_TAB.TASKS),
      },
      ...(inboxShown
        ? [
            {
              id: MORE_PLACE.LATER,
              symbol: GLYPH.LATER,
              label: LATER_LIST_WORDS.TITLE,
              count: openLaterCount,
              onPress: openLater,
            },
          ]
        : []),
      {
        id: MORE_PLACE.AUTOMATIONS,
        symbol: GLYPH.AUTOMATION,
        label: AUTOMATION_PHONE_WORDS.TITLE,
        count: automations?.length,
        onPress: () => pushOnOwn(AUTOMATIONS_ROUTE),
      },
    ];
  }, [router, own, inboxShown, later, automations, tasks, tasksRead]);

  const byId = useMemo<ReadonlyMap<string, MorePlace>>(
    () => new Map(places.map((place) => [place.id, place])),
    [places],
  );

  return (
    <>
      <Stack.Screen options={MORE_BAR} />
      <TitledBarLead title={IOS_PLACE_WORDS.MORE} switcher={switcher} />
      <Stack.Toolbar placement="right">{railSwitcher}</Stack.Toolbar>
      <Screen>
        <RowList look={LIST_LOOK.PLAIN} barStands onSelect={(id) => byId.get(id)?.onPress()}>
          <ListSection>
            {places.map((place) => (
              <PlaceRow
                key={place.id}
                id={place.id}
                symbol={place.symbol}
                label={place.label}
                count={place.count}
              />
            ))}
          </ListSection>
        </RowList>
      </Screen>
    </>
  );
}
