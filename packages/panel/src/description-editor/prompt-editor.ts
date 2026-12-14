import { atWordAround } from "@repo/features/at-word";
import { mentionAt, skillTokens } from "@repo/features/skill-mention";
import { skillWord } from "@repo/features/skill-word";
import { Editor, Extension, type JSONContent, Node } from "@tiptap/core";
import { Placeholder } from "@tiptap/extensions";
import type { Node as PmNode } from "@tiptap/pm/model";
import {
  type EditorState,
  Plugin,
  PluginKey,
  TextSelection,
  type Transaction,
} from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import { modEnterSends } from "../enter-sends.js";
import { chipSpacing, spacedChip, typedAtChipSpace } from "./chip-spacing.js";
import {
  type ComposerTrigger,
  type EditorAria,
  type PromptEditorHandle,
  type PromptEditorMentions,
  type PromptEditorProps,
  type PromptEditorSkills,
  rootAria,
  sameAria,
  sameTrigger,
} from "./contract.js";
import { promptMarkdownExtensions } from "./description-editor.js";
import {
  BLANK_ENDS,
  documentManager,
  documentMarkdown,
  documentOpened,
  type HeldSources,
  lineEndingOf,
  sourcesOf,
  withLf,
  withLineEnding,
} from "./document-source.js";
import { MENTION_NODE, pastedMention } from "./mention-node.js";

const COMPOSING_KEY_CODE = 229;

const EDITOR_CLASS = "description-document-text prompt-editor-text";

const MAX_LENGTH_KEY = new PluginKey("promptMaxLength");

const PICKERS_KEY = new PluginKey("promptPickers");

const CHIPPED_META = "prompt-skills-chipped";

const SKILL_NODE = "skill";

const LEAF_CHARACTER = "\uFFFC";

function leafText(node: PmNode): string {
  return node.type.name === "hardBreak" ? "\n" : LEAF_CHARACTER;
}

const NAME_CHARACTER = /[A-Za-z0-9-]/u;

const MARKDOWN_HINT =
  /(?:^|\n)\s*(?:#{1,6}\s|[-*+]\s|\d{1,9}[.)]\s|>\s|```|~~~)|`[^`\n]+`|\*\*[^*\n]+\*\*/u;

interface TriggerMatch {
  readonly trigger: ComposerTrigger;
  readonly from: number;
  readonly to: number;
}

interface PickerState {
  mentionFound: TriggerMatch | undefined;
  mentionReported: ComposerTrigger | undefined;
  skillFound: TriggerMatch | undefined;
  skillReported: ComposerTrigger | undefined;
}

function isSaveChord(event: KeyboardEvent): boolean {
  return (
    event.key.toLowerCase() === "s" &&
    (event.metaKey || event.ctrlKey) &&
    !event.altKey &&
    !event.shiftKey
  );
}

function maxLengthExtension(
  maxLength: number | undefined,
  serialize: (doc: PmNode) => string,
  isReplacing: () => boolean,
) {
  return Extension.create({
    name: "promptMaxLength",
    addProseMirrorPlugins() {
      if (maxLength === undefined) return [];

      return [
        new Plugin({
          key: MAX_LENGTH_KEY,
          filterTransaction(tr, state) {
            if (isReplacing() || !tr.docChanged) return true;
            const nextLength = serialize(tr.doc).length;

            return nextLength <= maxLength || nextLength <= serialize(state.doc).length;
          },
        }),
      ];
    },
  });
}

function promptSkillNode(drawChip: PromptEditorSkills["drawChip"]) {
  return Node.create({
    name: SKILL_NODE,
    group: "inline",
    inline: true,
    atom: true,
    selectable: false,
    addAttributes() {
      return {
        name: { default: "", rendered: false },
      };
    },
    renderHTML({ node }) {
      return ["span", { "data-chip": SKILL_NODE }, skillWord(String(node.attrs.name))];
    },
    renderText({ node }) {
      return skillWord(String(node.attrs.name));
    },
    renderMarkdown: (held: JSONContent) => skillWord(String(held.attrs?.name ?? "")),
    addNodeView() {
      return ({ node }) => {
        const dom = document.createElement("span");
        dom.contentEditable = "false";
        dom.dataset.chip = SKILL_NODE;
        const undraw = drawChip(dom, { name: String(node.attrs.name), command: false });

        return { dom, ignoreMutation: () => true, destroy: undraw };
      };
    },
  });
}

function inCodeMark(doc: PmNode, pos: number): boolean {
  return doc
    .resolve(pos)
    .marks()
    .some((mark) => mark.type.spec.code === true);
}

function isUnmarkedRange(doc: PmNode, from: number, to: number): boolean {
  let unmarked = true;
  doc.nodesBetween(from, to, (node) => {
    if (node.isText && node.marks.length > 0) unmarked = false;
  });

  return unmarked;
}

function chipSkills(
  state: EditorState,
  knownSkills: ReadonlySet<string>,
  spareCaret: boolean,
): Transaction | undefined {
  const skillType = state.schema.nodes[SKILL_NODE];

  if (knownSkills.size === 0 || skillType === undefined) return undefined;
  const { doc, selection } = state;
  const caret = selection.empty ? selection.from : undefined;
  const places: { readonly from: number; readonly to: number; readonly name: string }[] = [];

  doc.descendants((node, pos) => {
    if (node.type.spec.code === true) return false;

    if (!node.isTextblock) return true;
    const text = node.textBetween(0, node.content.size, undefined, leafText);
    const blockStart = pos + 1;

    for (const token of skillTokens(text, knownSkills)) {
      const from = blockStart + token.start;
      const to = blockStart + token.end;

      if (spareCaret && caret === to) continue;

      if (from + 1 > doc.content.size || !isUnmarkedRange(doc, from, to)) continue;
      const word = text.slice(token.start, token.end);

      if (doc.textBetween(from, to) !== word) continue;
      places.push({ from, to, name: word.slice(1) });
    }

    return false;
  });

  if (places.length === 0) return undefined;
  const tr = state.tr.setMeta(CHIPPED_META, true);

  for (const place of places.reverse()) {
    tr.replaceWith(place.from, place.to, skillType.create({ name: place.name }));
  }

  return tr;
}

function mentionTriggerAt(view: EditorView): TriggerMatch | undefined {
  const { selection, doc } = view.state;

  if (!selection.empty || !view.hasFocus()) return undefined;
  const { $from } = selection;

  if ($from.parent.type.spec.code === true) return undefined;
  const { parent, parentOffset } = $from;
  const before = parent.textBetween(0, parentOffset, undefined, leafText);
  const after = parent.textBetween(parentOffset, parent.content.size, undefined, leafText);
  const word = atWordAround(before, after);

  if (word === undefined) return undefined;
  const from = $from.start() + before.length - word.query.length - 1;

  if (inCodeMark(doc, from + 1)) return undefined;
  const box = view.coordsAtPos(from);

  return {
    trigger: {
      start: from,
      query: word.query,
      rect: { left: box.left, top: box.top, bottom: box.bottom },
    },
    from,
    to: selection.from + word.rest,
  };
}

function skillTriggerAt(view: EditorView): TriggerMatch | undefined {
  const { selection, doc } = view.state;

  if (!selection.empty || !view.hasFocus()) return undefined;
  const { $from } = selection;

  if ($from.parent.type.spec.code === true) return undefined;
  const { parent, parentOffset } = $from;
  const before = parent.textBetween(0, parentOffset, undefined, leafText);
  const after = parent.textBetween(parentOffset, parent.content.size, undefined, leafText);
  const line = before + after;
  const caret = before.length;
  const word = mentionAt(line, caret);

  if (word === undefined) return undefined;
  const from = $from.start() + word.start;

  if (inCodeMark(doc, from + 1)) return undefined;
  let end = caret;

  while (end < line.length && NAME_CHARACTER.test(line[end] ?? "")) end += 1;
  const box = view.coordsAtPos(from);

  return {
    trigger: {
      start: from,
      query: word.query,
      rect: { left: box.left, top: box.top, bottom: box.bottom },
    },
    from,
    to: $from.start() + end,
  };
}

function reportPickers(
  view: EditorView,
  state: PickerState,
  mentions: PromptEditorMentions | undefined,
  skills: PromptEditorSkills | undefined,
): void {
  if (mentions !== undefined) {
    state.mentionFound = mentionTriggerAt(view);
    const next = state.mentionFound?.trigger;

    if (!sameTrigger(next, state.mentionReported)) {
      state.mentionReported = next;
      mentions.onTrigger(next);
    }
  }

  if (skills !== undefined) {
    state.skillFound = skillTriggerAt(view);
    const next = state.skillFound?.trigger;

    if (!sameTrigger(next, state.skillReported)) {
      state.skillReported = next;
      skills.onTrigger(next);
    }
  }
}

function chooseChipAt(editor: Editor, word: TriggerMatch | undefined, chip: PmNode): void {
  if (word === undefined) return;
  const tr = editor.state.tr.replaceWith(word.from, word.to, chip);
  editor.view.dispatch(spacedChip(tr, word.from, word.from + chip.nodeSize).scrollIntoView());
  editor.view.focus();
}

export function mountPromptEditor(host: HTMLElement, props: PromptEditorProps): PromptEditorHandle {
  const {
    markdown,
    id,
    label,
    placeholder = "",
    className,
    editable,
    aria: initialAria = {},
    maxLength,
    onDraft,
    onBlur,
    onSave,
    onKey,
    onPasteText,
    mentions,
    skills,
    drawCodeHeader,
    colorCode,
  } = props;

  const hasPickers = mentions !== undefined || skills !== undefined;

  const extensions = [
    ...promptMarkdownExtensions(
      drawCodeHeader,
      colorCode,
      mentions?.drawMention,
      mentions?.namesChip,
    ),
    ...(skills === undefined ? [] : [promptSkillNode(skills.drawChip)]),
  ];

  const manager = documentManager(extensions);
  let ending = lineEndingOf(markdown);
  let held: HeldSources = { sources: new Map(), lead: "", ending: "" };
  let replacing = false;
  let aria: EditorAria = initialAria;
  let placeholderText = placeholder;
  let knownSkills: ReadonlySet<string> = skills?.skills ?? new Set();

  const pickerState: PickerState = {
    mentionFound: undefined,
    mentionReported: undefined,
    skillFound: undefined,
    skillReported: undefined,
  };

  const serializeDoc = (doc: PmNode) =>
    withLineEnding(documentMarkdown(manager, doc, held, BLANK_ENDS.DROPPED), ending);

  const written = () => serializeDoc(editor.state.doc);
  const opened = documentOpened(manager, withLf(markdown), mentions);
  held = { sources: new Map(), lead: opened.lead, ending: opened.ending };

  const editor: Editor = new Editor({
    element: host,
    editable,
    injectCSS: false,
    extensions: [
      ...extensions,
      ...(hasPickers ? [chipSpacing] : []),
      Placeholder.configure({
        placeholder: ({ editor: current }) => (current.isEmpty ? placeholderText : ""),
      }),
      maxLengthExtension(maxLength, serializeDoc, () => replacing),
    ],
    content: opened.content,
    contentType: "json",
    editorProps: {
      attributes: () => ({
        ...(id === undefined ? undefined : { id }),
        class: `${className} ${EDITOR_CLASS}`,
        ...rootAria(aria),
        ...(label === undefined ? undefined : { "aria-label": label }),
      }),
      handleTextInput: (view, from, to, words) =>
        hasPickers ? typedAtChipSpace(view, from, to, words) : false,
      handlePaste: (view, event) => {
        if (!editor.isEditable) return true;
        const plain = event.clipboardData?.getData("text/plain") ?? "";

        if (plain !== "" && onPasteText?.(plain) === true) {
          event.preventDefault();

          return true;
        }

        if (mentions !== undefined && pastedMention(view, event, mentions.pasted)) return true;

        const html = event.clipboardData?.getData("text/html") ?? "";

        if (
          html === "" &&
          plain !== "" &&
          view.state.selection.$from.parent.type.spec.code !== true &&
          MARKDOWN_HINT.test(plain)
        ) {
          const blocks = documentOpened(manager, withLf(plain), mentions).content.content ?? [];

          if (blocks.length > 0) {
            event.preventDefault();
            editor.commands.insertContent(blocks);

            return true;
          }
        }

        return false;
      },
      handleKeyDown: (view, event) => {
        if (event.isComposing || view.composing || event.keyCode === COMPOSING_KEY_CODE) {
          return false;
        }

        if (onKey?.(event) === true) return true;

        if (onSave !== undefined && (isSaveChord(event) || modEnterSends(event))) {
          event.preventDefault();
          onSave();

          return true;
        }

        return false;
      },
    },
    onUpdate: () => {
      if (!replacing) onDraft(written());
    },
    onBlur: () => onBlur?.(),
  });

  if (hasPickers) {
    editor.registerPlugin(
      new Plugin({
        key: PICKERS_KEY,
        appendTransaction: (transactions, _before, after) => {
          if (skills === undefined || replacing || knownSkills.size === 0) return undefined;

          if (!transactions.some((tr) => tr.docChanged)) return undefined;

          if (transactions.some((tr) => tr.getMeta(CHIPPED_META) === true)) return undefined;

          return chipSkills(after, knownSkills, true);
        },
        view: () => ({
          update: (view) => reportPickers(view, pickerState, mentions, skills),
        }),
        props: {
          handleDOMEvents: {
            focus: (view) => {
              reportPickers(view, pickerState, mentions, skills);

              return false;
            },
            blur: (view) => {
              reportPickers(view, pickerState, mentions, skills);

              return false;
            },
          },
        },
      }),
    );
  }

  const onScroll = () => {
    if (
      !editor.isDestroyed &&
      (pickerState.mentionReported !== undefined || pickerState.skillReported !== undefined)
    ) {
      reportPickers(editor.view, pickerState, mentions, skills);
    }
  };

  if (hasPickers) host.addEventListener("scroll", onScroll, { passive: true });

  const applyInitialSkills = () => {
    if (skills === undefined || knownSkills.size === 0 || editor.isDestroyed) return;
    const beforeDoc = editor.state.doc;
    const tr = chipSkills(editor.state, knownSkills, false);

    if (tr === undefined) return;
    replacing = true;
    editor.view.dispatch(tr.setMeta("addToHistory", false));
    const afterDoc = editor.state.doc;

    if (beforeDoc.childCount === afterDoc.childCount) {
      const nextSources = new Map<PmNode, string>();

      for (let i = 0; i < beforeDoc.childCount; i += 1) {
        const source = held.sources.get(beforeDoc.child(i));

        if (source !== undefined) nextSources.set(afterDoc.child(i), source);
      }

      held = { ...held, sources: nextSources };
    }

    replacing = false;
  };

  held = sourcesOf(editor.state.doc, opened);
  applyInitialSkills();

  return {
    markdown: written,
    replace: (next) => {
      if (editor.isDestroyed || next === written()) return;
      ending = lineEndingOf(next);
      const nextOpened = documentOpened(manager, withLf(next), mentions);
      held = { sources: new Map(), lead: nextOpened.lead, ending: nextOpened.ending };
      replacing = true;
      editor.commands.setContent(nextOpened.content, { emitUpdate: false });
      held = sourcesOf(editor.state.doc, nextOpened);
      replacing = false;
      applyInitialSkills();
    },
    setEditable: (next) => {
      if (!editor.isDestroyed && editor.isEditable !== next) editor.setEditable(next, false);
    },
    setAria: (next) => {
      if (sameAria(aria, next) || editor.isDestroyed) return;
      aria = next;

      if (!editor.view.composing) editor.view.updateState(editor.state);
    },
    setPlaceholder: (next) => {
      if (placeholderText === next || editor.isDestroyed) return;
      placeholderText = next;

      if (!editor.view.composing) editor.view.updateState(editor.state);
    },
    setSkills: (next) => {
      knownSkills = next;
      applyInitialSkills();
    },
    chooseMention: (mention) => {
      if (editor.isDestroyed) return;
      chooseChipAt(
        editor,
        pickerState.mentionFound,
        editor.schema.node(MENTION_NODE, { name: mention.name, target: mention.target }),
      );
    },
    chooseSkill: (name) => {
      if (editor.isDestroyed || editor.schema.nodes[SKILL_NODE] === undefined) return;
      chooseChipAt(editor, pickerState.skillFound, editor.schema.node(SKILL_NODE, { name }));
    },
    chooseSkillAtMention: (name) => {
      if (editor.isDestroyed || editor.schema.nodes[SKILL_NODE] === undefined) return;
      chooseChipAt(editor, pickerState.mentionFound, editor.schema.node(SKILL_NODE, { name }));
    },
    retypeMention: (words) => {
      const word = pickerState.mentionFound;

      if (editor.isDestroyed || word === undefined) return;
      const typed = `@${words}`;
      const tr = editor.state.tr.insertText(typed, word.from, word.to);
      editor.view.dispatch(tr.setSelection(TextSelection.create(tr.doc, word.from + typed.length)));
      editor.view.focus();
    },
    blur: () => {
      if (!editor.isDestroyed) editor.commands.blur();
    },
    destroy: () => {
      if (hasPickers) host.removeEventListener("scroll", onScroll);
      editor.destroy();
    },
  };
}
