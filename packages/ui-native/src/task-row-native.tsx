// task-row-native.tsx -- a task's row content as one native view drawn from one flat value (`TaskRowView.swift`), the native rows probe's row (STAG-6494), in place of the `@expo/ui` views `TaskRow` composes. A proof, never merged as is.

import { accountPictureAt, pinnedPictureUrl } from "@repo/features/account-picture";
import { GLYPH_STATE, GLYPH_STATE_WORDS } from "@repo/features/glyph-state";
import { needsYouWords } from "@repo/features/inbox-list-model";
import { pullRequestMarkState } from "@repo/features/pull-request-model";
import { TASK_AGENTS_STATUS, type TaskAgentsStatus } from "@repo/features/task-agents-model";
import { TASK_STATUS_TONE, TASK_STATUS_WORDS } from "@repo/features/task-standing-words";
import type { TaskStatus } from "@repo/features/task-wire";
import { sinceText } from "@repo/features/time-format";
import { identityLetter } from "@repo/features/workspace-tile";
import { requireNativeView } from "expo";
import type { ComponentType } from "react";
import { type NativeSyntheticEvent, PixelRatio, useColorScheme } from "react-native";
import { useScaledSize } from "./accessibility.js";
import { GLYPH, type Glyph, glyphImage, UNASSIGNED_UNDER } from "./glyph.js";
import { PULL_REQUEST_LOOK } from "./inbox-line-model.js";
import type { NativeRowFrame } from "./list-row.js";
import {
  WORKING_CELL,
  WORKING_DOTS,
  WORKING_INSET,
  WORKING_OPACITY,
  WORKING_PITCH,
  WORKING_SIDE,
  WORKING_TRACK,
} from "./mark-look.js";
import type { Face } from "./marks.js";
import { type MenuInks, menuTree, type RowSubmenu } from "./row-menu-model.js";
import { STATUS_MARK_SYMBOL } from "./status-mark-model.js";
import { STATUS_TONE, toneColor, useColors } from "./tokens/colors.js";
import { ON_IDENTITY } from "./tokens/identity-hues.js";
import { COUNT_INSET, MARK_SIZE, SPACE } from "./tokens/space.js";
import { tileHue } from "./workspace-tile-model.js";

/** What a mark at the line's end is, as `TaskRowView.swift`'s `EndMarkKind` reads it. */
const END_MARK = {
  GLYPH: "glyph",
  COUNT: "count",
  PROGRESS: "progress",
  WORKING: "working",
  FACE: "face",
  UNASSIGNED: "unassigned",
  WORDS: "words",
} as const;

type EndMarkKind = (typeof END_MARK)[keyof typeof END_MARK];

/** A glyph as the Swift reads it: an asset catalog symbol or an SF Symbol. */
type GlyphValue = { readonly asset?: string; readonly system?: string };

/** One mark at the line's end (`EndMarkData`). */
type EndMarkValue = {
  readonly kind: EndMarkKind;
  readonly spare?: number | undefined;
  readonly glyph?: GlyphValue;
  readonly under?: GlyphValue;
  readonly underOpacity?: number;
  readonly ink?: string;
  readonly size?: number;
  readonly words?: string;
  readonly wordsInk?: string;
  readonly value?: number;
  readonly label?: string;
  readonly hidden?: boolean;
  readonly cell?: number;
  readonly cells?: readonly { readonly x: number; readonly y: number; readonly shade: number }[];
  readonly letter?: string;
  readonly photo?: string | undefined;
  readonly corner?: number;
  readonly inset?: number;
};

/** The least a target answers a press across, in points, as `StatusRing`'s does. */
const RING_TARGET = 44;

/** What a pick in the Status menu sends: the choice's place. */
interface PickedPlace {
  readonly path: readonly number[];
}

interface NativeTaskRowProps {
  readonly row: string;
  readonly frame: string;
  readonly onStatusPick: (event: NativeSyntheticEvent<PickedPlace>) => void;
  readonly onMenuPress: (event: NativeSyntheticEvent<PickedPlace>) => void;
  readonly onSwipePress: (event: NativeSyntheticEvent<PickedPlace>) => void;
}

/** The native view, the app's own interactions module's (`TaskRowView.swift`). */
const NativeTaskRow: ComponentType<NativeTaskRowProps> = requireNativeView<NativeTaskRowProps>(
  "NativeInteractions",
  "TaskRowView",
);

/** What the native row is handed, worked out by `TaskRow` as it would draw its own views. */
export type NativeTaskRowInput = {
  readonly name: string;
  readonly marked: string | undefined;
  readonly unread: boolean;
  /** The weight its name stands in while unread, its row look's (`ROW_HEAD_LOOK`). */
  readonly unreadWeight: "semibold" | "bold";
  /** Its ring's side before Dynamic Type scales it, its row look's mark. */
  readonly ringMark: number;
  readonly ink: string;
  readonly systemInk: boolean;
  readonly titleLines: number;
  readonly stacked: boolean;
  readonly depthPad: number;
  readonly lead: number;
  readonly endGap: number;
  readonly edge: number;
  readonly status: TaskStatus;
  readonly statusMenu: RowSubmenu | undefined;
  readonly inks: MenuInks;
  readonly blocked: boolean;
  /** How many of its threads wait on the reader, counted at its end; none at 0. */
  readonly needsYou: number;
  readonly subTasks: { readonly finished: number; readonly total: number } | undefined;
  readonly agents: TaskAgentsStatus | undefined;
  /** The order the lesser marks step aside in, the agents' first. */
  readonly spared: readonly ("agents" | "subTasks")[];
  readonly assignee: Face | undefined;
  readonly unassigned: boolean;
  readonly at: number | undefined;
  readonly now: number | undefined;
  readonly taskKey: string | undefined;
};

function glyphValue(glyph: Glyph): GlyphValue {
  const image = glyphImage(glyph);

  return "assetName" in image ? { asset: image.assetName } : { system: image.systemName };
}

/** The working mark's cells, placed as `WorkingMark` places them at `side`. */
function workingCells(side: number) {
  const scale = side / WORKING_SIDE;

  const at = (index: number, shade: number) => {
    const [column, row] = WORKING_TRACK[index] ?? WORKING_TRACK[0];

    return {
      x: (WORKING_INSET + column * WORKING_PITCH) * scale,
      y: (WORKING_INSET + row * WORKING_PITCH) * scale,
      shade,
    };
  };

  return {
    cell: WORKING_CELL * scale,
    cells: [
      ...WORKING_TRACK.map((_, index) => at(index, WORKING_OPACITY.TRACK)),
      ...WORKING_DOTS.map(({ restsOn, tail }) =>
        at(restsOn, tail ? WORKING_OPACITY.TAIL : WORKING_OPACITY.LEAD),
      ),
    ],
  };
}

/**
 * A task's row content as one native view: its ring and Status menu, its
 * name, and its end's marks, drawn by SwiftUI from one value rather than from
 * a view of ours per piece. Its frame, menu, preview, and swipes stay the
 * row's (`RowFrame`).
 */
export function NativeTaskRowContent({
  input,
  frame,
}: {
  readonly input: NativeTaskRowInput;
  /** The row's frame in its list, drawn on the same view (`RowFrame`'s `native`). */
  readonly frame: NativeRowFrame;
}) {
  const colors = useColors();
  const dark = useColorScheme() === "dark";
  const glyph = useScaledSize(input.ringMark);
  const countSide = useScaledSize(MARK_SIZE.COUNT);
  const progress = useScaledSize(MARK_SIZE.GLYPH - 2);
  const working = useScaledSize(WORKING_SIDE);

  const rank = (mark: "agents" | "subTasks") => {
    const at = input.spared.indexOf(mark);

    return at < 0 ? undefined : at + 1;
  };

  const agentsMark = ((): EndMarkValue | undefined => {
    const agents = input.agents;

    switch (agents?.kind) {
      case TASK_AGENTS_STATUS.FAILED:
        return {
          kind: END_MARK.GLYPH,
          glyph: glyphValue(GLYPH.FAILED),
          ink: colors.DANGER,
          label: GLYPH_STATE_WORDS[GLYPH_STATE.FAILED],
        };
      case TASK_AGENTS_STATUS.WORKING:
        return {
          kind: END_MARK.WORKING,
          size: working,
          ink: colors.TEXT_MUTED,
          label: GLYPH_STATE_WORDS[GLYPH_STATE.WORKING],
          ...workingCells(working),
        };
      case TASK_AGENTS_STATUS.PULL_REQUEST: {
        const pull = PULL_REQUEST_LOOK[pullRequestMarkState(agents.pullRequest)];

        return {
          kind: END_MARK.GLYPH,
          glyph: glyphValue(pull.symbol),
          ink: toneColor(colors, pull.tone),
          hidden: true,
        };
      }

      default:
        return undefined;
    }
  })();

  const pinned = pinnedPictureUrl(input.assignee?.picture);

  const end: readonly (EndMarkValue | undefined)[] = [
    input.blocked
      ? {
          kind: END_MARK.GLYPH,
          glyph: glyphValue(GLYPH.BLOCKED_BY),
          ink: toneColor(colors, STATUS_TONE.NEUTRAL),
          hidden: true,
        }
      : undefined,
    input.needsYou > 0
      ? {
          kind: END_MARK.COUNT,
          words: String(input.needsYou),
          wordsInk: colors.ON_ACCENT,
          ink: colors.ATTENTION_FILL,
          size: countSide,
          inset: COUNT_INSET,
          label: needsYouWords(input.needsYou),
        }
      : undefined,
    input.subTasks === undefined
      ? undefined
      : {
          kind: END_MARK.PROGRESS,
          spare: rank("subTasks"),
          size: progress,
          value: input.subTasks.total > 0 ? input.subTasks.finished / input.subTasks.total : 0,
          ink: colors.WORKING,
          words: `${input.subTasks.finished}/${input.subTasks.total}`,
          wordsInk: colors.TEXT_MUTED,
        },
    agentsMark === undefined ? undefined : { ...agentsMark, spare: rank("agents") },
    input.assignee === undefined
      ? undefined
      : {
          kind: END_MARK.FACE,
          size: MARK_SIZE.FACE,
          letter: identityLetter(input.assignee.name),
          ink: tileHue(input.assignee.id ?? input.assignee.name, dark),
          wordsInk: ON_IDENTITY,
          photo:
            pinned === undefined
              ? undefined
              : accountPictureAt(pinned, MARK_SIZE.FACE * PixelRatio.get()),
          corner: MARK_SIZE.FACE / 2,
          label: input.assignee.name,
        },
    input.unassigned
      ? {
          kind: END_MARK.UNASSIGNED,
          size: MARK_SIZE.FACE,
          under: glyphValue(UNASSIGNED_UNDER.glyph),
          underOpacity: UNASSIGNED_UNDER.opacity,
          glyph: glyphValue(GLYPH.UNASSIGNED),
          ink: colors.TEXT_MUTED,
        }
      : undefined,
    input.at === undefined
      ? undefined
      : {
          kind: END_MARK.WORDS,
          words: sinceText(input.at, input.now ?? Date.now()),
          ink: colors.TEXT_MUTED,
        },
    input.taskKey === undefined
      ? undefined
      : { kind: END_MARK.WORDS, words: input.taskKey, ink: colors.TEXT_MUTED },
  ];

  // Note that the Status menu's choices are the nodes the row's long press menu builds for the same submenu, so the ring's menu reads as that one does.
  const statusNodes =
    input.statusMenu === undefined ? undefined : menuTree([[input.statusMenu]], input.inks)[0]?.[0];

  const row = JSON.stringify({
    name: input.name,
    marked: input.marked,
    unread: input.unread,
    weight: input.unread ? input.unreadWeight : "regular",
    ink: input.ink,
    systemInk: input.systemInk,
    titleLines: input.titleLines,
    stacked: input.stacked,
    depthPad: input.depthPad,
    leadWidth: input.lead,
    rowGap: SPACE.ROW,
    endGap: input.endGap,
    ring: {
      glyph: glyphValue(STATUS_MARK_SYMBOL[input.status]),
      ink: toneColor(colors, TASK_STATUS_TONE[input.status]),
      size: glyph,
      heard: TASK_STATUS_WORDS[input.status],
      menu: statusNodes !== undefined && "nodes" in statusNodes ? statusNodes.nodes : undefined,
      width: input.lead,
      target: Math.max(RING_TARGET, input.lead),
      reachLeading: input.edge,
      reachTrailing: SPACE.ROW,
    },
    end: end.filter((mark) => mark !== undefined),
  });

  const pick = (path: readonly number[]) => {
    const at = path[0];

    if (at === undefined) return;
    input.statusMenu?.choices[at]?.onPress();
  };

  return (
    <NativeTaskRow
      row={row}
      frame={frame.frame}
      onStatusPick={(event) => pick(event.nativeEvent.path)}
      onMenuPress={(event) => frame.onMenuPress(event.nativeEvent.path)}
      onSwipePress={(event) => frame.onSwipePress(event.nativeEvent.path)}
    />
  );
}
