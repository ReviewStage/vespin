import { MOTION_DELAY_MS } from "@repo/brand";
import {
  APP_SHORTCUTS,
  type KeyedCommand,
  type ShortcutChord,
  shortcutAria,
} from "@repo/settings/shortcuts";
import { Duration, Effect, Predicate } from "effect";
import {
  cloneElement,
  createContext,
  type FocusEventHandler,
  type MouseEventHandler,
  type PointerEventHandler,
  type ReactElement,
  type ReactNode,
  type Ref,
  type RefObject,
  type TouchEventHandler,
  useCallback,
  useContext,
  useEffect,
  useId,
  useInsertionEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { isComposingKey } from "../../composing-key.js";
import { REPLAY_PRIVATE } from "../../session-replay-marks.js";
import { useDisclosure } from "../../use-disclosure.js";
import { useStateWithRef } from "../../use-state-with-ref.js";
import { createRest, useWait, type Wait } from "../../wait.js";
import type { ListRowHint } from "../list-row/list-row-hint.js";
import { useTouchHold } from "../menu/touch-hold.js";
import type { OneLineHint } from "../one-line/clipped-line.js";
import { Shortcut } from "../shortcut/shortcut.js";
import { VISUALLY_HIDDEN_CLASS } from "../visually-hidden/visually-hidden.js";
import { type CardBox, TOOLTIP_CHORD, TooltipCard, TooltipPill } from "./tooltip.js";
import { type Corridor, corridorTo, type Point } from "./travel-corridor.js";

const WARM_MS = MOTION_DELAY_MS.HINT;

const HINT_REST = Duration.millis(MOTION_DELAY_MS.HINT);

const CARD_LINGER = Duration.millis(MOTION_DELAY_MS.SETTLE);

const TRAVEL_LINGER = Duration.millis(MOTION_DELAY_MS.TRAVEL);

const MODIFIER_KEYS: ReadonlySet<string> = new Set([
  "Alt",
  "AltGraph",
  "CapsLock",
  "Control",
  "Fn",
  "Meta",
  "Shift",
]);

const OWN_CONTROL =
  "a[href], button, summary, input, textarea, select, label, [role='button'], [role='link'], [role='tab'], [role='switch'], [role^='menuitem'], [role='option'], [role='radio'], [role='checkbox'], [role='slider'], [contenteditable='true']";

const TAKES_FOCUS =
  "a[href], button, summary, input, textarea, select, [tabindex], [contenteditable='true']";

const HOLDS_NO_WORDS = "img, svg, br, hr, wbr";

const SPACING = /\s+/gu;

const HEARD = {
  DESCRIBED: "described",
  SPOKEN: "spoken",
  NAMED: "named",
} as const;

type Heard = (typeof HEARD)[keyof typeof HEARD];

const LONG_PRESS_MENU = "[data-long-press]";

interface CardDoor {
  readonly rest: (touched: boolean) => void;
  readonly leave: () => void;
}

const cardDoors = new WeakMap<HTMLElement, CardDoor>();

let warmUntil = 0;

interface Standing {
  readonly id: string;
  readonly anchor: HTMLElement;
  readonly hide: () => void;
  readonly region: HTMLElement | undefined;
  readonly carded: boolean;
  readonly holds: (node: Node) => boolean;
}

const standing: Standing[] = [];

function tapWorksControl(element: Element): boolean {
  const control = element.closest(OWN_CONTROL);

  return control !== null && control.getAttribute("aria-disabled") !== "true";
}

function takeDownOver(depth: number, own: string): void {
  for (const each of standing.slice(depth).reverse()) if (each.id !== own) each.hide();
}

function unstack(id: string): void {
  const at = standing.findIndex((each) => each.id === id);

  if (at !== -1) standing.splice(at, 1);
}

let resting: { readonly id: string; readonly anchor: HTMLElement | undefined } | undefined;

let unhear: (() => void) | undefined;

function scrollMoved(target: EventTarget | null, anchor: HTMLElement | undefined): boolean {
  return anchor === undefined || !(target instanceof Node) || target.contains(anchor);
}

function letGoRest(): void {
  unhear?.();
  unhear = undefined;
  resting = undefined;
}

function endRest(): void {
  letGoRest();
  hintRest.stop();
}

function hearRestEnders(): void {
  if (unhear !== undefined) return;

  const key = (event: KeyboardEvent) => {
    if (!MODIFIER_KEYS.has(event.key)) endRest();
  };

  const scrolled = (event: Event) => {
    const { target } = event;

    if (target instanceof Node && standing.some((each) => each.holds(target))) return;

    if (scrollMoved(target, resting?.anchor)) endRest();
  };

  window.addEventListener("keydown", key, true);
  window.addEventListener("scroll", scrolled, true);
  window.addEventListener("blur", endRest);
  window.addEventListener("pointerdown", endRest, true);

  unhear = () => {
    window.removeEventListener("keydown", key, true);
    window.removeEventListener("scroll", scrolled, true);
    window.removeEventListener("blur", endRest);
    window.removeEventListener("pointerdown", endRest, true);
  };
}

const hintRest = createRest<() => void>(HINT_REST, (show) => {
  letGoRest();
  show();
});

interface Linger {
  readonly leave: (hide: () => void) => void;
  readonly travel: (hide: () => void, corridor: Corridor) => void;
  readonly stop: () => void;
}

function cardLinger(wait: Wait): Linger {
  let unfollow: (() => void) | undefined;

  const stop = () => {
    unfollow?.();
    unfollow = undefined;
    wait.stop();
  };

  const hideAfter = (span: Duration.Duration, hide: () => void) =>
    wait.start(Effect.andThen(Effect.sleep(span), Effect.sync(hide)));

  const leave = (hide: () => void) => {
    stop();
    hideAfter(CARD_LINGER, hide);
  };

  return {
    leave,
    travel: (hide, corridor) => {
      stop();

      const follow = (event: PointerEvent) => {
        if (event.pointerType === "touch") return;

        if (corridor.holds({ x: event.clientX, y: event.clientY })) {
          hideAfter(TRAVEL_LINGER, hide);
        } else {
          leave(hide);
        }
      };

      window.addEventListener("pointermove", follow, true);
      unfollow = () => window.removeEventListener("pointermove", follow, true);
      hideAfter(TRAVEL_LINGER, hide);
    },
    stop,
  };
}

const NO_LINGER: Linger = {
  leave: () => undefined,
  travel: () => undefined,
  stop: () => undefined,
};

interface AnchorProps {
  "aria-label"?: string | undefined;
  label?: unknown;
  children?: unknown;
  "aria-describedby"?: string | undefined;
  "aria-keyshortcuts"?: string | undefined;
  onPointerEnter?: PointerEventHandler<HTMLElement> | undefined;
  onPointerLeave?: PointerEventHandler<HTMLElement> | undefined;
  onPointerDown?: PointerEventHandler<HTMLElement> | undefined;
  onClick?: MouseEventHandler<HTMLElement> | undefined;
  onTouchEnd?: TouchEventHandler<HTMLElement> | undefined;
  onFocus?: FocusEventHandler<HTMLElement> | undefined;
  onBlur?: FocusEventHandler<HTMLElement> | undefined;
  "aria-owns"?: string | undefined;
  ref?: Ref<HTMLElement> | undefined;
}

interface Shown {
  anchor: HTMLElement;
  region: HTMLElement | undefined;
  touched: boolean;
  instant: boolean;
}

interface Drawn {
  shown: Shown;
  label: string;
}

interface HintRest {
  readonly rest: (show: () => void, anchor?: HTMLElement) => void;
  readonly stop: () => void;
}

export function useHintRest(): HintRest {
  const id = useId();

  const stop = useCallback(() => {
    if (resting?.id !== id) return;
    endRest();
  }, [id]);

  const rest = useCallback(
    (show: () => void, anchor?: HTMLElement) => {
      resting = { id, anchor };
      hearRestEnders();
      hintRest.aim(show);
    },
    [id],
  );

  useEffect(() => stop, [stop]);

  return useMemo(() => ({ rest, stop }), [rest, stop]);
}

export function hintedControlOf(node: Node): HTMLElement | undefined {
  return standing.findLast((each) => each.holds(node))?.anchor;
}

export function pointCard(control: HTMLElement, over: boolean): void {
  const door = cardDoors.get(control);

  if (over) door?.rest(false);
  else door?.leave();
}

export function commandKeyshortcuts(command: KeyedCommand): string {
  return shortcutAria(APP_SHORTCUTS[command].chord);
}

function cardDoorFrom(from: HTMLElement | null): CardDoor | undefined {
  for (let each = from; each !== null; each = each.parentElement) {
    const door = cardDoors.get(each);

    if (door !== undefined) return door;
  }

  return undefined;
}

function cardDoorAround(anchor: HTMLElement): CardDoor | undefined {
  return cardDoorFrom(anchor.parentElement);
}

function heardOver(element: HTMLElement, label: string): Heard {
  const name = element.getAttribute("aria-label") ?? element.textContent;

  if (name.replace(SPACING, "").includes(label.replace(SPACING, ""))) return HEARD.NAMED;
  const spoken = !element.matches(TAKES_FOCUS) && !element.matches(HOLDS_NO_WORDS);

  return spoken ? HEARD.SPOKEN : HEARD.DESCRIBED;
}

function heardByProps(control: ReactElement<AnchorProps>, label: string | undefined): Heard {
  const { "aria-label": named, label: own, children: words } = control.props;
  const name = named ?? own ?? words;

  if (label === undefined || !Predicate.isString(name)) return HEARD.DESCRIBED;

  return name.replace(SPACING, "").includes(label.replace(SPACING, ""))
    ? HEARD.NAMED
    : HEARD.DESCRIBED;
}

const seeking = new Map<string, (element: HTMLElement | null) => void>();

function findSought(): void {
  for (const element of document.querySelectorAll<HTMLElement>("[aria-describedby]")) {
    for (const id of element.getAttribute("aria-describedby")?.split(SPACING) ?? []) {
      seeking.get(id)?.(element);
      seeking.delete(id);
    }
  }

  for (const found of seeking.values()) found(null);
  seeking.clear();
}

let wordsHome: HTMLElement | undefined;

function wordsHomeNow(): HTMLElement {
  if (wordsHome === undefined || !wordsHome.isConnected) {
    wordsHome = document.createElement("div");
    document.body.append(wordsHome);
  }

  return wordsHome;
}

function useHintWords(
  id: string,
  words: string | undefined,
  spoken: boolean,
  fixedCopy: boolean,
): void {
  useInsertionEffect(() => {
    if (words === undefined) return undefined;
    const element = document.createElement("span");
    element.id = id;
    element.textContent = words;

    if (!fixedCopy) element.classList.add(REPLAY_PRIVATE);

    if (spoken) element.classList.add(VISUALLY_HIDDEN_CLASS);
    else element.hidden = true;
    wordsHomeNow().append(element);

    return () => element.remove();
  }, [id, words, spoken, fixedCopy]);
}

function handRef<T>(ref: Ref<T> | undefined, node: T | null): void {
  if (Predicate.isFunction(ref)) ref(node);
  else if (ref !== null && ref !== undefined) ref.current = node;
}

function Hint({
  id,
  drawn,
  chord,
  fixedCopy,
  card,
  cardBeside,
  cardAt,
  leaving,
  hold,
  onCard,
  onCardPress,
  onCardChoice,
}: {
  id: string;
  drawn: Drawn;
  chord: ShortcutChord | undefined;
  fixedCopy: boolean;
  card: ReactNode;
  cardBeside: boolean;
  cardAt: (() => CardBox | undefined) | undefined;
  leaving: boolean;
  hold: (element: HTMLElement | null) => void;
  onCard: (over: boolean) => void;
  onCardPress: () => void;
  onCardChoice: () => void;
}): React.JSX.Element {
  const { anchor, region, instant } = drawn.shown;
  const placed = { id, anchor, leaving, ref: hold };

  if (card !== undefined) {
    return (
      <TooltipCard
        {...placed}
        anchor={region ?? anchor}
        beside={cardBeside}
        at={cardAt}
        onHover={onCard}
        onPress={onCardPress}
        onChoice={onCardChoice}
      >
        {card}
      </TooltipCard>
    );
  }

  return (
    <TooltipPill
      {...placed}
      label={drawn.label}
      fixedCopy={fixedCopy}
      instant={instant}
      shortcut={
        chord === undefined ? undefined : <Shortcut chord={chord} className={TOOLTIP_CHORD} />
      }
    />
  );
}

export function Tooltip({
  label,
  command,
  chord: ownChord,
  fixedCopy = false,
  card,
  cardBeside = false,
  cardRegion,
  cardAt,
  children,
}: {
  label: string | undefined;
  command?: KeyedCommand | undefined;
  chord?: ShortcutChord | undefined;
  fixedCopy?: boolean | undefined;
  card?: ReactNode;
  cardBeside?: boolean | undefined;
  cardRegion?: RefObject<HTMLElement | null> | undefined;
  cardAt?: (() => CardBox | undefined) | undefined;
  children: ReactElement<AnchorProps>;
}): React.JSX.Element {
  const id = useId();
  const chord = command === undefined ? ownChord : APP_SHORTCUTS[command].chord;
  const [shown, setShown, latest] = useStateWithRef<Shown | undefined>(undefined);
  const carded = card !== undefined;

  const region = useCallback(
    () => (carded ? (cardRegion?.current ?? undefined) : undefined),
    [carded, cardRegion],
  );

  const lingerWait = useWait();
  const linger = useMemo(() => (carded ? cardLinger(lingerWait) : NO_LINGER), [carded, lingerWait]);
  const { rest, stop: stopRest } = useHintRest();
  const overCard = useRef(false);
  const pressingCard = useRef(false);
  const asked = shown === undefined || label === undefined ? undefined : { shown, label };
  const [drawn, setDrawn] = useState<Drawn | undefined>(asked);

  if (asked !== undefined && (asked.shown !== drawn?.shown || asked.label !== drawn.label)) {
    setDrawn(asked);
  }

  const pill = useDisclosure(asked !== undefined);
  const pillElement = useRef<HTMLElement | null>(null);
  const holdPill = pill.ref;

  const drawPill = useCallback(
    (element: HTMLElement | null) => {
      pillElement.current = element;
      holdPill(element);
    },
    [holdPill],
  );

  const hide = useCallback(() => {
    if (latest() === undefined) {
      stopRest();

      return;
    }

    if (!carded) warmUntil = performance.now() + WARM_MS;
    const at = standing.findIndex((each) => each.id === id);

    if (at !== -1) takeDownOver(at + 1, id);
    unstack(id);
    overCard.current = false;
    linger.stop();
    setShown(undefined);
  }, [latest, stopRest, carded, id, setShown, linger]);

  const stand = (anchor: HTMLElement, touched: boolean, instant: boolean) => {
    if (label === undefined) return;
    const beneath = standing.findLastIndex((each) => each.id !== id && each.holds(anchor));
    takeDownOver(beneath + 1, id);
    unstack(id);
    const row = region();
    setShown({ anchor, region: row, touched, instant });
    standing.push({
      id,
      anchor,
      hide,
      region: row,
      carded,
      holds: (node) => pillElement.current?.contains(node) === true,
    });
  };

  const show = (anchor: HTMLElement, touched = false, focused = false) => {
    if (label === undefined) return;

    if (latest()?.anchor === anchor) {
      linger.stop();

      return;
    }

    const top = standing.at(-1);

    if (top !== undefined && top.id !== id && top.region?.contains(anchor) === true) return;
    const around = carded || anchor.matches(OWN_CONTROL) ? undefined : cardDoorAround(anchor);

    if (around !== undefined) {
      around.rest(touched);

      return;
    }

    const warm = performance.now() < warmUntil;

    if (touched || warm || (focused && !carded)) {
      stopRest();
      stand(anchor, touched, warm);

      return;
    }

    rest(() => stand(anchor, false, false), anchor);
  };

  const showRef = useRef(show);
  useLayoutEffect(() => {
    showRef.current = show;
  });

  const leave = useCallback(
    (from?: Point) => {
      const cardBox = pillElement.current?.getBoundingClientRect();

      if (!carded || latest() === undefined) hide();
      else if (from === undefined || cardBox === undefined) linger.leave(hide);
      else linger.travel(hide, corridorTo(from, cardBox));
    },
    [carded, latest, linger, hide],
  );

  const leaveRef = useRef(leave);
  useLayoutEffect(() => {
    leaveRef.current = leave;
  });

  const onCard = (over: boolean) => {
    overCard.current = over;

    if (over) linger.stop();
    else if (!pressingCard.current) linger.leave(hide);
  };

  const onCardPress = () => {
    pressingCard.current = true;

    const end = () => {
      window.removeEventListener("pointerup", end, true);
      window.removeEventListener("pointercancel", end, true);
      pressingCard.current = false;
      const stood = latest();

      if (stood !== undefined && !stood.touched && !overCard.current) {
        linger.leave(hide);
      }
    };

    window.addEventListener("pointerup", end, true);
    window.addEventListener("pointercancel", end, true);
  };

  useEffect(
    () => () => {
      if (!standing.some((each) => each.id === id)) return;
      unstack(id);
      linger.stop();
    },
    [id, linger],
  );
  useLayoutEffect(() => {
    if (shown !== undefined && !shown.anchor.isConnected) hide();
  });
  const offersCard = carded && label !== undefined;
  const control = useRef<HTMLElement | null>(null);

  const doorTo = (element: HTMLElement): CardDoor => ({
    rest: (touched) => showRef.current(element, touched),
    leave: () => leaveRef.current(),
  });

  const learn = useCallback(
    (element: HTMLElement | null) => {
      const before = control.current;

      if (element === before) return;

      if (before !== null) cardDoors.delete(before);
      control.current = element;

      if (element !== null && offersCard) cardDoors.set(element, doorTo(element));
    },
    [offersCard],
  );

  useEffect(() => {
    const element = control.current;

    if (element === null) return;

    if (offersCard) cardDoors.set(element, doorTo(element));
    else cardDoors.delete(element);
  }, [offersCard]);
  useEffect(
    () => () => {
      if (control.current !== null) cardDoors.delete(control.current);
    },
    [],
  );
  const ownRef = children.props.ref;

  const anchorRef = useCallback(
    (element: HTMLElement | null) => {
      handRef(ownRef, element);

      if (element !== null) learn(element);
    },
    [ownRef, learn],
  );

  const wordsId = useId();
  const [heard, setHeard] = useState<Heard>(() => heardByProps(children, label));
  const sought = useRef(false);
  useInsertionEffect(() => {
    const known = control.current;

    if (label === undefined || heard !== HEARD.DESCRIBED || known?.isConnected === true) return;

    if (known === null && sought.current) return;
    sought.current = true;
    seeking.set(wordsId, learn);
  });
  useLayoutEffect(() => {
    if (label === undefined) return;

    if (seeking.has(wordsId)) findSought();
    const element = control.current;

    if (element?.isConnected !== true) return;
    setHeard(heardOver(element, label));
  });

  const up = shown !== undefined;
  useEffect(() => {
    if (!up) return;

    const key = (event: KeyboardEvent) => {
      if (MODIFIER_KEYS.has(event.key)) return;

      if (event.key === "Escape" && !isComposingKey(event)) event.preventDefault();

      if (event.key === "Escape" || !overCard.current) hide();
    };

    const scrolled = (event: Event) => {
      const { target } = event;
      const within = target instanceof Node && standing.some((each) => each.holds(target));

      if (!within && scrollMoved(target, latest()?.anchor)) hide();
    };

    window.addEventListener("keydown", key, true);
    window.addEventListener("scroll", scrolled, true);
    window.addEventListener("blur", hide);

    return () => {
      window.removeEventListener("keydown", key, true);
      window.removeEventListener("scroll", scrolled, true);
      window.removeEventListener("blur", hide);
    };
  }, [up, hide]);

  useEffect(() => {
    const row = region();

    if (!up || row === undefined) return;

    const out = (event: PointerEvent) => {
      if (event.pointerType !== "touch" && !overCard.current) {
        leave({ x: event.clientX, y: event.clientY });
      }
    };

    const back = () => linger.stop();
    row.addEventListener("pointerleave", out);
    row.addEventListener("pointerenter", back);
    row.addEventListener("pointerdown", hide);

    return () => {
      row.removeEventListener("pointerleave", out);
      row.removeEventListener("pointerenter", back);
      row.removeEventListener("pointerdown", hide);
    };
  }, [up, region, leave, linger, hide]);

  useEffect(() => {
    if (!up) return;

    const pressed = (event: PointerEvent) => {
      const { target } = event;

      if (event.pointerType !== "touch" && latest()?.touched !== true) return;

      if (!(target instanceof Node)) return;

      if (latest()?.anchor.contains(target) === true) return;

      if (standing.some((each) => each.holds(target))) return;
      hide();
    };

    window.addEventListener("pointerdown", pressed, true);

    return () => window.removeEventListener("pointerdown", pressed, true);
  }, [up, latest, hide]);

  const hold = useTouchHold();
  const fingerPress = useRef(false);
  const shownAtPress = useRef(false);

  const own = children.props;
  const described = label !== undefined && heard === HEARD.DESCRIBED;

  const describedBy = [own["aria-describedby"], described ? wordsId : undefined]
    .filter((each) => each !== undefined && each !== "")
    .join(" ");

  const spoken = label !== undefined && heard === HEARD.SPOKEN;

  const owns = [own["aria-owns"], spoken ? wordsId : undefined]
    .filter((each) => each !== undefined && each !== "")
    .join(" ");

  useHintWords(wordsId, described || spoken ? label : undefined, spoken, fixedCopy);

  const anchor = cloneElement(children, {
    ...(describedBy === "" ? undefined : { "aria-describedby": describedBy }),
    ...(owns === "" ? undefined : { "aria-owns": owns }),
    ...(chord === undefined ? undefined : { "aria-keyshortcuts": shortcutAria(chord) }),
    ...(Predicate.isString(children.type) ? { ref: anchorRef } : undefined),
    onPointerEnter: (event) => {
      own.onPointerEnter?.(event);
      learn(event.currentTarget);

      if (event.pointerType !== "touch") show(event.currentTarget);
    },
    onPointerLeave: (event) => {
      own.onPointerLeave?.(event);

      if (event.pointerType === "touch") return;

      if (region() === undefined || latest() === undefined) {
        leave({ x: event.clientX, y: event.clientY });
      }
    },
    onPointerDown: (event) => {
      own.onPointerDown?.(event);
      learn(event.currentTarget);
      fingerPress.current = event.pointerType === "touch";
      shownAtPress.current = latest() !== undefined;
      hide();
      const control = event.currentTarget;

      if (!fingerPress.current || shownAtPress.current || label === undefined) return;
      const pressed = event.target instanceof Element ? event.target : control;

      if (!tapWorksControl(pressed) || pressed.closest(LONG_PRESS_MENU) !== null) return;

      hold.start(event, () => show(control, true));
    },
    onTouchEnd: (event) => {
      own.onTouchEnd?.(event);
      hold.touchEnd(event);
    },
    onClick: (event) => {
      own.onClick?.(event);
      const tapped = fingerPress.current && !shownAtPress.current;
      fingerPress.current = false;
      shownAtPress.current = false;

      if (!tapped || label === undefined || event.defaultPrevented) return;
      const { target } = event;
      const onControl = target instanceof Element && tapWorksControl(target);

      if (onControl || tapWorksControl(event.currentTarget)) return;
      event.preventDefault();
      show(event.currentTarget, true);
    },
    onFocus: (event) => {
      own.onFocus?.(event);

      if (event.target !== event.currentTarget) return;
      learn(event.currentTarget);

      if (document.documentElement.dataset.keyboard === "true") {
        show(event.currentTarget, false, true);
      }
    },
    onBlur: (event) => {
      own.onBlur?.(event);

      if (!overCard.current && latest()?.touched !== true) hide();
    },
  });

  return (
    <>
      {anchor}
      {!pill.mounted || drawn === undefined || !drawn.shown.anchor.isConnected ? null : (
        <Hint
          id={id}
          drawn={drawn}
          chord={chord}
          fixedCopy={fixedCopy}
          card={card}
          cardBeside={cardBeside}
          cardAt={cardAt}
          leaving={pill.leaving}
          hold={drawPill}
          onCard={onCard}
          onCardPress={onCardPress}
          onCardChoice={hide}
        />
      )}
    </>
  );
}

interface RowHintOptions {
  shown?: boolean | undefined;
  command?: KeyedCommand | undefined;
  card?: ReactNode;
}

const RowHintContext = createContext<RowHintOptions>({});

export function RowHintOptions({
  shown,
  command,
  card,
  children,
}: RowHintOptions & { children: ReactNode }): React.JSX.Element {
  const options = useMemo((): RowHintOptions => ({ shown, command, card }), [shown, command, card]);

  return <RowHintContext value={options}>{children}</RowHintContext>;
}

export const RowHint: ListRowHint = ({ label, row, children }) => {
  const { shown = true, ...options } = useContext(RowHintContext);

  return (
    <Tooltip label={shown ? label : undefined} {...options} cardBeside cardRegion={row}>
      {children}
    </Tooltip>
  );
};

export function wholeWordsHint(words: string): OneLineHint {
  return (line, clipped) => <Tooltip label={clipped ? words : undefined}>{line}</Tooltip>;
}
