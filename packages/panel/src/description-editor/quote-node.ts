import { QUOTE_CLASS } from "@repo/ui/quote-face";
import type { AnyExtension } from "@tiptap/core";
import Blockquote from "@tiptap/extension-blockquote";
import type { ResolvedPos } from "@tiptap/pm/model";
import type { Command } from "@tiptap/pm/state";
import { withoutTipTapChords } from "./writing-keys.js";

function quoteOpenedAt(caret: ResolvedPos): number | undefined {
  let opened: number | undefined;

  for (let depth = caret.depth - 1; depth > 0 && caret.index(depth) === 0; depth -= 1) {
    if (caret.node(depth).type.name === Blockquote.name) opened = depth;
  }

  return opened;
}

export const lineAboveQuote: Command = (state, dispatch) => {
  const { selection } = state;
  const caret = selection.$from;

  if (!selection.empty || caret.parentOffset !== 0 || caret.parent.content.size === 0) return false;
  const depth = quoteOpenedAt(caret);
  const line = state.schema.nodes.paragraph?.create();

  if (depth === undefined || line === undefined) return false;
  dispatch?.(state.tr.insert(caret.before(depth), line).scrollIntoView());

  return true;
};

export function quoteNode(linesAlone: boolean): AnyExtension {
  const quote = linesAlone ? Blockquote.extend({ content: "paragraph+" }) : Blockquote;

  return withoutTipTapChords(quote.configure({ HTMLAttributes: { class: QUOTE_CLASS } }));
}
