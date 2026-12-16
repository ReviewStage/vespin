import { PROSE_CLASS } from "../components/prose/prose.js";
import { REPLAY_PRIVATE } from "../session-replay-marks.js";

export const MARKDOWN_CLASS = {
  ROOT: "ui-markdown",
  FLOW: "ui-markdown-flow",
  HEADING: "ui-markdown-heading",
  TASK_ITEM: "task-list-item",
  TASK_BOX: "ui-markdown-task",
} as const;

export function markdownClass(className?: string): string {
  const root = `${MARKDOWN_CLASS.ROOT} ${MARKDOWN_CLASS.FLOW} ${PROSE_CLASS} ${REPLAY_PRIVATE}`;

  return className === undefined ? root : `${root} ${className}`;
}
