import { WRITING_ACTIONS, WRITING_BLOCK, WRITING_SHORTCUTS } from "@repo/settings/shortcuts";
import { isComposingKey } from "@repo/ui/composing-key";
import { linkMarkAttributes } from "@repo/ui/link-face";
import { MARKDOWN_CLASS } from "@repo/ui/markdown-class";
import {
  type AnyExtension,
  Editor,
  Extension,
  type JSONContent,
  type MarkdownTokenizer,
  type NodeViewRenderer,
} from "@tiptap/core";
import Heading from "@tiptap/extension-heading";
import { OrderedList, TaskItem, TaskList } from "@tiptap/extension-list";
import Paragraph from "@tiptap/extension-paragraph";
import { TableKit } from "@tiptap/extension-table";
import { Placeholder } from "@tiptap/extensions";
import { Markdown } from "@tiptap/markdown";
import type { Node as PmNode } from "@tiptap/pm/model";
import { NodeSelection, Selection, TextSelection } from "@tiptap/pm/state";
import StarterKit from "@tiptap/starter-kit";
import { Array as Arr, Predicate } from "effect";
import { enterSends, modEnterSends } from "../enter-sends.js";
import { bareAddresses } from "./bare-addresses.js";
import { chipSpacing, typedAtChipSpace } from "./chip-spacing.js";
import { withCodeHeaders } from "./code-block-view.js";
import { anchorsLaidIn, anchorsOf, commentAnchorMark, spanIn } from "./comment-anchors.js";
import {
  type CodeColorer,
  type CodeHeaderDrawer,
  DESCRIPTION_PLACEHOLDER,
  type DescriptionEditorHandle,
  type DescriptionEditorPictures,
  type DescriptionEditorPlacement,
  type DescriptionEditorProps,
  type DiagramDrawer,
  type EditorAria,
  type EditorSpan,
  FINISH,
  type MentionDrawer,
  type PlacedPicture,
  type PlacedWords,
  type RawDrawer,
  rootAria,
  sameAria,
  type TaskBoxDrawer,
} from "./contract.js";
import { descriptionMentions, opensSection } from "./description-mentions.js";
import { descriptionSlash } from "./description-slash.js";
import { dividerLines } from "./divider-lines.js";
import {
  BLANK_ENDS,
  documentManager,
  documentMarkdown,
  documentOpened,
  documentTook,
  type HeldSources,
  lineEndingOf,
  RawBlock,
  rawBlockNode,
  sourcesOf,
  withLf,
  withLineEnding,
} from "./document-source.js";
import { InlineCode } from "./inline-code.js";
import { historyOf, historyStepped, historyTakenUp } from "./kept-history.js";
import { mentionNode, pastedMention } from "./mention-node.js";
import {
  copiedPictures,
  drawnAsPicture,
  droppedPictures,
  LIST_ITEMS,
  laidInPictures,
  pastedPictures,
  pictureKeyDown,
  pictureNode,
  pictureTyped,
  removedPicture,
  settledPicture,
} from "./picture-node.js";
import { pastedPlain, plainPaste } from "./plain-paste.js";
import { lineAboveQuote, quoteNode } from "./quote-node.js";
import { SoftBreak } from "./soft-break.js";
import { editorFormatting, formatReports } from "./writing-format.js";
import { blockRulesOutOfCells, withoutTipTapChords, writingKeys } from "./writing-keys.js";

const EDITOR_CLASS = "description-document-text";

const LINE_PLACEHOLDER = "Write, or press / for blocks";

const HEADING_PLACEHOLDERS: ReadonlyMap<number, string> = new Map([
  [1, WRITING_SHORTCUTS[WRITING_BLOCK.HEADING_1].label],
  [2, WRITING_SHORTCUTS[WRITING_BLOCK.HEADING_2].label],
  [3, WRITING_SHORTCUTS[WRITING_BLOCK.HEADING_3].label],
]);

const DocumentHeading = Heading.extend({
  renderHTML({ node }) {
    const level = Number(node.attrs.level);

    return [`h${level}`, { class: MARKDOWN_CLASS.HEADING, "data-level": String(level) }, 0];
  },
});

const DocumentParagraph = Paragraph.extend({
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

const NUMBERED_ITEM = /^[^\S\n]*\d{1,9}[.)](?:\s|$)/u;

const TIPTAP_ITEM = /^\s*(?:\d+|[ivxlcdmIVXLCDM]+|[a-zA-Z]{1,2})[.)]\s+/u;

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

const DocumentOrderedList = OrderedList.extend({
  markdownTokenizer: numberedOnly(OrderedList.config.markdownTokenizer),
  parseMarkdown(token, helpers) {
    const read = this.parent?.(token, helpers) ?? [];

    return Arr.isArray(read) ? read : { ...read, content: (read.content ?? []).map(withWordsLine) };
  },
});

const EMPTY_TASK_WORDS = "&nbsp;";

const TASK_MARK_LENGTH = "- [ ] ".length;

const DocumentTaskItem = blockRulesOutOfCells(TaskItem).extend({
  addOptions() {
    const parent = this.parent?.();

    return {
      ...parent,
      nested: true,
      HTMLAttributes: { ...parent?.HTMLAttributes, class: MARKDOWN_CLASS.TASK_ITEM },
    };
  },
  parseMarkdown(token, helpers) {
    const empty = token.text === EMPTY_TASK_WORDS;

    return this.parent?.(empty ? { ...token, text: "", tokens: [] } : token, helpers) ?? [];
  },
  renderMarkdown(node, helpers, context) {
    const written = this.parent?.(node, helpers, context) ?? "";
    const [words] = node.content ?? [];
    const empty = words?.type === "paragraph" && (words.content ?? []).length === 0;

    if (!empty) return written;

    return written.slice(0, TASK_MARK_LENGTH) + EMPTY_TASK_WORDS + written.slice(TASK_MARK_LENGTH);
  },
});

const UNNAMED_TASK = "Task";

function taskBoxOf(node: PmNode, toggle: (checked: boolean) => void) {
  const words = node.firstChild?.textContent.trim() ?? "";

  return {
    label: words === "" ? UNNAMED_TASK : words,
    checked: node.attrs.checked === true,
    toggle,
  };
}

function drawnTaskView(tiptap: NodeViewRenderer, drawTaskBox: TaskBoxDrawer): NodeViewRenderer {
  return (props) => {
    const view = tiptap(props);
    const { editor, getPos } = props;
    const box = document.createElement("span");
    box.className = MARKDOWN_CLASS.TASK_BOX;
    box.contentEditable = "false";
    box.addEventListener("mousedown", (event) => event.preventDefault());
    view.dom.firstChild?.replaceWith(box);

    const toggle = (checked: boolean) => {
      const at = getPos();

      if (!editor.isEditable || !Predicate.isNumber(at)) return;
      editor
        .chain()
        .focus(undefined, { scrollIntoView: false })
        .command(({ tr }) => {
          tr.setNodeMarkup(at, undefined, { ...tr.doc.nodeAt(at)?.attrs, checked });

          return true;
        })
        .run();
    };

    let drawn = taskBoxOf(props.node, toggle);
    let undraw = drawTaskBox(box, drawn);

    return {
      ...view,
      update: (node, decorations, inner) => {
        if (view.update?.(node, decorations, inner) !== true) return false;
        const next = taskBoxOf(node, toggle);

        if (next.label !== drawn.label || next.checked !== drawn.checked) {
          undraw();
          drawn = next;
          undraw = drawTaskBox(box, drawn);
        }

        return true;
      },
      stopEvent: (event) => event.target instanceof Node && box.contains(event.target),
      ignoreMutation: (mutation) => box.contains(mutation.target),
      destroy: () => {
        undraw();
        view.destroy?.();
      },
    };
  };
}

function drawnTaskItem(drawTaskBox: TaskBoxDrawer | undefined) {
  if (drawTaskBox === undefined) return DocumentTaskItem;

  return DocumentTaskItem.extend({
    addNodeView(this: { parent?: (() => NodeViewRenderer | null) | undefined }) {
      const tiptap = this.parent?.();

      return tiptap == null ? null : drawnTaskView(tiptap, drawTaskBox);
    },
  });
}

const MENTION_LINK_CLASS = "description-mention-link";

function linkLook(namesChip: ((target: string) => boolean) | undefined) {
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

const PROMPT_WRITING_ACTIONS = WRITING_ACTIONS.filter(
  (action) => action !== WRITING_BLOCK.TODO_LIST,
);

function proseExtensions({
  namesChip,
  drawCodeHeader,
  colorCode,
  drawDiagram,
  guardCells,
}: {
  namesChip?: ((target: string) => boolean) | undefined;
  drawCodeHeader?: CodeHeaderDrawer | undefined;
  colorCode?: CodeColorer | undefined;
  drawDiagram?: DiagramDrawer | undefined;
  guardCells: boolean;
}): AnyExtension[] {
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
    writingKeys.configure({ actions: guardCells ? WRITING_ACTIONS : PROMPT_WRITING_ACTIONS }),
    dividerLines,
  ];
}

export function promptMarkdownExtensions(
  drawCodeHeader?: CodeHeaderDrawer | undefined,
  colorCode?: CodeColorer | undefined,
  drawMention?: MentionDrawer | undefined,
  namesChip?: ((target: string) => boolean) | undefined,
): AnyExtension[] {
  return [
    ...proseExtensions({ namesChip, drawCodeHeader, colorCode, guardCells: false }),
    RawBlock,
    mentionNode(drawMention),
  ];
}

function markdownExtensions(
  drawMention?: MentionDrawer | undefined,
  namesChip?: ((target: string) => boolean) | undefined,
  pictures?: DescriptionEditorPictures | undefined,
  drawTaskBox?: TaskBoxDrawer | undefined,
  drawCodeHeader?: CodeHeaderDrawer | undefined,
  colorCode?: CodeColorer | undefined,
  drawDiagram?: DiagramDrawer | undefined,
  drawRaw?: RawDrawer | undefined,
): AnyExtension[] {
  return [
    ...proseExtensions({
      namesChip,
      drawCodeHeader,
      colorCode,
      drawDiagram,
      guardCells: true,
    }),
    withoutTipTapChords(TaskList),
    drawnTaskItem(drawTaskBox),
    TableKit,
    pictureNode(pictures),
    rawBlockNode(drawRaw),
    mentionNode(drawMention),
  ];
}

function placeholderOf(description: string, offersBlocks: boolean) {
  return ({ editor, node }: { editor: Editor; node: PmNode }): string => {
    if (node.type.name === "heading")
      return HEADING_PLACEHOLDERS.get(Number(node.attrs.level)) ?? "";

    if (editor.isEmpty) return description;

    return offersBlocks && node.type.name === "paragraph" ? LINE_PLACEHOLDER : "";
  };
}

function sectionStarts(doc: PmNode): number[] {
  const starts: number[] = [0];
  doc.forEach((node, _offset, index) => {
    if (index > 0 && opensSection(node)) starts.push(index);
  });

  return starts;
}

function caretSection(editor: Editor): number {
  const index = editor.state.selection.$from.index(0);

  return sectionStarts(editor.state.doc).filter((start) => start <= index).length - 1;
}

function sectionBlocks(doc: PmNode, section: number): { first: number; next: number } | undefined {
  const starts = sectionStarts(doc);
  const first = starts[section];

  return first === undefined ? undefined : { first, next: starts[section + 1] ?? doc.childCount };
}

function inCode(text: Node): boolean {
  return text.parentElement?.closest("pre") != null;
}

function wordsAt(editor: Editor, words: PlacedWords): number | undefined {
  const { view } = editor;
  const blocks = sectionBlocks(view.state.doc, words.section);

  if (blocks === undefined) return undefined;
  let seen = 0;
  let found: number | undefined;
  view.state.doc.forEach((_node: PmNode, offset: number, index: number) => {
    const dom = view.nodeDOM(offset);

    if (found !== undefined || index < blocks.first || index >= blocks.next || dom === null) return;
    const walker = document.createTreeWalker(dom, NodeFilter.SHOW_TEXT);

    for (
      let text = walker.nextNode();
      text !== null && found === undefined;
      text = walker.nextNode()
    ) {
      if (text.textContent !== words.text || inCode(text) !== words.code) continue;

      if (seen === words.occurrence)
        found = view.posAtDOM(text, Math.min(words.offset, words.text.length));
      seen += 1;
    }
  });

  return found;
}

function caretText(editor: Editor): { text: Text; offset: number } | undefined {
  const { node, offset } = editor.view.domAtPos(editor.state.selection.head);

  if (node instanceof Text) return { text: node, offset };
  const after = node.childNodes[offset];

  if (after instanceof Text) return { text: after, offset: 0 };
  const before = node.childNodes[offset - 1];

  return before instanceof Text ? { text: before, offset: before.data.length } : undefined;
}

function caretWords(editor: Editor): PlacedWords | undefined {
  const { view } = editor;
  const at = caretText(editor);
  const section = caretSection(editor);
  const blocks = sectionBlocks(view.state.doc, section);

  if (at === undefined || blocks === undefined) return undefined;
  const code = inCode(at.text);
  let occurrence = 0;
  let found = false;
  view.state.doc.forEach((_node: PmNode, offset: number, index: number) => {
    const dom = view.nodeDOM(offset);

    if (found || index < blocks.first || index >= blocks.next || dom === null) return;
    const walker = document.createTreeWalker(dom, NodeFilter.SHOW_TEXT);

    for (let text = walker.nextNode(); text !== null && !found; text = walker.nextNode()) {
      if (text === at.text) found = true;
      else if (text.textContent === at.text.data && inCode(text) === code) occurrence += 1;
    }
  });

  if (!found) return undefined;

  try {
    const { top } = view.coordsAtPos(view.state.selection.head);

    return { section, text: at.text.data, occurrence, offset: at.offset, code, top };
  } catch {
    return undefined;
  }
}

function pictureAtPress(doc: PmNode, picture: PlacedPicture): Selection | undefined {
  const blocks = sectionBlocks(doc, picture.section);

  if (blocks === undefined) return undefined;
  let seen = 0;
  let found: number | undefined;
  doc.forEach((block, offset, index) => {
    if (found !== undefined || index < blocks.first || index >= blocks.next) return;
    block.descendants((node, pos) => {
      if (found !== undefined || !drawnAsPicture(node)) return;

      if (seen === picture.occurrence) found = offset + 1 + pos;
      seen += 1;
    });
  });

  return found === undefined ? undefined : NodeSelection.create(doc, found);
}

function placedOnWords(
  editor: Editor,
  placement: DescriptionEditorPlacement | undefined,
): Selection | undefined {
  const click = placement !== undefined && "x" in placement ? placement : undefined;

  if (click?.picture !== undefined) return pictureAtPress(editor.state.doc, click.picture);
  const at = click?.words === undefined ? undefined : wordsAt(editor, click.words);

  if (at === undefined) return undefined;
  const from = click?.from === undefined ? undefined : wordsAt(editor, click.from);
  const { doc } = editor.state;

  return from === undefined || from === at
    ? TextSelection.near(doc.resolve(at))
    : TextSelection.between(doc.resolve(from), doc.resolve(at));
}

function placed(editor: Editor, placement: DescriptionEditorPlacement | undefined): Selection {
  const { doc } = editor.state;

  if (placement === undefined) return Selection.atStart(doc);

  if ("end" in placement) return Selection.atEnd(doc);

  if ("x" in placement) {
    const point = editor.view.posAtCoords({ left: placement.x, top: placement.y });

    return point === null ? Selection.atStart(doc) : TextSelection.near(doc.resolve(point.pos));
  }

  const starts = sectionStarts(doc);
  const next = starts[placement.section + 1];
  let end = doc.content.size;

  if (next !== undefined) {
    end = 0;
    doc.forEach((_node, offset, index) => {
      if (index === next) end = offset;
    });
  }

  return TextSelection.near(doc.resolve(end), -1);
}

function heldAcrossMarks(before: PmNode, after: PmNode, held: HeldSources): HeldSources {
  if (before === after) return held;
  const sources = new Map<PmNode, string>();
  after.forEach((node, _offset, index) => {
    const source = held.sources.get(before.child(index));

    if (source !== undefined) sources.set(node, source);
  });

  return { ...held, sources };
}

export function mountDescriptionEditor(
  host: HTMLElement,
  props: DescriptionEditorProps,
): DescriptionEditorHandle {
  const {
    markdown,
    placement,
    focus,
    label,
    placeholder = DESCRIPTION_PLACEHOLDER,
    className,
    onDraft,
    onFinish,
    sendsOnEnter = false,
    onLeaveUp,
    mentions,
    drawDiagram,
    drawRaw,
    drawTaskBox,
    drawCodeHeader,
    colorCode,
    pictures,
    anchors,
    format,
    blocks,
    history,
  } = props;

  const extensions = markdownExtensions(
    mentions?.drawMention,
    mentions?.namesChip,
    pictures,
    drawTaskBox,
    drawCodeHeader,
    colorCode,
    drawDiagram,
    drawRaw,
  );

  const manager = documentManager(extensions);
  let held: HeldSources = { sources: new Map(), lead: "", ending: "" };

  const picking =
    mentions === undefined
      ? undefined
      : descriptionMentions(manager, (node) => held.sources.get(node), mentions);

  const slash =
    blocks === undefined
      ? undefined
      : descriptionSlash(blocks, (markdown) => manager.parse(markdown).content ?? []);

  const ending = lineEndingOf(markdown);
  const source = withLf(markdown);
  const ends = sendsOnEnter ? BLANK_ENDS.DROPPED : BLANK_ENDS.KEPT;

  const written = () =>
    withLineEnding(documentMarkdown(manager, editor.state.doc, held, ends), ending);

  const opened = documentOpened(manager, source, mentions);
  held = { sources: new Map(), lead: opened.lead, ending: opened.ending };
  let carried: readonly string[] = [];
  let laying = false;
  let breaking = false;
  let aria: EditorAria = {};
  const plain = plainPaste();

  const editor: Editor = new Editor({
    element: host,
    injectCSS: false,
    extensions: [
      ...extensions,
      Placeholder.configure({ placeholder: placeholderOf(placeholder, blocks !== undefined) }),
      commentAnchorMark,
      chipSpacing,
      ...formatReports(format),
    ],
    content: opened.content,
    contentType: "json",
    editorProps: {
      attributes: () => ({
        class: `${className} ${EDITOR_CLASS}`,
        ...rootAria(aria),
        "aria-label": label,
      }),
      transformPastedText: plain.heardText,
      transformPastedHTML: plain.heardHtml,
      handlePaste: (view, event, slice) => {
        const asPlain = plain.taken();

        if (pictures !== undefined && pastedPictures(view, event, pictures)) return true;

        if (asPlain) return pastedPlain(view, slice);

        return mentions === undefined ? false : pastedMention(view, event, mentions.pasted);
      },
      handleDrop: (view, event, _slice, moved) =>
        pictures === undefined ? false : droppedPictures(view, event, moved, pictures),
      handleTextInput: (view, from, to, words) =>
        typedAtChipSpace(view, from, to, words) ||
        (pictures !== undefined && pictureTyped(view, words)),
      transformPasted: (slice) =>
        pictures === undefined ? slice : copiedPictures(slice, pictures),
      handleKeyDown: (view, event) => {
        if (breaking || view.composing || isComposingKey(event)) {
          return false;
        }

        if (mentions?.onKey(event) === true) return true;

        if (blocks?.onKey(event) === true) return true;

        if (event.key === "Escape") {
          onFinish(caretSection(editor), FINISH.ESCAPE);

          return true;
        }

        if (sendsOnEnter ? enterSends(event) : modEnterSends(event)) {
          onFinish(caretSection(editor), FINISH.SUBMIT);

          return true;
        }

        if (sendsOnEnter && event.key === "Enter" && event.shiftKey) {
          if (lineAboveQuote(view.state, view.dispatch)) return true;
          breaking = true;
          editor.commands.keyboardShortcut("Enter");
          breaking = false;

          return true;
        }

        if (pictures !== undefined && pictureKeyDown(view, event)) return true;

        const { selection } = view.state;
        const picked = selection instanceof NodeSelection;
        const first = (selection.empty || picked) && selection.$from.index(0) === 0;

        if (onLeaveUp === undefined || event.key !== "ArrowUp" || !first) return false;

        if (!picked && !view.endOfTextblock("up")) return false;
        onLeaveUp();

        return true;
      },
    },
    onUpdate: ({ editor: updated }) => {
      if (laying) return;
      const markdown = written();
      onDraft(
        markdown,
        carried.length === 0 ? undefined : anchorsOf(updated.state.doc, markdown, carried),
      );
    },
  });

  laying = true;
  carried =
    anchors === undefined
      ? []
      : anchorsLaidIn(editor, markdown, anchors, new Set(anchors.map(({ thread }) => thread)), []);
  laying = false;

  if (picking !== undefined) editor.registerPlugin(picking.plugin);

  if (slash !== undefined) editor.registerPlugin(slash.plugin);
  held = sourcesOf(editor.state.doc, opened);
  const historySources = historyTakenUp(editor.view, history);

  if (historySources !== undefined) {
    held = { ...held, sources: new Map([...historySources, ...held.sources]) };
  }

  const onWords = placedOnWords(editor, placement);
  editor.view.dispatch(editor.state.tr.setSelection(onWords ?? placed(editor, placement)));

  const stepped = historySources !== undefined && history?.step !== undefined;

  if (stepped) historyStepped(editor.view, history);

  const laidInDropped = (at: DescriptionEditorPlacement | undefined) => {
    const dropped = at !== undefined && "pictures" in at ? at : undefined;

    if (dropped?.pictures !== undefined && pictures !== undefined) {
      laidInPictures(editor.view, dropped.pictures, pictures, undefined, dropped.landing);
    }
  };

  laidInDropped(placement);

  let onWordsAs = onWords === undefined && !stepped ? undefined : editor.state;

  if (focus) editor.view.focus();

  return {
    ...editorFormatting(editor),
    take: (sent, merged) => {
      const answer = documentTook(editor, manager, held, withLf(sent), withLf(merged), mentions);

      held = answer.held;

      return { base: withLineEnding(answer.base, ending), text: written() };
    },
    chooseMention: (mention) => picking?.choose(editor, mention),
    retypeMention: (words) => picking?.retype(editor, words),
    insertBlock: (block) => slash?.insert(editor, block),
    markdown: written,
    replaceAnchors: (text, next, open) => {
      if (editor.isDestroyed) return;
      const before = editor.state.doc;
      laying = true;
      carried = anchorsLaidIn(editor, text, next ?? [], new Set(open), carried);
      laying = false;
      held = heldAcrossMarks(before, editor.state.doc, held);
    },
    setAria: (next) => {
      if (sameAria(aria, next) || editor.isDestroyed) return;
      aria = next;

      if (!editor.view.composing) editor.view.updateState(editor.state);
    },
    focusAt: (placement) => {
      onWordsAs = undefined;
      const selection = placedOnWords(editor, placement) ?? placed(editor, placement);
      editor.view.dispatch(editor.state.tr.setSelection(selection));
      editor.view.focus();
      laidInDropped(placement);
    },
    wordsTop: () => {
      const { doc, selection } = editor.state;

      if (onWordsAs === undefined || doc !== onWordsAs.doc || !selection.eq(onWordsAs.selection)) {
        return undefined;
      }

      try {
        return editor.view.coordsAtPos(editor.state.selection.head).top;
      } catch {
        return undefined;
      }
    },
    caretWords: () => caretWords(editor),
    insertPictures: (files) => {
      if (pictures !== undefined) laidInPictures(editor.view, files, pictures);
    },
    settlePicture: (upload, src) => settledPicture(editor.view, upload, src),
    removePicture: (upload) => removedPicture(editor.view, upload),
    selectionSpan: () => {
      const { from, to, empty } = editor.state.selection;

      return empty ? undefined : editorSpan(editor, written(), from, to);
    },
    blockSpan: (element) => {
      const { doc } = editor.state;
      const at = editor.view.posAtDOM(element, 0);
      const resolved = doc.resolve(Math.min(Math.max(at, 0), doc.content.size));

      if (resolved.depth < 1) return undefined;

      for (let depth = resolved.depth; depth >= 1; depth -= 1) {
        const node = resolved.node(depth);

        if (LIST_ITEMS.has(node.type.name)) {
          const start = resolved.start(depth);
          const own = node.firstChild?.nodeSize ?? node.content.size;

          return editorSpan(editor, written(), start, start + own);
        }
      }

      return editorSpan(editor, written(), resolved.before(1), resolved.after(1));
    },
    history: () => historyOf(editor.state, written(), held.sources),
    destroy: () => editor.destroy(),
  };
}

function editorSpan(
  editor: Editor,
  text: string,
  from: number,
  to: number,
): EditorSpan | undefined {
  const { doc } = editor.state;
  const span = spanIn(doc, text, from, to);
  const quote = doc.textBetween(from, to, "\n", "\uFFFC").trim();

  return span === undefined || quote === "" ? undefined : { ...span, quote, text };
}
