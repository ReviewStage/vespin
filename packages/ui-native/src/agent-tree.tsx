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
import type { LongPressGroup } from "./list-row.js";
import { FabricHomeSections, FabricListSection, FabricRowForEach } from "./list-section.js";
import { HomeSections, ListSection, RowForEach } from "./row-list.js";
import { RowApartContext } from "./row-open.js";
import { SECTION_LOOK, type SectionOptions } from "./section-look.js";
import type { BarMenu } from "./split-view.js";
import { LINK_ROW_TONE, LinkRow } from "./task-rows.js";
import { LEAD_COLUMN } from "./tokens/space.js";

export type { AgentTreeFold, AgentTreeTop };

type AgentTreeAct = {
  readonly label: string;
  readonly symbol: Glyph;
  readonly onPress: () => void;
};

export type AgentTreeGroup<Agent, Options = BarMenu> = {
  readonly key: string;
  readonly title?: string | undefined;
  readonly glyph?: Glyph | undefined;
  readonly glyphColor?: TaskSectionIconColor | undefined;
  readonly emoji?: string | undefined;
  readonly folded: boolean;
  readonly onFold: (folded: boolean) => void;
  readonly add?: ComponentProps<typeof ListSection>["add"];
  readonly options?: Options | undefined;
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

type AgentTreeProps<Agent, Options> = {
  readonly groups: readonly AgentTreeGroup<Agent, Options>[];
  readonly keyOf: (agent: Agent) => string;
  readonly row: AgentRowDraw<Agent>;
};

function sectionOf<Agent, Options>(group: AgentTreeGroup<Agent, Options>) {
  const headed = group.title !== undefined;

  return {
    title: group.title,
    glyph: group.glyph,
    glyphColor: group.glyphColor,
    emoji: group.emoji,
    leadColumn: LEAD_COLUMN.TASK,
    look: SECTION_LOOK.HOME,
    count: headed ? group.tops.length : undefined,
    foldable: headed && group.tops.length > 0,
    folded: group.folded,
    onFold: group.onFold,
    add: group.add,
    options: group.options,
    menu: group.menu,
  };
}

function linesOf<Agent, Options>(
  group: AgentTreeGroup<Agent, Options>,
  index: number,
  { keyOf, row }: Pick<AgentTreeProps<Agent, Options>, "keyOf" | "row">,
) {
  const data = agentTreeLines(group.tops);
  const apart = index > 0 && group.title === undefined ? data[0] : undefined;

  return {
    data,
    keyOf: (line: AgentTreeLine<Agent>) => keyOf(line.agent),
    children: (line: AgentTreeLine<Agent>) => (
      <RowApartContext value={line === apart}>
        {row(line.agent, { depth: line.depth, fold: line.fold, lineage: line.lineage })}
      </RowApartContext>
    ),
  };
}

function actOf<Agent, Options>({ act }: AgentTreeGroup<Agent, Options>) {
  return act === undefined ? null : <LinkRow {...act} tone={LINK_ROW_TONE.QUIET} />;
}

export function AgentTree<Agent>({ groups, ...lines }: AgentTreeProps<Agent, BarMenu>) {
  return (
    <HomeSections>
      {groups.map((group, index) => (
        <ListSection key={group.key} {...sectionOf(group)}>
          <RowForEach {...linesOf(group, index, lines)} />
          {actOf(group)}
        </ListSection>
      ))}
    </HomeSections>
  );
}

export function agentTreeSections<Agent>({
  groups,
  ...lines
}: AgentTreeProps<Agent, SectionOptions>): ReactElement {
  return (
    <FabricHomeSections>
      {groups.map((group, index) => (
        <FabricListSection key={group.key} {...sectionOf(group)}>
          <FabricRowForEach {...linesOf(group, index, lines)} />
          {actOf(group)}
        </FabricListSection>
      ))}
    </FabricHomeSections>
  );
}
