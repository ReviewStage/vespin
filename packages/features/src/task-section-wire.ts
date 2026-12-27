import {
  isIconColor,
  type LooseTaskSectionIcon,
  TASK_SECTION_BOUNDS,
  TASK_SECTION_ICON_KIND,
  type TaskSectionIcon,
} from "@repo/wire/task-sections";

export {
  type AgentSectionEntry,
  agentSectionEntrySchema,
  type LooseTaskSectionIcon,
  looseTaskSectionIconSchema,
  TASK_SECTION_BOUNDS,
  TASK_SECTION_GLYPH,
  TASK_SECTION_ICON_COLOR,
  TASK_SECTION_ICON_KIND,
  TASK_SECTION_WRITE,
  type TaskSection,
  type TaskSectionEntry,
  type TaskSectionGlyph,
  type TaskSectionIcon,
  type TaskSectionIconColor,
  type TaskSections,
  type TaskSectionsWritten,
  type TaskSectionWrite,
  taskSectionEntrySchema,
  taskSectionIconReadSchema,
  taskSectionIconSchema,
  taskSectionSchema,
  taskSectionsAnswerSchema,
  taskSectionsWrittenSchema,
  taskSectionTitleSchema,
  taskSectionWriteSchema,
} from "@repo/wire/task-sections";

export function sectionsAtCap(held: number): boolean {
  return held >= TASK_SECTION_BOUNDS.MAX_SECTIONS;
}

export function knownTaskSectionIcon(icon: LooseTaskSectionIcon): TaskSectionIcon {
  if (icon.kind === TASK_SECTION_ICON_KIND.EMOJI) return icon;
  const { color, ...glyph } = icon;

  return isIconColor(color) ? { ...glyph, color } : glyph;
}
