import { Predicate } from "effect";
import { createContext, useContext } from "react";
import { useAccessibilitySize, useScaledSize } from "./accessibility.js";
import type { RowQuestion } from "./asks.js";
import { GLYPH } from "./glyph.js";
import type { RowDrop } from "./interactions.js";
import {
  type LongPressGroup,
  ROW_ACTION_TONE,
  type RowAction,
  type RowActionTone,
  type RowSwipe,
} from "./row-menu-model.js";
import { RowGroupedContext, RowSystemLookContext } from "./row-open.js";
import type { RowPreview } from "./row-preview-model.js";
import {
  LAYOUT_SIZE,
  LEAD_COLUMN,
  type LeadColumn,
  MARK_SIZE,
  ROW_INSET,
  SPACE_OFF_GRID,
} from "./tokens/space.js";
import { SYSTEM_COLOR, type SystemColor } from "./tokens/swipe-colors.js";

const ROW_LINES = {
  STANDARD: { title: 1, line: 1, wrapped: 2 },
  ACCESSIBILITY: { title: 3, line: 2, wrapped: 4 },
} as const;

export function useRowLines(): (typeof ROW_LINES)[keyof typeof ROW_LINES] {
  return useAccessibilitySize() ? ROW_LINES.ACCESSIBILITY : ROW_LINES.STANDARD;
}

export const ROW_HEAD_LOOK = {
  LIST: {
    column: LEAD_COLUMN.ROW,
    mark: MARK_SIZE.GLYPH,
    vertical: ROW_INSET.VERTICAL,
    gap: SPACE_OFF_GRID.S2_5,
    nest: undefined,
    rule: true,
    sidebarVertical: undefined,
  },
  HOME: {
    column: LEAD_COLUMN.TASK,
    mark: MARK_SIZE.ROW_MARK,
    vertical: ROW_INSET.MARKED_VERTICAL,
    gap: SPACE_OFF_GRID.S2_5,
    nest: undefined,
    rule: true,
    sidebarVertical: undefined,
  },
  AGENTS: {
    column: LEAD_COLUMN.TASK,
    mark: MARK_SIZE.ROW_MARK,
    vertical: LAYOUT_SIZE.HOME_ROW.VERTICAL,
    gap: LAYOUT_SIZE.HOME_ROW.GAP,
    nest: LAYOUT_SIZE.HOME_ROW.NEST,
    rule: false,
    sidebarVertical: LAYOUT_SIZE.HOME_ROW.VERTICAL,
  },
  RECIPIENT: {
    column: LEAD_COLUMN.RECIPIENT,
    mark: MARK_SIZE.MESSAGE_FACE,
    vertical: 0,
    gap: SPACE_OFF_GRID.S2_5,
    nest: undefined,
    rule: true,
    sidebarVertical: undefined,
  },
} as const satisfies Record<
  string,
  {
    readonly column: LeadColumn;
    readonly mark: number;
    readonly vertical: number;
    readonly gap: number;
    readonly nest: number | undefined;
    readonly rule: boolean;
    readonly sidebarVertical: number | undefined;
  }
>;

export type RowHeadLook = (typeof ROW_HEAD_LOOK)[keyof typeof ROW_HEAD_LOOK];

export const TaskRowLookContext = createContext<RowHeadLook>(ROW_HEAD_LOOK.HOME);

export function useOnHomeColumn(): boolean {
  const look = useContext(TaskRowLookContext);
  const grouped = useContext(RowGroupedContext);
  const system = useContext(RowSystemLookContext);

  return look === ROW_HEAD_LOOK.AGENTS && !grouped && !system;
}

export const ROW_TEST_ID = {
  THREAD: "inbox-row",
  TASK: "task-row",
  PLACE: "place-row",
  LATER: "later-row",
  DRAFT: "draft-row",
  UNSENT: "unsent-row",
  SENT: "sent-row",
} as const;

export type RowTestId = (typeof ROW_TEST_ID)[keyof typeof ROW_TEST_ID];

const HEARD_PART = ", ";

export type RowHeard = {
  readonly label: string;
  readonly value: readonly (string | undefined | false)[];
};

export function heardValue(value: RowHeard["value"]): string {
  return value
    .filter((part): part is string => Predicate.isString(part) && part !== "")
    .join(HEARD_PART);
}

export type RowActs = {
  readonly heard?: RowHeard | undefined;
  readonly trailingActions?: readonly RowSwipe[] | undefined;
  readonly leadingActions?: readonly RowSwipe[] | undefined;
  readonly menu?: readonly LongPressGroup[] | undefined;
  readonly preview?: RowPreview | undefined;
  readonly link?: string | undefined;
  readonly question?: RowQuestion | undefined;
  readonly onDrop?: ((drop: RowDrop) => void) | undefined;
};

export type RowFold = { readonly open: boolean; readonly onToggle: () => void };

export type FoldWords = { readonly show: string; readonly hide: string };

export function foldActions(fold: RowFold | undefined, words: FoldWords): readonly RowAction[] {
  if (fold === undefined) return [];

  return [
    {
      label: fold.open ? words.hide : words.show,
      symbol: fold.open ? GLYPH.UNFOLDED : GLYPH.FOLDED,
      tone: ROW_ACTION_TONE.NEUTRAL,
      onPress: fold.onToggle,
    },
  ];
}

export function useNestColumn(look: RowHeadLook = ROW_HEAD_LOOK.LIST): number {
  const column = useScaledSize(look.column.width) + look.gap;
  const nest = useScaledSize(look.nest ?? 0);

  return look.nest === undefined ? column : nest;
}

export const SWIPE_FILL = {
  [ROW_ACTION_TONE.NEUTRAL]: SYSTEM_COLOR.GRAY,
  [ROW_ACTION_TONE.DESTRUCTIVE]: SYSTEM_COLOR.RED,
  [ROW_ACTION_TONE.READ]: SYSTEM_COLOR.BLUE,
  [ROW_ACTION_TONE.REMIND]: SYSTEM_COLOR.PURPLE,
  [ROW_ACTION_TONE.DONE]: SYSTEM_COLOR.GREEN,
  [ROW_ACTION_TONE.PIN]: SYSTEM_COLOR.ORANGE,
  [ROW_ACTION_TONE.ARCHIVE]: SYSTEM_COLOR.PURPLE,
} as const satisfies Record<RowActionTone, SystemColor>;

export const FOLD_HEARD = { OPEN: "Expanded", SHUT: "Collapsed" } as const;

export const FOLD_HINT = "Shows or hides the rows it holds";

export const FOLD_TURN = { OPEN: 0, FOLDED: -90 } as const;
