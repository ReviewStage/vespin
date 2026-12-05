import type { TiptapEditorHTMLElement } from "@tiptap/core";
import type { Effect } from "effect";
import { act } from "react";
import { SIDE_BUNDLES } from "../bundle-loader.js";
import { bundleLanded } from "./side-bundles.js";

const EDITOR_CLASS = ".composer-editor";

export const editorBundleLanded: Effect.Effect<unknown, Error> = bundleLanded(
  SIDE_BUNDLES.descriptionEditor,
);

export function installEditorLayout(): void {
  Range.prototype.getClientRects = () => document.createElement("span").getClientRects();
  Range.prototype.getBoundingClientRect = () => new DOMRect();
}

export function composerEditor(container: ParentNode): TiptapEditorHTMLElement {
  // SAFETY: only Tiptap's editor root carries the editor's class.
  const element =
    container instanceof Element && container.matches(EDITOR_CLASS)
      ? (container as TiptapEditorHTMLElement)
      : container.querySelector<TiptapEditorHTMLElement>(EDITOR_CLASS);

  if (element === null) throw new Error("the box's editor is mounted");

  return element;
}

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
