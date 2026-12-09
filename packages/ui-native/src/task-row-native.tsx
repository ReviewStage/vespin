import { accountPictureAt, pinnedPictureUrl } from "@repo/features/account-picture";
import { GLYPH_STATE, GLYPH_STATE_WORDS } from "@repo/features/glyph-state";
import { needsYouWords } from "@repo/features/inbox-list-model";
import { pullRequestMarkState } from "@repo/features/pull-request-model";
import { TASK_AGENTS_STATUS, type TaskAgentsStatus } from "@repo/features/task-agents-model";
import { TASK_STATUS_TONE, TASK_STATUS_WORDS } from "@repo/features/task-standing-words";
import type { TaskStatus } from "@repo/features/task-wire";
import { identityLetter } from "@repo/features/workspace-tile";
import { requireNativeView } from "expo";
import type { ComponentType } from "react";
import { type NativeSyntheticEvent, PixelRatio, useColorScheme } from "react-native";
import { useScaledSize } from "./accessibility.js";
import type { font } from "./font.js";
import { GLYPH, type Glyph, glyphImage, UNASSIGNED_UNDER } from "./glyph.js";
import { PULL_REQUEST_LOOK } from "./inbox-line-model.js";
import { LETTER_SCALE, WORKING_SIDE } from "./mark-look.js";
import type { Face } from "./marks.js";
import {
  type MenuInks,
  type MenuNode,
  menuPressAt,
  menuTree,
  type RowSubmenu,
} from "./row-menu-model.js";
import { STATUS_MARK_SYMBOL } from "./status-mark-model.js";
import { STATUS_TONE, toneColor, useColors } from "./tokens/colors.js";
import { ON_IDENTITY } from "./tokens/identity-hues.js";
import {
  COUNT_INSET,
  GLYPH_GAP,
  MARK_SIZE,
  PRESS_SIZE,
  SPACE,
  SPACE_OFF_GRID,
} from "./tokens/space.js";
import { tileHue } from "./workspace-tile-model.js";

const MODULE = "NativeInteractions";

const VIEW = "TaskRowView";

const AGENTS_MARK = {
  FAILED: "failed",
  WORKING: "working",
  GLYPH: "glyph",
} as const;

type GlyphValue = { readonly asset?: string; readonly system?: string };

type AgentsMarkValue =
  | {
      readonly kind: typeof AGENTS_MARK.FAILED;
      readonly glyph: GlyphValue;
      readonly ink: string;
      readonly label: string;
    }
  | {
      readonly kind: typeof AGENTS_MARK.WORKING;
      readonly side: number;
      readonly ink: string;
      readonly label: string;
    }
  | { readonly kind: typeof AGENTS_MARK.GLYPH; readonly glyph: GlyphValue; readonly ink: string };

type PickedPlace = { readonly path: readonly number[] };

type NativeTaskRowProps = {
  readonly row: string;
  readonly onStatusPick: (event: NativeSyntheticEvent<PickedPlace>) => void;
};

const NativeTaskRow: ComponentType<NativeTaskRowProps> = requireNativeView<NativeTaskRowProps>(
  MODULE,
  VIEW,
);

type NativeTaskRowInput = {
  readonly name: string;
  readonly marked: string | undefined;
  readonly weight: NonNullable<Parameters<typeof font>[0]["weight"]>;
  readonly ink: string;
  readonly titleLines: number;
  readonly stacked: boolean;
  readonly depthPad: number;
  readonly gap: number;
  readonly leadWidth: number;
  readonly ringMark: number;
  readonly edge: number;
  readonly status: TaskStatus;
  readonly statusMenu: RowSubmenu | undefined;
  readonly inks: MenuInks;
  readonly blocked: boolean;
  readonly needsYou: number;
  readonly subTasks: { readonly finished: number; readonly total: number } | undefined;
  readonly agents: TaskAgentsStatus | undefined;
  readonly assignee: Face | undefined;
  readonly unassigned: boolean;
  readonly at: number | undefined;
  readonly taskKey: string | undefined;
  readonly endGap: number;
};

function glyphValue(glyph: Glyph): GlyphValue {
  const image = glyphImage(glyph);

  return "assetName" in image ? { asset: image.assetName } : { system: image.systemName };
}

function statusNodes(menu: RowSubmenu, inks: MenuInks): readonly MenuNode[] | undefined {
  const node = menuTree([[menu]], inks)[0]?.[0];

  return node !== undefined && "nodes" in node ? node.nodes : undefined;
}

export function NativeTaskRowHead({ input }: { readonly input: NativeTaskRowInput }) {
  const colors = useColors();
  const dark = useColorScheme() === "dark";
  const ring = useScaledSize(input.ringMark);
  const countSide = useScaledSize(MARK_SIZE.COUNT);
  const gauge = useScaledSize(MARK_SIZE.INLINE_GLYPH);
  const working = useScaledSize(WORKING_SIDE);

  const agents = ((): AgentsMarkValue | undefined => {
    const status = input.agents;

    switch (status?.kind) {
      case TASK_AGENTS_STATUS.FAILED:
        return {
          kind: AGENTS_MARK.FAILED,
          glyph: glyphValue(GLYPH.FAILED),
          ink: colors.DANGER,
          label: GLYPH_STATE_WORDS[GLYPH_STATE.FAILED],
        };
      case TASK_AGENTS_STATUS.WORKING:
        return {
          kind: AGENTS_MARK.WORKING,
          side: working,
          ink: colors.TEXT_MUTED,
          label: GLYPH_STATE_WORDS[GLYPH_STATE.WORKING],
        };
      case TASK_AGENTS_STATUS.PULL_REQUEST: {
        const pull = PULL_REQUEST_LOOK[pullRequestMarkState(status.pullRequest)];

        return {
          kind: AGENTS_MARK.GLYPH,
          glyph: glyphValue(pull.symbol),
          ink: toneColor(colors, pull.tone),
        };
      }

      case TASK_AGENTS_STATUS.NONE:
      case undefined:
        return undefined;
      default: {
        const unhandled: never = status;
        throw new Error(
          `A task's agents stand in no status a row draws: ${JSON.stringify(unhandled)}`,
        );
      }
    }
  })();

  const pinned = pinnedPictureUrl(input.assignee?.picture);

  const row = JSON.stringify({
    name: input.name,
    marked: input.marked,
    weight: input.weight,
    ink: input.ink,
    muted: colors.TEXT_MUTED,
    titleLines: input.titleLines,
    stacked: input.stacked,
    depthPad: input.depthPad,
    gap: input.gap,
    space: {
      wide: SPACE_OFF_GRID.S2_5,
      narrow: SPACE.S1,
      stackGap: SPACE_OFF_GRID.S0_5,
      spareRoom: SPACE.S5,
      end: input.endGap,
    },
    ring: {
      glyph: glyphValue(STATUS_MARK_SYMBOL[input.status]),
      ink: toneColor(colors, TASK_STATUS_TONE[input.status]),
      size: ring,
      heard: TASK_STATUS_WORDS[input.status],
      menu: input.statusMenu === undefined ? undefined : statusNodes(input.statusMenu, input.inks),
      width: input.leadWidth,
      target: Math.max(PRESS_SIZE, input.leadWidth),
      reachLeading: input.edge,
      reachTrailing: SPACE_OFF_GRID.S2_5,
    },
    blocked: input.blocked
      ? { glyph: glyphValue(GLYPH.BLOCKED_BY), ink: toneColor(colors, STATUS_TONE.NEUTRAL) }
      : undefined,
    needsYou:
      input.needsYou > 0
        ? {
            words: String(input.needsYou),
            ink: colors.ON_ACCENT,
            fill: colors.ATTENTION_FILL,
            side: countSide,
            inset: COUNT_INSET,
            label: needsYouWords(input.needsYou),
          }
        : undefined,
    subTasks:
      input.subTasks === undefined
        ? undefined
        : {
            value: input.subTasks.total > 0 ? input.subTasks.finished / input.subTasks.total : 0,
            words: `${input.subTasks.finished}/${input.subTasks.total}`,
            ring: colors.WORKING,
            side: gauge,
            gap: GLYPH_GAP.COMPACT,
          },
    agents,
    assignee:
      input.assignee === undefined
        ? undefined
        : {
            name: input.assignee.name,
            letter: identityLetter(input.assignee.name),
            fill: tileHue(input.assignee.id ?? input.assignee.name, dark),
            ink: ON_IDENTITY,
            side: MARK_SIZE.FACE,
            letterScale: LETTER_SCALE,
            photo:
              pinned === undefined
                ? undefined
                : accountPictureAt(pinned, MARK_SIZE.FACE * PixelRatio.get()),
          },
    unassigned: input.unassigned
      ? {
          under: glyphValue(UNASSIGNED_UNDER.glyph),
          underOpacity: UNASSIGNED_UNDER.opacity,
          glyph: glyphValue(GLYPH.UNASSIGNED),
          side: MARK_SIZE.FACE,
        }
      : undefined,
    at: input.at,
    taskKey: input.taskKey,
  });

  const menu = input.statusMenu;

  return (
    <NativeTaskRow
      row={row}
      onStatusPick={(event) =>
        menu === undefined
          ? undefined
          : menuPressAt([[menu]], [0, 0, ...event.nativeEvent.path])?.()
      }
    />
  );
}
