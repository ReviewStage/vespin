import {
  type ComponentType,
  type FocusEvent,
  type FocusEventHandler,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEventHandler,
  type ReactElement,
  type ReactNode,
  useRef,
} from "react";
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
  useInlineRefStill,
} from "./inline-ref-fit.js";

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

const LOOK_ROOT = {
  [INLINE_REF_LOOK.LINK]: "bg-transparent",
  [INLINE_REF_LOOK.WASH]:
    "rounded-ui-6 bg-transparent transition-[background-color,box-shadow,color] duration-(--ui-duration-hover) ease-motion-exit hover:bg-muted hover:text-foreground hover:shadow-inline-ref-wash hover:[--ui-inline-ref-wash:var(--ui-color-fill-hover)]",
  [INLINE_REF_LOOK.PILL]:
    "-my-[0.075em] rounded-ui-6 py-[0.075em] pr-ui-6 pl-ui-4 data-[look=pill]:leading-[1.2] transition-[background-color] duration-(--ui-duration-hover) ease-motion-exit",
} as const satisfies Record<InlineRefLook, string>;

function rootClass({
  look,
  tone,
  fit,
  gone,
  pressable,
  leaving,
}: {
  look: InlineRefLook;
  tone: InlineRefTone;
  fit: InlineRefFit;
  gone: boolean;
  pressable: boolean;
  leaving: boolean;
}): string {
  const pill = look === INLINE_REF_LOOK.PILL;
  const parts: string[] = [ROOT, FIT_ROOT[fit], LOOK_ROOT[look]];

  if (fit === INLINE_REF_FIT.LINE) parts.push(LOOK_GAP[look].row);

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

function glyphClass(look: InlineRefLook, fit: InlineRefFit): string {
  const parts = [
    "ui-inline-ref-glyph inline-flex flex-none items-center justify-center empty:hidden [--ui-glyph-size:1em] [&>svg]:size-[1em] [&>.ui-status-glyph>svg]:size-[1em]",
  ];

  const pill = look === INLINE_REF_LOOK.PILL;

  if (fit === INLINE_REF_FIT.FLOW || pill) parts.push("h-[1em]");

  if (fit === INLINE_REF_FIT.FLOW) {
    parts.push(`align-[-0.125em] after:h-[1em] after:self-baseline ${LOOK_GAP[look].glyph}`);
  }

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
  name,
  gone,
  pressable,
}: {
  look: InlineRefLook;
  fit: InlineRefFit;
  name: InlineRefName;
  gone: boolean;
  pressable: boolean;
}): string {
  const parts = ["ui-inline-ref-label"];

  if (fit === INLINE_REF_FIT.LINE) parts.push("self-baseline");
  else if (name !== INLINE_REF_NAME.WHOLE) parts.push(FLOW_NAME_WRAP[name]);

  if (gone) parts.push("line-through");

  if (look === INLINE_REF_LOOK.LINK && pressable) {
    parts.push("group-hover/inline-ref:underline group-hover/inline-ref:underline-offset-2");
  }

  if (look === INLINE_REF_LOOK.WASH) parts.push("py-inline-ref-mark");

  return parts.join(" ");
}

function stateClass(look: InlineRefLook, fit: InlineRefFit): string {
  const state = `ui-inline-ref-state whitespace-nowrap text-muted-foreground ${
    fit === INLINE_REF_FIT.LINE ? "flex-none self-baseline" : LOOK_GAP[look].state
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
  const keys = useButtonKeys(rest.onBlur);
  const pressable = onPress !== undefined;
  const leaving = pressable && leaves && linkHref !== undefined;
  const stated = !(state === undefined || state === null || labelHidden);
  const labelClassName = `${labelClass({ look, fit, name, gone, pressable })}${name === INLINE_REF_NAME.PATH ? ` ${REPLAY_PRIVATE}` : ""}`;
  const isolated = name === INLINE_REF_NAME.PATH && fit === INLINE_REF_FIT.FLOW;

  const words =
    drawnLabel === undefined ? (
      <MarkedWords words={label} mark={mark} />
    ) : (
      <>
        <span className="ui-visually-hidden">{label}</span>
        <span inert aria-hidden="true">
          <InlineRefStillScope>{drawnLabel}</InlineRefStillScope>
        </span>
      </>
    );

  const face = (
    <>
      {kind === undefined ? null : <span className="ui-visually-hidden">{`${kind} `}</span>}
      {glyph === undefined ? null : (
        <span className={glyphClass(look, fit)} aria-hidden="true">
          {glyph}
        </span>
      )}
      {before === undefined || before === null ? null : (
        <span className={glyphClass(look, fit)} aria-hidden="true">
          {before}
        </span>
      )}
      {labelHidden ? (
        <span className="ui-visually-hidden">{label}</span>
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
      {!stated ? null : (
        <span className={stateClass(look, fit)}>
          {isolated ? LEFT_TO_RIGHT_MARK : null}
          {state}
        </span>
      )}
      {heard === undefined ? null : <span className="ui-visually-hidden">{heard}</span>}
      {gone ? <span className="ui-visually-hidden">{GONE_HEARD}</span> : null}
    </>
  );

  const own = {
    ...rest,
    className: `${rootClass({ look, tone, fit, gone, pressable, leaving })}${pressable ? " group/inline-ref" : ""}`,
    "data-look": look,
    ...(isolated && { dir: "ltr" }),
  };

  const goneProps = gone ? { "data-gone": "true" } : {};

  if (onPress === undefined) {
    return (
      <span ref={carded ? focusUnlessInControl : noFocus} {...own} {...goneProps}>
        {face}
      </span>
    );
  }

  if (leaving) {
    const press = (event: MouseEvent<HTMLAnchorElement>) => {
      event.preventDefault();
      onPress(event);
    };

    return (
      <a
        {...own}
        {...goneProps}
        href={linkHref}
        target="_blank"
        rel="noreferrer"
        aria-label={pressLabel}
        onClick={press}
        onAuxClick={middlePressOf(press)}
      >
        {face}
      </a>
    );
  }

  if (fit === INLINE_REF_FIT.FLOW) {
    return (
      // biome-ignore lint/a11y/useSemanticElements: a token in running words wraps across lines as they do, and a browser draws a <button> as one box that never breaks.
      <span
        role="button"
        tabIndex={0}
        ref={linkAddress}
        {...own}
        {...goneProps}
        aria-label={pressLabel}
        onClick={(event) => {
          event.preventDefault();
          onPress(event);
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
      ref={linkAddress}
      {...own}
      {...goneProps}
      aria-label={pressLabel}
      onClick={onPress}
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
