import { saidSpanOf } from "@repo/ui/link-face";
import { Extension } from "@tiptap/core";
import type { Node as PmNode } from "@tiptap/pm/model";
import { type EditorState, Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";

const LINK_MARK = "link";

const ADDRESS_FOLD_CLASS = "description-address-fold";

const FOLD = { class: ADDRESS_FOLD_CLASS } as const;

interface LinkRun {
  readonly from: number;
  readonly to: number;
  readonly href: string;
  readonly words: string;
}

function linkRunsOf(block: PmNode, at: number): readonly LinkRun[] {
  const runs: LinkRun[] = [];

  block.forEach((child, offset) => {
    const link = child.isText
      ? child.marks.find((mark) => mark.type.name === LINK_MARK)
      : undefined;

    if (link === undefined) return;
    const from = at + 1 + offset;
    const href = String(link.attrs.href ?? "");
    const last = runs.at(-1);
    const words = child.text ?? "";

    if (last !== undefined && last.href === href && last.to === from) {
      runs[runs.length - 1] = { ...last, to: from + words.length, words: last.words + words };
    } else {
      runs.push({ from, to: from + words.length, href, words });
    }
  });

  return runs;
}

function foldsOf(state: EditorState): DecorationSet {
  const { from, to } = state.selection;
  const folds: Decoration[] = [];

  state.doc.descendants((node, at) => {
    if (!node.isTextblock) return true;

    for (const run of linkRunsOf(node, at)) {
      const said = saidSpanOf(run.href, run.words);

      if (said === undefined || (from <= run.to && to >= run.from)) continue;

      if (said.start > 0) folds.push(Decoration.inline(run.from, run.from + said.start, FOLD));

      if (said.end < run.words.length) {
        folds.push(Decoration.inline(run.from + said.end, run.to, FOLD));
      }
    }

    return false;
  });

  return DecorationSet.create(state.doc, folds);
}

const BARE_ADDRESSES = new PluginKey<DecorationSet>("bareAddresses");

export const bareAddresses = Extension.create({
  name: "bareAddresses",
  addProseMirrorPlugins() {
    return [
      new Plugin<DecorationSet>({
        key: BARE_ADDRESSES,
        state: {
          init: (_config, state) => foldsOf(state),
          apply: (tr, folds, _old, state) =>
            tr.docChanged || tr.selectionSet ? foldsOf(state) : folds,
        },
        props: {
          decorations: (state) => BARE_ADDRESSES.getState(state),
        },
      }),
    ];
  },
});
