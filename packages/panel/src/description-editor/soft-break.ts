import { type MarkdownToken, Node } from "@tiptap/core";

const SOFT_BREAK = "softBreak";

const BREAK_START = /[ \\]*\n/u;

const SOFT_BREAK_SOURCE = /^ ?\n[^\S\n]*/u;

export const SoftBreak = Node.create({
  name: SOFT_BREAK,
  group: "inline",
  inline: true,
  atom: true,
  selectable: false,
  parseHTML: () => [{ tag: "span[data-soft-break]" }],
  renderHTML: () => ["span", { "data-soft-break": "" }, " "],
  renderText: () => " ",
  markdownTokenName: SOFT_BREAK,
  markdownTokenizer: {
    name: SOFT_BREAK,
    level: "inline",
    start: (src: string) => src.search(BREAK_START),
    tokenize: (src: string): MarkdownToken | undefined => {
      const raw = SOFT_BREAK_SOURCE.exec(src)?.[0];

      return raw === undefined ? undefined : { type: SOFT_BREAK, raw };
    },
  },
  parseMarkdown: () => ({ type: SOFT_BREAK }),
  renderMarkdown: () => "\n",
});
