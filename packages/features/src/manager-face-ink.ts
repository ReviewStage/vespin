/**
 * manager-face-ink.ts -- the ink a Manager's glyph face is drawn in: its color's section ink.
 *
 * A glyph face is drawn bare, as a section's glyph is, so its color names
 * one of a section glyph's inks rather than a fill. It stands apart from
 * `manager-face.ts` because the section wire reaches the agent wire, which
 * reads the face.
 */

import { MANAGER_FACE_COLOR, type ManagerFaceColor } from "./manager-face.js";
import { TASK_SECTION_ICON_COLOR, type TaskSectionIconColor } from "./task-section-wire.js";

/**
 * The ink a glyph face is drawn in: its color's section ink, `peach` read
 * as orange as its fills are, and gray as none, so it wears the text's own
 * ink, as a section's glyph without a color does.
 */
export const MANAGER_FACE_GLYPH_INK = {
  [MANAGER_FACE_COLOR.YELLOW]: TASK_SECTION_ICON_COLOR.YELLOW,
  [MANAGER_FACE_COLOR.GREEN]: TASK_SECTION_ICON_COLOR.GREEN,
  [MANAGER_FACE_COLOR.BLUE]: TASK_SECTION_ICON_COLOR.BLUE,
  [MANAGER_FACE_COLOR.PINK]: TASK_SECTION_ICON_COLOR.PINK,
  [MANAGER_FACE_COLOR.PURPLE]: TASK_SECTION_ICON_COLOR.PURPLE,
  [MANAGER_FACE_COLOR.PEACH]: TASK_SECTION_ICON_COLOR.ORANGE,
  [MANAGER_FACE_COLOR.RED]: TASK_SECTION_ICON_COLOR.RED,
  [MANAGER_FACE_COLOR.ORANGE]: TASK_SECTION_ICON_COLOR.ORANGE,
  [MANAGER_FACE_COLOR.TEAL]: TASK_SECTION_ICON_COLOR.TEAL,
  [MANAGER_FACE_COLOR.GRAY]: undefined,
} as const satisfies Record<ManagerFaceColor, TaskSectionIconColor | undefined>;
