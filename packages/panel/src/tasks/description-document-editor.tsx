import { DOCUMENT_EDITOR_STATE, type DocumentEditor } from "@repo/features/description-edit-model";
import { KEEP_MINE } from "@repo/features/description-edit-words";
import { DESCRIPTION_ACTOR, TASK_BOUNDS, type Task } from "@repo/features/task-wire";
import { APP_COMMAND } from "@repo/settings/shortcuts";
import {
  ANNOUNCE,
  Button,
  DropLine,
  type DropLineAt,
  EDITABLE_BLOCK_KIND,
  EDITABLE_HEADING_LEAVE,
  EDITABLE_TEXT_BLOCK_SELECTOR,
  EditableBlock,
  EditableHeading,
  headingCaretAtEnd,
  PageHeader,
  RetryButton,
  useWait,
} from "@repo/ui";
import { markdownClass } from "@repo/ui/markdown-class";
import { useQuery } from "@tanstack/react-query";
import { useCreateStore, useSelector } from "@tanstack/react-store";
import { Duration, Effect } from "effect";
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { runAppCommand } from "../app-commands.js";
import { usePrefetchEditorBundle, useSideBundles } from "../bundle-loader.js";
import {
  DESCRIPTION_PLACEHOLDER,
  type DescriptionEditorHandle,
  type DescriptionEditorPlacement,
  type EditorAnchor,
  type EditorAnchors,
  FINISH,
  type PictureLanding,
  PLACEMENT_END,
  type PlacedPicture,
  type PlacedWords,
} from "../description-editor/contract.js";
import { descriptionFiles, offersDescriptionFiles } from "../picture-files.js";
import { useAnnounceShown } from "../use-announce-shown.js";
import { openThread, useDescriptionCommentsControl } from "./description-comments-control.js";
import { UNIT_ATTRIBUTED_CLASS } from "./description-unit-look.js";
import { useEditorPictures } from "./editor-pictures.js";
import { EDITOR_NOTE_CLASS, MarkdownEditor } from "./markdown-editor.js";
import { type MentionDoors, retargetedMention } from "./mention-chip.js";
import { useTaskMentions } from "./task-mentions-context.js";
import {
  type DescriptionEditing,
  EDITOR_PLACE,
  type EditorHost,
  useMarkTitleUnsaved,
} from "./use-description-editing.js";

export const EDITOR_ROOM_CLASS = "description-document-editor";

const KEEPING_ENDS = ["wheel", "touchstart", "pointerdown", "keydown"] as const;

const PICTURE_SELECTOR = ".picture-block";

const DRAFT_PAUSE = Duration.millis(150);

type UseTypingPauseResult = {
  readonly pausedAt: number | undefined;
  readonly restart: (stamp: number) => void;
};

function useTypingPause(): UseTypingPauseResult {
  const wait = useWait();
  const pausedOn = useCreateStore<number | undefined>(undefined);

  return {
    pausedAt: useSelector(pausedOn),
    restart: (stamp) =>
      wait.start(
        Effect.andThen(
          Effect.sleep(DRAFT_PAUSE),
          Effect.sync(() => pausedOn.setState(() => stamp)),
        ),
      ),
  };
}

function pressesWords(target: EventTarget): boolean {
  return !(
    target instanceof Element &&
    target.closest(
      "a, button:not(.ui-picture-tile), input, label, [data-mention-ref], .description-unit-row, .picture-block:is([data-video], [data-file]) > :not(.picture-caption)",
    ) !== null
  );
}

function pointAt(node: Node, offset: number): Range {
  const range = document.createRange();
  range.setStart(node, offset);

  return range;
}

function rangeAt(x: number, y: number): Range | null {
  const page: Partial<Pick<Document, "caretRangeFromPoint" | "caretPositionFromPoint">> = document;

  if (page.caretRangeFromPoint !== undefined) return page.caretRangeFromPoint(x, y);
  const position = page.caretPositionFromPoint?.(x, y) ?? null;

  return position === null ? null : pointAt(position.offsetNode, position.offset);
}

function lineTop(range: Range, words: Text): number {
  const measured: Partial<Pick<Range, "getClientRects">> = range;
  const box = measured.getClientRects?.()[0];

  return box?.top ?? words.parentElement?.getBoundingClientRect().top ?? 0;
}

function inCode(text: Node): boolean {
  return text.parentElement?.closest("pre") != null;
}

function sectionWordsAt(
  block: HTMLElement,
  section: number,
  range: Range,
): PlacedWords | undefined {
  const words = range.startContainer;

  if (!(words instanceof Text) || !block.contains(words)) return undefined;
  const text = words.data;
  const code = inCode(words);
  let occurrence = 0;
  const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);

  for (let at = walker.nextNode(); at !== null && at !== words; at = walker.nextNode()) {
    if (at.textContent === text && inCode(at) === code) occurrence += 1;
  }

  return { section, text, occurrence, offset: range.startOffset, code, top: lineTop(range, words) };
}

function sectionPictureAt(
  block: HTMLElement,
  section: number,
  target: Element,
): PlacedPicture | undefined {
  const picture = target.closest(PICTURE_SELECTOR);

  if (picture === null || target.closest(".picture-caption") !== null) return undefined;
  const occurrence = [...block.querySelectorAll(PICTURE_SELECTOR)].indexOf(picture);

  return occurrence === -1 ? undefined : { section, occurrence };
}

function opensSection(element: Element | null | undefined): element is HTMLHeadingElement {
  return (
    element instanceof HTMLHeadingElement && (element.tagName === "H1" || element.tagName === "H2")
  );
}

export function documentWordsAt(root: HTMLElement, range: Range): PlacedWords | undefined {
  const words = range.startContainer;

  if (!(words instanceof Text) || !root.contains(words)) return undefined;
  const code = inCode(words);
  let section = 0;
  let occurrence = 0;
  let begun = false;
  let heading: Element | undefined;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);

  for (let at = walker.nextNode(); at !== null; at = walker.nextNode()) {
    const opens = at.parentElement?.closest("h1, h2");

    if (opensSection(opens) && opens !== heading) {
      heading = opens;
      section += begun ? 1 : 0;
      occurrence = begun ? 0 : occurrence;
    }

    if (at === words) break;

    if ((at.textContent ?? "").trim() !== "") begun = true;

    if (at.textContent === words.data && inCode(at) === code) occurrence += 1;
  }

  return {
    section,
    text: words.data,
    occurrence,
    offset: range.startOffset,
    code,
    top: lineTop(range, words),
  };
}

export function clickPlacement(
  target: EventTarget,
  x: number,
  y: number,
  place: (range: Range) => PlacedWords | undefined,
  pictureOf?: (target: Element) => PlacedPicture | undefined,
): DescriptionEditorPlacement | undefined {
  if (!pressesWords(target)) return undefined;
  const picture = target instanceof Element ? pictureOf?.(target) : undefined;

  if (picture !== undefined) return { x, y, picture };
  const selection = window.getSelection();

  if (selection === null || selection.isCollapsed) {
    const range = rangeAt(x, y);
    const words = range === null ? undefined : place(range);

    return words === undefined ? { x, y } : { x, y, words };
  }

  const { anchorNode, anchorOffset, focusNode, focusOffset } = selection;
  const from = anchorNode === null ? undefined : place(pointAt(anchorNode, anchorOffset));
  const words = focusNode === null ? undefined : place(pointAt(focusNode, focusOffset));

  return from === undefined || words === undefined ? undefined : { x, y, words, from };
}

interface FileDrop {
  readonly files: readonly File[];
  readonly x: number;
  readonly y: number;
  readonly landing: PictureLanding;
}

function dropPlacement(
  { files, x, y, landing }: FileDrop,
  place: (range: Range) => PlacedWords | undefined,
): DescriptionEditorPlacement | undefined {
  const pictures = descriptionFiles(files);

  if (pictures.length === 0) return undefined;
  const range = rangeAt(x, y);

  return { x, y, words: range === null ? undefined : place(range), pictures, landing };
}

function drawnWordsTop(body: HTMLElement, words: PlacedWords): number | undefined {
  const block = body.querySelectorAll(EDITABLE_TEXT_BLOCK_SELECTOR)[words.section];

  if (block === undefined) return undefined;
  let seen = 0;
  const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);

  for (let at = walker.nextNode(); at !== null; at = walker.nextNode()) {
    if (!(at instanceof Text) || at.data !== words.text || inCode(at) !== words.code) continue;

    if (seen === words.occurrence) {
      const range = document.createRange();
      range.setStart(at, Math.min(words.offset, at.data.length));

      return lineTop(range, at);
    }

    seen += 1;
  }

  return undefined;
}

export function useWordsKeptOnClose(
  taskId: string,
  open: boolean,
  body: React.RefObject<HTMLElement | null>,
  scroller: React.RefObject<HTMLElement | null>,
): React.RefObject<PlacedWords | undefined> {
  const closedOn = useRef<PlacedWords | undefined>(undefined);
  const openedOn = useRef<string | undefined>(undefined);
  useLayoutEffect(() => {
    if (open) {
      openedOn.current = taskId;

      return;
    }

    const words = closedOn.current;
    closedOn.current = undefined;

    if (words === undefined || openedOn.current !== taskId) return;
    const top = body.current === null ? undefined : drawnWordsTop(body.current, words);

    if (top !== undefined && scroller.current !== null)
      scroller.current.scrollTop += top - words.top;
  }, [open]);

  return closedOn;
}

export interface TextBox {
  readonly top: number;
  readonly bottom: number;
  readonly left: number;
  readonly right: number;
}

export function textBoxOf(element: HTMLElement | null): TextBox | undefined {
  const blocks = element?.querySelectorAll(EDITABLE_TEXT_BLOCK_SELECTOR) ?? [];
  const first = blocks[0]?.getBoundingClientRect();
  const last = blocks[blocks.length - 1]?.getBoundingClientRect();

  if (first === undefined || last === undefined) return undefined;

  return { top: first.top, bottom: last.bottom, left: first.left, right: first.right };
}

function scrollRoomOf(element: HTMLElement): HTMLElement | undefined {
  for (let at = element.parentElement; at !== null; at = at.parentElement) {
    const { overflowY } = getComputedStyle(at);

    if (overflowY === "auto" || overflowY === "scroll") return at;
  }

  return undefined;
}

function roomPlacement(
  event: MouseEvent,
  box: TextBox | undefined,
): DescriptionEditorPlacement | undefined {
  if (box === undefined || event.clientY > box.bottom) return PLACEMENT_END;

  if (event.clientY < box.top) return undefined;
  const x = Math.min(Math.max(event.clientX, box.left + 1), box.right - 1);

  return { x, y: event.clientY };
}

function landsInRoom(event: MouseEvent, room: HTMLElement, text: HTMLElement): boolean {
  const { target } = event;

  if (event.button !== 0 || !(target instanceof Element) || !target.contains(text)) return false;
  const bar = room.offsetWidth - room.clientWidth - room.clientLeft;

  return target !== room || event.clientX < room.getBoundingClientRect().right - bar;
}

export function useTextRoom({
  text,
  box,
  room,
  open,
  onPlace,
}: {
  text: React.RefObject<HTMLElement | null>;
  box: () => TextBox | undefined;
  open: boolean;
  room?: React.RefObject<HTMLElement | null> | undefined;
  onPlace: ((placement: DescriptionEditorPlacement) => void) | undefined;
}): void {
  const latest = useRef({ box, onPlace, open });
  latest.current = { box, onPlace, open };
  const placing = onPlace !== undefined;
  const [held, setHeld] = useState<HTMLElement | null>(null);
  useEffect(() => {
    if (text.current !== held) setHeld(text.current);
  });
  useEffect(() => {
    const column = room?.current ?? (held === null ? undefined : scrollRoomOf(held));

    if (!placing || held === null || column === undefined || column === null) return;

    const placement = (event: MouseEvent) =>
      landsInRoom(event, column, held) ? roomPlacement(event, latest.current.box()) : undefined;

    const selecting = () => {
      const selection = window.getSelection();

      return selection !== null && !selection.isCollapsed;
    };

    let clearing = false;

    const press = (event: MouseEvent) => {
      clearing = selecting();

      if (clearing || !latest.current.open || placement(event) === undefined) return;
      event.preventDefault();
    };

    const click = (event: MouseEvent) => {
      if (clearing || selecting()) return;
      const at = placement(event);

      if (at !== undefined) latest.current.onPlace?.(at);
    };

    column.addEventListener("mousedown", press);
    column.addEventListener("click", click);

    return () => {
      column.removeEventListener("mousedown", press);
      column.removeEventListener("click", click);
    };
  }, [held, room, placing]);
}

const LINE_BLOCKS = "p, h1, h2, h3, h4, h5, h6, pre, table, hr, li";

interface LineBox {
  readonly top: number;
  readonly bottom: number;
  readonly left: number;
  readonly right: number;
}

interface TextLine {
  readonly block: Element;
  readonly box: LineBox;
}

interface FileDropSpot {
  readonly line: DropLineAt;
  readonly x: number;
  readonly y: number;
  readonly landing: PictureLanding;
}

function carriesFiles(event: DragEvent): boolean {
  return event.dataTransfer?.types.includes("Files") ?? false;
}

function boxOf(element: Element): LineBox {
  const { top, bottom, left, right } = element.getBoundingClientRect();

  return { top, bottom, left, right };
}

function lineBoxOf(block: Element): LineBox {
  const box = boxOf(block);
  const nested = block.tagName === "LI" ? block.querySelector(":scope > ul, :scope > ol") : null;

  return { ...box, bottom: nested?.getBoundingClientRect().top ?? box.bottom };
}

function textLines(root: HTMLElement, within: string): TextLine[] {
  const blocks = [...root.querySelectorAll(`:is(${within}) :is(${LINE_BLOCKS})`)].filter(
    (block) =>
      (block.tagName === "TABLE" || block.parentElement?.closest("table") == null) &&
      !(block.tagName === "LI" && block.querySelector(":scope > p") !== null) &&
      block.closest('[contenteditable="false"]') === null,
  );

  return blocks.flatMap((block) => {
    const box = lineBoxOf(block);

    return box.bottom > box.top ? [{ block, box }] : [];
  });
}

function itemsAround(block: Element): Element[] {
  const items: Element[] = [];

  for (
    let item = block.closest("li");
    item !== null;
    item = item.parentElement?.closest("li") ?? null
  ) {
    items.unshift(item);
  }

  return items;
}

function dropDepth(items: readonly Element[], x: number): number {
  const deeper = items.findIndex((item) => x <= item.getBoundingClientRect().left);

  return deeper === -1 ? items.length : deeper;
}

function boundaryAt(line: TextLine, items: readonly Element[], depth: number): LineBox {
  if (depth >= items.length) return line.box;
  const holder = depth === 0 ? items[0]?.parentElement : items[depth - 1];

  return holder == null ? line.box : boxOf(holder);
}

function fileDropSpot(lines: readonly TextLine[], x: number, y: number): FileDropSpot | undefined {
  const [first] = lines;
  const index = lines.findLastIndex((line) => line.box.top <= y);
  const line = lines[index];

  if (first === undefined) return undefined;

  if (line === undefined) {
    const { top, left, right } = first.box;

    return {
      line: { top: top - 1, left, width: right - left },
      x: left + 1,
      y: top + 1,
      landing: { first: true },
    };
  }

  const items = itemsAround(line.block);
  const depth = dropDepth(items, x);
  const edge = boundaryAt(line, items, depth);
  const next = lines.find((each) => each.box.top >= edge.bottom)?.box;
  const top = next === undefined ? edge.bottom : (edge.bottom + next.top) / 2;
  const { box } = line;

  return {
    line: { top, left: edge.left, width: edge.right - edge.left },
    x: Math.min(Math.max(x, box.left + 1), box.right - 1),
    y: box.bottom - 1,
    landing: { depth },
  };
}

function textFloor(root: HTMLElement, within: string): number | undefined {
  const text = root.querySelector(within)?.getBoundingClientRect().top;
  const rule = root.querySelector(".document-rule")?.getBoundingClientRect().bottom;

  return text === undefined ? undefined : Math.min(text, rule ?? text);
}

function linesWithin(open: boolean): string {
  return open ? `.${EDITOR_ROOM_CLASS} .ProseMirror` : EDITABLE_TEXT_BLOCK_SELECTOR;
}

function sameLine(a: DropLineAt | undefined, b: DropLineAt | undefined): boolean {
  return a === b || (a?.top === b?.top && a?.left === b?.left && a?.width === b?.width);
}

function drawnWordsAt(body: HTMLElement, range: Range): PlacedWords | undefined {
  const block = range.startContainer.parentElement?.closest<HTMLElement>(
    EDITABLE_TEXT_BLOCK_SELECTOR,
  );

  if (block == null) return undefined;
  const section = [...body.querySelectorAll(EDITABLE_TEXT_BLOCK_SELECTOR)].indexOf(block);

  return sectionWordsAt(block, section, range);
}

function useFileDrop({
  body,
  room,
  editing,
  handle,
  editable,
}: {
  body: React.RefObject<HTMLElement | null>;
  room: React.RefObject<HTMLElement | null>;
  editing: DescriptionEditing;
  handle: React.RefObject<DescriptionEditorHandle | undefined>;
  editable: boolean;
}): DropLineAt | undefined {
  const [line, setLine] = useState<DropLineAt | undefined>(undefined);
  const latest = useRef(editing);
  latest.current = editing;
  useEffect(() => {
    const column = room.current;

    if (!editable || column === null) return;

    const loading = () =>
      latest.current.editor !== undefined && body.current?.querySelector(linesWithin(true)) == null;

    const spotOf = (event: DragEvent) => {
      const text = body.current;
      const within = linesWithin(text?.querySelector(linesWithin(true)) != null);
      const floor = text === null ? undefined : textFloor(text, within);

      if (text === null || floor === undefined || event.clientY < floor) return undefined;

      return fileDropSpot(textLines(text, within), event.clientX, event.clientY);
    };

    const refused = (event: DragEvent) =>
      loading() || !offersDescriptionFiles(event.dataTransfer?.items ?? []);

    const over = (event: DragEvent) => {
      if (!carriesFiles(event)) return;
      const spot = spotOf(event);
      const refuse = refused(event);
      const at = refuse ? undefined : spot?.line;
      setLine((was) => (sameLine(was, at) ? was : at));

      if (spot === undefined) return;
      event.preventDefault();
      event.stopPropagation();

      if (event.dataTransfer !== null) event.dataTransfer.dropEffect = refuse ? "none" : "copy";
    };

    const left = (event: DragEvent) => {
      const into = event.relatedTarget;

      if (!(into instanceof Node) || !column.contains(into)) setLine(undefined);
    };

    const dropped = (event: DragEvent) => {
      if (!carriesFiles(event)) return;
      setLine(undefined);
      const spot = spotOf(event);
      const text = body.current;

      if (spot === undefined || text === null) return;
      event.preventDefault();
      event.stopPropagation();

      if (loading()) return;
      const files = Array.from(event.dataTransfer?.files ?? []);
      const open = latest.current.editor !== undefined;
      const place = (range: Range) => (open ? undefined : drawnWordsAt(text, range));
      const placement = dropPlacement({ files, ...spot }, place);

      if (placement === undefined) return;

      if (open) handle.current?.focusAt(placement);
      else latest.current.open(placement);
    };

    column.addEventListener("dragenter", over, true);
    column.addEventListener("dragover", over, true);
    column.addEventListener("dragleave", left, true);
    column.addEventListener("drop", dropped, true);

    return () => {
      column.removeEventListener("dragenter", over, true);
      column.removeEventListener("dragover", over, true);
      column.removeEventListener("dragleave", left, true);
      column.removeEventListener("drop", dropped, true);
      setLine(undefined);
    };
  }, [editable, room, body, handle]);

  return line;
}

export function TextFileDrop(props: Parameters<typeof useFileDrop>[0]): React.JSX.Element | null {
  const line = useFileDrop(props);

  return line === undefined ? null : <DropLine at={line} />;
}

function useSelectedOnClose(editing: DescriptionEditing, key: EditorHost, take: () => void): void {
  useEffect(() => {
    if (editing.editor !== undefined || editing.selecting !== key) return;
    take();
    editing.selected();
  });
}

export function DocumentBlock({
  host,
  section,
  label,
  entry,
  editing,
  children,
}: {
  host: EditorHost;
  section: number;
  label: string;
  entry: boolean;
  editing: DescriptionEditing;
  children: ReactNode;
}): React.JSX.Element {
  const block = useRef<HTMLDivElement>(null);
  const prefetchEditorBundle = usePrefetchEditorBundle();
  useSelectedOnClose(editing, host, () => block.current?.focus());

  return (
    <EditableBlock
      ref={block}
      label={label}
      kind={EDITABLE_BLOCK_KIND.TEXT}
      entry={entry}
      onPointerEnter={prefetchEditorBundle}
      onFocus={() => {
        prefetchEditorBundle();
        editing.select(host);
      }}
      onPress={({ target, x, y, block: pressed }) => {
        const placement = clickPlacement(
          target,
          x,
          y,
          (range) => sectionWordsAt(pressed, section, range),
          (at) => sectionPictureAt(pressed, section, at),
        );

        if (placement !== undefined) editing.open(placement);
      }}
      onOpen={() => editing.open({ section })}
    >
      {children}
    </EditableBlock>
  );
}

export function EmptyDocumentBlock({
  entry,
  editing,
  children,
}: {
  entry: boolean;
  editing: DescriptionEditing;
  children: ReactNode;
}): React.JSX.Element {
  const block = useRef<HTMLDivElement>(null);
  const prefetchEditorBundle = usePrefetchEditorBundle();
  useSelectedOnClose(editing, EDITOR_PLACE.EMPTY, () => block.current?.focus());

  return (
    <EditableBlock
      ref={block}
      label="Description"
      kind={EDITABLE_BLOCK_KIND.TEXT}
      entry={entry}
      onPointerEnter={prefetchEditorBundle}
      onFocus={() => {
        prefetchEditorBundle();
        editing.select(EDITOR_PLACE.EMPTY);
      }}
      onPress={() => editing.open(PLACEMENT_END)}
      onOpen={() => editing.open(PLACEMENT_END)}
    >
      {children}
    </EditableBlock>
  );
}

function typedName(element: HTMLElement): string {
  return element.textContent.trim().slice(0, TASK_BOUNDS.MAX_NAME_CHARS).trim();
}

export function EditableTitle({
  name,
  entry,
  editing,
  actions,
  onRename,
  onDraft,
}: {
  name: string;
  entry: boolean;
  editing: DescriptionEditing;
  actions?: ReactNode;
  onRename: (name: string) => Promise<boolean>;
  onDraft: (name: string | undefined) => void;
}): React.JSX.Element {
  const block = useRef<HTMLDivElement>(null);
  const prefetchEditorBundle = usePrefetchEditorBundle();
  const text = useRef<HTMLElement>(null);
  const pause = useTypingPause();
  const stamp = useRef(0);
  useSelectedOnClose(editing, EDITOR_PLACE.TITLE, () => {
    if (text.current !== null) headingCaretAtEnd(text.current);
  });
  const saved = useRef(true);
  const typed = useRef(false);
  const base = useRef(name);
  const echo = useRef<string | undefined>(undefined);
  const doors = useRef({ onRename, onDraft });
  doors.current = { onRename, onDraft };
  const asking = useRef(0);
  const markUnsaved = useMarkTitleUnsaved();
  const tellUnsaved = () => markUnsaved(typed.current || asking.current > 0);
  useLayoutEffect(() => {
    const element = text.current;

    if (element === null || name === echo.current) return;
    base.current = name;
    const typing = element === document.activeElement;

    if (typing && echo.current === undefined) return;
    echo.current = undefined;
    element.textContent = name;

    if (typing) headingCaretAtEnd(element);
  }, [name]);

  const rename = (element: HTMLElement) => {
    typed.current = false;
    const next = typedName(element);

    if (next === "" || next === base.current) {
      tellUnsaved();

      return;
    }

    base.current = next;
    const asked = stamp.current;
    asking.current += 1;
    tellUnsaved();
    doors.current.onRename(next).then((renamed) => {
      asking.current -= 1;
      tellUnsaved();

      if (renamed) return;

      if (stamp.current !== asked) {
        if (base.current === next) base.current = "";

        return;
      }

      if (element === document.activeElement) echo.current = next;
      doors.current.onDraft(undefined);
    });
  };

  const save = (element: HTMLElement) => {
    if (saved.current) return;
    saved.current = true;
    rename(element);
    const next = typedName(element);
    element.textContent = next === "" ? base.current : next;
    echo.current = undefined;
    doors.current.onDraft(undefined);
  };

  useEffect(() => {
    const element = text.current;

    if (element === null || !typed.current) return;

    if (pause.pausedAt === stamp.current) rename(element);
  });
  useLayoutEffect(() => {
    const element = text.current;

    return () => {
      if (element !== null) save(element);
    };
  }, []);

  return (
    <div className={`task-title ${UNIT_ATTRIBUTED_CLASS}`}>
      <EditableBlock
        ref={block}
        label="Title"
        kind={EDITABLE_BLOCK_KIND.TITLE}
        entry={entry}
        onPointerEnter={prefetchEditorBundle}
        onFocus={(event) => {
          prefetchEditorBundle();

          if (event.target === event.currentTarget) editing.select(EDITOR_PLACE.TITLE);
        }}
        onOpen={() => {
          if (text.current !== null) headingCaretAtEnd(text.current);
        }}
      >
        <PageHeader
          title={
            <EditableHeading
              ref={text}
              label="Task name"
              maxLength={TASK_BOUNDS.MAX_NAME_CHARS}
              onFocus={() => {
                saved.current = false;
              }}
              onInput={(event) => {
                saved.current = false;

                if (!typed.current) {
                  typed.current = true;
                  tellUnsaved();
                }

                const next = typedName(event.currentTarget);
                echo.current = next === "" ? undefined : next;
                onDraft(echo.current);
                stamp.current += 1;
                pause.restart(stamp.current);
              }}
              onBlur={(event) => save(event.currentTarget)}
              onLeave={(way, heading) => {
                save(heading);

                if (way === EDITABLE_HEADING_LEAVE.BACK) block.current?.focus();
                else editing.open();
              }}
            />
          }
          actions={actions}
        />
      </EditableBlock>
    </div>
  );
}

interface DraftDoors {
  readonly onDraft: (markdown: string, anchors?: EditorAnchors) => void;
  readonly onFinish: (section: number) => void;
  readonly onLeave: () => void;
  readonly onLeaveUp: () => void;
}

function useDraftHandOver(
  editing: DescriptionEditing,
  hostOf: (section: number, words: string) => EditorHost,
  handed: React.RefObject<string>,
): DraftDoors {
  const pause = useTypingPause();

  const pending = useRef<{ markdown: string; anchors: EditorAnchors | undefined } | undefined>(
    undefined,
  );

  const stamp = useRef(0);
  const door = useRef(editing);
  door.current = editing;

  const flush = () => {
    const next = pending.current;
    pending.current = undefined;

    if (next === undefined) return;
    handed.current = next.markdown;
    door.current.typeText(next.markdown, next.anchors);
  };

  useEffect(() => {
    if (pause.pausedAt === stamp.current) flush();
  });
  useLayoutEffect(() => {
    door.current.holdWords(flush);

    return () => {
      door.current.holdWords(undefined);
      flush();
    };
  }, []);

  return {
    onDraft: (markdown, anchors) => {
      if (pending.current === undefined) door.current.holdingWords();
      pending.current = { markdown, anchors };
      stamp.current += 1;
      pause.restart(stamp.current);
    },
    onFinish: (section) => {
      flush();
      door.current.close(hostOf(section, handed.current));
    },
    onLeave: () => {
      flush();
      door.current.close();
    },
    onLeaveUp: () => {
      flush();
      door.current.close(EDITOR_PLACE.TITLE);
    },
  };
}

function useTakenText(
  editor: DocumentEditor,
  editing: DescriptionEditing,
  task: Task,
  handle: React.RefObject<DescriptionEditorHandle | undefined>,
  handed: React.RefObject<string>,
): void {
  const seen = useRef({ base: editor.base, draft: editor.draft, updatedAt: task.updatedAt });
  const landed = useRef<string | undefined>(undefined);
  useEffect(() => {
    const { base, draft, sending, state } = editor;
    const settled = sending === undefined && state.kind === DOCUMENT_EDITOR_STATE.EDITING;

    if (settled && base !== seen.current.base) landed.current = base;
    seen.current.base = base;
    const moved = draft !== seen.current.draft;
    seen.current.draft = draft;
    const mounted = handle.current;

    if (moved && draft !== handed.current) {
      handed.current = mounted === undefined ? draft : mounted.take(handed.current, draft).text;

      return;
    }

    if (task.updatedAt === seen.current.updatedAt) return;
    const sent = landed.current;

    if (sent !== undefined) {
      if (task.lastEdit?.actor !== DESCRIPTION_ACTOR.DEVELOPER) return;
      landed.current = undefined;
      seen.current.updatedAt = task.updatedAt;
      const taken = mounted?.take(sent, task.description.body);

      if (taken === undefined) return;
      seen.current.base = taken.base;
      handed.current = taken.text;
      editing.rebase(taken.base, taken.text);

      return;
    }

    if (!settled || editor.closing || draft !== base) return;
    seen.current.updatedAt = task.updatedAt;
    const theirs = task.description.body;

    if (theirs === base) return;

    const taken =
      mounted === undefined ? { base: theirs, text: theirs } : mounted.take(base, theirs);

    seen.current.base = taken.base;
    handed.current = taken.text;
    editing.rebase(taken.base, taken.text);
  });
}

function sameThreads(a: readonly string[], b: readonly string[]): boolean {
  const named = new Set(a);

  return a.length === b.length && b.every((thread) => named.has(thread));
}

interface HandedThreads {
  readonly editor: DescriptionEditorHandle;
  readonly open: readonly string[];
  readonly anchored: readonly string[];
}

function useAnchorsFollowed(
  handle: React.RefObject<DescriptionEditorHandle | undefined>,
  text: string,
  anchors: readonly EditorAnchor[],
  open: readonly string[],
): void {
  const handed = useRef<HandedThreads | undefined>(undefined);
  useLayoutEffect(() => {
    const editor = handle.current;

    if (editor === undefined) return;
    const anchored = anchors.map((anchor) => anchor.thread);
    const was = handed.current;

    if (
      was !== undefined &&
      was.editor === editor &&
      sameThreads(was.open, open) &&
      sameThreads(was.anchored, anchored)
    ) {
      return;
    }

    handed.current = { editor, open, anchored };
    editor.replaceAnchors(text, anchors, open);
  });
}

function DocumentNote({
  editor,
  editing,
}: {
  editor: DocumentEditor;
  editing: DescriptionEditing;
}): React.JSX.Element | null {
  useAnnounceShown(
    ANNOUNCE.ALERT,
    editing.conflict?.note ??
      (editor.state.kind === DOCUMENT_EDITOR_STATE.FAILED ? editor.state.note : ""),
  );

  if (editing.conflict !== undefined) {
    return (
      <div className={EDITOR_NOTE_CLASS}>
        <span>{editing.conflict.note}</span>
        <Button onClick={editing.keepMine}>{KEEP_MINE}</Button>
        <Button onClick={editing.takeTheirs}>{editing.conflict.take}</Button>
      </div>
    );
  }

  if (editor.state.kind === DOCUMENT_EDITOR_STATE.FAILED) {
    return (
      <div className={EDITOR_NOTE_CLASS}>
        <span>{editor.state.note}</span>
        <RetryButton onRetry={editing.retry} />
      </div>
    );
  }

  return null;
}

export function DescriptionDocumentEditor({
  task,
  editor,
  editing,
  drawn,
  hostOf,
  mentions,
  scroller,
  handle,
  closedOn,
  onComment,
}: {
  task: Task;
  editor: DocumentEditor;
  editing: DescriptionEditing;
  drawn: ReactNode;
  hostOf: (section: number, words: string) => EditorHost;
  mentions?: MentionDoors | undefined;
  scroller?: React.RefObject<HTMLElement | null> | undefined;
  handle: React.RefObject<DescriptionEditorHandle | undefined>;
  closedOn?: React.RefObject<PlacedWords | undefined> | undefined;
  onComment?: (() => void) | undefined;
}): React.JSX.Element {
  const handed = useRef(editor.draft);
  const doors = useDraftHandOver(editing, hostOf, handed);
  useLayoutEffect(
    () => () => {
      if (closedOn !== undefined) closedOn.current = handle.current?.caretWords();
    },
    [],
  );
  const comments = useDescriptionCommentsControl();
  const openThreads = comments === undefined ? [] : comments.threads.filter(openThread);

  const openAnchors = openThreads.flatMap((thread) =>
    thread.anchor === undefined ? [] : [{ thread: thread.id, ...thread.anchor }],
  );

  const commentAnchors =
    openAnchors.length === 0 || editor.draft !== task.description.body ? undefined : openAnchors;

  useTakenText(editor, editing, task, handle, handed);
  useAnchorsFollowed(
    handle,
    task.description.body,
    openAnchors,
    openThreads.map((thread) => thread.id),
  );
  const ready = useQuery(useSideBundles().descriptionEditor).isSuccess;
  const room = useRef<HTMLElement>(null);
  const pictures = useEditorPictures(task.id, mentions?.place.workspace, handle);
  const [pending, setPending] = useState<DescriptionEditorPlacement | undefined>(undefined);
  useTextRoom({
    text: room,
    box: () => room.current?.getBoundingClientRect(),
    room: scroller,
    open: true,
    onPlace: (placement) => {
      if (handle.current === undefined) setPending(placement);
      else handle.current.focusAt(placement);
    },
  });
  useLayoutEffect(() => {
    if (!ready) return;
    const place = pending ?? editing.placement;
    const target = place !== undefined && "words" in place ? place.words?.top : undefined;
    const stepped = editing.step !== undefined;
    const column = scroller?.current;
    const text = room.current;

    if ((target === undefined && !stepped) || column == null || text === null) return;

    const keep = () => {
      const top = handle.current?.wordsTop();

      if (top === undefined) return;

      if (target !== undefined) {
        column.scrollTop += top - target;

        return;
      }

      const box = column.getBoundingClientRect();

      if (top < box.top || top > box.bottom) column.scrollTop += top - (box.top + box.height / 2);
    };

    keep();
    const observer = new ResizeObserver(keep);
    observer.observe(text);

    const release = () => {
      observer.disconnect();

      for (const kind of KEEPING_ENDS) column.removeEventListener(kind, release);
    };

    for (const kind of KEEPING_ENDS) column.addEventListener(kind, release, { passive: true });

    return release;
  }, [ready]);
  const page = useTaskMentions();

  return (
    <MarkdownEditor
      markdown={editor.draft}
      label="Description"
      roomLabel="Editing the description"
      placeholder={DESCRIPTION_PLACEHOLDER}
      className={markdownClass("description-unit")}
      roomClassName={EDITOR_ROOM_CLASS}
      onDraft={doors.onDraft}
      onFinish={(section, how) => {
        doors.onFinish(section);

        if (how === FINISH.ESCAPE) runAppCommand(APP_COMMAND.CLOSE_COMMENT);
      }}
      onLeave={doors.onLeave}
      handle={handle}
      room={room}
      loading={drawn}
      placement={pending ?? editing.placement}
      onLeaveUp={doors.onLeaveUp}
      mentions={
        mentions === undefined
          ? undefined
          : {
              doors: mentions,
              source: {
                holder: { taskId: task.id },
                taskName: task.name,
                workspace: mentions.place.workspace,
                repository: task.repository,
                agents: page?.agents,
                readAgents: page?.readAgents,
                pullRequests: page?.pullRequests,
              },
              retarget: (target, change) =>
                retargetedMention(task.id, mentions.place, target, change),
            }
      }
      pictures={pictures}
      anchors={commentAnchors}
      onComment={onComment}
      diagrams
      history={
        editing.history === undefined ? undefined : { kept: editing.history, step: editing.step }
      }
      onClosed={editing.keepHistory}
    >
      <DocumentNote editor={editor} editing={editing} />
    </MarkdownEditor>
  );
}
