import { CODE_CARD_CLASS, CODE_CLASS, CODE_PRE_CLASS, CODE_SCROLL_CLASS } from "@repo/ui/code-face";
import { type AnyExtension, Extension, type NodeViewRenderer } from "@tiptap/core";
import type { Node as PmNode } from "@tiptap/pm/model";
import { NodeSelection, Selection, TextSelection } from "@tiptap/pm/state";
import { Predicate } from "effect";
import { codeColoring } from "./code-coloring.js";
import type {
  CodeColorer,
  CodeHeaderDrawer,
  DiagramDrawer,
  EditorCodeBlock,
  EditorDiagram,
} from "./contract.js";
import {
  CODE_OPENED,
  type CodeOpened,
  caretIn,
  diagramCaret,
  drawnAsDiagram,
} from "./diagram-card.js";

const CODE_BLOCK = "codeBlock";

const CODE_COLORING = "codeColoring";

const LANGUAGE_CLASS_PREFIX = "language-";

function languageOf(node: PmNode): string {
  return String(node.attrs.language ?? "");
}

function codeClass(node: PmNode): string {
  const language = languageOf(node);

  return language === "" ? CODE_CLASS : `${CODE_CLASS} ${LANGUAGE_CLASS_PREFIX}${language}`;
}

type Frame = { dom: HTMLElement; head: HTMLElement; code: HTMLElement };

function frameOf(node: PmNode): Frame {
  const dom = document.createElement("figure");
  dom.className = CODE_CARD_CLASS;
  const head = document.createElement("div");
  head.contentEditable = "false";
  const scroll = document.createElement("div");
  scroll.className = CODE_SCROLL_CLASS;
  const pre = document.createElement("pre");
  pre.className = CODE_PRE_CLASS;
  const code = document.createElement("code");
  code.className = codeClass(node);
  code.dataset.flat = "";
  pre.append(code);
  scroll.append(pre);
  dom.append(head, scroll);

  return { dom, head, code };
}

interface CodeDrawers {
  readonly drawCodeHeader: CodeHeaderDrawer;
  readonly drawDiagram: DiagramDrawer | undefined;
}

function codeBlockView({ drawCodeHeader, drawDiagram }: CodeDrawers): NodeViewRenderer {
  return ({ node, editor, getPos, decorations }) => {
    const { dom: frame, head, code } = frameOf(node);
    let current = node;
    let opened: CodeOpened | undefined = caretIn(decorations) ? CODE_OPENED.CARET : undefined;

    const card =
      drawDiagram !== undefined && drawnAsDiagram(node) ? document.createElement("div") : undefined;

    card?.append(frame);

    const setLanguage = (language: string) => {
      const at = getPos();

      if (!editor.isEditable || !Predicate.isNumber(at)) return;
      editor
        .chain()
        .focus(undefined, { scrollIntoView: false })
        .command(({ tr }) => {
          tr.setNodeMarkup(at, undefined, {
            ...current.attrs,
            language: language === "" ? null : language,
          });
          const end = at + current.nodeSize - 1;
          const { from, to } = tr.selection;

          if (from <= at || to > end) tr.setSelection(TextSelection.create(tr.doc, end));

          return true;
        })
        .run();
    };

    const blockOf = (held: PmNode): EditorCodeBlock => ({
      language: languageOf(held),
      code: held.textContent,
      setLanguage,
    });

    const showCode = (showing: boolean) => {
      opened = showing ? CODE_OPENED.PRESS : undefined;
      const at = getPos();
      const { doc, selection } = editor.state;
      const caret = selection.head;

      if (!showing && Predicate.isNumber(at) && caret > at && caret < at + current.nodeSize) {
        const outside =
          Selection.findFrom(doc.resolve(at + current.nodeSize), 1, true) ??
          Selection.findFrom(doc.resolve(at), -1, true) ??
          NodeSelection.create(doc, at);

        editor.view.dispatch(editor.state.tr.setSelection(outside));
      }

      diagramDrawing?.redraw(diagramOf(current));
    };

    const diagramOf = (held: PmNode): EditorDiagram => ({
      code: held.textContent,
      source: frame,
      showingCode: opened !== undefined,
      showCode,
    });

    const drawing = drawCodeHeader(head, blockOf(node));
    const diagramDrawing = card === undefined ? undefined : drawDiagram?.(card, diagramOf(node));

    return {
      dom: card ?? frame,
      contentDOM: code,
      update: (next, nextDecorations) => {
        if (next.type !== current.type || drawnAsDiagram(next) !== (card !== undefined)) {
          return false;
        }

        const caret = caretIn(nextDecorations);
        const was = opened;

        if (caret && opened === undefined) opened = CODE_OPENED.CARET;

        if (!caret && opened === CODE_OPENED.CARET) opened = undefined;

        const changed =
          languageOf(next) !== languageOf(current) || next.textContent !== current.textContent;

        current = next;

        if (changed) {
          code.className = codeClass(next);
          drawing.redraw(blockOf(next));
        }

        if (changed || opened !== was) diagramDrawing?.redraw(diagramOf(next));

        return true;
      },
      stopEvent: (event) =>
        event.target instanceof Node &&
        (head.contains(event.target) || (card !== undefined && !frame.contains(event.target))),
      ignoreMutation: (mutation) =>
        mutation.type !== "selection" &&
        (head.contains(mutation.target) ||
          (card !== undefined && !frame.contains(mutation.target)) ||
          (mutation.target === code && mutation.type === "attributes")),
      destroy: () => {
        drawing.undraw();
        diagramDrawing?.undraw();
      },
    };
  };
}

export function withCodeHeaders(
  kit: AnyExtension,
  drawCodeHeader: CodeHeaderDrawer | undefined,
  colorCode: CodeColorer | undefined,
  drawDiagram: DiagramDrawer | undefined,
): AnyExtension {
  if (drawCodeHeader === undefined) return kit;

  const colors =
    colorCode === undefined
      ? []
      : [
          Extension.create({
            name: CODE_COLORING,
            addProseMirrorPlugins: () => [codeColoring(colorCode)],
          }),
        ];

  const diagrams = drawDiagram === undefined ? [] : [diagramCaret];

  return kit.extend({
    addExtensions() {
      const own = (this.parent?.() ?? []).map((extension) =>
        extension.name === CODE_BLOCK
          ? extension.extend({
              addNodeView: () => codeBlockView({ drawCodeHeader, drawDiagram }),
            })
          : extension,
      );

      return [...own, ...colors, ...diagrams];
    },
  });
}
