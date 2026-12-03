import { Extension } from "@tiptap/core";
import { closeHistory } from "@tiptap/pm/history";
import type { Node as PmNode } from "@tiptap/pm/model";
import {
  type EditorState,
  Plugin,
  PluginKey,
  TextSelection,
  type Transaction,
} from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";

const SPACE = " ";

const CLOSING_PUNCTUATION = /^[.,;:!?)\]}]$/u;

const OPENING_PUNCTUATION = /^[([{]$/u;

const TAKES_THE_SPACE = /^[.,;:!?)\]}\u2026'\u2019\u201D]$/u;

const PROVISIONAL_SPACE = new PluginKey<number | null>("chip-provisional-space");

function endsWord(node: PmNode | null): boolean {
  if (node === null) return false;

  if (!node.isText) return node.isInline && node.type.spec.linebreakReplacement !== true;
  const last = node.text?.at(-1) ?? "";

  return last !== "" && !/\s/u.test(last) && !OPENING_PUNCTUATION.test(last);
}

export function spacedChip(tr: Transaction, from: number, end: number): Transaction {
  const next = tr.doc.textBetween(end, Math.min(end + 1, tr.doc.content.size));
  const laysSpace = !CLOSING_PUNCTUATION.test(next) && next !== SPACE;

  if (CLOSING_PUNCTUATION.test(next)) tr.setSelection(TextSelection.create(tr.doc, end));
  else {
    if (laysSpace) tr.insert(end, tr.doc.type.schema.text(SPACE));
    tr.setSelection(TextSelection.create(tr.doc, end + SPACE.length));
  }

  const spaceBefore = endsWord(tr.doc.resolve(from).nodeBefore);

  if (spaceBefore) tr.insert(from, tr.doc.type.schema.text(SPACE));
  const space = spaceBefore ? end + SPACE.length : end;

  return tr.setMeta(PROVISIONAL_SPACE, laysSpace ? space : null);
}

function provisionalAfter(
  tr: Transaction,
  space: number | null,
  state: EditorState,
): number | null {
  const set: number | null | undefined = tr.getMeta(PROVISIONAL_SPACE);

  if (set !== undefined) return set;

  if (space === null) return null;
  const mapped = tr.mapping.mapResult(space, 1);
  const { selection, doc } = state;
  const standing = doc.textBetween(mapped.pos, Math.min(mapped.pos + 1, doc.content.size));

  if (mapped.deleted || standing !== SPACE) return null;

  return selection.empty && selection.from === mapped.pos + SPACE.length ? mapped.pos : null;
}

const provisionalSpacePlugin = new Plugin<number | null>({
  key: PROVISIONAL_SPACE,
  state: {
    init: () => null,
    apply: (tr, space, _old, state) => provisionalAfter(tr, space, state),
  },
});

export const chipSpacing = Extension.create({
  name: "chipSpacing",
  addProseMirrorPlugins: () => [provisionalSpacePlugin],
});

export function typedAtChipSpace(
  view: EditorView,
  from: number,
  to: number,
  text: string,
): boolean {
  const space = PROVISIONAL_SPACE.getState(view.state) ?? null;

  if (space === null || from !== to || from !== space + SPACE.length) return false;

  if (text === SPACE) {
    view.dispatch(view.state.tr.setMeta(PROVISIONAL_SPACE, null));

    return true;
  }

  if (!TAKES_THE_SPACE.test(text)) return false;
  const tr = closeHistory(view.state.tr).insertText(text, space, space + SPACE.length);
  view.dispatch(tr.setMeta(PROVISIONAL_SPACE, null).scrollIntoView());

  return true;
}

export function chipOverSelection(state: EditorState, chip: PmNode): Transaction {
  const laid = state.tr.replaceSelectionWith(chip, false);
  const end = laid.selection.from;

  return spacedChip(laid, end - chip.nodeSize, end);
}
