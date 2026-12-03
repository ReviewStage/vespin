import { Extension } from "@tiptap/core";
import { NodeSelection, Plugin, PluginKey, TextSelection } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";

const DIVIDER = "horizontalRule";

const BEFORE_TIPTAP_KEYS = 1000;

function openLine(view: EditorView, at: number): boolean {
  const line = view.state.schema.nodes.paragraph?.create();

  if (line === undefined) return false;
  const tr = view.state.tr.insert(at, line);
  view.dispatch(tr.setSelection(TextSelection.create(tr.doc, at + 1)).scrollIntoView());

  return true;
}

export const dividerLines = Extension.create({
  name: "dividerLines",
  priority: BEFORE_TIPTAP_KEYS,
  addKeyboardShortcuts() {
    return {
      Enter: ({ editor }) => {
        const { selection } = editor.state;

        if (!(selection instanceof NodeSelection) || selection.node.type.name !== DIVIDER) {
          return false;
        }

        return openLine(editor.view, selection.to);
      },
    };
  },
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey("dividerLines"),
        props: {
          handleClickOn: (view, _pos, node, at, event, direct) => {
            const line = view.nodeDOM(at);

            if (!direct || node.type.name !== DIVIDER || !(line instanceof Element)) return false;
            const { top, bottom } = line.getBoundingClientRect();
            const after = at + node.nodeSize;

            const opens =
              after === view.state.doc.content.size && event.clientY > bottom
                ? after
                : at === 0 && event.clientY < top
                  ? 0
                  : undefined;

            return opens !== undefined && openLine(view, opens);
          },
        },
      }),
    ];
  },
});
