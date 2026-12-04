import { QUOTE_CLASS } from "@repo/ui/quote-face";
import type { AnyExtension } from "@tiptap/core";
import Blockquote from "@tiptap/extension-blockquote";
import { withoutTipTapChords } from "./writing-keys.js";

export function quoteNode(linesAlone: boolean): AnyExtension {
  const quote = linesAlone ? Blockquote.extend({ content: "paragraph+" }) : Blockquote;

  return withoutTipTapChords(quote.configure({ HTMLAttributes: { class: QUOTE_CLASS } }));
}
