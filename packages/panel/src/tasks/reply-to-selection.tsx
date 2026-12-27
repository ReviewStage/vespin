import { replyOf } from "@repo/features/reply-quote";
import { APP_COMMAND, commandKeys } from "@repo/settings/shortcuts";
import {
  Button,
  MENU_SURFACE_FLOW,
  MenuSurface,
  Tooltip,
  useKeptShown,
  useWait,
  whileKeptShown,
} from "@repo/ui";
import { clipsAround, cutTo as cutToClips } from "@repo/ui/clip-room";
import { type ViewportBox, visibleViewport } from "@repo/ui/visible-viewport";
import { Duration, Effect } from "effect";
import { ReplyIcon } from "lucide-react";
import {
  createContext,
  memo,
  type ReactNode,
  type RefObject,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { useAppCommand } from "../app-commands.js";
import { coarsePointerNow, FINGER_SELECTION_GAP } from "../coarse-pointer.js";
import { selectedMarkdown } from "./selection-markdown.js";

export const REPLY_SCOPE = "data-reply-scope";

const SCOPE_SELECTOR = `[${REPLY_SCOPE}]`;

const ReplyDoorContext = createContext<((reply: string) => void) | undefined>(undefined);

export const ReplyDoorProvider = ReplyDoorContext.Provider;

interface BoxReplyDoor {
  readonly door: RefObject<((words: string) => void) | undefined>;
  readonly reply: (words: string) => void;
}

export function useBoxReplyDoor(): BoxReplyDoor {
  const door = useRef<((words: string) => void) | undefined>(undefined);
  const reply = useCallback((words: string) => door.current?.(words), []);

  return { door, reply };
}

export function useReplyDoor(): ((reply: string) => void) | undefined {
  return useContext(ReplyDoorContext);
}

const EDITABLE_SELECTOR =
  'input, textarea, select, [contenteditable]:not([contenteditable="false"])';

const REPLY_WORDS = {
  REPLY: "Reply",
} as const;

const PRESS_GAP = 6;
const PRESS_MARGIN = 48;

const PRESS_ROOM = 40;

const SELECTION_SETTLE = Duration.millis(300);

function selectionSettled(offer: () => void): Effect.Effect<void> {
  return Effect.andThen(Effect.sleep(SELECTION_SETTLE), Effect.sync(offer));
}

interface Picked extends PressPlace {
  readonly reply: string;
  readonly words: Element;
}

function reachesField(words: Element, range: Range): boolean {
  const common = range.commonAncestorContainer;
  const at = common instanceof Element ? common : common.parentElement;

  if (at !== null && at.closest(EDITABLE_SELECTOR) !== null) return true;

  return [...words.querySelectorAll(EDITABLE_SELECTOR)].some((field) =>
    range.intersectsNode(field),
  );
}

function scopeOf(node: Node): Element | null {
  return (node instanceof Element ? node : node.parentElement)?.closest(SCOPE_SELECTOR) ?? null;
}

function takesWords(text: Text, range: Range): boolean {
  const from = text === range.startContainer ? range.startOffset : 0;
  const to = text === range.endContainer ? range.endOffset : text.length;

  if (text.data.slice(from, to).trim() === "" || text.parentElement === null) return false;
  const style = getComputedStyle(text.parentElement);

  return (style.userSelect || style.webkitUserSelect) !== "none";
}

function cutTo(words: Element, range: Range): Range | undefined {
  const walker = document.createTreeWalker(range.commonAncestorContainer, NodeFilter.SHOW_TEXT);

  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    if (node instanceof Text && !words.contains(node) && range.intersectsNode(node)) {
      if (takesWords(node, range)) return undefined;
    }
  }

  const cut = range.cloneRange();

  if (!words.contains(range.endContainer)) cut.setEnd(words, words.childNodes.length);

  return cut;
}

const CUT_ONLY = new Set(["clip", "visible"]);

function scrollsWords(box: HTMLElement): boolean {
  const { overflowX, overflowY } = getComputedStyle(box);

  return !CUT_ONLY.has(overflowX) || !CUT_ONLY.has(overflowY);
}

export function roomAround(element: Element): ViewportBox {
  const seen = visibleViewport();

  return element instanceof HTMLElement
    ? cutToClips(seen, clipsAround(element).filter(scrollsWords))
    : seen;
}

function pickedIn(scope: HTMLElement, kept?: Picked): Picked | undefined {
  const selection = window.getSelection();

  if (selection === null || selection.isCollapsed || selection.rangeCount === 0) return undefined;
  const whole = selection.getRangeAt(0);
  const words = scopeOf(whole.commonAncestorContainer) ?? scopeOf(whole.startContainer);

  if (words === null || !scope.contains(words)) return undefined;
  const range = cutTo(words, whole);

  if (range === undefined) return undefined;

  if (words.closest("[hidden]") !== null) return undefined;

  if (reachesField(words, range)) return undefined;
  const reply = replyOf(selectedMarkdown(range));

  if (reply === "") return undefined;
  const box = range.getBoundingClientRect();

  return { reply, words, ...pressPlace(box, roomAround(words), kept?.below) };
}

export interface PressPlace {
  readonly left: number;
  readonly top: number;
  readonly below: boolean;
  readonly room: ViewportBox;
}

export function pressPlace(
  box: {
    readonly left: number;
    readonly top: number;
    readonly right: number;
    readonly bottom: number;
  },
  room: ViewportBox,
  kept?: boolean,
): PressPlace {
  const touch = coarsePointerNow();
  const finger = touch && box.bottom + FINGER_SELECTION_GAP + PRESS_ROOM <= room.bottom;
  const below = kept ?? (finger || box.top - room.top < PRESS_ROOM);
  const gap = touch ? FINGER_SELECTION_GAP : PRESS_GAP;
  const center = (box.left + box.right) / 2;

  return {
    left: Math.min(Math.max(center, room.left + PRESS_MARGIN), room.right - PRESS_MARGIN),
    top: below ? box.bottom + gap : box.top - PRESS_GAP,
    below,
    room,
  };
}

export const ReplyToSelection = memo(function ReplyToSelection({
  scope,
  onReply,
}: {
  scope: RefObject<HTMLElement | null>;
  onReply: (reply: string, words: Element) => void;
}): ReactNode {
  const [picked, setPicked] = useState<Picked | undefined>(undefined);
  const shown = picked !== undefined;
  const settle = useWait();
  const page = useKeptShown();
  useEffect(() => whileKeptShown(page, () => () => setPicked(undefined)), [page]);

  useEffect(() => {
    const element = scope.current;

    if (element === null) return undefined;
    const offer = () => setPicked(pickedIn(element));

    const changed = () => {
      if (coarsePointerNow() && pickedIn(element) !== undefined)
        settle.start(selectionSettled(offer));
    };

    element.addEventListener("pointerup", offer);
    element.addEventListener("keyup", offer);
    document.addEventListener("selectionchange", changed);

    return () => {
      element.removeEventListener("pointerup", offer);
      element.removeEventListener("keyup", offer);
      document.removeEventListener("selectionchange", changed);
    };
  }, [scope, settle]);

  useEffect(() => {
    const element = scope.current;

    if (!shown || element === null) return undefined;
    const follow = () => setPicked((standing) => pickedIn(element, standing));
    const hiding = new MutationObserver(follow);
    hiding.observe(document.body, { attributes: true, attributeFilter: ["hidden"], subtree: true });
    document.addEventListener("selectionchange", follow);
    document.addEventListener("scroll", follow, true);
    window.addEventListener("resize", follow);

    return () => {
      hiding.disconnect();
      document.removeEventListener("selectionchange", follow);
      document.removeEventListener("scroll", follow, true);
      window.removeEventListener("resize", follow);
    };
  }, [scope, shown]);

  const reply =
    picked === undefined
      ? undefined
      : () => {
          setPicked(undefined);
          window.getSelection()?.removeAllRanges();
          onReply(picked.reply, picked.words);
        };

  useAppCommand(APP_COMMAND.REPLY_TO_SELECTION, reply);

  if (picked === undefined || reply === undefined) return null;

  return <ReplyPress place={picked} onReply={reply} />;
});

export function ReplyPress({
  place,
  onReply,
  layer,
}: {
  place: PressPlace;
  onReply: () => void;
  layer?: RefObject<HTMLDivElement | null> | undefined;
}): React.JSX.Element {
  const { room } = place;

  return createPortal(
    <div
      className="reply-to-selection-room pointer-events-none fixed inset-x-0 z-menu overflow-clip"
      style={{ top: room.top, height: Math.max(0, room.bottom - room.top) }}
    >
      <MenuSurface
        ref={layer}
        flow={MENU_SURFACE_FLOW.TOOLBAR}
        className="reply-to-selection pointer-events-auto absolute -translate-x-1/2 -translate-y-full data-below:translate-y-0"
        data-below={place.below ? "" : undefined}
        style={{ left: place.left, top: place.top - room.top }}
      >
        <Tooltip
          label={REPLY_WORDS.REPLY}
          keys={commandKeys(APP_COMMAND.REPLY_TO_SELECTION)}
          fixedCopy
        >
          <Button
            icon={<ReplyIcon aria-hidden="true" />}
            keepFocus
            onPointerDown={(event) => event.preventDefault()}
            onClick={onReply}
          >
            {REPLY_WORDS.REPLY}
          </Button>
        </Tooltip>
      </MenuSurface>
    </div>,
    document.body,
  );
}
