import { atWordAround } from "@repo/features/at-word";
import type { Node as PmNode, ResolvedPos } from "@tiptap/pm/model";
import type { EditorView } from "@tiptap/pm/view";
import type { ComposerTrigger } from "./contract.js";

export const LEAF_CHARACTER = "\uFFFC";

export interface TriggerMatch {
  readonly trigger: ComposerTrigger;
  readonly from: number;
  readonly to: number;
}

function inCodeMark(doc: PmNode, pos: number): boolean {
  return doc
    .resolve(pos)
    .marks()
    .some((mark) => mark.type.spec.code === true);
}

export type LeafText = string | ((node: PmNode) => string);

interface FoundWord {
  readonly start: number;
  readonly query: string;
  readonly end: number;
}

export function triggerAt(
  view: EditorView,
  leafText: LeafText,
  find: (before: string, after: string, caret: ResolvedPos) => FoundWord | undefined,
): TriggerMatch | undefined {
  const { selection, doc } = view.state;

  if (!selection.empty || !view.hasFocus()) return undefined;
  const { $from } = selection;
  const { parent, parentOffset } = $from;

  if (parent.type.spec.code === true) return undefined;
  const before = parent.textBetween(0, parentOffset, undefined, leafText);
  const after = parent.textBetween(parentOffset, parent.content.size, undefined, leafText);
  const word = find(before, after, $from);

  if (word === undefined) return undefined;
  const from = $from.start() + word.start;

  if (inCodeMark(doc, from + 1)) return undefined;
  const box = view.coordsAtPos(from);

  return {
    trigger: {
      start: from,
      query: word.query,
      rect: { left: box.left, top: box.top, bottom: box.bottom },
    },
    from,
    to: $from.start() + word.end,
  };
}

export function mentionTriggerAt(view: EditorView, leafText: LeafText): TriggerMatch | undefined {
  return triggerAt(view, leafText, (before, after) => {
    const word = atWordAround(before, after);

    if (word === undefined) return undefined;

    return {
      start: before.length - word.query.length - 1,
      query: word.query,
      end: before.length + word.rest,
    };
  });
}
