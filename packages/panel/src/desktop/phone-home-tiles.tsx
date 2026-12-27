import { CATCH_UP_WORDS } from "@repo/features/catch-up-model";
import { ENTITY_KIND } from "@repo/features/entity-kind";
import { HOME_TILE, type HomeTile, homeTiles } from "@repo/features/home-groups-model";
import { heldValue, standingHolds } from "@repo/host/held-read";
import { openTaskCount } from "@repo/host/open-task-count";
import { type CountTile, CountTiles } from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { useMemo, useSyncExternalStore } from "react";
import { EntityGlyph } from "../entities/entity-glyph.js";
import { AUTOMATIONS_WORDS, DRAFTS_AND_SENT_WORDS, HOME_WORDS } from "../history-titles.js";
import { automationsQuery, useHeld } from "../live-reads.js";
import { useTaskListCollections } from "../task-list-collections.js";
import { useCatchUpCount } from "./places-waiting.js";
import type { SidebarTasksControl } from "./sidebar-open.js";
import { useWorkspaceDrafts } from "./workspace-drafts.js";

const TASKS_WORDS = "Tasks";

interface TileDoors {
  readonly onInbox: () => void;
  readonly onDrafts: () => void;
  readonly onAutomations: () => void;
  readonly onBoard: () => void;
}

function tileShown({ kind, count }: HomeTile, doors: TileDoors): CountTile {
  switch (kind) {
    case HOME_TILE.CATCH_UP:
      return {
        key: kind,
        icon: <GLYPH.CATCH_UP />,
        label: CATCH_UP_WORDS.TITLE,
        count,
        accent: count !== undefined && count > 0,
        onPress: doors.onInbox,
      };
    case HOME_TILE.DRAFTS:
      return {
        key: kind,
        icon: <GLYPH.DRAFTS_AND_SENT />,
        label: DRAFTS_AND_SENT_WORDS,
        count,
        onPress: doors.onDrafts,
      };
    case HOME_TILE.AUTOMATIONS:
      return {
        key: kind,
        icon: <EntityGlyph kind={ENTITY_KIND.AUTOMATIONS} />,
        label: AUTOMATIONS_WORDS,
        count,
        onPress: doors.onAutomations,
      };
    case HOME_TILE.TASKS:
      return {
        key: kind,
        icon: <EntityGlyph kind={ENTITY_KIND.BOARD} />,
        label: TASKS_WORDS,
        count,
        onPress: doors.onBoard,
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

export function PhoneHomeTiles({
  tasks,
  doors,
}: {
  tasks: SidebarTasksControl;
  doors: TileDoors;
}): React.JSX.Element {
  const workspaceId = tasks.workspace?.id;
  const catchUp = useCatchUpCount(tasks);
  const drafts = useWorkspaceDrafts(workspaceId).length;
  const automations = heldValue(useHeld(automationsQuery(workspaceId)));
  const openTasks = useOpenTaskCount(workspaceId);

  const listed = workspaceId !== undefined && (tasks.listKept || standingHolds(tasks.listStanding));

  const tiles = homeTiles({
    catchUp,
    drafts: listed ? drafts : undefined,
    automations,
    tasks: listed ? openTasks : undefined,
  });

  return (
    <div className="-mx-column-inset">
      <CountTiles label={HOME_WORDS} tiles={tiles.map((tile) => tileShown(tile, doors))} />
    </div>
  );
}
