import { Predicate } from "effect";
import {
  type ReactNode,
  type Ref,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
} from "react";
import { isComposingKey } from "../../composing-key.js";
import { said } from "../../said.js";
import { ShadcnInput } from "../../shadcn/input.js";
import { STATUS_TONE } from "../../status-tone.js";
import { CountFigure } from "../count-figure/count-figure.js";
import {
  DisclosureChevron,
  type DisclosureControl,
  DisclosureScope,
  useDisclosureFold,
  useDisclosureFound,
} from "../disclosure/disclosure.js";
import { GLYPH_PLACE_CONTROL } from "../glyph-slot/glyph-slot.js";
import { INLINE_EDIT_FIELD, INLINE_EDIT_LOOK } from "../inline-edit/inline-edit.js";
import { type ContextMenuProps, withContextMenu } from "../menu/context-menu.js";
import { NAV_COUNT_SHOWN, type NavCount } from "../nav-item/nav-item.js";
import { TEXT_ELEMENT, TEXT_VARIANT, Text } from "../text/text.js";
import { Tooltip } from "../tooltip/hint.js";

export const GROUP_HEADING = {
  H2: "h2",
  H3: "h3",
  H4: "h4",
  NONE: "div",
} as const;

export type GroupHeading = (typeof GROUP_HEADING)[keyof typeof GROUP_HEADING];

export const GROUP_LOOK = {
  ROW: "row",
  HEADING: "heading",
  SECTION: "section",
  ALIGNED: "aligned",
} as const;

export type GroupLook = (typeof GROUP_LOOK)[keyof typeof GROUP_LOOK];

export const GROUP_ROW_LEAD = {
  GLYPH: "glyph",
  AVATAR: "avatar",
} as const;

export type GroupRowLead = (typeof GROUP_ROW_LEAD)[keyof typeof GROUP_ROW_LEAD];

export const GROUP_CHEVRON = {
  START: "start",
  END: "end",
} as const;

export type GroupChevron = (typeof GROUP_CHEVRON)[keyof typeof GROUP_CHEVRON];

const ALIGNED_GLYPH_WIDTH = {
  [GROUP_ROW_LEAD.GLYPH]: "min-w-control-icon",
  [GROUP_ROW_LEAD.AVATAR]: "min-w-avatar-row",
} as const satisfies Record<GroupRowLead, string>;

export const GROUP_ACTIONS = {
  ON_HOVER: "on-hover",
  AT_REST: "at-rest",
} as const;

export type GroupActions = (typeof GROUP_ACTIONS)[keyof typeof GROUP_ACTIONS];

export const GROUP_ACTION_STATE = {
  IDLE: "idle",
  ACTIVE: "active",
} as const;

export type GroupActionState = (typeof GROUP_ACTION_STATE)[keyof typeof GROUP_ACTION_STATE];

export const GROUP_SURFACE = {
  WIDE: "wide",
  NARROW: "narrow",
} as const;

export type GroupSurface = (typeof GROUP_SURFACE)[keyof typeof GROUP_SURFACE];

export const GROUP_HEAD = {
  SCROLLS: "scrolls",
  STICKS: "sticks",
  NONE: "none",
} as const;

export type GroupHead = (typeof GROUP_HEAD)[keyof typeof GROUP_HEAD];

export const GROUP_ROWS = {
  STACKED: "stacked",
  SUBGRID: "subgrid",
} as const;

export type GroupRows = (typeof GROUP_ROWS)[keyof typeof GROUP_ROWS];

export type GroupFold = { readonly defaultOpen: boolean } | DisclosureControl;

const BROUGHT =
  "opacity-0 group-hover/head:opacity-100 group-focus-visible/lead:opacity-100 [@media(hover:none)]:opacity-100";

const GIVES_WAY =
  "group-hover/head:opacity-0 group-focus-visible/lead:opacity-0 [@media(hover:none)]:opacity-0";

const FADE = "isolate transition-[opacity] duration-(--ui-duration-hover) ease-plain";

const PART = {
  HEADING: "ui-group-header-heading m-0 flex min-w-0 flex-auto [font:inherit]",
  LEAD: "ui-group-header-lead group/lead m-0 flex min-w-0 flex-auto items-center gap-icon-gap rounded-control border-0 bg-transparent py-0 text-left font-ui text-muted-foreground",
  GLYPH:
    "ui-group-header-glyph grid min-h-control-icon flex-none place-items-center *:[grid-area:1/1]",
  ICON: `ui-group-header-icon grid place-items-center [&>svg]:size-control-icon ${FADE}`,
  CHEVRON: `ui-group-header-chevron grid place-items-center ${FADE}`,
  MARK: "ui-group-header-mark inline-flex flex-none text-muted-foreground [&>svg]:size-group-header-mark",
  COUNT: `ui-group-header-count flex-none text-caption-inline tabular-nums ${FADE}`,
  ACTIONS: "ui-group-header-actions flex flex-none items-center gap-ui-4",
} as const;

const LEAD_HEIGHT = {
  [GROUP_LOOK.ROW]: "h-control",
  [GROUP_LOOK.HEADING]: "h-control-compact",
  [GROUP_LOOK.SECTION]: "h-control",
  [GROUP_LOOK.ALIGNED]: "h-control",
} as const satisfies Record<GroupLook, string>;

const LEAD_INSET = {
  [GROUP_LOOK.ROW]: "px-row-inset",
  [GROUP_LOOK.HEADING]: "px-row-inset",
  [GROUP_LOOK.SECTION]: "px-row-inset",
  [GROUP_LOOK.ALIGNED]: "ps-list-inset pe-row-inset",
} as const satisfies Record<GroupLook, string>;

const EDITOR = {
  LEAD: "ui-group-header-editor-lead flex min-w-0 flex-auto items-center self-stretch gap-icon-gap px-row-inset text-group font-group text-muted-foreground",
  GLYPH: `ui-group-header-editor-glyph grid min-h-control-icon min-w-control-icon flex-none place-items-center ${GLYPH_PLACE_CONTROL}`,
  FIELD: `${INLINE_EDIT_FIELD} data-[look=well]:min-w-0 data-[look=well]:flex-auto`,
} as const;

const EDITING_PLACE = "ui-group-header-editing flex min-w-0 *:flex-auto";

const PRESSED_AS_ROW = {
  HEAD: "hover:bg-muted",
  LEAD: "cursor-press",
} as const;

const HEAD_BOX =
  "group/head flex min-w-0 items-center gap-ui-2 rounded-control pr-ui-4 transition-[background-color] duration-(--ui-duration-hover) ease-plain data-[menu-open=true]:shadow-menu-open-edge in-data-[ui-profile=desktop]:[-webkit-app-region:no-drag]";

const HEAD = `ui-group-header-head ${HEAD_BOX}`;

const STICKS = "sticky top-0 z-3 bg-sticky-ground";

const SUBGRID = {
  ROOT: "grid col-span-full grid-cols-subgrid gap-y-ui-2",
  HEAD: "col-span-full",
  BODY: "grid col-span-full grid-cols-subgrid gap-y-ui-2 *:col-span-full",
} as const;

function Count({ count }: { count: NavCount }): React.JSX.Element {
  const shown = count.shown ?? NAV_COUNT_SHOWN.ALWAYS;
  const tone = count.tone ?? STATUS_TONE.NEUTRAL;
  const ink = tone === STATUS_TONE.NEUTRAL ? "text-muted-foreground" : "text-tone-ink";

  return (
    <span
      className={`${PART.COUNT} ${ink} ${shown === NAV_COUNT_SHOWN.ON_HOVER ? BROUGHT : ""}`}
      data-shown={shown}
      data-tone={tone}
    >
      <CountFigure value={count.value} />
      {count.noun === undefined ? null : <span className="ui-visually-hidden"> {count.noun}</span>}
    </span>
  );
}

function Lead({
  glyph,
  folds,
  chevron,
  look,
  rowLead,
  label,
  mark,
  count,
}: {
  glyph: ReactNode;
  folds: boolean;
  chevron: GroupChevron;
  look: GroupLook;
  rowLead: GroupRowLead;
  label: ReactNode;
  mark: ReactNode;
  count: NavCount | undefined;
}): React.JSX.Element {
  const aligned = look === GROUP_LOOK.ALIGNED;
  const heading = look === GROUP_LOOK.HEADING || aligned;
  const section = look === GROUP_LOOK.SECTION;
  const endChevron = chevron === GROUP_CHEVRON.END && folds;
  const startFolds = folds && !endChevron;
  const swaps = said(glyph) && startFolds && !section;
  const brought = swaps || (heading && startFolds);
  const keepsCell = (heading || section) && !endChevron;

  return (
    <>
      {said(glyph) || startFolds || keepsCell ? (
        <span
          className={`${PART.GLYPH} ${aligned ? ALIGNED_GLYPH_WIDTH[rowLead] : "min-w-control-icon"}`}
          aria-hidden="true"
        >
          {said(glyph) && !(section && startFolds) ? (
            <span className={`${PART.ICON} ${swaps ? GIVES_WAY : ""}`}>{glyph}</span>
          ) : null}
          {startFolds ? (
            <span className={`${PART.CHEVRON} ${brought ? BROUGHT : ""}`}>
              <DisclosureChevron />
            </span>
          ) : null}
        </span>
      ) : null}
      <Text as={TEXT_ELEMENT.SPAN} variant={TEXT_VARIANT.GROUP} truncate>
        {label}
      </Text>
      {said(mark) ? <span className={PART.MARK}>{mark}</span> : null}
      {count === undefined ? null : <Count count={count} />}
      {endChevron ? (
        <span className={`${PART.CHEVRON} ml-auto`} aria-hidden="true">
          <DisclosureChevron />
        </span>
      ) : null}
    </>
  );
}

export interface GroupHeaderEditEnd {
  readonly kept: boolean;
  readonly value: string;
  readonly byKey: boolean;
}

export interface GroupHeaderEditorHandle {
  leave: () => void;
}

export function GroupHeaderEditor({
  value,
  label,
  placeholder,
  maxLength,
  glyph,
  holding = false,
  onEnd,
  ref,
}: {
  value: string;
  label: string;
  placeholder?: string | undefined;
  maxLength?: number | undefined;
  glyph: ReactNode;
  holding?: boolean | undefined;
  onEnd: (end: GroupHeaderEditEnd) => void;
  ref?: Ref<GroupHeaderEditorHandle> | undefined;
}): React.JSX.Element {
  const field = useRef<HTMLInputElement | null>(null);
  const root = useRef<HTMLDivElement | null>(null);
  const ended = useRef(false);
  const held = useRef(holding);
  held.current = holding;
  useLayoutEffect(() => {
    field.current?.focus();
    field.current?.select();
  }, []);

  const end = (kept: boolean, byKey: boolean) => {
    if (ended.current) return;
    ended.current = true;
    onEnd({ kept, value: field.current?.value.trim() ?? "", byKey });
  };

  const inHead = (target: EventTarget | null) =>
    target instanceof Node && root.current?.contains(target) === true;

  useImperativeHandle(ref, () => ({
    leave: () => {
      if (!inHead(document.activeElement)) end(true, false);
    },
  }));

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the head takes nothing itself; it hears the focus leave its field, its glyph's control, and the layer that control hangs in a portal, which only React carries back up to it.
    <div
      ref={root}
      className={`ui-group-header-editor ${HEAD_BOX}`}
      onBlur={(event) => {
        const next = event.relatedTarget;

        if (held.current || inHead(next)) return;
        end(true, false);
      }}
    >
      <div className={EDITOR.LEAD}>
        <span className={EDITOR.GLYPH}>{glyph}</span>
        <ShadcnInput
          ref={field}
          type="text"
          className={EDITOR.FIELD}
          data-look={INLINE_EDIT_LOOK.WELL}
          aria-label={label}
          defaultValue={value}
          placeholder={placeholder}
          maxLength={maxLength}
          spellCheck={false}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.preventDefault();
              event.stopPropagation();

              if (!isComposingKey(event)) end(false, true);
            }

            if (event.key === "Enter" && !isComposingKey(event)) {
              event.preventDefault();
              end(true, true);
            }
          }}
        />
      </div>
    </div>
  );
}

export function GroupAction({
  state = GROUP_ACTION_STATE.IDLE,
  children,
}: {
  state?: GroupActionState;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <span className="ui-group-header-action relative inline-flex" data-state={state}>
      {children}
    </span>
  );
}

export function GroupSectionBody({ children }: { children: ReactNode }): React.JSX.Element {
  return <div className="ui-group-section-body pt-section-gap">{children}</div>;
}

export function GroupHeader({
  label,
  glyph,
  mark,
  count,
  actions,
  actionsShown = GROUP_ACTIONS.ON_HOVER,
  fold,
  chevron = GROUP_CHEVRON.START,
  look = GROUP_LOOK.ROW,
  rowLead = GROUP_ROW_LEAD.GLYPH,
  standing,
  tooltip,
  card,
  surface = GROUP_SURFACE.WIDE,
  head = GROUP_HEAD.SCROLLS,
  rows: rowsStand = GROUP_ROWS.STACKED,
  heading = GROUP_HEADING.H2,
  menuOpen = false,
  contextMenu,
  editing,
  children,
}: {
  label: ReactNode;
  glyph?: ReactNode;
  mark?: ReactNode;
  count?: NavCount | undefined;
  actions?: ReactNode;
  actionsShown?: GroupActions;
  fold?: GroupFold | undefined;
  chevron?: GroupChevron;
  look?: GroupLook;
  rowLead?: GroupRowLead;
  standing?: ReactNode;
  tooltip?: string | undefined;
  card?: ReactNode;
  surface?: GroupSurface;
  head?: GroupHead;
  rows?: GroupRows;
  heading?: GroupHeading;
  menuOpen?: boolean;
  contextMenu?: ContextMenuProps | undefined;
  editing?: ReactNode;
  children?: ReactNode;
}): React.JSX.Element {
  const rowsId = useId();
  const headed = head !== GROUP_HEAD.NONE;
  const folds = fold !== undefined && headed;

  const { state } = useDisclosureFold(
    fold !== undefined && "defaultOpen" in fold ? fold.defaultOpen : true,
    fold !== undefined && "open" in fold ? fold : undefined,
  );

  const rows = said(children);
  const { state: shown, drawn, rest } = useDisclosureFound<HTMLDivElement>(state, folds && rows);
  const Heading = heading;

  const counted =
    count === undefined
      ? undefined
      : {
          ...count,
          shown:
            count.shown ??
            (surface === GROUP_SURFACE.NARROW && shown.open
              ? NAV_COUNT_SHOWN.ON_HOVER
              : NAV_COUNT_SHOWN.ALWAYS),
        };

  const lead = (
    <Lead
      glyph={glyph}
      folds={folds}
      chevron={chevron}
      look={look}
      rowLead={rowLead}
      label={label}
      mark={mark}
      count={counted}
    />
  );

  const leadBox = `${PART.LEAD} ${LEAD_INSET[look]} ${LEAD_HEIGHT[look]}`;
  const hint = tooltip ?? (card === undefined || !Predicate.isString(label) ? undefined : label);

  const control = folds ? (
    <button
      type="button"
      className={`${leadBox} ${PRESSED_AS_ROW.LEAD}`}
      aria-expanded={shown.open}
      aria-controls={rows && drawn ? rowsId : undefined}
      onClick={shown.toggle}
    >
      {lead}
    </button>
  ) : (
    <span className={leadBox}>{lead}</span>
  );

  const subgrid = rowsStand === GROUP_ROWS.SUBGRID;

  const named = (
    <Heading className={PART.HEADING}>
      {hint === undefined ? (
        control
      ) : (
        <Tooltip label={hint} card={card}>
          {control}
        </Tooltip>
      )}
    </Heading>
  );

  return (
    <DisclosureScope state={shown}>
      <div
        className={`ui-group-header min-w-0 ${subgrid ? SUBGRID.ROOT : ""}`}
        data-folds={folds ? "true" : undefined}
        data-look={look === GROUP_LOOK.HEADING ? look : undefined}
        data-head={head === GROUP_HEAD.STICKS ? head : undefined}
        data-rows={subgrid ? rowsStand : undefined}
      >
        {!headed ? null : said(editing) ? (
          <div
            className={[
              EDITING_PLACE,
              LEAD_HEIGHT[look],
              head === GROUP_HEAD.STICKS ? STICKS : "",
              subgrid ? SUBGRID.HEAD : "",
            ].join(" ")}
          >
            {editing}
          </div>
        ) : (
          <div
            className={[
              HEAD,
              folds ? PRESSED_AS_ROW.HEAD : "",
              head === GROUP_HEAD.STICKS ? STICKS : "",
              subgrid ? SUBGRID.HEAD : "",
            ].join(" ")}
            data-menu-open={menuOpen ? "true" : undefined}
            {...withContextMenu<HTMLDivElement>(contextMenu, {})}
          >
            {named}
            {said(actions) ? (
              <span className={PART.ACTIONS} data-shown={actionsShown}>
                {actions}
              </span>
            ) : null}
          </div>
        )}
        {rows && drawn ? (
          <div
            ref={rest}
            id={rowsId}
            className={`ui-disclosure-body ${subgrid ? SUBGRID.BODY : ""}`}
            data-inset="none"
          >
            {children}
          </div>
        ) : null}
        {folds && !shown.open && said(standing) ? standing : null}
      </div>
    </DisclosureScope>
  );
}
