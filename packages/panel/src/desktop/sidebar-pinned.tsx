/**
 * sidebar-pinned.tsx -- the sidebar's Pinned: the Managers and agents the reader pinned, in the order they dragged them to.
 *
 * Pinned is a section of its own above the reader's sections and Managers,
 * so whatever the rest list, a pin stands as it was pinned, finished or not.
 * It holds the agents the reader pinned (`taskAgentPins`), a Manager with
 * the agents working under it nested beneath, as Managers draws it, and any
 * other agent as its own row, in the one pin order (`pin-order.ts`): a pin
 * not yet dragged on top, newest pinned first. A task's own pin, and a tab's
 * pinned to the sidebar, stay kept but are drawn nowhere. An archived
 * agent's pin is drawn nowhere either. Its head is headed as every sidebar
 * group's is (`sidebarHead`), led by the pin Pin draws, and folds it, kept
 * across launches, the open agent's row still standing under the fold. A row
 * moves among the pins by a drag or Move up and Move down; while the reader
 * keeps sections it is a drop zone as a section is: a row carried in is
 * pinned where it is let go, and one carried out is unpinned and lands where
 * it is let go. It stands only while something is pinned, or, while nothing
 * is, as the place a carried row drops in: its heading over an empty slot,
 * with no fold and no count.
 */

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
import { AgentRun, SidebarAgentGroupsContext } from "./sidebar-agent-rows.js";
import { sidebarHead } from "./sidebar-fold.js";
import type { SidebarTasksControl } from "./sidebar-open.js";
import type { SidebarRunsPlace } from "./sidebar-run.js";
import { PINNED_DROP_ZONE } from "./sidebar-sections.js";

/** One agent under Pinned, and where its pin stands. */
export interface PinnedAgent {
  readonly agent: ListedAgent;
  readonly place: PinPlace;
}

/** Where a pinned agent's pin stands, which `pin-order.ts` orders the section by. */
const placeOf = (pinned: PinnedAgent): PinPlace => pinned.place;

/** The tab as Pinned reads it, with the pins' writes beside it. */
type PinnedTasks = SidebarTasksControl & Pins;

/** The unarchived agents of `pins` the list carries (`agentOf`), in the order the reader dragged them to. */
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

/** Gives each pin a drop moved its new place on the account. */
function placePins(positions: ReadonlyMap<PinnedAgent, string>, tasks: PinnedTasks): void {
  tasks.onMovePins(
    [...positions].map(([pinned, position]) => ({ agent: true, id: pinned.agent.id, position })),
  );
}

/** Pins an agent's row carried into Pinned at `at` among its pins: pinned now, and given a place there, as its neighbors are where they need one (`pinPositionsForInsert`). */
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

/** No agents, the same list each time. */
const NONE: readonly ListedAgent[] = [];

/** Pinned; see the module's head. */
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
  /** Whether the sidebar is in sight, which its rows' menus ask on. */
  inSight: boolean;
  runs: SidebarRunsPlace;
  /** Hears a row let go over a section or Managers, while the reader keeps sections, which makes Pinned a drop zone too; none while they keep none. */
  onDropOut: ((agent: ListedAgent, zone: string, at: number) => void) | undefined;
  onCarried: (carried: boolean) => void;
  /** Whether a row is carried, which an empty Pinned stands for, as the slot it lands in. */
  carried: boolean;
}): React.JSX.Element {
  const folded = folds.pinnedFolded;
  const phone = usePhoneRoom();
  const groups = useContext(SidebarAgentGroupsContext);
  const tops = pinned.map(({ agent }) => agent);
  const empty = pinned.length === 0;
  const shown = tasks.shown && inSight;
  const openId = tasks.agentView.agentId;

  // The open agent's row stands under a folded Pinned, and a Manager's whose agent the window shows.
  const standing = folded
    ? tops.filter(
        (agent) =>
          agent.id === openId ||
          agent.id === groups.shown ||
          (groups.byManager.get(agent.id) ?? NONE).some((each) => each.id === groups.shown),
      )
    : NONE;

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
