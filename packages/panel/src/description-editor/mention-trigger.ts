import { atWordAround } from "@repo/features/at-word";
import type { Node as PmNode } from "@tiptap/pm/model";
import type { EditorView } from "@tiptap/pm/view";
import type { ComposerTrigger } from "./contract.js";

export const LEAF_CHARACTER = "\uFFFC";

export interface TriggerMatch {
  readonly trigger: ComposerTrigger;
  readonly from: number;
  readonly to: number;
}

export function inCodeMark(doc: PmNode, pos: number): boolean {
  return doc
    .resolve(pos)
    .marks()
    .some((mark) => mark.type.spec.code === true);
}

export function mentionTriggerAt(
  view: EditorView,
  leafText: string | ((node: PmNode) => string),
): TriggerMatch | undefined {
  const { selection, doc } = view.state;

  if (!selection.empty || !view.hasFocus()) return undefined;
  const { $from } = selection;

  if ($from.parent.type.spec.code === true) return undefined;
  const { parent, parentOffset } = $from;
  const before = parent.textBetween(0, parentOffset, undefined, leafText);
  const after = parent.textBetween(parentOffset, parent.content.size, undefined, leafText);
  const word = atWordAround(before, after);

  if (word === undefined) return undefined;
  const from = $from.start() + before.length - word.query.length - 1;

  if (inCodeMark(doc, from + 1)) return undefined;
  const box = view.coordsAtPos(from);

  return {
    trigger: {
      start: from,
      query: word.query,
      rect: { left: box.left, top: box.top, bottom: box.bottom },
    },
    from,
    to: selection.from + word.rest,
  };
}
