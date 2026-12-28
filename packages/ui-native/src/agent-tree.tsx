import type { TaskSectionIconColor } from "@repo/features/task-section-wire";
import type { ComponentProps, ReactElement } from "react";
import {
  type AgentTreeFold,
  type AgentTreeLine,
  type AgentTreeTop,
  agentTreeLines,
  type RowLineage,
} from "./agent-tree-model.js";
import type { Glyph } from "./glyph.js";
import { HomeSections, ListSection, RowForEach } from "./list-section.js";
import type { LongPressGroup } from "./row-menu-model.js";
import { RowApartContext } from "./row-open.js";
import { SECTION_LOOK } from "./section-look.js";
import { LINK_ROW_TONE, LinkRow } from "./task-rows.js";
import { LEAD_COLUMN } from "./tokens/space.js";

export type { AgentTreeFold, AgentTreeTop };

type AgentTreeAct = {
  readonly label: string;
  readonly symbol: Glyph;
  readonly onPress: () => void;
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
  readonly options?: ComponentProps<typeof ListSection>["options"];
  readonly menu?: readonly LongPressGroup[] | undefined;
  readonly tops: readonly AgentTreeTop<Agent>[];
  readonly act?: AgentTreeAct | undefined;
};

export type AgentTreeNest = {
  readonly depth: number;
  readonly fold: AgentTreeFold | undefined;
  readonly lineage: RowLineage | undefined;
};

type AgentRowDraw<Agent> = (agent: Agent, nest: AgentTreeNest) => ReactElement;

export function agentTreeSections<Agent>({
  groups,
  keyOf,
  row,
}: {
  readonly groups: readonly AgentTreeGroup<Agent>[];
  readonly keyOf: (agent: Agent) => string;
  readonly row: AgentRowDraw<Agent>;
}): ReactElement {
  return (
    <HomeSections>
      {groups.map((group, index) => {
        const headed = group.title !== undefined;
        const lines = agentTreeLines(group.tops);
        const apart = index > 0 && !headed ? lines[0] : undefined;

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
            <RowForEach data={lines} keyOf={(line: AgentTreeLine<Agent>) => keyOf(line.agent)}>
              {(line) => (
                <RowApartContext value={line === apart}>
                  {row(line.agent, { depth: line.depth, fold: line.fold, lineage: line.lineage })}
                </RowApartContext>
              )}
            </RowForEach>
            {group.act === undefined ? null : <LinkRow {...group.act} tone={LINK_ROW_TONE.QUIET} />}
          </ListSection>
        );
      })}
    </HomeSections>
  );
}
