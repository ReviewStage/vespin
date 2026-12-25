import type { ChainedCommands, Editor } from "@tiptap/core";
import Blockquote from "@tiptap/extension-blockquote";
import type { Transaction } from "@tiptap/pm/state";
import { liftTarget } from "@tiptap/pm/transform";

function liftQuotes({ tr }: { tr: Transaction }): boolean {
  const { from, to } = tr.selection;
  const quotes: { start: number; end: number }[] = [];
  tr.doc.nodesBetween(from, to, (node, pos) => {
    if (node.type.name !== Blockquote.name) return true;
    quotes.push({ start: Math.max(from, pos + 1), end: Math.min(to, pos + node.nodeSize - 1) });

    return false;
  });

  for (const { start, end } of quotes.reverse()) {
    const lines = tr.doc
      .resolve(start)
      .blockRange(tr.doc.resolve(end), (node) => node.type.name === Blockquote.name);

    const depth = lines === null ? null : liftTarget(lines);

    if (lines !== null && depth !== null) tr.lift(lines, depth);
  }

  return true;
}

export function inQuote(editor: Editor): boolean {
  return editor.isActive(Blockquote.name);
}

function quoting(chain: ChainedCommands): ChainedCommands {
  return chain.command(liftQuotes).setBlockquote();
}

export function toggleQuote(editor: Editor): boolean {
  if (inQuote(editor)) return editor.commands.command(liftQuotes);

  return quoting(editor.can().chain()).run()
    ? quoting(editor.chain()).run()
    : editor.chain().clearNodes().setBlockquote().run();
}
