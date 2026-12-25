import type { Editor } from "@tiptap/core";
import type { MarkdownManager } from "@tiptap/markdown";
import type { Node as PmNode } from "@tiptap/pm/model";
import {
  type EditorState,
  Plugin,
  PluginKey,
  TextSelection,
  type Transaction,
} from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import { spacedChip } from "./chip-spacing.js";
import {
  type ComposerTrigger,
  type DescriptionEditorMentions,
  type HeadingsChange,
  type MentionNode,
  sameTrigger,
} from "./contract.js";
import { MENTION_NODE } from "./mention-node.js";
import { LEAF_CHARACTER, mentionTriggerAt, type TriggerMatch } from "./mention-trigger.js";

const SECTION_LEVELS = new Set([1, 2]);

const RETARGETED_META = "plan-retargeted";

interface MentionsState {
  found: TriggerMatch | undefined;
  reported: ComposerTrigger | undefined;
}

function reported(
  view: EditorView,
  state: MentionsState,
  mentions: DescriptionEditorMentions,
): void {
  state.found = mentionTriggerAt(view, LEAF_CHARACTER);
  const next = state.found?.trigger;

  if (sameTrigger(next, state.reported)) return;
  state.reported = next;
  mentions.onTrigger(next);
}

export function opensSection(node: PmNode): boolean {
  return node.type.name === "heading" && SECTION_LEVELS.has(Number(node.attrs.level));
}

function headingWords(
  manager: MarkdownManager,
  sourceOf: (node: PmNode) => string | undefined,
  node: PmNode,
): string {
  const line =
    sourceOf(node)?.split("\n")[0] ?? manager.serialize({ type: "doc", content: [node.toJSON()] });

  return line
    .trim()
    .replace(/^#{1,6}\s+/u, "")
    .replace(/\s+#+$/u, "")
    .trim();
}

function mappedThrough(transactions: readonly Transaction[], position: number): number | undefined {
  let at = position;

  for (const tr of transactions) {
    const mapped = tr.mapping.mapResult(at, 1);

    if (mapped.deletedAfter) return undefined;
    at = mapped.pos;
  }

  return at;
}

function headingsChange(
  manager: MarkdownManager,
  sourceOf: (node: PmNode) => string | undefined,
  transactions: readonly Transaction[],
  before: PmNode,
  after: PmNode,
): HeadingsChange | undefined {
  const was: string[] = [];
  const opened = new Map<number, number>();
  before.forEach((node, offset) => {
    if (opensSection(node)) {
      opened.set(offset, was.length);
      was.push(headingWords(manager, sourceOf, node));
    }
  });
  const is: string[] = [];
  const placed = new Map<number, number>();
  after.forEach((node, offset) => {
    if (opensSection(node)) {
      placed.set(offset, is.length);
      is.push(headingWords(manager, sourceOf, node));
    }
  });

  if (was.length === is.length && was.every((heading, at) => heading === is[at])) return undefined;
  const kept = new Map<number, number>();

  for (const [offset, at] of opened) {
    const now = mappedThrough(transactions, offset);
    const place = now === undefined ? undefined : placed.get(now);

    if (place !== undefined) kept.set(at, place);
  }

  return { before: was, after: is, kept };
}

function retargeted(
  state: EditorState,
  change: HeadingsChange,
  mentions: DescriptionEditorMentions,
): Transaction | undefined {
  const tr = state.tr.setMeta(RETARGETED_META, true);
  state.doc.descendants((node, position) => {
    if (node.type.name !== MENTION_NODE) return;
    const named = mentions.retarget(String(node.attrs.target), change);

    if (
      named !== undefined &&
      (named.target !== node.attrs.target || named.name !== node.attrs.name)
    ) {
      tr.setNodeMarkup(position, undefined, { ...node.attrs, ...named });
    }
  });

  return tr.docChanged ? tr : undefined;
}

export function descriptionMentions(
  manager: MarkdownManager,
  sourceOf: (node: PmNode) => string | undefined,
  mentions: DescriptionEditorMentions,
) {
  const state: MentionsState = { found: undefined, reported: undefined };

  const plugin = new Plugin({
    key: new PluginKey("description-mentions"),
    appendTransaction: (transactions, before, after) => {
      if (!transactions.some((tr) => tr.docChanged)) return undefined;

      if (transactions.some((tr) => tr.getMeta(RETARGETED_META) === true)) return undefined;
      const change = headingsChange(manager, sourceOf, transactions, before.doc, after.doc);

      return change === undefined ? undefined : retargeted(after, change, mentions);
    },
    view: () => ({ update: (view) => reported(view, state, mentions) }),
    props: {
      handleDOMEvents: {
        focus: (view) => {
          reported(view, state, mentions);

          return false;
        },
        blur: (view) => {
          reported(view, state, mentions);

          return false;
        },
      },
    },
  });

  const choose = (editor: Editor, mention: MentionNode): void => {
    const word = state.found;

    if (word === undefined) return;
    const chip = editor.schema.node(MENTION_NODE, { name: mention.name, target: mention.target });
    const tr = editor.state.tr.replaceWith(word.from, word.to, chip);
    editor.view.dispatch(spacedChip(tr, word.from, word.from + chip.nodeSize).scrollIntoView());
    editor.view.focus();
  };

  const retype = (editor: Editor, words: string): void => {
    const word = state.found;

    if (word === undefined) return;
    const typed = `@${words}`;
    const tr = editor.state.tr.insertText(typed, word.from, word.to);
    editor.view.dispatch(tr.setSelection(TextSelection.create(tr.doc, word.from + typed.length)));
    editor.view.focus();
  };

  return { plugin, choose, retype };
}
