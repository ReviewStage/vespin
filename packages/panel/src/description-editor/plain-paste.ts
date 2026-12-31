import type { Slice } from "@tiptap/pm/model";
import type { EditorProps, EditorView } from "@tiptap/pm/view";

interface PlainPaste {
  readonly heardText: NonNullable<EditorProps["transformPastedText"]>;
  readonly heardHtml: NonNullable<EditorProps["transformPastedHTML"]>;
  readonly taken: () => boolean;
}

export function plainPaste(): PlainPaste {
  let asked = false;

  return {
    heardText: (text, plain) => {
      asked = plain;

      return text;
    },
    heardHtml: (html) => {
      asked = false;

      return html;
    },
    taken: () => {
      const plain = asked;
      asked = false;

      return plain;
    },
  };
}

export function pastedPlain(view: EditorView, slice: Slice): boolean {
  view.dispatch(view.state.tr.replaceSelection(slice).scrollIntoView().setMeta("paste", true));

  return true;
}
