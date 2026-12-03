import {
  TASK_SECTION_ICON_COLOR,
  TASK_SECTION_ICON_KIND,
  type TaskSectionIcon,
  type TaskSectionIconColor,
} from "@repo/features/task-section-wire";
import { FILE_ICON_INK } from "./tokens/file-icon-inks.js";

const FILE_ICON_OF = {
  [TASK_SECTION_ICON_COLOR.RED]: "RED",
  [TASK_SECTION_ICON_COLOR.ORANGE]: "ORANGE",
  [TASK_SECTION_ICON_COLOR.YELLOW]: "YELLOW",
  [TASK_SECTION_ICON_COLOR.GREEN]: "GREEN",
  [TASK_SECTION_ICON_COLOR.TEAL]: "TEAL",
  [TASK_SECTION_ICON_COLOR.BLUE]: "BLUE",
  [TASK_SECTION_ICON_COLOR.PURPLE]: "PURPLE",
  [TASK_SECTION_ICON_COLOR.PINK]: "PINK",
} as const satisfies Record<TaskSectionIconColor, keyof typeof FILE_ICON_INK.LIGHT>;

export function sectionInk(color: TaskSectionIconColor, dark: boolean): string {
  return (dark ? FILE_ICON_INK.DARK : FILE_ICON_INK.LIGHT)[FILE_ICON_OF[color]];
}

export function sectionGlyphColor(
  icon: TaskSectionIcon | undefined,
): TaskSectionIconColor | undefined {
  return icon?.kind === TASK_SECTION_ICON_KIND.GLYPH ? icon.color : undefined;
}
