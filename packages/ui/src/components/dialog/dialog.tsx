import type { DialogRoot } from "@base-ui/react/dialog";
import { shortcutMatches } from "@repo/settings/shortcuts";
import {
  type ReactNode,
  type Ref,
  useCallback,
  useEffect,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { cn } from "../../cn.js";
import { isComposingKey } from "../../composing-key.js";
import { GLYPH } from "../../icons/glyph-registry.js";
import { motionHeld } from "../../motion-timing.js";
import type { PictureExpand } from "../../picture-expand.js";
import { replayMotion } from "../../replay-motion.js";
import { ReplayWords } from "../../session-replay-marks.js";
import { DialogContent, Dialog as ShadcnDialog } from "../../shadcn/dialog.js";
import { trappedTab } from "../../trapped-tab.js";
import { ANNOUNCE, announce, type Retire } from "../announcer/announcer.js";
import { IconButton } from "../button/button.js";
import {
  CARD_CORNER,
  CARD_PADDING,
  CARD_SHADOW,
  Card,
  CARD_LOOK as FRAME_LOOK,
} from "../card/card.js";
import { EdgeClip } from "../edge-clip/edge-clip.js";
import { TEXT_ELEMENT, TEXT_TONE, TEXT_VARIANT, Text } from "../text/text.js";
import { closesCard } from "./close-chord.js";
import {
  ALERT_ANSWERS,
  DIALOG_ANSWERS,
  DIALOG_FOOT,
  type DialogChordAct,
  DialogChordContext,
  type DialogFoot,
  DialogFootContext,
  type FootClaim,
} from "./dialog-foot.js";
import { useHeldFocus } from "./held-focus.js";

export const DIALOG_ROLE = {
  DIALOG: "dialog",
  ALERT_DIALOG: "alertdialog",
} as const;

export type DialogRole = (typeof DIALOG_ROLE)[keyof typeof DIALOG_ROLE];

export const DIALOG_SIZE = {
  CONFIRM: "confirm",
  WIDE: "wide",
  COMPOSER: "composer",
  MEDIA: "media",
  WINDOW: "window",
  SHEET: "sheet",
  SECTIONS: "sections",
  HISTORY: "history",
  SPLIT: "split",
  PAGE_SHEET: "page-sheet",
} as const;

export type DialogSize = (typeof DIALOG_SIZE)[keyof typeof DIALOG_SIZE];

type DialogName =
  | {
      title: string;
      subtitle?: string | undefined;
      closeLabel?: string | undefined;
      labelledBy?: undefined;
    }
  | {
      title?: undefined;
      subtitle?: undefined;
      closeLabel?: undefined;
      labelledBy: string;
    };

export interface DialogHandle {
  dismiss: () => void;
}

export type RestoreTo = (opener: HTMLElement) => () => HTMLElement | null;

const ROW_FOCUS =
  "[data-roving-item], button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]";

const DISMISSAL: ReadonlySet<DialogRoot.ChangeEventReason> = new Set([
  "escape-key",
  "outside-press",
]);

const FRAME = [
  "ui-dialog focus:outline-none",
  "data-[expanding=true]:animate-none",
  "data-[dropping=true]:shadow-dialog-drop",
  "data-[nudge=true]:animate-dialog-nudge",
  "data-[refused=true]:animate-dialog-shake",
].join(" ");

const TRAY = [
  "gap-0 rounded-dialog-tray border-0 bg-dialog-tray p-dialog-tray shadow-dialog-tray",
  "room-narrow:w-auto room-narrow:max-h-dialog-sheet-room room-narrow:max-w-none room-narrow:self-end room-narrow:justify-self-stretch room-narrow:origin-bottom room-narrow:rounded-b-none",
  "room-narrow:-mr-dialog-margin-right room-narrow:-mb-dialog-margin-bottom room-narrow:-ml-dialog-margin-left",
  "room-narrow:pr-[max(var(--spacing-dialog-tray),env(safe-area-inset-right,0px))] room-narrow:pb-[max(var(--spacing-dialog-tray),env(safe-area-inset-bottom,0px)_-_var(--ui-keyboard-inset))] room-narrow:pl-[max(var(--spacing-dialog-tray),env(safe-area-inset-left,0px))]",
  "room-narrow:animate-sheet-rise room-narrow:data-[nudge=true]:animate-sheet-nudge room-narrow:data-[refused=true]:animate-sheet-shake room-narrow:data-ending-style:animate-sheet-sink",
].join(" ");

const FACE =
  "flex min-h-0 flex-1 flex-col rounded-dialog-card bg-background shadow-dialog-card [--ui-sticky-ground:var(--ui-color-overlay)]";

const FACE_SCROLL = `${FACE} overflow-x-hidden overflow-y-auto`;

const FACE_CLIP = `${FACE} overflow-clip`;

const SCROLL_EDGES =
  "-my-px border-y border-transparent supports-[animation-timeline:scroll()]:animate-dialog-edges supports-[animation-timeline:scroll()]:[animation-timeline:scroll(self),scroll(self)] supports-[animation-timeline:scroll()]:[animation-range:0px_8px,calc(100%_-_8px)_100%]";

const BODY = "flex min-h-0 flex-col [--ui-focus-ring-offset:var(--ui-focus-ring-inset)]";

const BODY_INSET = "px-dialog-inset pt-ui-12 pb-dialog-inset first:pt-dialog-inset";

const BODY_SCROLL = `${BODY} ${BODY_INSET} ${SCROLL_EDGES} flex-1 overflow-x-hidden overflow-y-auto overscroll-contain`;

interface SizeLook {
  frame: string;
  face?: string;
  body: string;
}

const LOOK: Record<DialogSize, SizeLook> = {
  [DIALOG_SIZE.CONFIRM]: { frame: "", face: FACE_SCROLL, body: `${BODY_SCROLL} gap-2` },
  [DIALOG_SIZE.WIDE]: {
    frame: "w-dialog-wide",
    face: FACE_SCROLL,
    body: `${BODY_SCROLL} gap-block-gap`,
  },
  [DIALOG_SIZE.COMPOSER]: {
    frame: "w-dialog-composer",
    face: FACE,
    body: `${BODY} ${BODY_INSET} flex-1 gap-3`,
  },
  [DIALOG_SIZE.SPLIT]: {
    frame: "w-dialog-split room-narrow:h-dialog-sheet-room",
    face: FACE_SCROLL,
    body: `${BODY} ${BODY_INSET} h-dialog-split-height flex-[0_1_auto] gap-block-gap overflow-hidden room-narrow:h-auto room-narrow:flex-1 room-narrow:overflow-y-auto room-narrow:overscroll-contain`,
  },
  [DIALOG_SIZE.MEDIA]: {
    frame: "w-auto min-w-dialog-media-min max-w-dialog-media-max",
    face: FACE_CLIP,
    body: "contents",
  },
  [DIALOG_SIZE.SECTIONS]: {
    frame: "w-dialog-sections h-dialog-sections-height room-narrow:h-dialog-sheet-room",
    face: FACE_CLIP,
    body: "contents",
  },
  [DIALOG_SIZE.HISTORY]: {
    frame:
      "w-dialog-sections min-h-dialog-history-min max-h-dialog-history-max room-narrow:h-dialog-sheet-room",
    face: FACE_CLIP,
    body: "contents",
  },
  [DIALOG_SIZE.WINDOW]: {
    frame:
      "w-auto max-h-none max-w-none place-self-stretch min-h-0 min-w-0 gap-0 rounded-none border-0 bg-transparent p-0 shadow-none ml-[max(var(--spacing-ui-16),env(safe-area-inset-left,0px))] mr-[max(var(--spacing-ui-16),env(safe-area-inset-right,0px))] mb-[max(var(--spacing-ui-16),env(safe-area-inset-bottom,0px)_-_var(--ui-keyboard-inset))] mt-[max(var(--spacing-dialog-window-top),env(safe-area-inset-top,0px))] @min-[1024px]/ui-dialog-room:mx-ui-48 @min-[1024px]/ui-dialog-room:mb-ui-24",
    body: "contents",
  },
  [DIALOG_SIZE.SHEET]: {
    frame:
      "w-dialog-wide gap-0 rounded-none border-0 bg-transparent p-0 shadow-none animate-none data-[nudge=true]:animate-none data-ending-style:animate-sheet-leave",
    body: "contents",
  },
  [DIALOG_SIZE.PAGE_SHEET]: {
    frame:
      "w-full max-h-none place-self-stretch min-h-0 gap-3 rounded-b-none border-b-0 shadow-none mt-dialog-page-sheet-top pt-card-inset-snug pr-[max(var(--spacing-card-inset-snug),env(safe-area-inset-right,0px))] pl-[max(var(--spacing-card-inset-snug),env(safe-area-inset-left,0px))] pb-[max(var(--spacing-card-inset-snug),env(safe-area-inset-bottom,0px)_-_var(--ui-keyboard-inset))] animate-sheet-rise data-[nudge=true]:animate-sheet-nudge data-[refused=true]:animate-sheet-shake data-ending-style:animate-sheet-sink",
    body: `${BODY} flex-1 gap-3 justify-end`,
  },
};

const ANSWERED_SHEETS: ReadonlySet<DialogSize> = new Set([
  DIALOG_SIZE.CONFIRM,
  DIALOG_SIZE.WIDE,
  DIALOG_SIZE.SPLIT,
]);

const COLUMNS =
  "ui-dialog-columns grid min-h-0 flex-1 grid-cols-dialog-split grid-rows-[minmax(0,1fr)] gap-section-gap room-narrow:flex-none room-narrow:grid-cols-1 room-narrow:grid-rows-none";

const COLUMN =
  "ui-dialog-column flex min-h-0 min-w-0 flex-col gap-block-gap overflow-x-hidden overflow-y-auto overscroll-contain room-narrow:overflow-visible";

const VEIL_ATTRIBUTE = "data-dialog-veil";

export const DIALOG_VEIL = { [VEIL_ATTRIBUTE]: "" } as const;

export function DialogCard({
  hug = false,
  children,
}: {
  hug?: boolean | undefined;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <Card
      look={FRAME_LOOK.RAISED}
      corner={CARD_CORNER.DIALOG}
      shadow={CARD_SHADOW.DIALOG}
      padding={CARD_PADDING.FLUSH}
      className={`ui-dialog-card flex min-h-0 min-w-0 flex-col text-popover-foreground ${hug ? "max-h-full max-w-full min-w-dialog-media-min" : "size-full"}`}
      data-hug={hug}
    >
      <EdgeClip>{children}</EdgeClip>
    </Card>
  );
}

export function DialogColumns({
  start,
  end,
}: {
  start: ReactNode;
  end: ReactNode;
}): React.JSX.Element {
  return (
    <div className={COLUMNS}>
      <div className={COLUMN}>{start}</div>
      <div className={COLUMN}>{end}</div>
    </div>
  );
}

function DialogHead({
  titleId,
  subtitleId,
  title,
  subtitle,
  closeLabel,
  titleReplayMasked,
  onClose,
}: {
  titleId: string;
  subtitleId: string;
  title: string;
  subtitle: string | undefined;
  closeLabel: string | undefined;
  titleReplayMasked: boolean;
  onClose: () => void;
}): React.JSX.Element {
  const words = (
    <Text variant={TEXT_VARIANT.LABEL} as={TEXT_ELEMENT.H2} id={titleId}>
      <ReplayWords masked={titleReplayMasked}>{title}</ReplayWords>
    </Text>
  );

  return (
    <div
      className={`ui-dialog-head flex flex-none items-start gap-ui-12 pt-dialog-inset pl-dialog-inset ${closeLabel === undefined ? "pr-dialog-inset" : "pr-ui-12"}`}
    >
      <div className="flex min-w-0 flex-1 flex-col gap-tight-gap">
        {words}
        {subtitle === undefined ? null : (
          <Text id={subtitleId} variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
            {subtitle}
          </Text>
        )}
      </div>
      {closeLabel === undefined ? null : (
        <span className="flex h-lh flex-none items-center text-label">
          <IconButton icon={<GLYPH.CLOSE />} label={closeLabel} onClick={onClose} />
        </span>
      )}
    </div>
  );
}

function PageSheetHead({
  titleId,
  title,
  closeLabel,
  titleReplayMasked,
  onClose,
}: {
  titleId: string;
  title: string;
  closeLabel: string | undefined;
  titleReplayMasked: boolean;
  onClose: () => void;
}): React.JSX.Element {
  return (
    <div className="ui-dialog-sheet-head grid min-h-control grid-cols-[1fr_minmax(0,auto)_1fr] items-center gap-control-gap">
      <span className="flex items-center justify-self-start">
        {closeLabel === undefined ? null : (
          <IconButton icon={<GLYPH.CLOSE />} label={closeLabel} onClick={onClose} />
        )}
      </span>
      <Text variant={TEXT_VARIANT.DIALOG} as={TEXT_ELEMENT.H2} id={titleId} truncate>
        <ReplayWords masked={titleReplayMasked}>{title}</ReplayWords>
      </Text>
    </div>
  );
}

const TRAY_ROOM =
  "ui-dialog-backdrop window-narrow:animate-sheet-scrim window-narrow:data-ending-style:animate-sheet-leave";

const WINDOW_ROOM = "ui-dialog-backdrop p-0";

const SHEET_ROOM =
  "ui-dialog-backdrop items-end justify-items-center p-0 animate-sheet-scrim data-ending-style:animate-sheet-leave";

const PAGE_SHEET_ROOM =
  "ui-dialog-backdrop p-0 animate-sheet-scrim data-ending-style:animate-sheet-leave";

function roomOf(size: DialogSize): string {
  if (size === DIALOG_SIZE.WINDOW) return WINDOW_ROOM;

  if (size === DIALOG_SIZE.PAGE_SHEET) return PAGE_SHEET_ROOM;

  return size === DIALOG_SIZE.SHEET ? SHEET_ROOM : TRAY_ROOM;
}

const CLOSE = "Close";

const HELD_NOTICE = "Your draft is kept. Press Escape again to close.";

export type DialogProps = DialogName & {
  ref?: Ref<DialogHandle> | undefined;
  open: boolean;
  role?: DialogRole | undefined;
  size?: DialogSize | undefined;
  describedBy?: string | undefined;
  titleReplayMasked?: boolean | undefined;
  busy?: boolean | undefined;
  refused?: boolean | undefined;
  holding?: boolean | undefined;
  initialFocus?: React.RefObject<HTMLElement | null> | undefined;
  onDismiss: () => void;
  restoreTo?: RestoreTo | undefined;
  invoker?: HTMLElement | undefined;
  onExited?: (() => void) | undefined;
  onKeyDown?: ((event: React.KeyboardEvent<HTMLDivElement>) => void) | undefined;
  dropTarget?:
    | Pick<React.HTMLAttributes<HTMLDivElement>, "onDragOver" | "onDragLeave" | "onDrop">
    | undefined;
  dropping?: boolean | undefined;
  actions?: React.ReactNode;
  actionsStart?: React.ReactNode;
  expand?: PictureExpand | undefined;
  children: React.ReactNode;
};

const CARD_ANSWER = {
  NUDGE: "data-nudge",
  REFUSED: "data-refused",
} as const;

function nudge(card: HTMLDivElement | null): void {
  if (card !== null) replayMotion(card, CARD_ANSWER.NUDGE);
}

function useRefusalShake(card: React.RefObject<HTMLDivElement | null>, refused: boolean): void {
  const was = useRef(refused);
  useLayoutEffect(() => {
    if (refused && !was.current && card.current !== null) {
      replayMotion(card.current, CARD_ANSWER.REFUSED);
    }

    was.current = refused;
  }, [card, refused]);
}

const SHEET_ATTRIBUTE = "data-dialog-sheet";

let sheetsStanding = 0;

function useSheetStanding(standing: boolean): void {
  useLayoutEffect(() => {
    if (!standing) return;
    sheetsStanding += 1;
    document.documentElement.setAttribute(SHEET_ATTRIBUTE, "");

    return () => {
      sheetsStanding -= 1;

      if (sheetsStanding === 0) document.documentElement.removeAttribute(SHEET_ATTRIBUTE);
    };
  }, [standing]);
}

function reachable(element: HTMLElement): boolean {
  return element.isConnected && element.closest("[inert]") === null;
}

function rowFocus(row: Element | null): HTMLElement | null {
  if (!(row instanceof HTMLElement) || !reachable(row)) return null;

  return row.querySelector<HTMLElement>(ROW_FOCUS);
}

interface RowPlace {
  row: Element;
  next: Element | null;
  list: Element;
}

function neighborIn({ row, next, list }: RowPlace): HTMLElement | null {
  const after = rowFocus(next);

  if (after !== null) return after;

  for (const each of list.children) {
    const head = each === row ? null : rowFocus(each);

    if (head !== null) return head;
  }

  return null;
}

function rowPlaces(opener: HTMLElement): RowPlace[] {
  const row = opener.closest("li");
  const list = row?.parentElement;

  if (row === null || list === null || list === undefined) return [];

  return [{ row, next: row.nextElementSibling, list }, ...rowPlaces(list)];
}

export const nextRowOrHead: RestoreTo = (opener) => {
  const places = rowPlaces(opener);

  return () => {
    for (const place of places) {
      const found = neighborIn(place);

      if (found !== null) return found;
    }

    return null;
  };
};

interface Opener {
  element: HTMLElement;
  restore: (() => HTMLElement | null) | undefined;
}

function focusTaken(card: HTMLElement | null): boolean {
  const now = document.activeElement;

  if (!(now instanceof HTMLElement) || now === document.body || !reachable(now)) return false;

  return !(card?.contains(now) ?? false);
}

function handBack(
  invoker: React.RefObject<Opener | null>,
  card: HTMLElement | null,
): Opener | null {
  const back = invoker.current;
  invoker.current = null;

  if (back === null || focusTaken(card)) return back;
  const to = reachable(back.element) ? back.element : back.restore?.();
  to?.focus({ preventScroll: true });

  return back;
}

function useInvokerFocus(
  open: boolean,
  restoreTo: RestoreTo | undefined,
  card: React.RefObject<HTMLElement | null>,
  opener: HTMLElement | undefined,
): () => void {
  const invoker = useRef<Opener | null>(null);
  useLayoutEffect(() => {
    if (!open || invoker.current !== null) return;
    const element = opener ?? document.activeElement;

    if (!(element instanceof HTMLElement)) return;
    invoker.current = { element, restore: restoreTo?.(element) };
  }, [open, restoreTo, opener]);
  useLayoutEffect(
    () => () => {
      const back = handBack(invoker, card.current);
      const restore = back?.restore;

      if (back === null || restore === undefined) return;
      queueMicrotask(() => {
        if (reachable(back.element) || focusTaken(null)) return;
        restore()?.focus({ preventScroll: true });
      });
    },
    [card],
  );

  return () => {
    handBack(invoker, card.current);
  };
}

type UseFootClaimResult = {
  foot: DialogFoot;
  claimed: FootClaim | undefined;
  asker: React.RefObject<Opener | null>;
  setSlot: (slot: HTMLDivElement | null) => void;
};

function useFootClaim(): UseFootClaimResult {
  const [slot, setSlot] = useState<HTMLDivElement | null>(null);
  const [claimed, setClaimed] = useState<FootClaim | undefined>(undefined);
  const asker = useRef<Opener | null>(null);

  const claim = useCallback((next: FootClaim) => {
    if (asker.current === null && document.activeElement instanceof HTMLElement) {
      asker.current = { element: document.activeElement, restore: undefined };
    }

    setClaimed(next);

    return () => setClaimed((standing) => (standing === next ? undefined : standing));
  }, []);

  const foot = useMemo(() => ({ slot, claim }), [slot, claim]);

  return { foot, claimed, asker, setSlot };
}

export function Dialog({
  ref,
  open,
  role = DIALOG_ROLE.DIALOG,
  size = DIALOG_SIZE.CONFIRM,
  title,
  subtitle,
  closeLabel = role === DIALOG_ROLE.DIALOG ? CLOSE : undefined,
  labelledBy,
  describedBy,
  titleReplayMasked = false,
  busy = false,
  refused = false,
  holding = false,
  initialFocus,
  onDismiss,
  restoreTo,
  invoker,
  onExited,
  onKeyDown,
  dropTarget,
  dropping = false,
  actions,
  actionsStart,
  expand,
  children,
}: DialogProps): React.JSX.Element | null {
  const look = LOOK[size];
  const card = useRef<HTMLDivElement | null>(null);
  const pressedOn = useRef<EventTarget | null>(null);
  const [drawn, setDrawn] = useState(false);
  const titleId = useId();
  const subtitleId = useId();
  const [held, setHeld] = useState(false);

  if (held && (!holding || !open)) setHeld(false);
  const heldSaid = useRef<Retire>(() => undefined);
  useEffect(() => {
    if (!open) heldSaid.current();
  }, [open]);
  useEffect(() => () => heldSaid.current(), []);

  const chordAct = useRef<DialogChordAct["current"]>(undefined);
  const handBackFocus = useInvokerFocus(open, restoreTo, card, invoker);
  const { foot, claimed, asker, setSlot } = useFootClaim();
  const still = busy || claimed?.busy === true;
  useHeldFocus<HTMLElement>(claimed?.focus ?? initialFocus ?? card, open && drawn && !still);
  useHeldFocus(card, open && drawn && still);
  useEffect(() => {
    if (claimed === undefined) handBack(asker, card.current);
  }, [claimed, asker]);
  useSheetStanding(ANSWERED_SHEETS.has(size) && drawn);
  useRefusalShake(card, refused || claimed?.refused === true);
  useLayoutEffect(() => {
    if (drawn && expand !== undefined && card.current !== null) expand.grow(card.current);
  }, [drawn, expand]);

  const dismiss = () => {
    if (claimed !== undefined) {
      if (!claimed.withdraw()) nudge(card.current);

      return;
    }

    if (busy) {
      nudge(card.current);
      onDismiss();

      return;
    }

    if (holding && !held) {
      setHeld(true);
      nudge(card.current);
      heldSaid.current = announce(ANNOUNCE.POLITE, HELD_NOTICE);

      return;
    }

    onDismiss();
  };

  useImperativeHandle(ref, () => ({ dismiss }));

  const stood = useRef(false);
  useEffect(() => {
    if (open) stood.current = true;
  }, [open]);

  const exited = () => {
    handBackFocus();

    if (!stood.current) return;
    stood.current = false;
    onExited?.();
  };

  const goneAtOnce = !open && stood.current && motionHeld();
  useEffect(() => {
    if (goneAtOnce) exited();
  });

  const [mounted, setMounted] = useState(open);
  useLayoutEffect(() => {
    if (open && !mounted) setMounted(true);
  }, [open, mounted]);

  if (goneAtOnce || (!open && !mounted)) return null;

  const keyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    event.stopPropagation();

    if (isComposingKey(event)) return;

    if (closesCard(event)) {
      event.preventDefault();
      dismiss();

      return;
    }

    if (event.key === "Tab") {
      trappedTab(event);

      return;
    }

    if (event.key === "Escape") return;
    const chorded = chordAct.current;

    if (
      chorded !== undefined &&
      !still &&
      !event.defaultPrevented &&
      shortcutMatches(chorded.chord, event)
    ) {
      event.preventDefault();
      chorded.press();

      return;
    }

    onKeyDown?.(event);
  };

  const inside = (
    <>
      {title === undefined ? null : size === DIALOG_SIZE.PAGE_SHEET ? (
        <PageSheetHead
          titleId={titleId}
          title={title}
          closeLabel={closeLabel}
          titleReplayMasked={titleReplayMasked}
          onClose={dismiss}
        />
      ) : (
        <DialogHead
          titleId={titleId}
          subtitleId={subtitleId}
          title={title}
          subtitle={subtitle}
          closeLabel={closeLabel}
          titleReplayMasked={titleReplayMasked}
          onClose={dismiss}
        />
      )}
      <div
        data-slot="dialog-body"
        data-size={size}
        className={look.body}
        inert={claimed !== undefined}
      >
        <DialogFootContext value={foot}>{children}</DialogFootContext>
      </div>
    </>
  );

  return (
    <ShadcnDialog
      open={open && mounted}
      modal="trap-focus"
      onOpenChange={(open, details) => {
        if (open || !DISMISSAL.has(details.reason)) return;

        if (role === DIALOG_ROLE.ALERT_DIALOG && details.reason === "outside-press") {
          nudge(card.current);

          return;
        }

        dismiss();
      }}
      onOpenChangeComplete={(done) => {
        if (!done) exited();
      }}
    >
      <DialogContent
        ref={(node: HTMLDivElement | null) => {
          card.current = node;
          setDrawn(node !== null);
        }}
        className={cn(FRAME, look.face !== undefined && TRAY, look.frame)}
        data-size={size}
        data-dropping={dropping}
        role={role}
        aria-modal="true"
        aria-labelledby={labelledBy ?? titleId}
        aria-describedby={describedBy ?? (subtitle === undefined ? undefined : subtitleId)}
        aria-busy={busy}
        tabIndex={-1}
        initialFocus={() => (busy ? card.current : (initialFocus?.current ?? card.current))}
        finalFocus={false}
        onKeyDown={keyDown}
        onPointerDown={(event) => {
          pressedOn.current = event.target;
        }}
        onClick={(event) => {
          const { target } = event;

          if (target !== pressedOn.current || !(target instanceof Element)) return;

          if (target.hasAttribute(VEIL_ATTRIBUTE)) dismiss();
        }}
        viewport={{
          className: roomOf(size),
          onClick: (event) => event.stopPropagation(),
          ...dropTarget,
        }}
      >
        {look.face === undefined ? inside : <div className={look.face}>{inside}</div>}
        {claimed !== undefined || (actions === undefined && actionsStart === undefined) ? null : (
          <div className={DIALOG_FOOT}>
            {actionsStart}
            <div
              className={
                role === DIALOG_ROLE.ALERT_DIALOG
                  ? `${DIALOG_ANSWERS} ${ALERT_ANSWERS}`
                  : DIALOG_ANSWERS
              }
            >
              <DialogChordContext value={chordAct}>{actions}</DialogChordContext>
            </div>
          </div>
        )}
        <div ref={setSlot} className={DIALOG_FOOT} hidden={claimed === undefined} />
      </DialogContent>
    </ShadcnDialog>
  );
}
