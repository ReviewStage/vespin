import type { PageLine, PagePlace } from "@repo/features/page-wire";
import {
  RowHint,
  RowHintOptions,
  TASK_ROW_CELL,
  TaskRow,
  type TaskRowCell,
  TaskRowGlyph,
  Time,
} from "@repo/ui";
import { TAB_KIND, tabLook } from "../tasks/tab-look.js";
import { type MenuAction, rowMenu } from "./action-menu.js";
import { tabCard } from "./tab-card.js";
import { type ChosenRows, chosenRowMenu } from "./tasks-selection.js";

export const PAGE_ROW_CELLS = [
  TASK_ROW_CELL.STATUS,
  TASK_ROW_CELL.UPDATED,
] as const satisfies readonly TaskRowCell[];

const PAGE_THING = "Page";

export function PageListRow({
  page,
  place,
  links,
  shown,
  chosen,
  more,
  onOpen,
  onOpenInTab,
}: {
  page: PageLine;
  place: PagePlace;
  links: readonly MenuAction[];
  shown: boolean;
  chosen: ChosenRows | undefined;
  more?: boolean | undefined;
  onOpen: () => void;
  onOpenInTab?: (() => void) | undefined;
}): React.JSX.Element {
  const { icon, label } = tabLook({ kind: TAB_KIND.PAGE, title: page.title });
  const card = tabCard({ kind: TAB_KIND.PAGE, place, pageId: page.id, name: page.title, page });

  const row = (
    <TaskRow
      taskId={page.id}
      name={label}
      cells={PAGE_ROW_CELLS}
      content={{
        [TASK_ROW_CELL.STATUS]: <TaskRowGlyph>{icon}</TaskRowGlyph>,
        [TASK_ROW_CELL.UPDATED]: <Time at={page.at} hint={false} />,
      }}
      menu={
        chosen !== undefined
          ? chosenRowMenu(PAGE_THING, chosen, shown)
          : links.length === 0
            ? undefined
            : rowMenu(PAGE_THING, [links], shown, true)
      }
      more={more}
      hint={card === null ? undefined : { Hint: RowHint, label }}
      onOpen={onOpen}
      onOpenInTab={onOpenInTab}
    />
  );

  return card === null ? row : <RowHintOptions card={card}>{row}</RowHintOptions>;
}
