import { createContext, type ReactNode, type RefObject, useContext, useLayoutEffect } from "react";
import type { AdminView } from "../admin/routing.js";
import type { AutomationsRoute } from "../automations-route.js";
import { useHandoff } from "../handoff.js";
import { stepTitle } from "../history-titles.js";
import type { InboxRoute } from "../inbox-route.js";
import { type CopyLink, useCopyLink } from "../links-at-hand.js";
import type { WindowAt } from "../links-at-hand-model.js";
import type { ShellRoom } from "../shell-room.js";
import { useTaskListCollections } from "../task-list-collections.js";
import type { TasksControl } from "../tasks/use-tasks-tab.js";
import type { VersionHistoryRoute } from "../version-history-route.js";
import { useRoutedViews } from "../workspace-routes.js";
import { useHistoryRows } from "./history-rows.js";
import type { RoutedExits } from "./routed-exits.js";
import {
  type RoutedStanding,
  type TaskVisits,
  useHistoryMouseButtons,
  useWindowHistory,
} from "./window-history.js";

type FollowedHistory = ReturnType<typeof useWindowHistory>;

interface VisitDoors {
  readonly visitTask: RefObject<TaskVisits["onVisitTask"]>;
  readonly openTask: RefObject<TaskVisits["onOpenTask"]>;
  readonly landIn: RefObject<TaskVisits["onLandIn"]>;
}

const FollowedHistoryContext = createContext<FollowedHistory | undefined>(undefined);

const FollowedLinksContext = createContext<CopyLink | undefined>(undefined);

function followed<Value>(value: Value | undefined): Value {
  if (value === undefined)
    throw new Error("A window follower is read under WindowFollowers alone.");

  return value;
}

export function useFollowedHistory(): FollowedHistory {
  return followed(useContext(FollowedHistoryContext));
}

export function useFollowedLinks(): CopyLink {
  return followed(useContext(FollowedLinksContext));
}

export function WindowFollowers({
  known,
  gated,
  tasks,
  room,
  routed,
  settings,
  admin,
  automations,
  versionHistory,
  inbox,
  exits,
  visits,
  children,
}: {
  readonly known: boolean;
  readonly gated: boolean;
  readonly tasks: TasksControl;
  readonly room: ShellRoom;
  readonly routed: RoutedStanding | undefined;
  readonly settings: WindowAt["settings"];
  readonly admin: AdminView | undefined;
  readonly automations: AutomationsRoute;
  readonly versionHistory: VersionHistoryRoute;
  readonly inbox: InboxRoute;
  readonly exits: RoutedExits;
  readonly visits: VisitDoors;
  readonly children: ReactNode;
}): React.JSX.Element {
  const listed = useTaskListCollections();
  const copyLink = useCopyLink(tasks, settings, !gated, room, admin, routed?.place);

  useHandoff(() => (gated ? [] : copyLink.linksAt(false).map(({ link }) => link)), {
    tasks: { [Symbol.iterator]: () => listed.tasks.values() },
    workspaces: tasks.workspaces,
  });

  const routedViews = useRoutedViews();
  const historyRows = useHistoryRows();

  const history = useWindowHistory({
    known,
    link: copyLink.placed,
    title: stepTitle(routed?.place, tasks, historyRows, routedViews),
    routed,
    automations,
    versionHistory,
    inbox,
    room,
    rows: historyRows,
    tasks,
  });

  useLayoutEffect(() => {
    exits.behind = history.behind;
    visits.visitTask.current = history.onVisitTask;
    visits.openTask.current = history.onOpenTask;
    visits.landIn.current = history.onLandIn;
  });
  useHistoryMouseButtons(history);

  return (
    <FollowedHistoryContext value={history}>
      <FollowedLinksContext value={copyLink}>{children}</FollowedLinksContext>
    </FollowedHistoryContext>
  );
}
