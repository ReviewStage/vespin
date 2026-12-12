import { Editor, Extension } from "@tiptap/core";
import { Placeholder } from "@tiptap/extensions";
import type { Node as PmNode } from "@tiptap/pm/model";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { modEnterSends } from "../enter-sends.js";
import { chipSpacing, typedAtChipSpace } from "./chip-spacing.js";
import {
  type EditorAria,
  type PromptEditorHandle,
  type PromptEditorProps,
  rootAria,
  sameAria,
} from "./contract.js";
import { descriptionMentions } from "./description-mentions.js";
import {
  BLANK_ENDS,
  documentManager,
  documentMarkdown,
  documentOpened,
  type HeldSources,
  lineEndingOf,
  RawBlock,
  sourcesOf,
  withLf,
  withLineEnding,
} from "./document-source.js";
import { markdownPresetExtensions, PROMPT_WRITING_ACTIONS } from "./markdown-preset.js";
import { mentionNode, pastedMention } from "./mention-node.js";
import { editorFormatting } from "./writing-format.js";

const COMPOSING_KEY_CODE = 229;

const EDITOR_CLASS = "description-document-text prompt-editor-text";

const MAX_LENGTH_KEY = new PluginKey("promptMaxLength");

const MARKDOWN_HINT =
  /(?:^|\n)\s*(?:#{1,6}\s|[-*+]\s|\d{1,9}[.)]\s|>\s|```|~~~)|`[^`\n]+`|\*\*[^*\n]+\*\*/u;

const FAST_PATH_RATIO = 0.7;

const FAST_PATH_FLOOR = 200;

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

            if (maxLength > FAST_PATH_FLOOR && tr.doc.content.size < maxLength * FAST_PATH_RATIO) {
              return true;
            }

            const nextLength = serialize(tr.doc).length;

            if (nextLength <= maxLength) return true;

            return nextLength <= serialize(state.doc).length;
          },
        }),
      ];
    },
  });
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
    onPasteText,
    drawCodeHeader,
    colorCode,
    mentions,
  } = props;

  const extensions = [
    ...markdownPresetExtensions({
      namesChip: mentions?.namesChip,
      drawCodeHeader,
      colorCode,
      writingActions: PROMPT_WRITING_ACTIONS,
    }),
    RawBlock,
    ...(mentions === undefined ? [] : [mentionNode(mentions.drawMention)]),
  ];

  const manager = documentManager(extensions);
  let ending = lineEndingOf(markdown);
  let held: HeldSources = { sources: new Map(), lead: "", ending: "" };
  let replacing = false;
  let aria: EditorAria = initialAria;

  const serializeDoc = (doc: PmNode) =>
    withLineEnding(documentMarkdown(manager, doc, held, BLANK_ENDS.KEPT), ending);

  const written = () => serializeDoc(editor.state.doc);

  const opened = documentOpened(manager, withLf(markdown), mentions);
  held = { sources: new Map(), lead: opened.lead, ending: opened.ending };

  const picking =
    mentions === undefined
      ? undefined
      : descriptionMentions(manager, (node) => held.sources.get(node), mentions);

  const editor: Editor = new Editor({
    element: host,
    editable,
    injectCSS: false,
    extensions: [
      ...extensions,
      Placeholder.configure({
        placeholder: ({ editor: current }) => (current.isEmpty ? placeholder : ""),
      }),
      ...(mentions === undefined ? [] : [chipSpacing]),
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
          const parsed = documentOpened(manager, withLf(plain), mentions);
          const blocks = parsed.content.content ?? [];

          if (blocks.length > 0) {
            event.preventDefault();
            editor.commands.insertContent(blocks);

            return true;
          }
        }

        return false;
      },
      handleTextInput: (view, from, to, words) =>
        mentions === undefined ? false : typedAtChipSpace(view, from, to, words),
      handleKeyDown: (view, event) => {
        if (event.isComposing || view.composing || event.keyCode === COMPOSING_KEY_CODE) {
          return false;
        }

        if (mentions?.onKey(event) === true) return true;

        if (onSave !== undefined && (isSaveChord(event) || modEnterSends(event))) {
          event.preventDefault();
          onSave();

          return true;
        }

        return false;
      },
    },
    onUpdate: () => {
      if (replacing) return;
      onDraft(written());
    },
    onBlur: () => {
      onBlur?.();
    },
  });

  if (picking !== undefined) editor.registerPlugin(picking.plugin);
  held = sourcesOf(editor.state.doc, opened);

  return {
    ...editorFormatting(editor),
    markdown: written,
    replace: (next) => {
      if (editor.isDestroyed) return;

      if (next === written()) return;
      ending = lineEndingOf(next);
      const nextOpened = documentOpened(manager, withLf(next), mentions);
      held = { sources: new Map(), lead: nextOpened.lead, ending: nextOpened.ending };
      replacing = true;
      editor.commands.setContent(nextOpened.content, { emitUpdate: false });
      held = sourcesOf(editor.state.doc, nextOpened);
      replacing = false;
    },
    setEditable: (next) => {
      if (editor.isDestroyed || editor.isEditable === next) return;
      editor.setEditable(next, false);
    },
    setAria: (next) => {
      if (sameAria(aria, next) || editor.isDestroyed) return;
      aria = next;

      if (!editor.view.composing) editor.view.updateState(editor.state);
    },
    chooseMention: (mention) => picking?.choose(editor, mention),
    retypeMention: (words) => picking?.retype(editor, words),
    destroy: () => editor.destroy(),
  };
}
