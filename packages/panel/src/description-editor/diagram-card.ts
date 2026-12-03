import { DIAGRAM_LANGUAGE } from "@repo/features/mermaid-diagram";
import { Extension } from "@tiptap/core";
import type { Node as PmNode } from "@tiptap/pm/model";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";

const CODE_BLOCK = "codeBlock";

const CARET = new PluginKey<DecorationSet>("diagramCaret");

const CARET_SPEC = { diagramCaret: true } as const;

export const CODE_OPENED = { PRESS: "press", CARET: "caret" } as const;

export type CodeOpened = (typeof CODE_OPENED)[keyof typeof CODE_OPENED];

export function drawnAsDiagram(node: PmNode): boolean {
  return node.type.name === CODE_BLOCK && node.attrs.language === DIAGRAM_LANGUAGE;
}

export function caretIn(decorations: readonly Decoration[]): boolean {
  return decorations.some((decoration) => decoration.spec.diagramCaret === true);
}

function caretMark(doc: PmNode, head: number): DecorationSet {
  const $head = doc.resolve(head);

  for (let depth = $head.depth; depth > 0; depth -= 1) {
    const node = $head.node(depth);

    if (drawnAsDiagram(node)) {
      const at = $head.before(depth);

      return DecorationSet.create(doc, [Decoration.node(at, at + node.nodeSize, {}, CARET_SPEC)]);
    }
  }

  return DecorationSet.empty;
}

export const diagramCaret = Extension.create({
  name: "diagramCaret",
  addProseMirrorPlugins() {
    return [
      new Plugin<DecorationSet>({
        key: CARET,
        state: {
          init: (_config, state) => caretMark(state.doc, state.selection.head),
          apply: (tr, mark) =>
            tr.docChanged || tr.selectionSet ? caretMark(tr.doc, tr.selection.head) : mark,
        },
        props: { decorations: (state) => CARET.getState(state) },
      }),
    ];
  },
});
