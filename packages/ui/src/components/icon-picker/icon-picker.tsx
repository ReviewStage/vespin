import type { PopoverRoot } from "@base-ui/react/popover";
import {
  type ReactNode,
  type Ref,
  type RefObject,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { SearchIcon } from "../../icons/lucide-glyphs.js";
import { joinRefs } from "../../join-refs.js";
import { Popover, PopoverContent } from "../../shadcn/popover.js";
import { ICON_BUTTON_SIZE, IconButton } from "../button/button.js";
import { ROVING_ORIENTATION, useRovingKeys } from "../roving-keys/roving-keys.js";
import {
  SCROLL_GUTTER,
  SCROLL_SIZE,
  ScrollArea,
  type ScrollSize,
} from "../scroll-area/scroll-area.js";
import { SearchField } from "../search-field/search-field.js";
import { TEXT_ELEMENT, TEXT_VARIANT, Text } from "../text/text.js";
import { TEXT_FIELD_AUTO_COMPLETE, TextField } from "../text-field/text-field.js";
import { VisuallyHidden } from "../visually-hidden/visually-hidden.js";
import { IconPickerFrameContext, standGridStop } from "./icon-picker-frame.js";

export const ICON_PICKER_HEIGHT = {
  FIXED: "fixed",
  HUG: "hug",
} as const;

export type IconPickerHeight = (typeof ICON_PICKER_HEIGHT)[keyof typeof ICON_PICKER_HEIGHT];

const SCROLL_HEIGHT = {
  [ICON_PICKER_HEIGHT.FIXED]: "h-section-icon-scroll",
  [ICON_PICKER_HEIGHT.HUG]: "max-h-section-icon-hug",
} as const satisfies Record<IconPickerHeight, string>;

const PICKER_WIDTH = {
  [ICON_PICKER_HEIGHT.FIXED]: "w-section-icon-picker",
  [ICON_PICKER_HEIGHT.HUG]: "w-full",
} as const satisfies Record<IconPickerHeight, string>;

const HEAD_INSET = {
  [ICON_PICKER_HEIGHT.FIXED]: "p-card-inset-snug pb-0",
  [ICON_PICKER_HEIGHT.HUG]: "p-0",
} as const satisfies Record<IconPickerHeight, string>;

const BAND_INSET = {
  [ICON_PICKER_HEIGHT.FIXED]: "",
  [ICON_PICKER_HEIGHT.HUG]: "[&>.ui-icon-picker-categories]:px-0",
} as const satisfies Record<IconPickerHeight, string>;

const BESIDE_WIDTH = {
  [ICON_PICKER_HEIGHT.FIXED]: "w-choice-segment",
  [ICON_PICKER_HEIGHT.HUG]: "w-choice-segment-compact",
} as const satisfies Record<IconPickerHeight, string>;

const CHOICES_INSET = {
  [ICON_PICKER_HEIGHT.FIXED]: "p-card-inset-snug pt-control-gap",
  [ICON_PICKER_HEIGHT.HUG]: "p-0 pt-control-gap",
} as const satisfies Record<IconPickerHeight, string>;

const SCROLL_SIZE_OF = {
  [ICON_PICKER_HEIGHT.FIXED]: SCROLL_SIZE.FILL,
  [ICON_PICKER_HEIGHT.HUG]: SCROLL_SIZE.CONTENT,
} as const satisfies Record<IconPickerHeight, ScrollSize>;

const GRID_COLUMNS = 10;

const GRID_STEPS = new Map([
  ["ArrowLeft", -1],
  ["ArrowRight", 1],
  ["ArrowUp", -GRID_COLUMNS],
  ["ArrowDown", GRID_COLUMNS],
]);

const ESCAPE_KEY = "escape-key" satisfies PopoverRoot.ChangeEventReason;

function gridChoices(root: Element, selector = "button"): HTMLButtonElement[] {
  return [...root.querySelectorAll<HTMLButtonElement>(selector)];
}

function stepGrid(event: React.KeyboardEvent<HTMLFieldSetElement>): void {
  const step = GRID_STEPS.get(event.key);

  if (step === undefined) return;
  const choices = gridChoices(event.currentTarget);
  const from = event.target instanceof HTMLButtonElement ? choices.indexOf(event.target) : -1;

  if (from === -1) return;
  event.preventDefault();
  choices[Math.min(Math.max(from + step, 0), choices.length - 1)]?.focus();
}

function clearOfGroupName(choice: HTMLElement, scroller: HTMLElement): void {
  requestAnimationFrame(() => {
    const name = choice
      .closest(".ui-icon-picker-group")
      ?.querySelector(".ui-icon-picker-group-name");

    if (name == null) return;

    const covered = name.getBoundingClientRect().bottom - choice.getBoundingClientRect().top;

    if (covered > 0) scroller.scrollTop -= covered;
  });
}

function focusChoice(
  event: React.FocusEvent<HTMLFieldSetElement>,
  scroller: HTMLElement | null,
): void {
  const focused = event.target;

  if (!(focused instanceof HTMLButtonElement) || !event.currentTarget.contains(focused)) return;
  standGridStop(event.currentTarget, focused);

  if (scroller !== null) clearOfGroupName(focused, scroller);
}

export interface IconPickerFlyout {
  readonly label: string;
  readonly content: ReactNode;
  readonly onClose: () => void;
  readonly columns?: 5 | 6 | undefined;
  readonly refocuses?: boolean | undefined;
}

const standingFlyouts: { readonly popup: HTMLElement; readonly choice: HTMLElement }[] = [];

export function iconPickerChoiceOf(node: Node): HTMLElement | undefined {
  return standingFlyouts.findLast((each) => each.popup.contains(node))?.choice;
}

function standFlyout(popup: HTMLElement, choice: HTMLElement): () => void {
  const entry = { popup, choice };
  standingFlyouts.push(entry);

  return () => {
    const at = standingFlyouts.indexOf(entry);

    if (at !== -1) standingFlyouts.splice(at, 1);
  };
}

const FLYOUT_COLUMNS = { 5: "grid-cols-5", 6: "grid-cols-6" } as const;

const DIALOG_LAYER = "dialog";

function layerAround(choice: HTMLElement | null): string | undefined {
  const hung = choice?.closest("[data-layer]")?.getAttribute("data-layer");

  if (hung != null) return hung;

  return choice?.closest('[aria-modal="true"]') == null ? undefined : DIALOG_LAYER;
}

function towardChoice(
  details: PopoverRoot.ChangeEventDetails,
  choice: HTMLElement | null,
): boolean {
  const event = details.event;
  const to = event instanceof FocusEvent ? event.relatedTarget : event?.target;

  return to instanceof Node && choice?.contains(to) === true;
}

function ChoiceFlyout({
  choice,
  flyout,
}: {
  choice: RefObject<HTMLButtonElement | null>;
  flyout: IconPickerFlyout;
}): React.JSX.Element {
  const row = useRef<HTMLDivElement | null>(null);
  const roving = useRovingKeys<HTMLDivElement>({ orientation: ROVING_ORIENTATION.BOTH });

  const start = () =>
    row.current?.querySelector<HTMLElement>('button[aria-pressed="true"]') ??
    row.current?.querySelector<HTMLElement>("button") ??
    true;

  const landed = useRef(false);
  const escaped = useRef(false);
  const standing = useRef(true);
  useEffect(() => {
    standing.current = true;

    return () => {
      standing.current = false;
    };
  }, []);
  const close = useRef(flyout.onClose);
  close.current = flyout.onClose;
  const counted = useRef<(() => void) | undefined>(undefined);
  useEffect(() => {
    const popup = row.current?.parentElement;

    if (counted.current === undefined && popup != null && choice.current !== null) {
      counted.current = standFlyout(popup, choice.current);
    }

    return () => {
      counted.current?.();
      counted.current = undefined;
    };
  }, [choice]);

  useEffect(() => {
    const button = choice.current;

    if (button === null) return undefined;

    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || !standing.current) return;
      event.preventDefault();
      event.stopPropagation();
      close.current();
    };

    button.addEventListener("keydown", onKey);

    return () => button.removeEventListener("keydown", onKey);
  }, [choice]);

  const stand = (element: HTMLDivElement | null) => {
    row.current = element;
    roving.ref(element);

    const popup = element?.parentElement;

    if (counted.current === undefined && popup != null && choice.current !== null) {
      counted.current = standFlyout(popup, choice.current);
    }

    if (element === null || landed.current) return;
    landed.current = true;
    const landing = start();

    if (landing !== true) landing.focus({ preventScroll: true });
  };

  return (
    <Popover
      open
      onOpenChange={(next, details) => {
        const byEscape = details.reason === ESCAPE_KEY;

        const kept = !byEscape && towardChoice(details, choice.current);

        if (next || !standing.current || kept) return;
        escaped.current = byEscape;
        flyout.onClose();
      }}
    >
      <PopoverContent
        anchor={choice}
        layer={layerAround(choice.current)}
        aria-label={flyout.label}
        initialFocus={start}
        finalFocus={() => (escaped.current || flyout.refocuses === true ? choice.current : false)}
      >
        <div
          ref={stand}
          data-roving={roving["data-roving"]}
          role="toolbar"
          aria-label={flyout.label}
          className={`ui-icon-picker-flyout grid gap-tight-gap p-tight-gap ${FLYOUT_COLUMNS[flyout.columns ?? 5]}`}
          onKeyDown={roving.onKeyDown}
          onFocus={roving.onFocus}
        >
          {flyout.content}
        </div>
      </PopoverContent>
    </Popover>
  );
}

export function IconPickerChoice({
  label,
  pressed,
  stop,
  face,
  popup = false,
  flyout,
  onPress,
}: {
  label: string;
  pressed: boolean;
  stop: boolean;
  face: ReactNode;
  popup?: boolean | undefined;
  flyout?: IconPickerFlyout | undefined;
  onPress: () => void;
}): React.JSX.Element {
  const button = useRef<HTMLButtonElement | null>(null);

  return (
    <>
      <IconButton
        ref={button}
        icon={face}
        size={ICON_BUTTON_SIZE.PICKER}
        label={label}
        pressed={pressed}
        tabbable={stop}
        aria-haspopup={popup ? "dialog" : undefined}
        onClick={onPress}
      />
      {flyout === undefined ? null : <ChoiceFlyout choice={button} flyout={flyout} />}
    </>
  );
}

export function IconPickerGroup({
  name,
  ref,
  children,
}: {
  name: string;
  ref?: Ref<HTMLElement> | undefined;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <section
      ref={ref}
      className="ui-icon-picker-group [.ui-icon-picker-group+&]:mt-control-gap"
      aria-label={name}
    >
      <Text
        as={TEXT_ELEMENT.H3}
        variant={TEXT_VARIANT.GROUP}
        className="ui-icon-picker-group-name sticky top-0 z-1 m-0 bg-popover pb-tight-gap"
      >
        {name}
      </Text>
      <div className="ui-icon-picker-grid grid grid-cols-section-icons gap-tight-gap">
        {children}
      </div>
    </section>
  );
}

const MENU_PANEL =
  "ui-icon-picker-menu-panel w-fit rounded-menu border border-border-strong bg-popover text-popover-foreground shadow-menu animate-menu-in";

export function IconPickerMenuPanel({ children }: { children: ReactNode }): React.JSX.Element {
  return <div className={MENU_PANEL}>{children}</div>;
}

export function IconPicker({
  searchLabel,
  search,
  query,
  onQuery,
  bar,
  beside,
  legend,
  panel,
  height = ICON_PICKER_HEIGHT.FIXED,
  children,
}: {
  searchLabel: string;
  search?: RefObject<HTMLInputElement | null> | undefined;
  query: string;
  onQuery: (query: string) => void;
  bar?: ReactNode;
  beside?: ReactNode;
  legend: string;
  panel?: { readonly id: string; readonly labelledBy: string } | undefined;
  height?: IconPickerHeight | undefined;
  children: ReactNode;
}): React.JSX.Element {
  const grid = useRef<HTMLDivElement | null>(null);
  const [band, setBand] = useState<HTMLDivElement | null>(null);
  const [scroller, setScroller] = useState<HTMLDivElement | null>(null);
  const frame = useMemo(() => ({ band, scroller }), [band, scroller]);
  const holdScroller = useMemo(() => joinRefs(grid, setScroller), []);

  const chooseFirst = () => {
    if (grid.current !== null) gridChoices(grid.current)[0]?.click();
  };

  const toGrid = (event: React.KeyboardEvent<HTMLElement>) => {
    if (event.key !== "ArrowDown" || !(event.target instanceof HTMLInputElement)) return;
    event.preventDefault();

    if (grid.current !== null) gridChoices(grid.current, 'button:not([tabindex="-1"])')[0]?.focus();
  };

  return (
    <IconPickerFrameContext value={frame}>
      <div className={`ui-icon-picker flex flex-col ${PICKER_WIDTH[height]}`}>
        <div className={`ui-icon-picker-head flex flex-col gap-control-gap ${HEAD_INSET[height]}`}>
          <search onKeyDown={toGrid}>
            {height === ICON_PICKER_HEIGHT.HUG ? (
              <TextField
                ref={search}
                label={searchLabel}
                placeholder={searchLabel}
                prefix={<SearchIcon />}
                clearable
                autoComplete={TEXT_FIELD_AUTO_COMPLETE.OFF}
                autoCorrect={false}
                spellCheck={false}
                value={query}
                onChange={onQuery}
                onEnter={chooseFirst}
              />
            ) : (
              <SearchField
                ref={search}
                label={searchLabel}
                placeholder={searchLabel}
                value={query}
                onChange={onQuery}
                onClear={() => onQuery("")}
                onEnter={chooseFirst}
                onShiftEnter={chooseFirst}
              />
            )}
          </search>
          {beside === undefined ? (
            bar
          ) : (
            <div className="ui-icon-picker-bar flex items-center justify-between gap-control-gap">
              {bar}
              <div className={`flex-none ${BESIDE_WIDTH[height]}`}>{beside}</div>
            </div>
          )}
        </div>
        <div ref={setBand} className={`ui-icon-picker-band ${BAND_INSET[height]}`} />
        <fieldset
          className={`ui-icon-picker-choices m-0 min-w-0 border-0 ${CHOICES_INSET[height]}`}
          role={panel === undefined ? undefined : "tabpanel"}
          id={panel?.id}
          aria-labelledby={panel?.labelledBy}
          onKeyDown={stepGrid}
          onFocus={(event) => focusChoice(event, grid.current)}
        >
          <VisuallyHidden as="legend">{legend}</VisuallyHidden>
          <div className={`ui-icon-picker-scroll flex flex-col ${SCROLL_HEIGHT[height]}`}>
            <ScrollArea
              ref={holdScroller}
              size={SCROLL_SIZE_OF[height]}
              gutter={SCROLL_GUTTER.STABLE}
            >
              {children}
            </ScrollArea>
          </div>
        </fieldset>
      </div>
    </IconPickerFrameContext>
  );
}
