import {
  type ComponentPropsWithoutRef,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
  useContext,
} from "react";
import { cn } from "../../cn.js";
import { FoldChevronDownIcon, FoldChevronIcon } from "../../icons/lucide-glyphs.js";
import { CollapsibleTrigger } from "../../shadcn/collapsible.js";
import { CARD_CORNER, CARD_LOOK, CARD_PADDING, Card } from "../card/card.js";
import {
  TRACE_FOLD,
  TRACE_SLOT,
  TRACE_TRIGGER,
  TraceCollapsible,
  TraceCollapsibleContent,
  type TraceCollapsibleProps,
} from "../trace/trace.js";
import { useDisclosureScope, useDisclosureState } from "./disclosure-state.js";
import { type FrameCells, FrameContext, ScopeFrameContext } from "./frame-context.js";

export const DISCLOSURE_BODY = {
  INDENTED: "indented",
  FLUSH: "flush",
  CARD: "card",
  NONE: "none",
} as const;

export type DisclosureBodyInset = (typeof DISCLOSURE_BODY)[keyof typeof DISCLOSURE_BODY];

export const DISCLOSURE_LOOK = {
  PLAIN: "plain",
  CARD: "card",
  DOCK: "dock",
} as const;

function inCard(look: DisclosureLook | undefined, fold: React.JSX.Element): React.JSX.Element {
  if (look === undefined || look === DISCLOSURE_LOOK.PLAIN) return fold;

  return (
    <Card
      look={look === DISCLOSURE_LOOK.DOCK ? CARD_LOOK.SURFACE : CARD_LOOK.TINT}
      corner={CARD_CORNER.CONTROL}
      padding={CARD_PADDING.FLUSH}
    >
      {fold}
    </Card>
  );
}

export type DisclosureLook = (typeof DISCLOSURE_LOOK)[keyof typeof DISCLOSURE_LOOK];

type DisclosureProps = {
  look?: DisclosureLook;
  lead?: ReactNode;
  actions?: ReactNode;
  fill?: DisclosureFill;
} & Omit<TraceCollapsibleProps, "className">;

export function Disclosure({
  look = DISCLOSURE_LOOK.PLAIN,
  lead,
  actions,
  fill,
  ...props
}: DisclosureProps): React.JSX.Element {
  const skin = look === DISCLOSURE_LOOK.PLAIN ? undefined : look;
  const framed = lead !== undefined || actions !== undefined;

  const fold = (
    <TraceCollapsible {...props} className="ui-disclosure" data-look={framed ? undefined : skin} />
  );

  if (!framed) return inCard(skin, fold);

  return (
    <DisclosureFrame look={skin} lead={lead} actions={actions} fill={fill}>
      {fold}
    </DisclosureFrame>
  );
}

export const DISCLOSURE_SUMMARY = {
  QUIET: "quiet",
  FIELD: "field",
  ROW: "row",
  CHIP: "chip",
  HEAD: "head",
  TRANSCRIPT: "transcript",
  BLOCK: "block",
} as const;

export type DisclosureSummaryLook = (typeof DISCLOSURE_SUMMARY)[keyof typeof DISCLOSURE_SUMMARY];

const SUMMARY_ROW =
  "flex min-h-control cursor-press items-center gap-icon-gap rounded-control ps-ui-4 pe-ui-4 font-sans text-caption text-muted-foreground transition-[background-color,color] duration-(--ui-duration-hover) ease-plain select-none hover:bg-fill-strong hover:text-foreground active:bg-fill-pressed [&>:not(svg,.ui-disclosure-turn)]:min-w-0 [&>:not(svg,.ui-disclosure-turn)]:[overflow-wrap:anywhere] [&>svg]:size-control-icon [&>svg]:flex-none";

const SUMMARY_LOOK = {
  [DISCLOSURE_SUMMARY.QUIET]: SUMMARY_ROW,
  [DISCLOSURE_SUMMARY.FIELD]: cn(
    SUMMARY_ROW,
    "ps-0 pe-0 hover:bg-transparent active:bg-transparent [&>.ui-disclosure-turn]:-ms-ui-4",
  ),
  [DISCLOSURE_SUMMARY.ROW]: cn(
    SUMMARY_ROW,
    "box-border h-disclosure-row min-h-disclosure-row gap-ui-8 rounded-none pe-ui-12 whitespace-nowrap text-foreground",
  ),
  [DISCLOSURE_SUMMARY.CHIP]: cn(
    SUMMARY_ROW,
    "ms-auto w-fit min-h-0 border border-border bg-surface py-ui-2 ps-ui-6 pe-ui-6 hover:bg-surface [&>svg]:size-caption-glyph",
  ),
  [DISCLOSURE_SUMMARY.HEAD]: cn(
    SUMMARY_ROW,
    "h-ui-32 min-h-0 rounded-none ps-ui-12 pe-ui-12 text-inherit in-data-[look=dock]:ps-ui-16 in-data-[look=dock]:pe-ui-16 pointer-coarse:h-auto pointer-coarse:min-h-touch",
  ),
  [DISCLOSURE_SUMMARY.TRANSCRIPT]:
    "cursor-default select-none [&>svg]:size-control-icon [&>svg]:flex-none",
  [DISCLOSURE_SUMMARY.BLOCK]:
    "-mx-ui-8 -my-ui-6 cursor-press rounded-control px-ui-8 py-ui-6 transition-[background-color] duration-(--ui-duration-hover) ease-plain select-none hover:bg-fill-strong active:bg-fill-pressed",
} as const satisfies Record<DisclosureSummaryLook, string>;

function summaryClass(
  look: DisclosureSummaryLook,
  frame: FrameCells | undefined,
  open: boolean,
): string {
  const own = SUMMARY_LOOK[look];
  const ruled = look === DISCLOSURE_SUMMARY.ROW && open && frame === undefined;

  if (frame === undefined || look === DISCLOSURE_SUMMARY.TRANSCRIPT) {
    return cn("ui-disclosure-summary", own, ruled && "border-b border-border");
  }

  return cn(
    "ui-disclosure-summary",
    own,
    "hover:bg-transparent active:bg-transparent",
    frame.lead && "ps-0",
    frame.actions && "pe-0",
  );
}

type DisclosureSummaryProps = {
  look?: DisclosureSummaryLook;
  children: ReactNode;
} & Omit<
  ComponentPropsWithoutRef<typeof CollapsibleTrigger>,
  "className" | "style" | "children" | "aria-expanded"
>;

export function DisclosureSummary({
  look = DISCLOSURE_SUMMARY.QUIET,
  children,
  ...props
}: DisclosureSummaryProps): React.JSX.Element {
  const { open } = useDisclosureState();
  const frame = useContext(ScopeFrameContext);

  return (
    <CollapsibleTrigger
      data-slot={TRACE_SLOT.TRIGGER}
      {...props}
      className={summaryClass(look, frame, open)}
      data-look={look === DISCLOSURE_SUMMARY.QUIET ? undefined : look}
      tabIndex={look === DISCLOSURE_SUMMARY.ROW ? -1 : (props.tabIndex ?? 0)}
    >
      {look === DISCLOSURE_SUMMARY.QUIET || look === DISCLOSURE_SUMMARY.FIELD ? (
        <DisclosureChevron />
      ) : null}
      {children}
    </CollapsibleTrigger>
  );
}

export const DISCLOSURE_FILL = {
  SUMMARY: "summary",
  ACTIONS: "actions",
} as const;

export type DisclosureFill = (typeof DISCLOSURE_FILL)[keyof typeof DISCLOSURE_FILL];

const OWN_PRESS =
  'a[href], area[href], button, input, label, select, textarea, [role="button"], [role="link"], [role="checkbox"], [role="switch"], [tabindex]';

function groundPress(event: MouseEvent<HTMLElement>): void {
  if (!pressOnBareGround(event)) return;
  event.currentTarget.parentElement
    ?.querySelector<HTMLElement>(`:scope > ${TRACE_FOLD} > ${TRACE_TRIGGER}`)
    ?.click();
}

export function pressOnBareGround(event: MouseEvent<HTMLElement>): boolean {
  const cell = event.currentTarget;
  const target = event.target;

  if (!(target instanceof Element) || !cell.contains(target)) return false;
  const own = target.closest(OWN_PRESS);

  return own === null || !cell.contains(own);
}

export function DisclosureFrame({
  look,
  lead,
  actions,
  fill = DISCLOSURE_FILL.SUMMARY,
  onPointerDown,
  children,
}: {
  look?: DisclosureLook | undefined;
  lead?: ReactNode;
  actions?: ReactNode;
  fill?: DisclosureFill | undefined;
  onPointerDown?: ((event: PointerEvent<HTMLElement>) => void) | undefined;
  children: ReactNode;
}): React.JSX.Element {
  const cells = { lead: lead !== undefined, actions: actions !== undefined };

  return inCard(
    look,
    <div
      className="ui-disclosure-frame"
      data-look={look}
      data-fill={fill === DISCLOSURE_FILL.SUMMARY ? undefined : fill}
      onPointerDown={onPointerDown}
    >
      {lead === undefined ? null : (
        // biome-ignore lint/a11y/noStaticElementInteractions: the cell's bare ground folds as the summary beside it does, for the pointer alone; the summary is the keyboard's.
        // biome-ignore lint/a11y/useKeyWithClickEvents: a key on a control inside reaches it as a click, which the cell leaves to the control.
        <div className="ui-disclosure-lead" onClick={groundPress}>
          {lead}
        </div>
      )}
      <FrameContext value={cells}>{children}</FrameContext>
      {actions === undefined ? null : (
        // biome-ignore lint/a11y/noStaticElementInteractions: the cell's bare ground folds as the summary beside it does, for the pointer alone; the summary is the keyboard's.
        // biome-ignore lint/a11y/useKeyWithClickEvents: a key on a control inside reaches it as a click, which the cell leaves to the control.
        <div className="ui-disclosure-actions" onClick={groundPress}>
          {actions}
        </div>
      )}
    </div>,
  );
}

export const DISCLOSURE_TURN = {
  SIDE: "side",
  DOWN: "down",
} as const;

export type DisclosureTurn = (typeof DISCLOSURE_TURN)[keyof typeof DISCLOSURE_TURN];

const TURN_GLYPH = {
  [DISCLOSURE_TURN.SIDE]: FoldChevronIcon,
  [DISCLOSURE_TURN.DOWN]: FoldChevronDownIcon,
} as const satisfies Record<DisclosureTurn, () => React.JSX.Element>;

export function DisclosureChevron({
  open: handed,
  turn = DISCLOSURE_TURN.SIDE,
}: {
  open?: boolean;
  turn?: DisclosureTurn;
}): React.JSX.Element {
  const scoped = useDisclosureScope();
  const open = handed ?? scoped?.open;

  if (open === undefined) throw new Error("A disclosure's chevron must be drawn inside one");
  const Glyph = TURN_GLYPH[turn];

  return (
    <span className="ui-disclosure-turn" data-open={open} data-turn={turn}>
      <Glyph />
    </span>
  );
}

const BODY_INSET = {
  [DISCLOSURE_BODY.INDENTED]: "flex flex-col gap-ui-4 pt-ui-4 ml-ui-24",
  [DISCLOSURE_BODY.FLUSH]: "flex flex-col gap-ui-4 p-ui-4",
  [DISCLOSURE_BODY.CARD]:
    "border-t border-border px-list-inset py-row-inset in-data-[look=dock]:px-ui-16",
  [DISCLOSURE_BODY.NONE]: undefined,
} as const satisfies Record<DisclosureBodyInset, string | undefined>;

export function DisclosureBody({
  inset = DISCLOSURE_BODY.INDENTED,
  glides,
  children,
}: {
  inset?: DisclosureBodyInset;
  glides?: boolean;
  children: ReactNode;
}): React.JSX.Element | null {
  return (
    <TraceCollapsibleContent className={BODY_INSET[inset]} data-inset={inset} glides={glides}>
      {children}
    </TraceCollapsibleContent>
  );
}
