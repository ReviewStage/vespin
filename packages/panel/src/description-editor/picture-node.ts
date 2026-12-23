import { descriptionAttachmentOf } from "@repo/features/description-attachment-link";
import { fileMarkers } from "@repo/features/file-marker";
import { isComposingKey } from "@repo/ui/composing-key";
import type { JSONContent } from "@tiptap/core";
import Image from "@tiptap/extension-image";
import {
  Fragment,
  type NodeType,
  type Node as PmNode,
  type ResolvedPos,
  Slice,
} from "@tiptap/pm/model";
import {
  type EditorState,
  NodeSelection,
  Plugin,
  PluginKey,
  Selection,
  TextSelection,
  type Transaction,
} from "@tiptap/pm/state";
import { insertPoint } from "@tiptap/pm/transform";
import type { EditorView } from "@tiptap/pm/view";
import { COPIED_CHIP } from "../clipboard-flavor.js";
import { descriptionFiles, isPdfUpload, isPictureFile } from "../picture-files.js";
import {
  type DescriptionEditorPictures,
  PICTURE_LEAVE,
  type PictureLanding,
  type PictureLeave,
  type PictureNode,
  type PictureTaken,
} from "./contract.js";
import { copiedFileOf, fileOfCopy } from "./copied-files.js";
import { inTableCell } from "./writing-keys.js";

const PICTURE_NODE = "image";

const PASTED_ALT = "Screenshot";

const PICTURE_CONTROLS = "button, input, textarea";

const PICTURE_KEYS: ReadonlySet<string> = new Set(["Enter", "Backspace", "Delete"]);

const ARROWS: ReadonlyMap<string, { readonly dir: 1 | -1; readonly vertical: boolean }> = new Map([
  ["ArrowDown", { dir: 1, vertical: true }],
  ["ArrowRight", { dir: 1, vertical: false }],
  ["ArrowUp", { dir: -1, vertical: true }],
  ["ArrowLeft", { dir: -1, vertical: false }],
]);

function escaped(words: string, ends: RegExp): string {
  return words.replace(ends, "\\$&");
}

function pictureMarkdown(attrs: JSONContent["attrs"]): string {
  if (String(attrs?.upload ?? "") !== "") return "";
  const alt = escaped(String(attrs?.alt ?? ""), /[\\[\]]/gu);
  const src = escaped(String(attrs?.src ?? ""), /[\\()]/gu);
  const title = attrs?.title ? ` "${escaped(String(attrs.title), /[\\"]/gu)}"` : "";

  return `![${alt}](${src}${title})`;
}

const SETTLED = new PluginKey<ReadonlyMap<string, string>>("settled-pictures");

interface Settled {
  readonly upload: string;
  readonly src: string;
}

function picturesFilled(state: EditorState): Transaction | null {
  const settled = SETTLED.getState(state);

  if (settled === undefined || settled.size === 0) return null;
  const { tr } = state;
  state.doc.descendants((node, pos) => {
    const src = node.type.name === PICTURE_NODE ? settled.get(node.attrs.upload) : undefined;

    if (src !== undefined) tr.setNodeAttribute(pos, "src", src).setNodeAttribute(pos, "upload", "");
  });

  return tr.docChanged ? tr.setMeta("addToHistory", false) : null;
}

function settledPictures(): Plugin<ReadonlyMap<string, string>> {
  return new Plugin<ReadonlyMap<string, string>>({
    key: SETTLED,
    state: {
      init: (): ReadonlyMap<string, string> => new Map(),
      apply: (tr, was): ReadonlyMap<string, string> => {
        const settled: Settled | undefined = tr.getMeta(SETTLED);

        return settled === undefined ? was : new Map(was).set(settled.upload, settled.src);
      },
    },
    appendTransaction: (trs, _old, state) =>
      trs.some((tr) => tr.docChanged || tr.getMeta(SETTLED) !== undefined)
        ? picturesFilled(state)
        : null,
  });
}

function pictureLine(line: PmNode): boolean {
  return line.childCount === 1 && line.firstChild?.type.name === PICTURE_NODE;
}

function pictureBesideCaret(selection: Selection): { at: number; before: boolean } | undefined {
  const { $head, empty } = selection;

  if (!(selection instanceof TextSelection) || !empty) return undefined;
  const { parent, parentOffset } = $head;
  const { firstChild, lastChild } = parent;

  if (parentOffset === 0 && firstChild?.type.name === PICTURE_NODE) {
    return { at: $head.pos, before: true };
  }

  if (parentOffset === parent.content.size && lastChild?.type.name === PICTURE_NODE) {
    return { at: $head.pos - lastChild.nodeSize, before: false };
  }

  return undefined;
}

function landingOn(doc: PmNode, landed: Selection): Selection {
  const { $from } = landed;

  return pictureLine($from.parent) ? NodeSelection.create(doc, $from.start()) : landed;
}

function linePast(doc: PmNode, $line: ResolvedPos, dir: 1 | -1): Selection | undefined {
  const edge = dir > 0 ? $line.after() : $line.before();
  const past = Selection.findFrom(doc.resolve(edge), dir, true);

  return past === null ? undefined : landingOn(doc, past);
}

function pictureCaret(): Plugin {
  return new Plugin({
    appendTransaction: (trs, old, state) => {
      const beside = pictureBesideCaret(state.selection);

      if (
        beside === undefined ||
        trs.some((tr) => tr.docChanged) ||
        old.selection.eq(state.selection)
      ) {
        return null;
      }

      const picture = NodeSelection.create(state.doc, beside.at);

      if (!(old.selection instanceof NodeSelection && old.selection.from === beside.at)) {
        return state.tr.setSelection(picture);
      }

      const past = linePast(state.doc, state.selection.$head, beside.before ? -1 : 1);

      return state.tr.setSelection(past ?? picture);
    },
  });
}

function pictureSelected(selection: Selection): NodeSelection | undefined {
  return selection instanceof NodeSelection &&
    selection.node.type.name === PICTURE_NODE &&
    pictureLine(selection.$from.parent)
    ? selection
    : undefined;
}

function arrivedOnPicture(view: EditorView, key: string): Selection | undefined {
  const arrow = ARROWS.get(key);
  const { selection } = view.state;

  if (arrow === undefined || !(selection instanceof TextSelection) || !selection.empty) {
    return undefined;
  }

  const { $head } = selection;

  const atEdge = arrow.vertical
    ? view.endOfTextblock(arrow.dir > 0 ? "down" : "up")
    : $head.parentOffset === (arrow.dir > 0 ? $head.parent.content.size : 0);

  const past = atEdge ? linePast(view.state.doc, $head, arrow.dir) : undefined;

  return past instanceof NodeSelection ? past : undefined;
}

function pictureTakenOut(view: EditorView, picked: NodeSelection, dir: 1 | -1): void {
  const $line = picked.$from;
  const tr = view.state.tr.delete($line.before(), $line.after());
  const $gone = tr.doc.resolve(tr.mapping.map($line.before()));
  const near = Selection.findFrom($gone, dir, true) ?? Selection.findFrom($gone, -dir, true);

  if (near !== null) tr.setSelection(landingOn(tr.doc, near));
  view.dispatch(tr.scrollIntoView());
}

function lineBelow(view: EditorView, picked: NodeSelection, words: string): void {
  const { state } = view;
  const paragraph = state.schema.nodes.paragraph;

  if (paragraph === undefined) return;
  const after = picked.$from.after();
  const line = paragraph.create(null, words === "" ? null : state.schema.text(words));
  const tr = state.tr.insert(after, line);
  view.dispatch(tr.setSelection(TextSelection.create(tr.doc, after + 1 + words.length)));
}

export function pictureKeyDown(view: EditorView, event: KeyboardEvent): boolean {
  if (event.shiftKey || event.altKey || event.metaKey || event.ctrlKey) return false;
  const { state } = view;
  const picked = pictureSelected(state.selection);
  const arrow = ARROWS.get(event.key);

  if (picked === undefined) {
    const arrived = arrivedOnPicture(view, event.key);

    if (arrived !== undefined) view.dispatch(state.tr.setSelection(arrived).scrollIntoView());

    return arrived !== undefined;
  }

  if (arrow !== undefined) {
    const past = linePast(state.doc, picked.$from, arrow.dir);

    if (past === undefined) return arrow.dir > 0;
    view.dispatch(state.tr.setSelection(past).scrollIntoView());
  } else if (event.key === "Enter") {
    lineBelow(view, picked, "");
  } else if (event.key === "Backspace" || event.key === "Delete") {
    pictureTakenOut(view, picked, event.key === "Backspace" ? -1 : 1);
  }

  return arrow !== undefined || PICTURE_KEYS.has(event.key);
}

export function drawnAsPicture(node: PmNode): boolean {
  return (
    node.type.name === PICTURE_NODE &&
    descriptionAttachmentOf(String(node.attrs.src ?? "")) !== undefined
  );
}

export function pictureTyped(view: EditorView, words: string): boolean {
  const picked = pictureSelected(view.state.selection);

  if (picked !== undefined) lineBelow(view, picked, words);

  return picked !== undefined;
}

function pictureOf(node: PmNode): PictureNode {
  return {
    src: String(node.attrs.src ?? ""),
    alt: String(node.attrs.alt ?? ""),
    title: String(node.attrs.title ?? ""),
    upload: String(node.attrs.upload ?? ""),
  };
}

function uploadName(): string {
  return crypto.randomUUID();
}

function altOf(file: File): string {
  if (isPdfUpload(file) && file.name.trim() !== "") return file.name.trim();
  const stem = file.name.replace(/\.[^.]*$/u, "").trim();

  return stem === "" || stem === "image" ? PASTED_ALT : stem;
}

function onControl(event: Event): boolean {
  return event.target instanceof Element && event.target.closest(PICTURE_CONTROLS) !== null;
}

function chipFile(element: HTMLElement) {
  const picture = element.tagName === "IMG";
  const words = picture ? (element.getAttribute("alt") ?? "") : element.textContent;
  const address = element.getAttribute(picture ? "src" : "data-file");
  const name = fileMarkers(words)[0]?.name;
  const file = copiedFileOf(address);

  return name === undefined || file === undefined
    ? undefined
    : { name, address, type: file.mediaType };
}

function composerChipRules() {
  const taken = (element: HTMLElement) => {
    const file = chipFile(element);

    return file !== undefined && (isPictureFile(file) || isPdfUpload(file)) ? {} : false;
  };

  return [
    { tag: `img[data-chip="${COPIED_CHIP.FILE}"]`, getAttrs: taken },
    { tag: `span[data-chip="${COPIED_CHIP.FILE}"][data-file]`, getAttrs: taken },
  ];
}

function chipAttribute(name: "src" | "alt") {
  return {
    default: null,
    parseHTML: (element: HTMLElement) => {
      const file = element.dataset.chip === COPIED_CHIP.FILE ? chipFile(element) : undefined;

      if (file === undefined) return element.getAttribute(name);

      return name === "src" ? file.address : file.name;
    },
  };
}

function pictureCopies(pictures: DescriptionEditorPictures): Plugin {
  const copied = (view: EditorView) => {
    const picked = pictureSelected(view.state.selection);

    if (picked === undefined) return false;
    const { dom, text } = view.serializeForClipboard(picked.content());
    pictures.copiedAlone(String(picked.node.attrs.src ?? ""), { html: dom.innerHTML, text });

    return false;
  };

  return new Plugin({ props: { handleDOMEvents: { copy: copied, cut: copied } } });
}

export function pictureNode(pictures: DescriptionEditorPictures | undefined) {
  const node = Image.extend({
    addAttributes() {
      return {
        ...this.parent?.(),
        src: chipAttribute("src"),
        alt: chipAttribute("alt"),
        upload: { default: "", rendered: false },
      };
    },
    renderMarkdown: (held: JSONContent) => pictureMarkdown(held.attrs),
  }).configure({ inline: true });

  if (pictures === undefined) return node;

  return node.extend({
    parseHTML() {
      return [...composerChipRules(), ...(this.parent?.() ?? [])];
    },
    addProseMirrorPlugins() {
      return [
        ...(this.parent?.() ?? []),
        settledPictures(),
        pictureCaret(),
        pictureCopies(pictures),
      ];
    },
    addNodeView() {
      return ({ node: held, getPos, editor }) => {
        const dom = document.createElement("span");
        dom.className = "editor-picture block";
        dom.contentEditable = "false";
        let current = held;
        let selected = false;

        const drawing = pictures.draw(dom, pictureOf(held), {
          describe: (change) => {
            const pos = getPos();

            if (pos === undefined) return;
            const { tr } = editor.state;

            for (const [name, value] of Object.entries(change))
              tr.setNodeAttribute(pos, name, value);
            editor.view.dispatch(tr);
          },
          remove: () => {
            const pos = getPos();

            if (pos !== undefined) removedAt(editor.view, pos);
          },
          leave: (to) => {
            const pos = getPos();

            if (pos !== undefined) leftAt(editor.view, pos, to);
          },
        });

        const escaped = (event: KeyboardEvent) => {
          const pos = getPos();

          if (event.key !== "Escape" || event.defaultPrevented || isComposingKey(event)) return;

          if (pos === undefined) return;
          event.preventDefault();
          const { view } = editor;
          view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, pos)));
          view.focus();
        };

        const enlarged = (event: MouseEvent) => {
          if (!onControl(event)) drawing.enlarge();
        };

        dom.addEventListener("keydown", escaped);
        dom.addEventListener("dblclick", enlarged);

        return {
          dom,
          update: (next) => {
            if (next.type !== current.type) return false;
            current = next;
            drawing.redraw(pictureOf(next), selected);

            return true;
          },
          selectNode: () => {
            selected = true;
            drawing.redraw(pictureOf(current), true);
          },
          deselectNode: () => {
            selected = false;
            drawing.redraw(pictureOf(current), false);
          },
          stopEvent: (event) => onControl(event),
          ignoreMutation: () => true,
          destroy: () => {
            dom.removeEventListener("keydown", escaped);
            dom.removeEventListener("dblclick", enlarged);
            drawing.undraw();
          },
        };
      };
    },
  });
}

function removedAt(view: EditorView, pos: number): void {
  const $pos = view.state.doc.resolve(pos);
  const alone = $pos.parent.type.name === "paragraph" && $pos.parent.childCount === 1;
  const from = alone ? $pos.before() : pos;
  const to = alone ? $pos.after() : pos + ($pos.nodeAfter?.nodeSize ?? 1);
  view.dispatch(view.state.tr.delete(from, to));
}

function leftAt(view: EditorView, pos: number, to: PictureLeave): void {
  const { state } = view;

  if (to === PICTURE_LEAVE.UP) {
    view.dispatch(state.tr.setSelection(NodeSelection.create(state.doc, pos)).scrollIntoView());
    view.focus();

    return;
  }

  const after = state.doc.resolve(pos).after();
  const { tr } = state;

  const next =
    to === PICTURE_LEAVE.NEW_LINE ? null : Selection.findFrom(state.doc.resolve(after), 1, true);

  const paragraph = state.schema.nodes.paragraph;

  if (next !== null) tr.setSelection(next);
  else if (paragraph !== undefined) {
    tr.insert(after, paragraph.create());
    tr.setSelection(TextSelection.create(tr.doc, after + 1));
  }

  view.dispatch(tr.scrollIntoView());
  view.focus();
}

export const LIST_ITEMS: ReadonlySet<string> = new Set(["listItem", "taskItem"]);

function itemDepths($at: ResolvedPos): number[] {
  const depths: number[] = [];

  for (let depth = 1; depth <= $at.depth; depth += 1) {
    if (LIST_ITEMS.has($at.node(depth).type.name)) depths.push(depth);
  }

  return depths;
}

function pictureRoom(doc: PmNode, pos: number, paragraph: NodeType, landing?: PictureLanding) {
  if (landing !== undefined && "first" in landing) return { from: 0, to: 0 };
  const $at = doc.resolve(pos);
  const top = $at.depth === 0 ? pos : $at.after(1);

  if (inTableCell($at)) return { from: top, to: top };
  const items = itemDepths($at);
  const outer = landing === undefined ? undefined : items[landing.depth - 1];

  if (landing !== undefined && landing.depth < items.length) {
    const at = outer === undefined ? $at.after((items[0] ?? 1) - 1) : $at.end(outer);

    return { from: at, to: at };
  }

  const { parent } = $at;

  if (parent.type === paragraph && parent.content.size === 0) {
    return { from: $at.before(), to: $at.after() };
  }

  const below = insertPoint(doc, parent.isTextblock ? $at.after() : pos, paragraph) ?? top;

  return { from: below, to: below };
}

export function laidInPictures(
  view: EditorView,
  files: readonly File[],
  pictures: DescriptionEditorPictures,
  pos?: number,
  landing?: PictureLanding,
): void {
  const { state } = view;
  const paragraph = state.schema.nodes.paragraph;

  if (files.length === 0 || paragraph === undefined) return;
  const taken: PictureTaken[] = [];

  const paragraphs = files.map((file) => {
    const upload = uploadName();
    taken.push({ upload, file });
    const picture = state.schema.node(PICTURE_NODE, { src: "", alt: altOf(file), upload });

    return paragraph.create(null, [picture]);
  });

  const { from, to } = pictureRoom(state.doc, pos ?? state.selection.from, paragraph, landing);
  const tr = state.tr.replaceWith(from, to, paragraphs);
  const last = paragraphs.slice(0, -1).reduce((at, each) => at + each.nodeSize, from + 1);

  if (tr.doc.nodeAt(last)?.type.name === PICTURE_NODE) {
    tr.setSelection(NodeSelection.create(tr.doc, last));
  }

  view.dispatch(tr.scrollIntoView());
  pictures.take(taken);
}

function waitingAt(view: EditorView, upload: string): number | undefined {
  let found: number | undefined;
  view.state.doc.descendants((node, pos) => {
    if (found === undefined && node.type.name === PICTURE_NODE && node.attrs.upload === upload) {
      found = pos;
    }
  });

  return found;
}

export function settledPicture(view: EditorView, upload: string, src: string): void {
  const settled: Settled = { upload, src };
  view.dispatch(view.state.tr.setMeta(SETTLED, settled).setMeta("addToHistory", false));
}

export function removedPicture(view: EditorView, upload: string): void {
  const pos = waitingAt(view, upload);

  if (pos !== undefined) removedAt(view, pos);
}

export function pastedPictures(
  view: EditorView,
  event: ClipboardEvent,
  pictures: DescriptionEditorPictures,
): boolean {
  const files = descriptionFiles(event.clipboardData?.files);

  if (files.length === 0) return false;
  laidInPictures(view, files, pictures);

  return true;
}

export function droppedPictures(
  view: EditorView,
  event: DragEvent,
  moved: boolean,
  pictures: DescriptionEditorPictures,
): boolean {
  const files = descriptionFiles(event.dataTransfer?.files);

  if (moved || files.length === 0) return false;
  const landed = view.posAtCoords({ left: event.clientX, top: event.clientY });
  laidInPictures(view, files, pictures, landed?.pos);

  return true;
}

function withPictures(fragment: Fragment, change: (picture: PmNode) => PmNode): Fragment {
  const nodes: PmNode[] = [];
  fragment.forEach((child) => {
    if (child.type.name === PICTURE_NODE) nodes.push(change(child));
    else nodes.push(child.isLeaf ? child : child.copy(withPictures(child.content, change)));
  });

  return Fragment.fromArray(nodes);
}

export function copiedPictures(slice: Slice, pictures: DescriptionEditorPictures): Slice {
  const taken: PictureTaken[] = [];

  const content = withPictures(slice.content, (picture) => {
    const src = String(picture.attrs.src ?? "");
    const carried = copiedFileOf(src);

    if (carried === undefined && !pictures.copies(src)) return picture;
    const upload = uploadName();

    taken.push(
      carried === undefined
        ? { upload, from: src }
        : { upload, file: fileOfCopy(carried, String(picture.attrs.alt ?? "")) },
    );

    return picture.type.create({ ...picture.attrs, src: "", upload }, null, picture.marks);
  });

  if (taken.length === 0) return slice;
  pictures.take(taken);

  return new Slice(content, slice.openStart, slice.openEnd);
}
