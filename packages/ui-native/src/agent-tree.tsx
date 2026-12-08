import type { TaskSectionIconColor } from "@repo/features/task-section-wire";
import { type ComponentProps, Fragment, type ReactElement } from "react";
import type { Glyph } from "./glyph.js";
import {
  type FoldWords,
  type LongPressGroup,
  ROW_HEAD_LOOK,
  RowDisclosure,
  type RowFold,
  TaskRowLookContext,
} from "./list-row.js";
import { ListSection, PartedSections, RowForEach, SECTION_LOOK } from "./row-list.js";
import { LEAD_COLUMN } from "./tokens/space.js";

export const AGENTS_FOLD: FoldWords = { show: "Show agents", hide: "Hide agents" };

export type AgentTreeTop<Agent> = {
  readonly agent: Agent;
  readonly nested: readonly Agent[];
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
};

export type AgentTreeGroup<Agent> = {
  readonly key: string;
  readonly title?: string | undefined;
  readonly glyph?: Glyph | undefined;
  readonly glyphColor?: TaskSectionIconColor | undefined;
  readonly emoji?: string | undefined;
  readonly folded: boolean;
  readonly onFold: (folded: boolean) => void;
  readonly add?: ComponentProps<typeof ListSection>["add"];
  readonly menu?: readonly LongPressGroup[] | undefined;
  readonly tops: readonly AgentTreeTop<Agent>[];
};

type AgentRowDraw<Agent> = (agent: Agent, fold: RowFold | undefined) => ReactElement;

function AgentTreeRows<Agent>({
  top,
  keyOf,
  row,
}: {
  readonly top: AgentTreeTop<Agent>;
  readonly keyOf: (agent: Agent) => string;
  readonly row: AgentRowDraw<Agent>;
}) {
  if (top.nested.length === 0) return row(top.agent, undefined);
  const fold = { open: top.open, onToggle: () => top.onOpenChange(!top.open) };

  return (
    <RowDisclosure
      open={top.open}
      onOpenChange={top.onOpenChange}
      label={row(top.agent, fold)}
      sidebarVertical={ROW_HEAD_LOOK.AGENTS.sidebarVertical}
    >
      {top.nested.map((agent) => (
        <Fragment key={keyOf(agent)}>{row(agent, undefined)}</Fragment>
      ))}
    </RowDisclosure>
  );
}

export function AgentTree<Agent>({
  groups,
  keyOf,
  row,
}: {
  readonly groups: readonly AgentTreeGroup<Agent>[];
  readonly keyOf: (agent: Agent) => string;
  readonly row: AgentRowDraw<Agent>;
}) {
  return (
    <TaskRowLookContext value={ROW_HEAD_LOOK.AGENTS}>
      <PartedSections>
        {groups.map((group) => {
          const count = group.tops.length;
          const headed = group.title !== undefined;

          return (
            <ListSection
              key={group.key}
              title={group.title}
              glyph={group.glyph}
              glyphColor={group.glyphColor}
              emoji={group.emoji}
              leadColumn={LEAD_COLUMN.TASK}
              look={SECTION_LOOK.HOME}
              count={headed ? count : undefined}
              foldable={headed && count > 0}
              folded={group.folded}
              onFold={group.onFold}
              add={group.add}
              menu={group.menu}
            >
              <RowForEach data={group.tops} keyOf={(top) => keyOf(top.agent)}>
                {(top) => <AgentTreeRows top={top} keyOf={keyOf} row={row} />}
              </RowForEach>
            </ListSection>
          );
        })}
      </PartedSections>
    </TaskRowLookContext>
  );
}
