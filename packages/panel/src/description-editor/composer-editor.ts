import { atWordAround } from "@repo/features/at-word";
import {
  INLINE_MARK,
  INLINE_SPAN,
  type InlineMark,
  type InlineMarkName,
  readInline,
  writeInline,
} from "@repo/features/composer-markdown";
import { descriptionAttachmentOf } from "@repo/features/description-attachment-link";
import {
  escapedLiteralMarkers,
  escapedMarkers,
  fileMarker,
  fileMarkers,
  isPictureName,
} from "@repo/features/file-marker";
import { fenceAfter } from "@repo/features/markdown-fence";
import { insideCode } from "@repo/features/mention-link";
import {
  cutReply,
  MESSAGE_BLOCK,
  messageBlocks,
  messageText,
  QUOTE_GAP,
  quoteOf,
} from "@repo/features/reply-quote";
import {
  leadingCommandToken,
  mentionAt,
  skillTokens,
  type TextRange,
} from "@repo/features/skill-mention";
import { skillWord } from "@repo/features/skill-word";
import { WRITING_BLOCK, WRITING_MARK } from "@repo/settings/shortcuts";
import { TEXT_LINK_MARK_ATTRIBUTES } from "@repo/ui/link-face";
import { type AnyExtension, Editor, Extension, getSchema, Node } from "@tiptap/core";
import {
  chainCommands,
  createParagraphNear,
  liftEmptyBlock,
  splitBlock,
} from "@tiptap/pm/commands";
import {
  DOMSerializer,
  Fragment,
  type Mark,
  type Node as PmNode,
  type ResolvedPos,
  type Schema,
  Slice,
} from "@tiptap/pm/model";
import {
  EditorState,
  Plugin,
  PluginKey,
  Selection,
  TextSelection,
  type Transaction,
} from "@tiptap/pm/state";
import type { EditorProps, EditorView } from "@tiptap/pm/view";
import StarterKit from "@tiptap/starter-kit";
import { CLIPBOARD_FLAVOR, COPIED_CHIP, COPIED_MESSAGE } from "../clipboard-flavor.js";
import { enterKeyHint, enterSends, modEnterSends } from "../enter-sends.js";
import { messageFormatted } from "../message-clipboard.js";
import { chipOverSelection, chipSpacing, spacedChip, typedAtChipSpace } from "./chip-spacing.js";
import {
  COMPOSER_INPUT,
  type ComposerDraft,
  type ComposerEditorHandle,
  type ComposerEditorProps,
  type ComposerInput,
  type ComposerMark,
  type ComposerTrigger,
  type CopiedFile,
  type EditorAria,
  type LinkedPicture,
  type MentionDrawer,
  type MentionNode,
  rootAria,
  sameAria,
  sameTrigger,
} from "./contract.js";
import { copiedFileOf, dataAddress, fileOfCopy, sameFile } from "./copied-files.js";
import { InlineCode } from "./inline-code.js";
import {
  MENTION_NODE,
  type MentionToken,
  mentionLink,
  mentionNode,
  mentionTokens,
  pastedMention,
} from "./mention-node.js";
import { plainPaste } from "./plain-paste.js";
import { lineAboveQuote, quoteNode } from "./quote-node.js";
import { editorFormatting, formatReports } from "./writing-format.js";
import { withoutTipTapChords, writingKeys } from "./writing-keys.js";

const EDITOR_CLASS = "composer-editor";

const COMPOSING_KEY_CODE = 229;

const COMMAND_META = "composer-command";

const CHIPPED_META = "composer-chipped";

const NAME_CHARACTER = /[A-Za-z0-9-]/u;

const SPACE = " ";
const NEWLINE = "\n";
const LINE_BREAK = /\r\n?|[\u2028\u2029]/gu;
const SKILL_NODE = "skill";
const FILE_NODE = COPIED_CHIP.FILE;
const QUOTE_NODE = "blockquote";
const HARD_BREAK_NODE = "hardBreak";
const PARAGRAPH_NODE = "paragraph";

const NO_COMMANDS: ReadonlySet<string> = new Set();

const NO_FILES: ReadonlySet<string> = new Set();

const NO_SKILLS: ReadonlySet<string> = new Set();

interface TextRun {
  readonly offset: number;
  readonly pos: number;
  readonly length: number;
}

const WRITING_ACTIONS = [...Object.values(WRITING_MARK), WRITING_BLOCK.QUOTE];

const INLINE_MARKS: ReadonlySet<string> = new Set(Object.values(INLINE_MARK));

function isInlineMark(name: string): name is InlineMarkName {
  return INLINE_MARKS.has(name);
}

function inlineMark(mark: Mark): InlineMark[] {
  const { name } = mark.type;

  if (!isInlineMark(name)) return [];

  return [{ name, href: name === INLINE_MARK.LINK ? String(mark.attrs.href) : undefined }];
}

function inlineText(node: PmNode): string {
  if (node.isText) return node.text ?? "";

  if (node.type.name === SKILL_NODE) return skillWord(String(node.attrs.name));

  if (node.type.name === FILE_NODE) return fileMarker(String(node.attrs.name));

  if (node.type.name === MENTION_NODE) {
    return mentionLink({ name: String(node.attrs.name), target: String(node.attrs.target) });
  }

  return node.type.name === HARD_BREAK_NODE ? NEWLINE : "";
}

function isQuote(node: PmNode): boolean {
  return node.type.name === QUOTE_NODE;
}

function quoteWords(node: PmNode): string {
  return fragmentText(node.content);
}

function writtenLine(nodes: readonly PmNode[]): ReturnType<typeof writeInline> {
  return writeInline(
    nodes.map((node) => ({
      text: inlineText(node),
      marks: node.isText ? node.marks.flatMap(inlineMark) : [],
      atom: !node.isText,
    })),
  );
}

function fragmentText(fragment: Fragment): string {
  const blocks: ({ kind: "quote"; words: string } | { kind: "words"; lines: string[] })[] = [];
  const inline: PmNode[] = [];
  fragment.forEach((node) => {
    const last = blocks.at(-1);

    if (isQuote(node)) blocks.push({ kind: MESSAGE_BLOCK.QUOTE, words: quoteWords(node) });
    else if (!node.isBlock) inline.push(node);
    else if (last?.kind === MESSAGE_BLOCK.WORDS) last.lines.push(fragmentText(node.content));
    else blocks.push({ kind: MESSAGE_BLOCK.WORDS, lines: [fragmentText(node.content)] });
  });

  return blocks.length === 0 ? writtenLine(inline).text : messageText(blocks);
}

function copiedText(slice: Slice): string {
  const only = slice.content.childCount === 1 ? slice.content.firstChild : null;
  const insideQuote = only !== null && isQuote(only) && slice.openStart > 0 && slice.openEnd > 0;

  return fragmentText(insideQuote ? only.content : slice.content);
}

function textOf(doc: PmNode): string {
  return fragmentText(doc.content);
}

function sentText(doc: PmNode, escapes: boolean): string {
  const text = textOf(doc);

  if (!escapes) return text;
  const runs = textRuns(doc);

  return escapedLiteralMarkers(text, (at) =>
    runs.some((run) => at >= run.offset && at < run.offset + run.length),
  );
}

function quotedOffset(line: string, at: number): number {
  const lines = line.split(NEWLINE);
  const before = line.slice(0, at).split(NEWLINE).length;
  let prefixes = 0;

  for (let index = 0; index < before; index += 1) prefixes += lines[index] === "" ? 1 : 2;

  return at + prefixes;
}

type LineRunsResult = { runs: TextRun[]; length: number };

function lineRuns(
  paragraph: PmNode,
  start: number,
  offset: number,
  quoted: boolean,
): LineRunsResult {
  const children: PmNode[] = [];
  const starts: number[] = [];
  paragraph.forEach((child, childStart) => {
    children.push(child);
    starts.push(start + 1 + childStart);
  });
  const line = writtenLine(children);

  const runs = line.segments.map((segment) => ({
    offset: offset + (quoted ? quotedOffset(line.text, segment.offset) : segment.offset),
    pos: (starts[segment.piece] ?? 0) + segment.from,
    length: segment.length,
  }));

  return { runs, length: quoted ? quoteOf(line.text).length : line.text.length };
}

function textRuns(doc: PmNode): TextRun[] {
  const runs: TextRun[] = [];
  let offset = 0;
  let previous: PmNode | undefined;
  doc.forEach((block, start) => {
    if (previous !== undefined) {
      offset += isQuote(previous) || isQuote(block) ? QUOTE_GAP.length : NEWLINE.length;
    }

    previous = block;

    if (!isQuote(block)) {
      const line = lineRuns(block, start, offset, false);
      runs.push(...line.runs);
      offset += line.length;

      return;
    }

    block.forEach((paragraph, childStart) => {
      if (childStart > 0) offset += NEWLINE.length;
      const line = lineRuns(paragraph, start + 1 + childStart, offset, true);
      runs.push(...line.runs);
      offset += line.length;
    });
  });

  return runs;
}

function placeOf(
  runs: readonly TextRun[],
  range: TextRange,
): { from: number; to: number } | undefined {
  const run = runs.find(
    (each) => range.start >= each.offset && range.end <= each.offset + each.length,
  );

  if (run === undefined) return undefined;

  return { from: run.pos + range.start - run.offset, to: run.pos + range.end - run.offset };
}

function textBetween(doc: PmNode, from: number, to: number): string {
  return textOf(doc.cut(from, to));
}

function offsetAt(doc: PmNode, pos: number): number {
  const run = textRuns(doc).find((each) => pos >= each.pos && pos <= each.pos + each.length);

  return run === undefined ? textBetween(doc, 0, pos).length : run.offset + pos - run.pos;
}

interface ChipToken {
  readonly start: number;
  readonly end: number;
  readonly node: (schema: Schema) => PmNode;
}

interface Chipping {
  readonly skills: ReadonlySet<string>;
  readonly commands: ReadonlySet<string>;
  readonly files: ReadonlySet<string>;
  readonly mentions: boolean;
  readonly escapes: boolean;
}

function fileTokens(text: string, files: ReadonlySet<string>): readonly ChipToken[] {
  return fileMarkers(text)
    .filter((marker) => files.has(marker.name))
    .map((marker) => ({
      start: marker.start,
      end: marker.end,
      node: (schema: Schema) => schema.node(FILE_NODE, { name: marker.name }),
    }));
}

function chipTokens(
  text: string,
  { skills, commands, files, mentions: takesMentions, escapes }: Chipping,
): readonly ChipToken[] {
  const mentions = (takesMentions ? mentionTokens(text) : []).map(
    (token: MentionToken): ChipToken => ({
      start: token.start,
      end: token.end,
      node: (schema) => schema.node(MENTION_NODE, { ...token.mention }),
    }),
  );

  const leading = leadingCommandToken(text, commands);

  const commanded = (leading === undefined ? [] : [leading]).map(
    (range): ChipToken => ({
      ...range,
      node: (schema) =>
        schema.node(SKILL_NODE, { name: text.slice(range.start + 1, range.end), command: true }),
    }),
  );

  const skilled = skillTokens(text, skills)
    .filter((range) => range.start !== leading?.start)
    .filter((range) => !mentions.some((each) => range.start < each.end && range.end > each.start))
    .map(
      (range): ChipToken => ({
        ...range,
        node: (schema) => schema.node(SKILL_NODE, { name: text.slice(range.start + 1, range.end) }),
      }),
    );

  const filed = fileTokens(text, files).filter(
    (token) => !mentions.some((each) => token.start < each.end && token.end > each.start),
  );

  const typed = (escapes ? escapedMarkers(text) : [])
    .filter((token) => !mentions.some((each) => token.start < each.end && token.end > each.start))
    .map(
      (token): ChipToken => ({
        start: token.start,
        end: token.end,
        node: (schema) => schema.text(text.slice(token.start + 1, token.end)),
      }),
    );

  return [...mentions, ...commanded, ...skilled, ...filed, ...typed].sort(
    (first, second) => first.start - second.start,
  );
}

function schemaMark(schema: Schema, mark: InlineMark): Mark {
  return schema.mark(mark.name, mark.href === undefined ? null : { href: mark.href });
}

function literalParagraph(schema: Schema, line: string): PmNode {
  return schema.node(PARAGRAPH_NODE, null, line === "" ? [] : [schema.text(line)]);
}

function paragraphsOf(schema: Schema, text: string, chipping: Chipping): PmNode[] {
  const tokens = chipTokens(text, chipping);
  const paragraphs: PmNode[] = [];
  let lineStart = 0;
  let fence: string | undefined;

  for (const line of text.split(NEWLINE)) {
    const lineEnd = lineStart + line.length;
    const fenceBefore = fence;
    fence = fenceAfter(fence, line);

    if (fenceBefore !== undefined || fence !== undefined) {
      paragraphs.push(literalParagraph(schema, line));
      lineStart = lineEnd + NEWLINE.length;
      continue;
    }

    const chips = tokens.filter((each) => each.start >= lineStart && each.end <= lineEnd);

    const atoms = chips.map((each) => ({
      start: each.start - lineStart,
      end: each.end - lineStart,
    }));

    const children = readInline(line, atoms).map((span) =>
      span.kind === INLINE_SPAN.ATOM
        ? (chips.find((each) => each.start === lineStart + span.from)?.node(schema) ??
          schema.text(line.slice(span.from, span.to)))
        : schema.text(
            line.slice(span.from, span.to),
            span.marks.map((mark) => schemaMark(schema, mark)),
          ),
    );

    paragraphs.push(schema.node("paragraph", null, children));
    lineStart = lineEnd + NEWLINE.length;
  }

  return paragraphs;
}

function documentOf(schema: Schema, text: string, chipping: Chipping): PmNode {
  const blocks = messageBlocks(text);

  const nodes = blocks.flatMap((block) =>
    block.kind === MESSAGE_BLOCK.QUOTE
      ? [schema.node(QUOTE_NODE, null, paragraphsOf(schema, block.words, chipping))]
      : paragraphsOf(schema, block.lines.join(NEWLINE), chipping),
  );

  if (blocks.at(-1)?.kind === MESSAGE_BLOCK.QUOTE) nodes.push(schema.node("paragraph"));

  return schema.topNodeType.create(null, nodes);
}

function sliceOf(schema: Schema, text: string, chipping: Chipping): Slice {
  return Slice.maxOpen(
    documentOf(schema, text, { ...chipping, commands: NO_COMMANDS, files: NO_FILES }).content,
  );
}

function chipped(
  state: EditorState,
  chipping: Pick<Chipping, "skills" | "commands">,
  spareCaret: boolean,
): Transaction | undefined {
  const { doc, selection, schema } = state;
  const runs = textRuns(doc);
  const text = textOf(doc);
  const caret = selection.empty ? offsetAt(doc, selection.from) : undefined;
  const leading = leadingCommandToken(text, chipping.commands);

  const tokens: {
    start: number;
    end: number;
    node: (place: { from: number; to: number }) => PmNode;
  }[] = [
    ...(leading === undefined ? [] : [leading]).map((token) => ({
      ...token,
      node: (place: { from: number; to: number }) =>
        schema.node(SKILL_NODE, {
          name: doc.textBetween(place.from + 1, place.to),
          command: true,
        }),
    })),
    ...skillTokens(text, chipping.skills)
      .filter((token) => token.start !== leading?.start)
      .map((token) => ({
        ...token,
        node: (place: { from: number; to: number }) =>
          schema.node(SKILL_NODE, { name: doc.textBetween(place.from + 1, place.to) }),
      })),
  ];

  const places = tokens
    .filter((token) => !spareCaret || token.end !== caret)
    .flatMap((token) => {
      const place = placeOf(runs, token);

      return place === undefined ? [] : [{ ...place, node: token.node(place) }];
    })
    .sort((first, second) => first.from - second.from);

  if (places.length === 0) return undefined;
  const tr = state.tr;

  for (const place of places.reverse()) tr.replaceWith(place.from, place.to, place.node);

  return tr.setMeta(CHIPPED_META, true);
}

const DOCUMENT_ENTER = chainCommands(
  lineAboveQuote,
  createParagraphNear,
  liftEmptyBlock,
  splitBlock,
);

function removedChip(view: EditorView, key: string): boolean {
  const { selection } = view.state;

  if (!selection.empty || (key !== "Backspace" && key !== "Delete")) return false;
  const back = key === "Backspace";
  const beside = back ? selection.$from.nodeBefore : selection.$from.nodeAfter;

  if (beside === null || beside === undefined || !isChip(beside)) return false;
  const from = back ? selection.from - 1 : selection.from;
  view.dispatch(view.state.tr.delete(from, from + 1).scrollIntoView());

  return true;
}

function composing(view: EditorView, event: KeyboardEvent): boolean {
  return event.isComposing || view.composing || event.keyCode === COMPOSING_KEY_CODE;
}

interface TriggerWord {
  readonly start: number;
  readonly query: string;
  readonly end: number;
}

type TriggerFinder = (text: string, caret: number) => TriggerWord | undefined;

function slashWord(text: string, caret: number): TriggerWord | undefined {
  const mention = mentionAt(text, caret);

  if (mention === undefined) return undefined;
  let end = caret;

  while (end < text.length && NAME_CHARACTER.test(text[end] ?? "")) end += 1;

  return { ...mention, end };
}

function atWord(text: string, caret: number): TriggerWord | undefined {
  const word = atWordAround(text.slice(0, caret), text.slice(caret));

  if (word === undefined) return undefined;
  const start = caret - word.query.length - 1;

  if (insideCode(text, start)) return undefined;

  return { start, query: word.query, end: caret + word.rest };
}

function triggerAt(
  view: EditorView,
  find: TriggerFinder,
): { readonly trigger: ComposerTrigger; readonly from: number; readonly to: number } | undefined {
  const { doc, selection } = view.state;

  if (!selection.empty || !view.hasFocus()) return undefined;
  const text = textOf(doc);
  const caret = offsetAt(doc, selection.from);
  const word = find(text, caret);

  if (word === undefined) return undefined;
  const runs = textRuns(doc);
  const typed = placeOf(runs, { start: word.start, end: caret });

  if (typed === undefined) return undefined;
  const whole = placeOf(runs, { start: word.start, end: word.end }) ?? typed;
  const box = view.coordsAtPos(typed.from);

  return {
    trigger: {
      start: word.start,
      query: word.query,
      rect: { left: box.left, top: box.top, bottom: box.bottom },
    },
    from: whole.from,
    to: whole.to,
  };
}

function skillNode(drawChip: ComposerEditorProps["drawChip"], known: (name: string) => boolean) {
  return Node.create({
    name: SKILL_NODE,
    group: "inline",
    inline: true,
    atom: true,
    selectable: false,
    addAttributes() {
      return {
        name: { default: "", rendered: false },
        command: { default: false, rendered: false },
      };
    },
    parseHTML() {
      return [
        {
          tag: "span[data-chip]",
          getAttrs: (element) => {
            const name = element.textContent.replace(/^\//u, "");

            return known(name) ? { name } : false;
          },
        },
      ];
    },
    renderHTML({ node }) {
      return ["span", { "data-chip": SKILL_NODE }, skillWord(String(node.attrs.name))];
    },
    renderText({ node }) {
      return skillWord(String(node.attrs.name));
    },
    addNodeView() {
      return ({ node }) => {
        const dom = document.createElement("span");
        dom.contentEditable = "false";
        dom.dataset.chip = SKILL_NODE;

        const undraw = drawChip(dom, {
          name: String(node.attrs.name),
          command: node.attrs.command === true,
        });

        return { dom, ignoreMutation: () => true, destroy: undraw };
      };
    },
  });
}

function fileNode(
  drawFile: ComposerEditorProps["drawFile"],
  held: (name: string) => boolean,
  copied: (name: string) => CopiedFile | undefined,
) {
  const chipAttrs = (words: string, address: string | null) => {
    const name = fileMarkers(words)[0]?.name;
    const carries = copiedFileOf(address) !== undefined;

    if (name === undefined || (!carries && !held(name))) return false;

    return { name, copied: carries ? address : null };
  };

  return Node.create({
    name: FILE_NODE,
    group: "inline",
    inline: true,
    atom: true,
    selectable: false,
    addAttributes() {
      return {
        name: { default: "", rendered: false },
        copied: { default: null, rendered: false },
        linked: { default: null, rendered: false },
      };
    },
    parseHTML() {
      return [
        {
          tag: `img[data-chip="${FILE_NODE}"]`,
          getAttrs: (element) =>
            chipAttrs(element.getAttribute("alt") ?? "", element.getAttribute("src")),
        },
        {
          tag: `span[data-chip="${FILE_NODE}"]`,
          getAttrs: (element) => chipAttrs(element.textContent, element.getAttribute("data-file")),
        },
        {
          tag: "img[src]",
          getAttrs: (element) => {
            const address = element.getAttribute("src") ?? "";

            if (descriptionAttachmentOf(address) === undefined) return false;

            return { name: element.getAttribute("alt") ?? "", linked: address };
          },
        },
      ];
    },
    renderHTML({ node }) {
      const marker = fileMarker(String(node.attrs.name));
      const file = copied(String(node.attrs.name));

      if (file === undefined || file.data === "") {
        return ["span", { "data-chip": FILE_NODE }, marker];
      }

      if (file.mediaType.startsWith("image/")) {
        return ["img", { "data-chip": FILE_NODE, alt: marker, src: dataAddress(file) }];
      }

      return ["span", { "data-chip": FILE_NODE, "data-file": dataAddress(file) }, marker];
    },
    renderText({ node }) {
      return fileMarker(String(node.attrs.name));
    },
    addNodeView() {
      return ({ node }) => {
        const dom = document.createElement("span");
        dom.contentEditable = "false";
        dom.dataset.chip = FILE_NODE;
        const name = String(node.attrs.name);

        if (drawFile === undefined) dom.textContent = fileMarker(name);
        const undraw = drawFile?.(dom, name) ?? (() => undefined);

        return { dom, ignoreMutation: () => true, destroy: undraw };
      };
    },
  });
}

function composerMentionNode(drawMention: MentionDrawer | undefined) {
  return mentionNode(drawMention).extend({
    renderHTML({ node }) {
      const { name, target } = node.attrs;

      return ["a", { "data-chip": MENTION_NODE, href: String(target) }, `@${String(name)}`];
    },
  });
}

interface ChipsKnown {
  readonly known: (name: string) => boolean;
  readonly held: (name: string) => boolean;
  readonly copied: (name: string) => CopiedFile | undefined;
}

function composerExtensions(
  props: Pick<ComposerEditorProps, "drawChip" | "drawFile" | "mentions" | "format">,
  chips: ChipsKnown,
): AnyExtension[] {
  const kit = StarterKit.configure({
    blockquote: false,
    bulletList: false,
    code: false,
    codeBlock: false,
    dropcursor: false,
    heading: false,
    horizontalRule: false,
    listItem: false,
    listKeymap: false,
    link: { autolink: false, openOnClick: false, HTMLAttributes: TEXT_LINK_MARK_ATTRIBUTES },
    orderedList: false,
    underline: false,
    trailingNode: false,
  });

  return [
    withoutTipTapChords(kit),
    withoutTipTapChords(InlineCode),
    writingKeys.configure({ actions: WRITING_ACTIONS }),
    ...formatReports(props.format),
    skillNode(props.drawChip, chips.known),
    fileNode(props.drawFile, chips.held, chips.copied),
    composerMentionNode(props.mentions?.drawMention),
    quoteNode(true),
  ];
}

function isChip(node: PmNode): boolean {
  const { name } = node.type;

  return name === SKILL_NODE || name === FILE_NODE || name === MENTION_NODE;
}

function unmarkedChips(tr: Transaction): Transaction {
  tr.doc.descendants((node, pos) => {
    if (isChip(node) && node.marks.length > 0) tr.removeMark(pos, pos + node.nodeSize);

    return !node.isInline;
  });

  return tr;
}

interface ComposerState {
  skills: ReadonlySet<string>;
  commands: ReadonlySet<string>;
  files: ReadonlySet<string>;
  input: ComposerInput;
  aria: EditorAria;
  emitted: string;
  laying: string | undefined;
  reported: ComposerTrigger | undefined;
  trigger: ReturnType<typeof triggerAt>;
  mentionReported: ComposerTrigger | undefined;
  mentionTrigger: ReturnType<typeof triggerAt>;
  readonly mentions: boolean;
  readonly escapes: boolean;
  marks: Map<symbol, number>;
}

interface ParkedDraft {
  readonly state: EditorState;
  readonly marks: Map<symbol, number>;
}

function reported(view: EditorView, state: ComposerState, props: ComposerEditorProps): void {
  state.trigger = triggerAt(view, slashWord);
  const next = state.trigger?.trigger;

  if (!sameTrigger(next, state.reported)) {
    state.reported = next;
    props.onTrigger(next);
  }

  const { mentions } = props;

  if (mentions === undefined) return;
  state.mentionTrigger = triggerAt(view, atWord);
  const mention = state.mentionTrigger?.trigger;

  if (sameTrigger(mention, state.mentionReported)) return;
  state.mentionReported = mention;
  mentions.onTrigger(mention);
}

function guardPlugin(state: ComposerState, props: ComposerEditorProps): Plugin {
  return new Plugin({
    key: new PluginKey("composer-guard"),
    filterTransaction: (tr, before) => {
      if (!tr.docChanged) return true;

      if (state.input === COMPOSER_INPUT.READ_ONLY && tr.getMeta(COMMAND_META) !== true)
        return false;
      const length = sentText(tr.doc, state.escapes).length;

      return length <= props.maxLength || length <= sentText(before.doc, state.escapes).length;
    },
    appendTransaction: (transactions, _old, now) => {
      const chipping = transactions.some((tr) => tr.getMeta(CHIPPED_META) === true);
      const tr = unmarkedChips((chipping ? undefined : chipped(now, state, true)) ?? now.tr);

      return tr.docChanged ? tr : undefined;
    },
    view: () => ({ update: (view) => reported(view, state, props) }),
  });
}

function inFence(text: string, at: number): boolean {
  let fence: string | undefined;
  let start = 0;

  for (const line of text.split(NEWLINE)) {
    const before = fence;
    fence = fenceAfter(fence, line);

    if (at <= start + line.length) return before !== undefined || fence !== undefined;
    start += line.length + NEWLINE.length;
  }

  return false;
}

function caretInCode(text: string, caret: number): boolean {
  if (insideCode(text, caret)) return true;

  return caret > 0 && text[caret - 1] !== NEWLINE && insideCode(text, caret - 1);
}

function inlineNodes(fragment: Fragment): PmNode[] {
  const nodes: PmNode[] = [];
  fragment.descendants((node) => {
    if (node.isInline) nodes.push(node);

    return !node.isInline;
  });

  return nodes;
}

function withChips(fragment: Fragment, chip: (node: PmNode) => PmNode | undefined): Fragment {
  const nodes: PmNode[] = [];
  fragment.forEach((node) => {
    const made = node.type.name === FILE_NODE ? chip(node) : undefined;

    if (made !== undefined) nodes.push(made);
    else if (node.type.name !== FILE_NODE) {
      nodes.push(node.isLeaf ? node : node.copy(withChips(node.content, chip)));
    }
  });

  return Fragment.fromArray(nodes);
}

function carriedFile(node: PmNode): CopiedFile | undefined {
  const { copied } = node.attrs;

  return node.type.name === FILE_NODE && copied !== null ? copiedFileOf(String(copied)) : undefined;
}

function linkedPicture(node: PmNode): LinkedPicture | undefined {
  const { linked, name } = node.attrs;

  return node.type.name === FILE_NODE && linked !== null
    ? { address: String(linked), alt: String(name) }
    : undefined;
}

function adoptedSlice(slice: Slice, state: ComposerState, props: ComposerEditorProps): Slice {
  const inline = inlineNodes(slice.content);

  const carried = inline.flatMap((node) => {
    const file = carriedFile(node);

    return file === undefined ? [] : [{ node, file, name: String(node.attrs.name) }];
  });

  const linked = inline.flatMap((node) => {
    const picture = linkedPicture(node);

    return picture === undefined ? [] : [{ node, picture }];
  });

  if (carried.length === 0 && linked.length === 0) return slice;
  const copies = state.input === COMPOSER_INPUT.EDITABLE ? props.fileCopies : undefined;

  const firstOf = (each: (typeof carried)[number]) =>
    carried.find((other) => other.name === each.name && sameFile(other.file, each.file)) ?? each;

  const fresh = carried.filter((each) => {
    const known = copies?.copied(each.name);

    return firstOf(each) === each && (known === undefined || !sameFile(known, each.file));
  });

  const taken =
    fresh.length === 0
      ? []
      : copies?.pasted(
          fresh.map((each) => fileOfCopy(each.file, isPictureName(each.name) ? "" : each.name)),
        );

  const linkedOnce = linked.filter(
    (each, at) =>
      linked.findIndex((other) => other.picture.address === each.picture.address) === at,
  );

  const read =
    linkedOnce.length === 0 ? [] : copies?.linked(linkedOnce.map((each) => each.picture));

  const names = new Map<PmNode, string | undefined>([
    ...carried.map((each): [PmNode, string | undefined] => {
      const at = fresh.indexOf(firstOf(each));

      return [each.node, at === -1 ? each.name : taken?.[at]];
    }),
    ...linked.map((each): [PmNode, string | undefined] => {
      const at = linkedOnce.findIndex((other) => other.picture.address === each.picture.address);

      return [each.node, read?.[at]];
    }),
  ]);

  state.files = new Set([
    ...state.files,
    ...[...names.values()].filter((name) => name !== undefined),
  ]);

  const content = withChips(slice.content, (node) => {
    if (!names.has(node)) return node;
    const name = names.get(node);

    if (name !== undefined) return node.type.schema.node(FILE_NODE, { name });

    return linkedPicture(node) === undefined
      ? node.type.schema.text(fileMarker(String(node.attrs.name)), node.marks)
      : undefined;
  });

  return new Slice(content, slice.openStart, slice.openEnd);
}

function withNewlines(text: string): string {
  return text.replace(LINE_BREAK, NEWLINE);
}

function loneMention(slice: Slice): MentionNode | undefined {
  const line = slice.content.childCount === 1 ? slice.content.firstChild : null;
  const only = line?.type.name === PARAGRAPH_NODE && line.childCount === 1 ? line.firstChild : null;

  if (only?.type.name !== MENTION_NODE) return undefined;

  return { name: String(only.attrs.name), target: String(only.attrs.target) };
}

function literalSlice(schema: Schema, text: string): Slice {
  const lines = text.split(NEWLINE).map((line) => literalParagraph(schema, line));

  return Slice.maxOpen(Fragment.fromArray(lines));
}

function pasted(
  view: EditorView,
  event: ClipboardEvent,
  slice: Slice,
  asPlain: boolean,
  state: ComposerState,
  props: ComposerEditorProps,
): boolean {
  const files = [...(event.clipboardData?.files ?? [])];

  if (files.length > 0 && props.onPasteFiles(files)) return true;

  if (state.input === COMPOSER_INPUT.READ_ONLY) return true;
  const { doc, selection, schema } = view.state;
  const inCode = caretInCode(textOf(doc), offsetAt(doc, selection.from));
  const carried = withNewlines(event.clipboardData?.getData(CLIPBOARD_FLAVOR.MARKDOWN) ?? "");
  const rich = !asPlain && carried !== "";
  const plain = withNewlines(event.clipboardData?.getData(CLIPBOARD_FLAVOR.PLAIN) ?? "");
  const literal = rich && inCode;

  const given = !rich
    ? slice
    : literal
      ? literalSlice(schema, plain)
      : sliceOf(schema, carried, state);

  const words = fragmentText(given.content);

  if (props.onPasteText?.(words) === true) return true;

  const over = (pasting: string) =>
    sentText(view.state.tr.replaceSelection(sliceOf(schema, pasting, state)).doc, state.escapes)
      .length - props.maxLength;

  const mention = asPlain
    ? undefined
    : !rich
      ? props.mentions?.pasted(words)
      : literal
        ? undefined
        : loneMention(given);

  if (mention !== undefined && over(`${mentionLink(mention)}${SPACE}`) <= 0 && !inCode) {
    return pastedMention(view, event, () => mention);
  }

  if (rich && over(words) <= 0) {
    view.dispatch(view.state.tr.replaceSelection(given).scrollIntoView().setMeta("paste", true));

    return true;
  }

  const whole = rich ? plain : words;
  let kept = whole;

  for (let excess = over(kept); excess > 0 && kept !== ""; excess = over(kept)) {
    kept = kept.slice(0, Math.max(0, kept.length - excess));
  }

  if (!rich && kept === words) return false;

  if (kept !== "") {
    const laid = literal ? literalSlice(schema, kept) : sliceOf(schema, kept, state);
    view.dispatch(view.state.tr.replaceSelection(laid).scrollIntoView());
  }

  if (kept !== whole) props.onPasteCut?.();

  return true;
}

function copiedAlone(view: EditorView, props: ComposerEditorProps): void {
  const slice = view.state.selection.content();
  const chips = inlineNodes(slice.content).filter((node) => node.type.name === FILE_NODE);
  const only = chips.length === 1 ? chips[0] : undefined;

  if (only === undefined || props.fileCopies === undefined) return;
  const name = String(only.attrs.name);

  if (fragmentText(slice.content).trim() !== fileMarker(name)) return;
  const { dom, text } = view.serializeForClipboard(slice);
  props.fileCopies.copiedAlone(name, { html: dom.innerHTML, text });
}

function composerProps(state: ComposerState, props: ComposerEditorProps): EditorProps {
  const plain = plainPaste();

  return {
    attributes: () => ({
      class: `${props.className} ${EDITOR_CLASS}`,
      ...rootAria(state.aria),
      "aria-label": props.label,
      enterkeyhint: enterKeyHint(props.enterWrites === true),
    }),
    handleKeyDown: (view, event) => {
      if (composing(view, event)) return false;

      if (props.onKey(event) || removedChip(view, event.key)) return true;

      if (event.shiftKey) {
        const plain = event.key === "Enter" && !event.metaKey && !event.ctrlKey && !event.altKey;

        return plain && DOCUMENT_ENTER(view.state, view.dispatch);
      }

      if (!(props.enterWrites === true ? modEnterSends(event) : enterSends(event))) return false;
      props.onEnter();

      return true;
    },
    handleTextInput: (view, from, to, text, typed) => {
      const { doc } = view.state;

      if (typedAtChipSpace(view, from, to, text)) return true;

      if (!inFence(textOf(doc), offsetAt(doc, from))) return false;
      view.dispatch(typed());

      return true;
    },
    handleDOMEvents: {
      beforeinput: (_view, event) => {
        if (state.input !== COMPOSER_INPUT.READ_ONLY) return false;
        event.preventDefault();

        return true;
      },
      blur: (view) => {
        reported(view, state, props);

        return false;
      },
      focus: (view) => {
        reported(view, state, props);

        return false;
      },
      copy: (view) => {
        copiedAlone(view, props);

        return false;
      },
      cut: (view) => {
        copiedAlone(view, props);

        return false;
      },
      scroll: (view) => {
        reported(view, state, props);

        return false;
      },
    },
    transformPasted: (slice) => adoptedSlice(slice, state, props),
    handlePaste: (view, event, slice) => pasted(view, event, slice, plain.taken(), state, props),
    handleDrop: (_view, event) => event.dataTransfer?.types.includes("Files") === true,
    transformPastedHTML: (html, view) => pastedMessage(plain.heardHtml(html, view)),
    transformPastedText: (text, asPlain, view) =>
      withNewlines(plain.heardText(text, asPlain, view)),
    clipboardTextParser: (text, _context, _plain, view) => sliceOf(view.state.schema, text, state),
    clipboardTextSerializer: copiedText,
  };
}

function commanded(editor: Editor, tr: Transaction): void {
  editor.view.dispatch(
    tr.setMeta(COMMAND_META, true).setMeta("addToHistory", false).scrollIntoView(),
  );
}

function focusedAtCaret(editor: Editor): void {
  editor.view.dom.ownerDocument.getSelection()?.removeAllRanges();
  editor.view.focus();
}

function laidIn(editor: Editor, state: ComposerState, text: string): void {
  const { doc, schema } = editor.state;

  const tr = editor.state.tr.replaceWith(
    0,
    doc.content.size,
    documentOf(schema, text, state).content,
  );

  state.laying = text;
  commanded(editor, tr.setSelection(TextSelection.atEnd(tr.doc)).setMeta(CHIPPED_META, true));
  state.laying = undefined;

  if (editor.view.hasFocus()) focusedAtCaret(editor);
}

function needsSpace(node: PmNode | null | undefined, after: boolean): boolean {
  if (node === null || node === undefined) return false;
  const words = inlineText(node);
  const character = after ? words[0] : words.at(-1);

  return character !== undefined && !/\s/u.test(character);
}

function insertedAt(
  editor: Editor,
  state: ComposerState,
  maxLength: number,
  pos: number,
  words: string,
): boolean {
  const { doc, schema } = editor.state;
  const $pos = doc.resolve(pos);
  const lead = needsSpace($pos.nodeBefore, false) ? SPACE : "";
  const trail = needsSpace($pos.nodeAfter, true) ? SPACE : "";
  const used = sentText(doc, state.escapes).length + lead.length + trail.length;
  const room = Math.max(0, maxLength - used);
  const fitting = words.slice(0, room).trim();

  if (fitting === "") return false;
  const tr = editor.state.tr.replace(pos, pos, sliceOf(schema, `${lead}${fitting}${trail}`, state));
  commanded(
    editor,
    tr.setSelection(TextSelection.create(tr.doc, tr.mapping.map(pos) - trail.length)),
  );
  editor.view.focus();

  return true;
}

function insertedFilesAt(
  editor: Editor,
  state: ComposerState,
  maxLength: number,
  pos: number,
  names: readonly string[],
): boolean {
  const { doc, schema } = editor.state;
  const $pos = doc.resolve(pos);

  if (names.length === 0 || !$pos.parent.inlineContent) return false;
  state.files = new Set([...state.files, ...names]);

  const chips = names.flatMap((name, index) => [
    ...(index > 0 ? [schema.text(SPACE)] : []),
    schema.node(FILE_NODE, { name }),
  ]);

  const laid = editor.state.tr.insert(pos, chips);
  const tr = spacedChip(laid, pos, laid.mapping.map(pos));

  if (sentText(tr.doc, state.escapes).length > maxLength) return false;
  editor.view.dispatch(tr.setMeta(COMMAND_META, true).setMeta(CHIPPED_META, true).scrollIntoView());
  editor.view.focus();

  return true;
}

function removedFiles(editor: Editor, names: readonly string[]): void {
  const { doc } = editor.state;
  const ranges: { from: number; to: number }[] = [];
  doc.descendants((node, pos) => {
    if (node.type.name !== FILE_NODE || !names.includes(String(node.attrs.name))) return;
    const end = pos + node.nodeSize;
    const spaced = doc.textBetween(end, Math.min(end + 1, doc.content.size)) === SPACE;
    ranges.push({ from: pos, to: spaced ? end + SPACE.length : end });
  });

  if (ranges.length === 0) return;
  const tr = editor.state.tr;

  for (const range of ranges.reverse()) tr.delete(range.from, range.to);
  editor.view.dispatch(tr.setMeta(COMMAND_META, true).setMeta("addToHistory", false));
}

function choseChip(editor: Editor, word: ReturnType<typeof triggerAt>, chip: PmNode): void {
  if (word === undefined) return;
  const tr = editor.state.tr.replaceWith(word.from, word.to, chip);
  editor.view.dispatch(spacedChip(tr, word.from, word.from + chip.nodeSize).scrollIntoView());
}

function retypedWord(editor: Editor, word: ReturnType<typeof triggerAt>, words: string): void {
  if (word === undefined) return;
  const typed = `@${words}`;
  const tr = editor.state.tr.insertText(typed, word.from, word.to);
  editor.view.dispatch(tr.setSelection(TextSelection.create(tr.doc, word.from + typed.length)));
}

function laidInMention(
  editor: Editor,
  state: ComposerState,
  maxLength: number,
  mention: MentionNode,
): void {
  if (state.input !== COMPOSER_INPUT.EDITABLE) return;
  const chip = editor.schema.node(MENTION_NODE, { name: mention.name, target: mention.target });
  const tr = chipOverSelection(editor.state, chip);

  if (sentText(tr.doc, state.escapes).length > maxLength) return;
  editor.view.dispatch(tr.scrollIntoView());
  editor.view.focus();
}

function quotedAt(editor: Editor, chipping: Chipping, words: string): Transaction {
  const { doc, selection, schema } = editor.state;
  const { $from } = selection;
  const line = doc.child($from.index(0));
  const quote = schema.node(QUOTE_NODE, null, paragraphsOf(schema, words, chipping));
  const from = $from.before(1);
  const empty = line.type.name === "paragraph" && line.content.size === 0;

  const tr = empty
    ? editor.state.tr.replaceWith(from, from + line.nodeSize, quote)
    : editor.state.tr.insert(from + line.nodeSize, quote);

  const under = (empty ? from : from + line.nodeSize) + quote.nodeSize;
  const next = tr.doc.nodeAt(under);

  if (next === null || next.type.name !== "paragraph" || next.content.size > 0) {
    tr.insert(under, schema.node("paragraph"));
  }

  return tr.setSelection(TextSelection.create(tr.doc, under + 1));
}

function laidInQuote(
  editor: Editor,
  state: ComposerState,
  maxLength: number,
  words: string,
): boolean {
  if (state.input !== COMPOSER_INPUT.EDITABLE || editor.state.selection.$from.depth < 1) {
    return false;
  }

  let kept = words;

  while (kept !== "") {
    const tr = quotedAt(editor, { ...state, files: NO_FILES }, kept);
    const over = sentText(tr.doc, state.escapes).length - maxLength;

    if (over <= 0) {
      editor.view.dispatch(tr.scrollIntoView());
      focusedAtCaret(editor);

      return true;
    }

    kept = cutReply(kept, kept.length - over);
  }

  return false;
}

function inlineBefore($at: ResolvedPos): number {
  if ($at.parent.inlineContent) return $at.pos;

  return Selection.findFrom($at, -1, true)?.to ?? $at.pos;
}

function marked(
  editor: Editor,
  state: ComposerState,
  maxLength: number,
  $at: ResolvedPos,
): ComposerMark {
  const mark = Symbol("mark");
  state.marks.set(mark, inlineBefore($at));

  return {
    insert: (words) => {
      const pos = state.marks.get(mark);
      state.marks.delete(mark);

      return pos !== undefined && insertedAt(editor, state, maxLength, pos, words);
    },
    insertFiles: (names) => {
      const pos = state.marks.get(mark);
      state.marks.delete(mark);

      return pos !== undefined && insertedFilesAt(editor, state, maxLength, pos, names);
    },
    release: () => {
      state.marks.delete(mark);
    },
  };
}

function attributed(
  editor: Editor,
  attributes: Readonly<Record<string, string | undefined>>,
): void {
  for (const [name, value] of Object.entries(attributes)) {
    if (value === undefined) editor.view.dom.removeAttribute(name);
    else editor.view.dom.setAttribute(name, value);
  }
}

function composerHtml(words: string, files: ReadonlyMap<string, CopiedFile>): string {
  const schema = getSchema(
    composerExtensions(
      {
        drawChip: () => () => undefined,
        drawFile: undefined,
        mentions: undefined,
        format: undefined,
      },
      { known: () => false, held: (name) => files.has(name), copied: (name) => files.get(name) },
    ),
  );

  const doc = documentOf(schema, words, {
    skills: NO_SKILLS,
    commands: NO_COMMANDS,
    files: new Set(files.keys()),
    mentions: true,
    escapes: true,
  });

  const host = document.createElement("div");
  host.append(DOMSerializer.fromSchema(schema).serializeFragment(doc.content));
  const open = (edge: PmNode | null) => (edge?.isTextblock === true ? 1 : 0);
  host.firstElementChild?.setAttribute(
    "data-pm-slice",
    `${String(open(doc.firstChild))} ${String(open(doc.lastChild))} []`,
  );

  return host.innerHTML;
}

const SHOWN_ATTRIBUTES = ["href", "start", COPIED_CHIP.TARGET] as const;

function shownParts(node: ParentNode & globalThis.Node): unknown[] {
  return [...node.childNodes].flatMap((child): unknown[] => {
    if (child instanceof Text) {
      return node.nodeName === "BODY" && child.data.trim() === "" ? [] : [child.data];
    }

    if (!(child instanceof Element)) return [];

    return [
      [
        child.localName,
        SHOWN_ATTRIBUTES.map((name) => child.getAttribute(name)),
        shownParts(child),
      ],
    ];
  });
}

function shownAs(page: Document): string {
  return JSON.stringify(shownParts(page.body));
}

function pastedMessage(html: string): string {
  if (!html.includes(COPIED_MESSAGE)) return html;
  const copied = new DOMParser().parseFromString(html, "text/html");
  const message = copied.querySelector(`[${COPIED_MESSAGE}]`);

  if (message === null) return html;

  const files = [
    ...message.querySelectorAll(`[${COPIED_CHIP.ATTRIBUTE}="${COPIED_CHIP.FILE}"]`),
  ].flatMap((chip): [string, CopiedFile][] => {
    const name = fileMarkers(chip.getAttribute("alt") ?? chip.textContent)[0]?.name;
    const file = copiedFileOf(chip.getAttribute("src") ?? chip.getAttribute("data-file"));

    return name === undefined || file === undefined ? [] : [[name, file]];
  });

  const words = message.getAttribute(COPIED_MESSAGE) ?? "";
  const carried = new Map(files);
  const whole = new DOMParser().parseFromString(messageFormatted(words, carried).html, "text/html");

  return shownAs(copied) === shownAs(whole) ? composerHtml(words, carried) : html;
}

const PARKED_MOST = 32;

function blankState(editor: Editor): EditorState {
  return EditorState.create({ schema: editor.schema, plugins: editor.state.plugins });
}

function parkedAway(
  editor: Editor,
  state: ComposerState,
  parked: Map<string, ParkedDraft>,
  owner: string,
): void {
  parked.delete(owner);
  parked.set(owner, { state: editor.state, marks: state.marks });

  for (const oldest of parked.keys()) {
    if (parked.size <= PARKED_MOST) break;
    parked.delete(oldest);
  }

  state.marks = new Map();
  editor.view.updateState(blankState(editor));
  editor.view.dom.remove();
}

function inputSet(editor: Editor, state: ComposerState, input: ComposerInput): void {
  state.input = input;
  editor.setEditable(input !== COMPOSER_INPUT.DISABLED, false);
  attributed(editor, {
    "aria-disabled": input === COMPOSER_INPUT.DISABLED ? "true" : undefined,
    "aria-readonly": input === COMPOSER_INPUT.READ_ONLY ? "true" : undefined,
  });
}

function resumed(
  editor: Editor,
  state: ComposerState,
  parked: Map<string, ParkedDraft>,
  draft: ComposerDraft,
): void {
  const parkedDraft = parked.get(draft.owner);
  parked.delete(draft.owner);

  const saved =
    parkedDraft !== undefined && sentText(parkedDraft.state.doc, state.escapes) === draft.text
      ? parkedDraft
      : undefined;

  draft.host.append(editor.view.dom);
  inputSet(editor, state, draft.input);
  state.marks = saved?.marks ?? new Map();
  state.skills = draft.skills;
  state.files = draft.files ?? new Set();
  state.emitted = draft.text;
  state.reported = undefined;
  state.trigger = undefined;
  state.mentionReported = undefined;
  state.mentionTrigger = undefined;
  editor.view.updateState(saved?.state ?? blankState(editor));

  if (saved === undefined) laidIn(editor, state, draft.text);
  else editor.view.dispatch(editor.state.tr.setMeta("addToHistory", false));
}

export function mountComposer(host: HTMLElement, props: ComposerEditorProps): ComposerEditorHandle {
  const state: ComposerState = {
    skills: props.skills,
    commands: NO_COMMANDS,
    files: props.files ?? new Set(),
    input: COMPOSER_INPUT.EDITABLE,
    aria: {},
    emitted: props.text,
    laying: undefined,
    reported: undefined,
    trigger: undefined,
    mentionReported: undefined,
    mentionTrigger: undefined,
    mentions: props.mentions !== undefined,
    escapes: props.files !== undefined,
    marks: new Map(),
  };

  const guard = guardPlugin(state, props);

  const editor = new Editor({
    element: host,
    injectCSS: false,
    enablePasteRules: false,
    extensions: [
      ...composerExtensions(props, {
        known: (name) => state.skills.has(name),
        held: (name) => state.files.has(name),
        copied: (name) => props.fileCopies?.copied(name),
      }),
      Extension.create({ name: "composerGuard", addProseMirrorPlugins: () => [guard] }),
      chipSpacing,
    ],
    editorProps: composerProps(state, props),
  });

  editor.on("transaction", ({ transaction }) => {
    for (const [mark, pos] of state.marks) state.marks.set(mark, transaction.mapping.map(pos));
    const text = state.laying ?? sentText(editor.state.doc, state.escapes);

    if (!transaction.docChanged || text === state.emitted) return;
    state.emitted = text;
    props.onDraft(text);
  });
  laidIn(editor, state, props.text);

  if (props.focus) editor.view.focus();
  const parked = new Map<string, ParkedDraft>();

  return {
    ...editorFormatting(editor),
    clear: () => laidIn(editor, state, ""),
    replace: (text) => laidIn(editor, state, text),
    mark: () => marked(editor, state, props.maxLength, editor.state.selection.$to),
    markEnd: () =>
      marked(
        editor,
        state,
        props.maxLength,
        editor.state.doc.resolve(editor.state.doc.content.size),
      ),
    chooseSkill: (name) =>
      choseChip(editor, state.trigger, editor.schema.node(SKILL_NODE, { name })),
    chooseMention: (mention) =>
      choseChip(
        editor,
        state.mentionTrigger,
        editor.schema.node(MENTION_NODE, { name: mention.name, target: mention.target }),
      ),
    insertMention: (mention) => laidInMention(editor, state, props.maxLength, mention),
    insertQuote: (words) => laidInQuote(editor, state, props.maxLength, words),
    chooseSkillAtMention: (name) =>
      choseChip(editor, state.mentionTrigger, editor.schema.node(SKILL_NODE, { name })),
    retypeMention: (words) => retypedWord(editor, state.mentionTrigger, words),
    setSkills: (skills) => {
      state.skills = skills;
      const tr = chipped(editor.state, state, true);

      if (tr !== undefined) editor.view.dispatch(tr.setMeta("addToHistory", false));
    },
    setCommands: (commands) => {
      state.commands = commands;
      const tr = chipped(editor.state, state, true);

      if (tr !== undefined) editor.view.dispatch(tr.setMeta("addToHistory", false));
    },
    setFiles: (files) => {
      state.files = files;
    },
    removeFiles: (names) => removedFiles(editor, names),
    setInput: (input) => inputSet(editor, state, input),
    setAria: (aria) => {
      if (sameAria(state.aria, aria) || editor.isDestroyed) return;
      state.aria = aria;

      if (!editor.view.composing) editor.view.updateState(editor.state);
    },
    blur: () => editor.view.dom.blur(),
    composing: () => editor.view.composing,
    park: (owner) => parkedAway(editor, state, parked, owner),
    holds: (owner) => parked.has(owner),
    resume: (draft) => resumed(editor, state, parked, draft),
    destroy: () => editor.destroy(),
  };
}
