import type { ListedAgent } from "@repo/features/agent-wire";
import {
  inPinOrder,
  type PinPlace,
  pinPositionsForInsert,
  pinPositionsForMove,
} from "@repo/features/pin-order";
import type { TaskAgentPin } from "@repo/features/task-wire";
import { TERM } from "@repo/features/words";
import { DropSlot, GroupHeader } from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { ReplayMask } from "@repo/ui/session-replay-marks";
import { useContext } from "react";
import { usePhoneRoom } from "../stage-room.js";
import type { Pins } from "../tasks/use-pin-writes.js";
import type { FoldedGroups } from "./folded-groups.js";
import { AgentRun, SidebarAgentGroupsContext, standsUnderFold } from "./sidebar-agent-rows.js";
import { sidebarHead } from "./sidebar-fold.js";
import type { SidebarTasksControl } from "./sidebar-open.js";
import type { SidebarRunsPlace } from "./sidebar-run.js";
import { PINNED_DROP_ZONE } from "./sidebar-sections.js";

export interface PinnedAgent {
  readonly agent: ListedAgent;
  readonly place: PinPlace;
}

const placeOf = (pinned: PinnedAgent): PinPlace => pinned.place;

type PinnedTasks = SidebarTasksControl & Pins;

export function pinnedAgentsOf(
  pins: readonly TaskAgentPin[],
  agentOf: (agentId: string) => ListedAgent | undefined,
): PinnedAgent[] {
  const pinned = pins.flatMap((pin): PinnedAgent[] => {
    const agent = agentOf(pin.agentId);

    return agent === undefined || agent.archivedAt !== undefined
      ? []
      : [{ agent, place: { position: pin.pinPosition, at: pin.pinnedAt } }];
  });

  return inPinOrder(pinned, placeOf);
}

function placePins(positions: ReadonlyMap<PinnedAgent, string>, tasks: PinnedTasks): void {
  tasks.onMovePins(
    [...positions].map(([pinned, position]) => ({ agent: true, id: pinned.agent.id, position })),
  );
}

export function pinAgentAt(
  pinned: readonly PinnedAgent[],
  agent: ListedAgent,
  at: number,
  tasks: PinnedTasks,
): void {
  const moving: PinnedAgent = { agent, place: { at: Date.now() } };
  tasks.onPinAgent(agent.id, true);
  placePins(pinPositionsForInsert(pinned, moving, at, placeOf), tasks);
}

const NONE: readonly ListedAgent[] = [];

export function PinnedSection({
  pinned,
  tasks,
  folds,
  inSight,
  runs,
  onDropOut,
  onCarried,
  carried,
}: {
  pinned: readonly PinnedAgent[];
  tasks: PinnedTasks;
  folds: FoldedGroups;
  inSight: boolean;
  runs: SidebarRunsPlace;
  onDropOut: ((agent: ListedAgent, zone: string, at: number) => void) | undefined;
  onCarried: (carried: boolean) => void;
  carried: boolean;
}): React.JSX.Element {
  const folded = folds.pinnedFolded;
  const phone = usePhoneRoom();
  const groups = useContext(SidebarAgentGroupsContext);
  const tops = pinned.map(({ agent }) => agent);
  const empty = pinned.length === 0;
  const shown = tasks.shown && inSight;

  const standing = folded ? tops.filter((agent) => standsUnderFold(agent, groups)) : NONE;

  const move = (from: number, to: number) =>
    placePins(pinPositionsForMove(pinned, from, to, placeOf), tasks);

  const rows = (drawn: readonly ListedAgent[], movable: boolean) => (
    <ReplayMask>
      <AgentRun
        tops={drawn}
        tasks={tasks}
        shown={shown}
        runs={runs}
        drops={movable && onDropOut !== undefined}
        onMove={movable ? move : undefined}
        onDropOut={onDropOut}
        onCarried={onCarried}
        folded={!movable}
      />
    </ReplayMask>
  );

  return (
    <nav
      className="sidebar-group"
      aria-label="Pinned"
      data-row-drop={onDropOut === undefined ? undefined : PINNED_DROP_ZONE}
    >
      <GroupHeader
        {...sidebarHead(
          empty
            ? undefined
            : {
                folded,
                onToggle: folds.togglePinned,
                count: pinned.length,
                noun: TERM.AGENT,
              },
          phone,
        )}
        glyph={<GLYPH.PIN />}
        label="Pinned"
        standing={standing.length === 0 ? undefined : rows(standing, false)}
      >
        {empty ? carried && <DropSlot /> : rows(tops, true)}
      </GroupHeader>
    </nav>
  );
}
