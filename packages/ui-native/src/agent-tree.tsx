import type { TaskSectionIconColor } from "@repo/features/task-section-wire";
import type { ComponentProps, ReactElement } from "react";
import {
  type AgentTreeFold,
  type AgentTreeLine,
  type AgentTreeTop,
  agentTreeLines,
} from "./agent-tree-model.js";
import type { Glyph } from "./glyph.js";
import { type LongPressGroup, ROW_HEAD_LOOK, TaskRowLookContext } from "./list-row.js";
import { ListSection, PartedSections, RowForEach, SECTION_LOOK } from "./row-list.js";
import { LEAD_COLUMN } from "./tokens/space.js";

export type { AgentTreeFold, AgentTreeTop };

export type AgentTreeGroup<Agent> = {
  readonly key: string;
  readonly title?: string | undefined;
  readonly glyph?: Glyph | undefined;
  readonly glyphColor?: TaskSectionIconColor | undefined;
  readonly emoji?: string | undefined;
  readonly folded: boolean;
  readonly onFold: (folded: boolean) => void;
  readonly add?: ComponentProps<typeof ListSection>["add"];
  readonly options?: ComponentProps<typeof ListSection>["options"];
  readonly menu?: readonly LongPressGroup[] | undefined;
  readonly tops: readonly AgentTreeTop<Agent>[];
};

export type AgentTreeNest = { readonly depth: number; readonly fold: AgentTreeFold | undefined };

type AgentRowDraw<Agent> = (agent: Agent, nest: AgentTreeNest) => ReactElement;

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
              count={headed ? group.tops.length : undefined}
              foldable={headed && group.tops.length > 0}
              folded={group.folded}
              onFold={group.onFold}
              add={group.add}
              options={group.options}
              menu={group.menu}
            >
              <RowForEach
                data={agentTreeLines(group.tops)}
                keyOf={(line: AgentTreeLine<Agent>) => keyOf(line.agent)}
              >
                {(line) => row(line.agent, { depth: line.depth, fold: line.fold })}
              </RowForEach>
            </ListSection>
          );
        })}
      </PartedSections>
    </TaskRowLookContext>
  );
}
