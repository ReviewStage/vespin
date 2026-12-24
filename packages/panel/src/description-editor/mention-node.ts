import { MENTION_SIGIL, mentionMarkdownLink } from "@repo/features/link-grammar";
import { mayNameChip, mentionLinksIn, mentionName } from "@repo/features/mention-link";
import { keySpansIn } from "@repo/features/workspace-key";
import { type Editor, type JSONContent, Node } from "@tiptap/core";
import { TextSelection, type Transaction } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import { Array as Arr, Predicate } from "effect";
import { COPIED_CHIP } from "../clipboard-flavor.js";
import { chipOverSelection } from "./chip-spacing.js";
import type { ChipsRead, MentionDrawer, MentionNode, MentionNodeDoors } from "./contract.js";

export const MENTION_NODE = COPIED_CHIP.MENTION;

const MENTION_RULE_PRIORITY = 60;

const LINK_MARK = "link";

const CODE_BLOCK = "codeBlock";

const WEB_ADDRESS = /^https?:\/\/\S+$/u;

export function mentionLink(mention: MentionNode): string {
  return mentionMarkdownLink(mention.name, mention.target);
}

function nodeDoors(editor: Editor, getPos: () => number | undefined): MentionNodeDoors {
  const at = () => (editor.isEditable ? getPos() : undefined);

  const after = (pos: number, tr: Transaction) =>
    tr.setSelection(TextSelection.create(tr.doc, pos + (tr.doc.nodeAt(pos)?.nodeSize ?? 1)));

  return {
    rename: (mention, focus) => {
      const pos = at();

      if (pos === undefined) return;

      const tr = editor.state.tr.setNodeMarkup(pos, undefined, {
        name: mention.name,
        target: mention.target,
      });

      editor.view.dispatch(focus ? after(pos, tr) : tr);

      if (focus) editor.view.focus();
    },
    remove: () => {
      const pos = at();

      if (pos === undefined) return;
      const tr = editor.state.tr.delete(pos, pos + (editor.state.doc.nodeAt(pos)?.nodeSize ?? 1));
      editor.view.dispatch(tr.setSelection(TextSelection.create(tr.doc, pos)));
      editor.view.focus();
    },
    focusAfter: () => {
      const pos = at();

      if (pos === undefined) return;
      editor.view.dispatch(after(pos, editor.state.tr));
      editor.view.focus();
    },
  };
}

interface MentionAttrs {
  readonly name?: unknown;
  readonly target?: unknown;
  readonly words?: unknown;
  readonly unlinked?: unknown;
}

function isJsonContent(value: unknown): value is JSONContent {
  return Predicate.isObject(value);
}

function wordsOf(attrs: MentionAttrs | undefined): readonly JSONContent[] | undefined {
  const words = attrs?.words;

  return Arr.isArray(words) && words.every(isJsonContent) ? words : undefined;
}

function mentionOf(attrs: MentionAttrs): MentionNode {
  const words = wordsOf(attrs);
  const mention = { name: String(attrs.name), target: String(attrs.target) };

  return words === undefined ? mention : { ...mention, label: plainOf(words) };
}

function writtenOf(mention: MentionNode): string {
  return mention.label ?? `${MENTION_SIGIL}${mention.name}`;
}

function plainOf(words: readonly JSONContent[]): string {
  return words.map((word) => word.text ?? "").join("");
}

export function mentionNode(drawMention: MentionDrawer | undefined) {
  const node = Node.create({
    name: MENTION_NODE,
    group: "inline",
    inline: true,
    atom: true,
    selectable: false,
    addAttributes() {
      return {
        name: { default: "", rendered: false },
        target: { default: "", rendered: false },
        words: { default: null, rendered: false },
        unlinked: { default: false, rendered: false },
      };
    },
    parseHTML() {
      return [
        {
          tag: `[${COPIED_CHIP.ATTRIBUTE}="${COPIED_CHIP.MENTION}"]:is(a[href], [${COPIED_CHIP.TARGET}])`,
          priority: MENTION_RULE_PRIORITY,
          getAttrs: (element) => {
            const link = mentionLink({
              name: element.textContent.replace(/^@/u, ""),
              target:
                element.getAttribute("href") ?? element.getAttribute(COPIED_CHIP.TARGET) ?? "",
            });

            const [token] = mentionTokens(link);
            const whole = token?.start === 0 && token.end === link.length;

            return whole && mayNameChip(token.mention.target) ? { ...token.mention } : false;
          },
        },
      ];
    },
    renderHTML({ node: held }) {
      return ["span", { "data-chip": MENTION_NODE }, writtenOf(mentionOf(held.attrs))];
    },
    renderText({ node: held }) {
      const words = wordsOf(held.attrs);

      if (held.attrs.unlinked === true && words !== undefined) return plainOf(words);

      return mentionLink({ name: String(held.attrs.name), target: String(held.attrs.target) });
    },
    renderMarkdown: (held: JSONContent, helpers) => {
      const words = wordsOf(held.attrs);
      const target = String(held.attrs?.target ?? "");

      if (held.attrs?.unlinked === true && words !== undefined) return plainOf(words);

      if (words === undefined) return mentionLink({ name: String(held.attrs?.name ?? ""), target });

      if (
        words.length === 1 &&
        words[0]?.marks === undefined &&
        words[0]?.text === target &&
        WEB_ADDRESS.test(target)
      ) {
        return target;
      }

      return helpers.renderChildren(
        words.map((word) => ({
          ...word,
          marks: [...(word.marks ?? []), { type: LINK_MARK, attrs: { href: target } }],
        })),
      );
    },
  });

  if (drawMention === undefined) return node;

  return node.extend({
    addNodeView() {
      return ({ node: held, editor, getPos }) => {
        const dom = document.createElement("span");
        dom.contentEditable = "false";
        dom.dataset.chip = MENTION_NODE;

        const undraw = drawMention(dom, mentionOf(held.attrs), nodeDoors(editor, getPos));

        return { dom, ignoreMutation: () => true, destroy: undraw };
      };
    },
  });
}

function linkOf(node: JSONContent): string | undefined {
  if (node.type !== "text") return undefined;
  const href: unknown = node.marks?.find((mark) => mark.type === LINK_MARK)?.attrs?.href;

  return href === undefined || href === null ? undefined : String(href);
}

function keyedWords(node: JSONContent, keyTargets: ReadonlyMap<string, string>): JSONContent[] {
  const text = node.text ?? "";

  const spans =
    node.type === "text" && (node.marks ?? []).length === 0 ? keySpansIn(text, keyTargets) : [];

  if (spans.length === 0) return [node];

  const read: JSONContent[] = [];
  let from = 0;

  for (const span of spans) {
    if (span.start > from) read.push({ type: "text", text: text.slice(from, span.start) });
    read.push({
      type: MENTION_NODE,
      attrs: {
        name: span.key,
        target: span.known,
        words: [{ type: "text", text: span.key }],
        unlinked: true,
      },
    });
    from = span.end;
  }

  if (from < text.length) read.push({ type: "text", text: text.slice(from) });

  return read;
}

function mentionsOfRun(
  content: readonly JSONContent[],
  chips: ChipsRead | undefined,
): JSONContent[] {
  const read: JSONContent[] = [];

  for (let at = 0; at < content.length; at += 1) {
    const node = content[at];

    if (node === undefined) continue;
    const href = linkOf(node);

    if (href === undefined) {
      const block = withMentions(node, chips);
      read.push(...(chips === undefined ? [block] : keyedWords(block, chips.keyTargets)));
      continue;
    }

    let end = at;

    while (end + 1 < content.length && linkOf(content[end + 1] ?? {}) === href) end += 1;

    const run = content.slice(at, end + 1);
    const words = plainOf(run);

    if (words.startsWith(MENTION_SIGIL) && words.length > MENTION_SIGIL.length) {
      read.push({
        type: MENTION_NODE,
        attrs: { name: words.slice(MENTION_SIGIL.length), target: href },
      });
    } else if (
      chips?.namesChip(href) === true &&
      run.every((each) => each.type === "text" && !titled(each))
    ) {
      read.push({
        type: MENTION_NODE,
        attrs: { name: words, target: href, words: run.map(withoutLink) },
      });
    } else {
      read.push(...run);
    }

    at = end;
  }

  return read;
}

function titled(word: JSONContent): boolean {
  const title: unknown = word.marks?.find((mark) => mark.type === LINK_MARK)?.attrs?.title;

  return title !== undefined && title !== null && title !== "";
}

function withoutLink(word: JSONContent): JSONContent {
  const marks = (word.marks ?? []).filter((mark) => mark.type !== LINK_MARK);

  const { marks: _marks, ...bare } = word;

  return marks.length === 0 ? bare : { ...bare, marks };
}

export function withMentions(node: JSONContent, chips?: ChipsRead | undefined): JSONContent {
  if (node.content === undefined || node.type === CODE_BLOCK) return node;

  return { ...node, content: mentionsOfRun(node.content, chips) };
}

export interface MentionToken {
  readonly start: number;
  readonly end: number;
  readonly mention: MentionNode;
}

export function mentionTokens(text: string): readonly MentionToken[] {
  return mentionLinksIn(text).map(({ start, end, label, target }) => ({
    start,
    end,
    mention: { name: mentionName(label), target },
  }));
}

export function pastedMention(
  view: EditorView,
  event: ClipboardEvent,
  pasted: (words: string) => MentionNode | undefined,
): boolean {
  const mention = pasted(event.clipboardData?.getData("text/plain") ?? "");
  const { $from } = view.state.selection;

  if (mention === undefined || $from.parent.type.spec.code === true) return false;

  if ($from.marks().some((mark) => mark.type.spec.code === true)) return false;
  const { schema } = view.state;
  const node = schema.node(MENTION_NODE, { name: mention.name, target: mention.target });
  view.dispatch(chipOverSelection(view.state, node).scrollIntoView());

  return true;
}
