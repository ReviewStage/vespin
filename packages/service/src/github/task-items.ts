import { markdownTree } from "@repo/features/markdown-tree";
import { TASK_ITEM_OPENING } from "@repo/features/task-item-box";

export const TASK_TICK = {
  TICKED: "ticked",
  ALREADY: "already",
  CHANGED: "changed",
} as const;

export type TaskTick =
  | { readonly kind: typeof TASK_TICK.TICKED; readonly body: string }
  | { readonly kind: typeof TASK_TICK.ALREADY }
  | { readonly kind: typeof TASK_TICK.CHANGED };

type TreeNode = ReturnType<typeof markdownTree>["children"][number];

function taskMarks(body: string): readonly { readonly at: number; readonly ticked: boolean }[] {
  const marks: { at: number; ticked: boolean }[] = [];

  const walk = (node: TreeNode): void => {
    const start = node.position?.start.offset;

    const ticked = node.type === "listItem" ? node.checked : undefined;

    if ((ticked === true || ticked === false) && start !== undefined) {
      const box = TASK_ITEM_OPENING.exec(body.slice(start));

      if (box !== null) marks.push({ at: start + box[0].length - 2, ticked });
    }

    if ("children" in node) for (const child of node.children) walk(child);
  };

  for (const node of markdownTree(body).children) walk(node);

  return marks;
}

export function tickTaskItem(
  body: string,
  tick: { readonly index: number; readonly count: number; readonly checked: boolean },
): TaskTick {
  const marks = taskMarks(body);
  const mark = marks[tick.index];

  if (marks.length !== tick.count || mark === undefined) return { kind: TASK_TICK.CHANGED };

  if (mark.ticked === tick.checked) return { kind: TASK_TICK.ALREADY };
  const written = `${body.slice(0, mark.at)}${tick.checked ? "x" : " "}${body.slice(mark.at + 1)}`;

  return { kind: TASK_TICK.TICKED, body: written };
}
