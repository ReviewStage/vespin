import type { TiptapEditorHTMLElement } from "@tiptap/core";
import type { Effect } from "effect";
import { act } from "react";
import { SIDE_BUNDLES } from "../bundle-loader.js";
import { bundleLanded } from "./side-bundles.js";

/** The editor's own class, which its element wears. */
const EDITOR_CLASS = ".composer-editor";

/** Imports the editor bundle and settles once it has landed, as the panel lands it after its first paint. */
export const editorBundleLanded: Effect.Effect<unknown, Error> = bundleLanded(
  SIDE_BUNDLES.descriptionEditor,
);

/** Gives a range the empty rectangles a page with no layout would, which jsdom leaves out. */
export function installEditorLayout(): void {
  Range.prototype.getClientRects = () => document.createElement("span").getClientRects();
  Range.prototype.getBoundingClientRect = () => new DOMRect();
}

/** The box's editor inside the container, or the container where it is the editor: the element the words are typed into. */
export function composerEditor(container: ParentNode): TiptapEditorHTMLElement {
  // SAFETY: only Tiptap's editor root carries the editor's class.
  const element =
    container instanceof Element && container.matches(EDITOR_CLASS)
      ? (container as TiptapEditorHTMLElement)
      : container.querySelector<TiptapEditorHTMLElement>(EDITOR_CLASS);

  if (element === null) throw new Error("the box's editor is mounted");

  return element;
}

/** The words typed into the box's editor at its caret, as its own input inserts them, a line break for each newline. */
export function typeInComposer(container: ParentNode, text: string): void {
  const element = composerEditor(container);
  const editor = element.editor;

  if (editor === undefined) throw new Error("the box's editor is running");
  act(() => {
    editor.view.focus();
    text.split("\n").forEach((line, index) => {
      if (index > 0) pressInComposer(container, "Enter", { shiftKey: true });

      if (line !== "") editor.view.dispatch(editor.state.tr.insertText(line).scrollIntoView());
    });
  });
}

/** A key pressed in the box's editor. */
export function pressInComposer(
  container: ParentNode,
  key: string,
  init: KeyboardEventInit = {},
): KeyboardEvent {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init });
  act(() => {
    composerEditor(container).dispatchEvent(event);
  });

  return event;
}
