import { WRITING_ACTIONS, WRITING_BLOCK, type WritingAction } from "@repo/settings/shortcuts";
import { linkMarkAttributes } from "@repo/ui/link-face";
import { MARKDOWN_CLASS } from "@repo/ui/markdown-class";
import {
  type AnyExtension,
  Extension,
  type JSONContent,
  type MarkdownTokenizer,
} from "@tiptap/core";
import Heading from "@tiptap/extension-heading";
import { OrderedList } from "@tiptap/extension-list";
import Paragraph from "@tiptap/extension-paragraph";
import { Markdown } from "@tiptap/markdown";
import StarterKit from "@tiptap/starter-kit";
import { bareAddresses } from "./bare-addresses.js";
import { withCodeHeaders } from "./code-block-view.js";
import type { CodeColorer, CodeHeaderDrawer, DiagramDrawer } from "./contract.js";
import { dividerLines } from "./divider-lines.js";
import { InlineCode } from "./inline-code.js";
import { quoteNode } from "./quote-node.js";
import { SoftBreak } from "./soft-break.js";
import { blockRulesOutOfCells, withoutTipTapChords, writingKeys } from "./writing-keys.js";

const MENTION_LINK_CLASS = "description-mention-link";

const NUMBERED_ITEM = /^[^\S\n]*\d{1,9}[.)](?:\s|$)/u;

const TIPTAP_ITEM = /^\s*(?:\d+|[ivxlcdmIVXLCDM]+|[a-zA-Z]{1,2})[.)]\s+/u;

export const PROMPT_WRITING_ACTIONS: readonly WritingAction[] = WRITING_ACTIONS.filter(
  (action) => action !== WRITING_BLOCK.TODO_LIST,
);

export const DocumentHeading = Heading.extend({
  renderHTML({ node }) {
    const level = Number(node.attrs.level);

    return [`h${level}`, { class: MARKDOWN_CLASS.HEADING, "data-level": String(level) }, 0];
  },
});

export const DocumentParagraph = Paragraph.extend({
  parseMarkdown(token, helpers) {
    const tokens = token.tokens ?? [];

    if (tokens.length === 1 && tokens[0]?.type === "image") {
      return helpers.createNode("paragraph", undefined, helpers.parseInline(tokens));
    }

    return this.parent?.(token, helpers) ?? [];
  },
});

function withWordsLine(item: JSONContent): JSONContent {
  const content = item.content ?? [];
  const worded = item.type !== "listItem" || content[0]?.type === "paragraph";

  return worded ? item : { ...item, content: [{ type: "paragraph" }, ...content] };
}

function indentOf(line: string): number {
  return line.length - line.trimStart().length;
}

function numberedRun(src: string): string {
  const lines = src.split("\n");
  const indent = indentOf(lines[0] ?? "");

  const cut = lines.findIndex((line, at) => at > 0 && indentOf(line) <= indent && lettered(line));

  return cut === -1 ? src : `${lines.slice(0, cut).join("\n")}\n`;
}

function lettered(line: string): boolean {
  return TIPTAP_ITEM.test(line) && !NUMBERED_ITEM.test(line);
}

function numberedOnly(tokenizer: MarkdownTokenizer | undefined): MarkdownTokenizer {
  if (tokenizer === undefined) throw new Error("TipTap's ordered list reads no Markdown");

  return {
    ...tokenizer,
    tokenize: (src, tokens, lexer) => {
      if (!NUMBERED_ITEM.test(src)) return undefined;
      const run = numberedRun(src);

      return run.split("\n").slice(1).some(lettered)
        ? undefined
        : tokenizer.tokenize(run, tokens, lexer);
    },
  };
}

export const DocumentOrderedList = OrderedList.extend({
  markdownTokenizer: numberedOnly(OrderedList.config.markdownTokenizer),
  parseMarkdown(token, helpers) {
    const read = this.parent?.(token, helpers) ?? [];

    return Array.isArray(read)
      ? read
      : { ...read, content: (read.content ?? []).map(withWordsLine) };
  },
});

export function linkLook(namesChip: ((target: string) => boolean) | undefined): AnyExtension {
  return Extension.create({
    name: "linkLook",
    addGlobalAttributes() {
      return [
        {
          types: ["link"],
          attributes: {
            look: {
              default: null,
              parseHTML: () => null,
              renderHTML: (attributes) => {
                const href = String(attributes.href ?? "");

                return namesChip?.(href) === true
                  ? { class: MENTION_LINK_CLASS }
                  : linkMarkAttributes(href);
              },
            },
          },
        },
      ];
    },
  });
}

export interface MarkdownPresetOptions {
  readonly namesChip?: ((target: string) => boolean) | undefined;
  readonly drawCodeHeader?: CodeHeaderDrawer | undefined;
  readonly colorCode?: CodeColorer | undefined;
  readonly drawDiagram?: DiagramDrawer | undefined;
  readonly guardCells?: boolean | undefined;
  readonly writingActions?: readonly WritingAction[] | undefined;
}

export function markdownPresetExtensions({
  namesChip,
  drawCodeHeader,
  colorCode,
  drawDiagram,
  guardCells = false,
  writingActions = WRITING_ACTIONS,
}: MarkdownPresetOptions): AnyExtension[] {
  const kit = StarterKit.configure({
    blockquote: false,
    code: false,
    heading: false,
    orderedList: false,
    paragraph: false,
    underline: false,
    trailingNode: false,
    link: { openOnClick: false },
  });

  const guard = (extension: AnyExtension) =>
    guardCells ? blockRulesOutOfCells(extension) : extension;

  return [
    guard(withoutTipTapChords(withCodeHeaders(kit, drawCodeHeader, colorCode, drawDiagram))),
    withoutTipTapChords(InlineCode),
    guard(quoteNode(false)),
    withoutTipTapChords(DocumentParagraph),
    guard(withoutTipTapChords(DocumentHeading)),
    guard(withoutTipTapChords(DocumentOrderedList)),
    Markdown,
    SoftBreak,
    linkLook(namesChip),
    bareAddresses,
    writingKeys.configure({ actions: writingActions }),
    dividerLines,
  ];
}
