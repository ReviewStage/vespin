import {
  type ComponentType,
  type FocusEvent,
  type FocusEventHandler,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEventHandler,
  type ReactElement,
  type ReactNode,
  useCallback,
  useMemo,
  useRef,
} from "react";
import { onFontsSettled } from "../../fonts-settled.js";
import { middlePressOf } from "../../middle-press.js";
import { REPLAY_PRIVATE } from "../../session-replay-marks.js";
import { MarkedWords, type WordsMark } from "../marked-words/marked-words.js";
import { useLinkAddress } from "../menu/link-address.js";
import { ClippedLine, ONE_LINE_ELEMENT, ONE_LINE_END } from "../one-line/clipped-line.js";
import { TEXT_ELEMENT, TEXT_FONT, TEXT_TRUNCATE, TEXT_VARIANT, Text } from "../text/text.js";
import { Tooltip } from "../tooltip/hint.js";
import {
  INLINE_REF_FIT,
  type InlineRefFit,
  InlineRefStillScope,
  useInlineRefFit,
  useInlineRefInWords,
  useInlineRefStill,
} from "./inline-ref-fit.js";
import { LINE_MARK_CLASS, watchSelected } from "./inline-ref-selected.js";

export const INLINE_REF_LOOK = {
  LINK: "link",
  WASH: "wash",
  PILL: "pill",
} as const;

export type InlineRefLook = (typeof INLINE_REF_LOOK)[keyof typeof INLINE_REF_LOOK];

export const INLINE_REF_TONE = {
  MENTION: "mention",
  QUIET: "quiet",
  STRONG: "strong",
} as const;

export type InlineRefTone = (typeof INLINE_REF_TONE)[keyof typeof INLINE_REF_TONE];

const PILL_TONE = {
  [INLINE_REF_TONE.MENTION]: "text-foreground data-[look=pill]:font-tag",
  [INLINE_REF_TONE.QUIET]: "text-muted-foreground data-[look=pill]:font-tag",
  [INLINE_REF_TONE.STRONG]: "text-foreground data-[look=pill]:font-emphasis",
} as const satisfies Record<InlineRefTone, string>;

export const INLINE_REF_NAME = {
  NAME: "name",
  PATH: "path",
  WHOLE: "whole",
} as const;

export type InlineRefName = (typeof INLINE_REF_NAME)[keyof typeof INLINE_REF_NAME];

export interface InlineRefHintProps {
  "aria-describedby"?: string | undefined;
  "aria-keyshortcuts"?: string | undefined;
  onPointerEnter?: PointerEventHandler<HTMLElement> | undefined;
  onPointerLeave?: PointerEventHandler<HTMLElement> | undefined;
  onPointerDown?: PointerEventHandler<HTMLElement> | undefined;
  onFocus?: FocusEventHandler<HTMLElement> | undefined;
  onBlur?: FocusEventHandler<HTMLElement> | undefined;
}

export type InlineRefHint = ComponentType<{
  label: string;
  card: ReactNode;
  children: ReactElement<InlineRefHintProps>;
}>;

type DataAttributes = { readonly [name: `data-${string}`]: string | undefined };

interface InlineRefFace {
  look: InlineRefLook;
  tone?: InlineRefTone | undefined;
  fit?: InlineRefFit | undefined;
  glyph?: ReactNode;
  before?: ReactNode;
  mark?: WordsMark | undefined;
  kind?: string | undefined;
  label: string;
  drawnLabel?: ReactNode;
  name?: InlineRefName;
  labelHidden?: boolean;
  state?: ReactNode;
  heard?: string | undefined;
  gone?: boolean;
  onPress?: ((event: MouseEvent<HTMLElement>) => void) | undefined;
  pressLabel?: string | undefined;
  linkHref?: string | undefined;
  leaves?: boolean | undefined;
}

const ROOT = "ui-inline-ref p-0 border-0 text-left [font:inherit] no-underline";

const FIT_ROOT = {
  [INLINE_REF_FIT.FLOW]: "inline whitespace-nowrap wrap-break-word box-decoration-clone",
  [INLINE_REF_FIT.LINE]:
    "inline-flex min-w-0 max-w-full items-center align-baseline whitespace-nowrap",
} as const satisfies Record<InlineRefFit, string>;

const WORDS_LINE_ROOT = "inline max-w-full whitespace-nowrap box-decoration-clone";

const SELECTED_IN_WORDS =
  "not-forced-colors:data-selected:rounded-none not-forced-colors:data-selected:bg-linear-to-b not-forced-colors:data-selected:from-selection not-forced-colors:data-selected:to-selection not-forced-colors:data-selected:pt-[var(--ui-inline-ref-rise)] not-forced-colors:data-selected:pb-[var(--ui-inline-ref-drop)] not-forced-colors:data-selected:selection:bg-transparent";

const LOOK_GAP = {
  [INLINE_REF_LOOK.LINK]: { row: "gap-icon-gap", glyph: "me-icon-gap", state: "ms-icon-gap" },
  [INLINE_REF_LOOK.WASH]: {
    row: "gap-icon-gap-compact",
    glyph: "me-icon-gap-compact",
    state: "ms-icon-gap-compact",
  },
  [INLINE_REF_LOOK.PILL]: {
    row: "gap-icon-gap-compact",
    glyph: "me-icon-gap-compact",
    state: "ms-icon-gap-compact",
  },
} as const satisfies Record<InlineRefLook, { row: string; glyph: string; state: string }>;

const ASIDE = "--ui-inline-ref-aside";

const LABEL_CLASS = "ui-inline-ref-label";

const LINE_LABEL =
  "inline data-[cut=true]:inline-block data-[cut=true]:align-top max-w-[calc(100%-var(--ui-inline-ref-aside,0px))]";

const HEARD_ONLY = "ui-visually-hidden";

const HEARD_IN_WORDS = `${HEARD_ONLY} static m-0 -me-px inline-block align-baseline`;

const LOOK_ROOT = {
  [INLINE_REF_LOOK.LINK]: "bg-transparent",
  [INLINE_REF_LOOK.WASH]:
    "rounded-ui-6 bg-transparent transition-[background-color,box-shadow,color] duration-(--ui-duration-hover) ease-motion-exit hover:bg-muted hover:text-foreground hover:shadow-inline-ref-wash hover:[--ui-inline-ref-wash:var(--ui-color-fill-hover)]",
  [INLINE_REF_LOOK.PILL]:
    "rounded-ui-6 py-[0.075em] pr-ui-6 pl-ui-4 transition-[background-color] duration-(--ui-duration-hover) ease-motion-exit",
} as const satisfies Record<InlineRefLook, string>;

const PILL_ROW = "-my-[0.075em] data-[look=pill]:leading-[1.2]";

function rootClass({
  look,
  tone,
  fit,
  inWords,
  gone,
  pressable,
  leaving,
}: {
  look: InlineRefLook;
  tone: InlineRefTone;
  fit: InlineRefFit;
  inWords: boolean;
  gone: boolean;
  pressable: boolean;
  leaving: boolean;
}): string {
  const pill = look === INLINE_REF_LOOK.PILL;
  const flat = fit === INLINE_REF_FIT.LINE && inWords;
  const parts: string[] = [ROOT, flat ? WORDS_LINE_ROOT : FIT_ROOT[fit], LOOK_ROOT[look]];

  if (fit === INLINE_REF_FIT.LINE && !inWords) parts.push(LOOK_GAP[look].row);

  if (pill && fit === INLINE_REF_FIT.LINE && !inWords) parts.push(PILL_ROW);

  if (inWords) parts.push(SELECTED_IN_WORDS);

  if (!pill) parts.push(gone ? "text-muted-foreground" : "text-inherit");

  if (pressable) parts.push(leaving ? "cursor-link" : "cursor-press");

  if (pill) {
    parts.push(PILL_TONE[tone]);

    if (gone) parts.push("bg-transparent inset-ring inset-ring-border-strong");
    else if (pressable)
      parts.push("bg-fill-strong hover:bg-fill-selected focus-visible:bg-fill-selected");
    else
      parts.push(
        "bg-fill-strong [@media(hover:hover)]:in-[:is(button,summary):hover]:bg-fill-selected in-[:is(button,summary):focus-visible]:bg-fill-selected",
      );
  }

  return parts.join(" ");
}

const GLYPH =
  "ui-inline-ref-glyph empty:hidden [--ui-glyph-size:1em] [&>svg]:size-[1em] [&>.ui-status-glyph>svg]:size-[1em]";

const LINE_GLYPH = `${GLYPH} inline-flex flex-none items-center justify-center`;

const WORDS_GLYPH = [
  GLYPH,
  "inline-block h-[1em] text-center whitespace-nowrap [--ui-inline-ref-glyph-side:1em]",
  "[&>*]:align-top! [&>*]:mt-[calc(var(--ui-inline-ref-glyph-side)/2-50%)]",
  "[&_svg]:inline-block [&_:is(.ui-status-glyph,.ui-manager-face,.ui-app-icon,.ui-avatar)]:inline-block",
  "[&_:is(.ui-status-glyph,.ui-manager-face)>*]:align-top [&_.ui-app-icon>svg]:align-top",
  "[&_.ui-avatar]:select-auto [&_.ui-avatar]:[container-type:size]",
  "[&_.ui-avatar>*]:static [&_.ui-avatar>*]:inline-block [&_.ui-avatar>*]:align-top [&_.ui-avatar>*+*]:-ms-[100%]",
  "[&_[data-slot=avatar-fallback]]:leading-[100cqh] [&_.ui-avatar-glyph]:inline-block [&_.ui-avatar-glyph]:align-top",
  "[&_[data-letter]]:invisible [&_[data-letter]]:before:visible [&_[data-letter]]:before:absolute [&_[data-letter]]:before:inset-0 [&_[data-letter]]:before:content-[attr(data-letter)]",
  "[&_.ui-avatar-glyph]:leading-0 [&_.ui-avatar-glyph]:before:inline-block [&_.ui-avatar-glyph]:before:h-full [&_.ui-avatar-glyph]:before:align-middle [&_.ui-avatar-glyph>*]:align-middle",
].join(" ");

const WORDS_GLYPH_STAND = "align-[-0.125em] leading-none after:inline-block after:h-[1em]";

function glyphClass(look: InlineRefLook, inWords: boolean): string {
  const pill = look === INLINE_REF_LOOK.PILL;
  const words = [WORDS_GLYPH, WORDS_GLYPH_STAND, LOOK_GAP[look].glyph];
  const parts = inWords ? words : [LINE_GLYPH];

  if (pill && !inWords) parts.push("h-[1em]");

  if (pill) parts.push("min-w-[1em] text-muted-foreground");

  return parts.join(" ");
}

const FLOW_NAME_WRAP = {
  [INLINE_REF_NAME.NAME]: "whitespace-normal wrap-break-word",
  [INLINE_REF_NAME.PATH]: "whitespace-normal wrap-anywhere",
} as const satisfies Record<Exclude<InlineRefName, typeof INLINE_REF_NAME.WHOLE>, string>;

function labelClass({
  look,
  fit,
  inWords,
  name,
  gone,
  pressable,
}: {
  look: InlineRefLook;
  fit: InlineRefFit;
  inWords: boolean;
  name: InlineRefName;
  gone: boolean;
  pressable: boolean;
}): string {
  const parts = [LABEL_CLASS];

  if (fit === INLINE_REF_FIT.LINE) parts.push(inWords ? LINE_LABEL : "self-baseline");
  else if (name !== INLINE_REF_NAME.WHOLE) parts.push(FLOW_NAME_WRAP[name]);

  if (gone) parts.push("line-through");

  if (look === INLINE_REF_LOOK.LINK && pressable) {
    parts.push("group-hover/inline-ref:underline group-hover/inline-ref:underline-offset-2");
  }

  if (look === INLINE_REF_LOOK.WASH) parts.push("py-inline-ref-mark");

  return parts.join(" ");
}

function stateClass(look: InlineRefLook, flex: boolean): string {
  const state = `ui-inline-ref-state whitespace-nowrap text-muted-foreground ${
    flex ? "flex-none self-baseline" : LOOK_GAP[look].state
  }`;

  return look === INLINE_REF_LOOK.PILL
    ? `${state} border-l border-border-strong pl-ui-4 font-caption`
    : state;
}

const LEFT_TO_RIGHT_MARK = "\u200E";

const GONE_HEARD = " (gone)";

const CONTROL_ROOTS =
  "button, a[href], summary, [role='button'], [role='link'], [role='option'], [role='menuitem'], [role='tab']";

function focusUnlessInControl(element: HTMLElement | null): void {
  if (element === null) return;
  const control = element.parentElement?.closest(CONTROL_ROOTS) ?? null;

  if (control === null) element.tabIndex = 0;
  else element.removeAttribute("tabindex");
}

function noFocus(element: HTMLElement | null): void {
  element?.removeAttribute("tabindex");
}

function Heard({ words, inWords }: { words: string; inWords: boolean }): React.JSX.Element {
  if (!inWords) return <span className={HEARD_ONLY}>{words}</span>;

  return (
    <span
      className={`${HEARD_IN_WORDS} whitespace-pre before:content-[attr(data-words)]`}
      data-words={words}
    />
  );
}

const PRIMARY_BUTTON = 0;

function selectedRange(selection: Selection | null): Range | null {
  if (selection === null || selection.isCollapsed || selection.rangeCount === 0) return null;

  return selection.getRangeAt(0).cloneRange();
}

function sameRange(held: Range | null, range: Range): boolean {
  return (
    held !== null &&
    held.compareBoundaryPoints(Range.START_TO_START, range) === 0 &&
    held.compareBoundaryPoints(Range.END_TO_END, range) === 0
  );
}

type DragGuard = {
  onMouseDown: (event: MouseEvent<HTMLElement>) => void;
  draggedAcross: (event: MouseEvent<HTMLElement>) => boolean;
};

function useDragGuard(): DragGuard {
  const held = useRef<Range | null>(null);

  return useMemo(
    () => ({
      onMouseDown: (event) => {
        held.current = selectedRange(event.currentTarget.ownerDocument.getSelection());
      },
      draggedAcross: (event) => {
        const before = held.current;
        held.current = null;

        if (event.detail === 0 || event.button !== PRIMARY_BUTTON) return false;
        const selection = event.currentTarget.ownerDocument.getSelection();

        if (selection === null) return false;
        const range = selectedRange(selection);

        return (
          range !== null &&
          selection.containsNode(event.currentTarget, true) &&
          !sameRange(before, range)
        );
      },
    }),
    [],
  );
}

function inlineEdges(root: HTMLElement): number {
  const own = getComputedStyle(root);

  if (own.display !== "inline") return 0;

  return (
    Number.parseFloat(own.paddingInlineStart) +
    Number.parseFloat(own.paddingInlineEnd) +
    Number.parseFloat(own.borderInlineStartWidth) +
    Number.parseFloat(own.borderInlineEndWidth)
  );
}

function asideWidth(root: HTMLElement): number {
  let width = inlineEdges(root);

  for (const child of root.children) {
    if (!(child instanceof HTMLElement) || child.classList.contains(LABEL_CLASS)) continue;
    const style = getComputedStyle(child);

    if (style.display === "none") continue;
    width +=
      child.getBoundingClientRect().width +
      Number.parseFloat(style.marginInlineStart) +
      Number.parseFloat(style.marginInlineEnd);
  }

  return width;
}

function lineBlock(root: HTMLElement): HTMLElement | null {
  let block = root.parentElement;

  while (block !== null) {
    const display = getComputedStyle(block).display;

    if (!display.startsWith("inline") && display !== "contents") return block;
    block = block.parentElement;
  }

  return null;
}

function lineRoom(block: HTMLElement): number {
  const style = getComputedStyle(block);

  return (
    block.getBoundingClientRect().width -
    Number.parseFloat(style.paddingInlineStart) -
    Number.parseFloat(style.paddingInlineEnd) -
    Number.parseFloat(style.borderInlineStartWidth) -
    Number.parseFloat(style.borderInlineEndWidth)
  );
}

function labelOf(root: HTMLElement): HTMLElement | null {
  for (const child of root.children) {
    if (child instanceof HTMLElement && child.classList.contains(LABEL_CLASS)) return child;
  }

  return null;
}

function labelWidth(label: HTMLElement): number {
  const words = label.ownerDocument.createRange();

  if (typeof words.getBoundingClientRect === "undefined")
    return label.getBoundingClientRect().width;
  words.selectNodeContents(label);

  return words.getBoundingClientRect().width;
}

function measureLine(root: HTMLElement, block: HTMLElement | null): void {
  const aside = asideWidth(root);
  root.style.setProperty(ASIDE, `${aside}px`);
  const label = labelOf(root);

  if (label === null || block === null) return;

  if (aside + labelWidth(label) > lineRoom(block)) label.dataset.cut = "true";
  else delete label.dataset.cut;
}

function useLineAside(
  measured: boolean,
  own: (element: HTMLElement | null) => void,
): (element: HTMLElement | null) => (() => void) | undefined {
  return useCallback(
    (root: HTMLElement | null) => {
      own(root);

      if (root === null) return undefined;

      if (!measured || typeof ResizeObserver === "undefined") {
        root.style.removeProperty(ASIDE);

        return undefined;
      }

      const block = lineBlock(root);
      const measure = () => measureLine(root, block);
      const resized = new ResizeObserver(measure);

      const observe = () => {
        resized.disconnect();

        if (block !== null) resized.observe(block);

        for (const child of root.children) resized.observe(child);
        measure();
      };

      const changed = new MutationObserver(observe);

      changed.observe(root, { childList: true, subtree: true, characterData: true });
      const stopFonts = onFontsSettled(measure);
      observe();

      return () => {
        stopFonts();
        changed.disconnect();
        resized.disconnect();
      };
    },
    [measured, own],
  );
}

function useSelectedInWords(
  inWords: boolean,
  own: (element: HTMLElement | null) => (() => void) | undefined,
): (element: HTMLElement | null) => (() => void) | undefined {
  return useCallback(
    (root: HTMLElement | null) => {
      const stopOwn = own(root);

      if (root === null || !inWords) return stopOwn;
      const stopWatching = watchSelected(root);

      return () => {
        stopWatching();

        if (stopOwn === undefined) own(null);
        else stopOwn();
      };
    },
    [inWords, own],
  );
}

type UseButtonKeysResult = {
  onKeyDown: (event: KeyboardEvent<HTMLElement>) => void;
  onKeyUp: (event: KeyboardEvent<HTMLElement>) => void;
  onBlur: (event: FocusEvent<HTMLElement>) => void;
};

function useButtonKeys(onBlur: FocusEventHandler<HTMLElement> | undefined): UseButtonKeysResult {
  const spaceHeld = useRef(false);

  return {
    onKeyDown: (event) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();

      if (event.key === "Enter") event.currentTarget.click();
      else if (!event.repeat) spaceHeld.current = true;
    },
    onKeyUp: (event) => {
      if (event.key !== " " || !spaceHeld.current) return;
      event.preventDefault();
      spaceHeld.current = false;
      event.currentTarget.click();
    },
    onBlur: (event) => {
      spaceHeld.current = false;
      onBlur?.(event);
    },
  };
}

function InlineRefRoot({
  look,
  tone = INLINE_REF_TONE.MENTION,
  fit: ownFit,
  glyph,
  before,
  mark,
  kind,
  label,
  drawnLabel,
  name = INLINE_REF_NAME.NAME,
  labelHidden = false,
  state,
  heard,
  gone = false,
  onPress: ownPress,
  pressLabel,
  linkHref,
  leaves = false,
  carded,
  ...rest
}: InlineRefFace &
  InlineRefHintProps &
  DataAttributes & {
    carded: boolean;
  }): React.JSX.Element {
  const onPress = useInlineRefStill() ? undefined : ownPress;
  const linkAddress = useLinkAddress(linkHref);
  const scoped = useInlineRefFit(ownFit);
  const fit = name === INLINE_REF_NAME.WHOLE ? INLINE_REF_FIT.LINE : scoped;
  const inWords = useInlineRefInWords(ownFit);
  const flex = fit === INLINE_REF_FIT.LINE && !inWords;
  const heardOnly = inWords ? HEARD_IN_WORDS : HEARD_ONLY;
  const keys = useButtonKeys(rest.onBlur);
  const pressable = onPress !== undefined;
  const leaving = pressable && leaves && linkHref !== undefined;
  const stated = !(state === undefined || state === null || labelHidden);
  const asided = fit === INLINE_REF_FIT.LINE && inWords;
  const ownRef = pressable ? linkAddress : carded ? focusUnlessInControl : noFocus;
  const rootRef = useSelectedInWords(inWords, useLineAside(asided, ownRef));
  const drag = useDragGuard();
  const labelClassName = `${labelClass({ look, fit, inWords, name, gone, pressable })}${name === INLINE_REF_NAME.PATH ? ` ${REPLAY_PRIVATE}` : ""}`;
  const isolated = name === INLINE_REF_NAME.PATH && fit === INLINE_REF_FIT.FLOW;

  const words =
    drawnLabel === undefined ? (
      <MarkedWords words={label} mark={mark} />
    ) : (
      <>
        <span className={heardOnly}>{label}</span>
        <span inert aria-hidden="true">
          <InlineRefStillScope>{drawnLabel}</InlineRefStillScope>
        </span>
      </>
    );

  const face = (
    <>
      {inWords ? <span className={`${LINE_MARK_CLASS} inline-block h-lh w-0 align-top`} /> : null}
      {kind === undefined ? null : <Heard words={`${kind} `} inWords={inWords} />}
      {glyph === undefined ? null : (
        <span className={glyphClass(look, inWords)} aria-hidden="true">
          {glyph}
        </span>
      )}
      {before === undefined || before === null ? null : (
        <span className={glyphClass(look, inWords)} aria-hidden="true">
          {before}
        </span>
      )}
      {labelHidden ? (
        <span className={heardOnly}>{label}</span>
      ) : fit === INLINE_REF_FIT.LINE && name !== INLINE_REF_NAME.PATH ? (
        <ClippedLine
          className={labelClassName}
          as={ONE_LINE_ELEMENT.SPAN}
          end={ONE_LINE_END.FADE}
          words={label}
        >
          {words}
        </ClippedLine>
      ) : (
        <Text
          as={TEXT_ELEMENT.SPAN}
          variant={TEXT_VARIANT.INHERIT}
          font={name === INLINE_REF_NAME.PATH ? TEXT_FONT.MONO : TEXT_FONT.SANS}
          truncate={fit === INLINE_REF_FIT.LINE ? TEXT_TRUNCATE.START : false}
          className={labelClassName}
        >
          {name === INLINE_REF_NAME.PATH && fit === INLINE_REF_FIT.LINE ? (
            <bdi>{label}</bdi>
          ) : (
            words
          )}
        </Text>
      )}
      {stated && inWords ? <span className={`${HEARD_IN_WORDS} whitespace-pre`}> </span> : null}
      {!stated ? null : (
        <span className={stateClass(look, flex)}>
          {isolated ? LEFT_TO_RIGHT_MARK : null}
          {state}
        </span>
      )}
      {heard === undefined ? null : <Heard words={heard} inWords={inWords} />}
      {gone ? <Heard words={GONE_HEARD} inWords={inWords} /> : null}
    </>
  );

  const own = {
    ...rest,
    className: `${rootClass({ look, tone, fit, inWords, gone, pressable, leaving })}${pressable ? " group/inline-ref" : ""}`,
    "data-look": look,
    ...(isolated && { dir: "ltr" }),
  };

  const goneProps = gone ? { "data-gone": "true" } : {};

  if (onPress === undefined) {
    return (
      <span ref={rootRef} {...own} {...goneProps}>
        {face}
      </span>
    );
  }

  if (leaving) {
    const press = (event: MouseEvent<HTMLAnchorElement>) => {
      event.preventDefault();

      if (!drag.draggedAcross(event)) onPress(event);
    };

    return (
      <a
        {...own}
        {...goneProps}
        ref={rootRef}
        href={linkHref}
        target="_blank"
        rel="noreferrer"
        aria-label={pressLabel}
        onMouseDown={drag.onMouseDown}
        onClick={press}
        onAuxClick={middlePressOf(press)}
      >
        {face}
      </a>
    );
  }

  if (!flex) {
    return (
      // biome-ignore lint/a11y/useSemanticElements: a token in running words wraps across lines as they do, and a browser draws a <button> as one box that never breaks.
      <span
        role="button"
        tabIndex={0}
        ref={rootRef}
        {...own}
        {...goneProps}
        aria-label={pressLabel}
        onMouseDown={drag.onMouseDown}
        onClick={(event) => {
          event.preventDefault();

          if (!drag.draggedAcross(event)) onPress(event);
        }}
        onKeyDown={keys.onKeyDown}
        onKeyUp={keys.onKeyUp}
        onBlur={keys.onBlur}
      >
        {face}
      </span>
    );
  }

  return (
    <button
      type="button"
      ref={rootRef}
      {...own}
      {...goneProps}
      aria-label={pressLabel}
      onMouseDown={drag.onMouseDown}
      onClick={(event) => {
        if (!drag.draggedAcross(event)) onPress(event);
      }}
    >
      {face}
    </button>
  );
}

export function InlineRef({
  hint: Hint = Tooltip,
  hintLabel,
  card,
  ...token
}: InlineRefFace &
  DataAttributes & {
    hint?: InlineRefHint | false | undefined;
    hintLabel?: string | undefined;
    card?: ReactNode;
  }): React.JSX.Element {
  const root = <InlineRefRoot {...token} carded={Hint !== false && card !== undefined} />;

  if (Hint === false) return root;

  return (
    <Hint label={hintLabel ?? token.label} card={card}>
      {root}
    </Hint>
  );
}
