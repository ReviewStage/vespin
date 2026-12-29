import { Predicate } from "effect";
import { type ReactNode, type Ref, type RefObject, useLayoutEffect, useRef } from "react";
import { ChevronDownIcon, NotFoundIcon } from "../../icons/lucide-glyphs.js";
import { said } from "../../said.js";
import { ReplayPrivate, ReplayWords } from "../../session-replay-marks.js";
import { type TitleSeat, useWrapWhenCut } from "../../use-wrap-when-cut.js";
import { Badge, type BadgeProps } from "../badge/badge.js";
import { BREADCRUMBS_VARIANT, Breadcrumbs } from "../breadcrumbs/breadcrumbs.js";
import type { Crumb } from "../breadcrumbs/crumb.js";
import { EmptyState, type EmptyStateAction } from "../empty-state/empty-state.js";
import {
  INLINE_EDIT_LOOK,
  InlineEdit,
  type InlineEditEnd,
  type InlineEditHandle,
} from "../inline-edit/inline-edit.js";
import { FILL_ELEMENT, Fill } from "../layout/layout.js";
import type { ContextMenuProps } from "../menu/context-menu.js";
import { ONE_LINE_ELEMENT, OneLine } from "../one-line/one-line.js";
import { Tooltip, wholeWordsHint } from "../tooltip/hint.js";
import {
  TOOLBAR_CORNERS,
  TOOLBAR_INSET,
  TOOLBAR_LOOK,
  type ToolbarCorners,
  ToolbarFrame,
  type ToolbarInset,
  type ToolbarLook,
} from "./toolbar-frame.js";

export {
  TOOLBAR_CORNERS,
  TOOLBAR_INSET,
  TOOLBAR_LOOK,
  type ToolbarCorners,
  type ToolbarInset,
  type ToolbarLook,
};

export const NOT_FOUND_THING = {
  TASK: "task",
  AGENT: "agent",
  INBOX_ITEM: "Inbox item",
  AUTOMATION: "automation",
  PERSON: "profile",
  ACCOUNT: "account",
  WORKSPACE: "workspace",
  PAGE: "page",
} as const;

export type NotFoundThing = (typeof NOT_FOUND_THING)[keyof typeof NOT_FOUND_THING];

const NOT_FOUND_TITLE = "Not found";

const TRAIL_LABEL = "Path";

const LEAD = "ui-toolbar-lead flex min-w-0 flex-initial items-center gap-control-gap";
const PRESS_LEAD = "ui-toolbar-lead flex flex-none items-center";
const ACTIONS = "ui-toolbar-actions relative flex flex-none items-center gap-tight-gap";
const TITLE_MARK = "ui-toolbar-title-mark flex flex-none items-center";
const TAG = "ui-toolbar-tag flex-none";

const DETAIL =
  "ui-toolbar-detail min-w-0 flex-[0_1000_auto] text-body text-muted-foreground [&_svg]:inline-block [&_svg]:size-control-icon [&_svg]:align-middle";

const TITLE =
  "ui-toolbar-title m-0 -ml-ui-6 pl-ui-6 text-toolbar-title font-toolbar-title tracking-title";

const TITLE_PRESS_HEADING =
  "ui-toolbar-title m-0 min-w-0 text-toolbar-title font-toolbar-title tracking-title";

const TITLE_PRESS =
  "ui-toolbar-title-press inline-flex h-control max-w-full items-center gap-icon-gap rounded-control bg-transparent transition-colors duration-(--ui-duration-hover) ease-motion-exit hover:bg-muted";

const TITLE_PRESS_SEAT = {
  ICON: { heading: "", inset: "px-ui-8 [&_svg]:size-control-icon" },
  FLUSH: { heading: "-mx-ui-4 flex", inset: "px-ui-4 tracking-title" },
} as const;

const TITLE_TRIGGER =
  "ui-toolbar-title-press inline-flex h-control max-w-full items-center gap-ui-8 rounded-control bg-transparent px-ui-8 transition-colors duration-(--ui-duration-hover) ease-motion-exit hover:bg-muted";

const TITLE_CHEVRON = `${TITLE_MARK} text-muted-foreground [&_svg]:size-control-icon`;

const TITLE_EDIT =
  "ui-toolbar-title-edit flex min-w-0 items-center [&>.ui-inline-edit]:min-w-0 [&>.ui-inline-edit]:flex-auto";

const TITLE_EDIT_PRESS = `${TITLE_EDIT} h-control gap-icon-gap [&_svg]:flex-none`;

const TITLE_FOCUS = ".ui-toolbar-title-press, .ui-toolbar-title-menu[tabindex]";

const HEADING_SEAT: TitleSeat = {
  room: ":scope > .ui-toolbar-heading",
  words: ":is(.ui-breadcrumb-label, .ui-toolbar-title)",
};

export interface ToolbarPlace {
  readonly label: string;
  readonly labelReplayMasked?: boolean | undefined;
  readonly icon?: ReactNode;
  readonly onPress: () => void;
}

export interface ToolbarPickUp {
  readonly name: string;
  readonly shown: boolean;
}

export interface ToolbarTitlePress {
  readonly open?: boolean | undefined;
  readonly label: string;
  readonly icon?: ReactNode;
  readonly lead?: ReactNode;
  readonly card?: ReactNode;
  readonly onPress: () => void;
}

export interface ToolbarTitleEdit {
  readonly label: string;
  readonly maxLength?: number | undefined;
  readonly holding?: boolean | undefined;
  readonly ref?: Ref<InlineEditHandle> | undefined;
  readonly onEnd: (end: InlineEditEnd) => void;
}

export interface ToolbarTitleMenu {
  readonly contextMenu: ContextMenuProps;
  readonly keyMenu: (event: React.KeyboardEvent<HTMLElement>) => void;
}

export interface ToolbarTitleTrigger {
  readonly "aria-haspopup": "menu";
  readonly "aria-expanded": boolean;
  readonly "aria-controls": string | undefined;
  readonly onClick: (event: React.MouseEvent<HTMLElement>) => void;
}

export interface ToolbarProps {
  readonly lead?: ReactNode;
  readonly title?: ReactNode;
  readonly titleStart?: ReactNode;
  readonly titleEnd?: ReactNode;
  readonly titlePress?: ToolbarTitlePress | undefined;
  readonly titleMenu?: ToolbarTitleMenu | undefined;
  readonly titleTrigger?: ToolbarTitleTrigger | undefined;
  readonly titleEdit?: ToolbarTitleEdit | undefined;
  readonly titleReplayMasked?: boolean | undefined;
  readonly trail?: readonly ToolbarPlace[] | undefined;
  readonly pickUp?: ToolbarPickUp | undefined;
  readonly detail?: ReactNode;
  readonly tag?: ReactNode;
  readonly actions?: ReactNode;
  readonly start?: ToolbarInset | undefined;
  readonly end?: ToolbarInset | undefined;
  readonly look?: ToolbarLook | undefined;
  readonly corners?: ToolbarCorners | undefined;
  readonly place?: string | undefined;
  readonly measure?: boolean | undefined;
  readonly folded?: boolean | undefined;
  readonly wrapHeading?: boolean | undefined;
}

function ToolbarTitle({
  title,
  masked,
  press,
  menu,
  edit,
  within,
}: {
  title: ReactNode;
  masked: boolean;
  press?: ToolbarTitlePress | undefined;
  menu?: ToolbarTitleMenu | undefined;
  edit?: ToolbarTitleEdit | undefined;
  within?: readonly RefObject<HTMLElement | null>[] | undefined;
}): React.JSX.Element {
  if (!Predicate.isString(title)) return <>{title}</>;

  const seat = press?.icon === undefined ? TITLE_PRESS_SEAT.FLUSH : TITLE_PRESS_SEAT.ICON;
  const mark = said(press?.lead) ? <span className={PRESS_LEAD}>{press?.lead}</span> : press?.icon;

  if (edit !== undefined) {
    const field = (
      <ReplayWords masked={masked}>
        <InlineEdit
          value={title}
          label={edit.label}
          maxLength={edit.maxLength}
          look={INLINE_EDIT_LOOK.FIELD}
          editing
          holding={edit.holding}
          within={within}
          ref={edit.ref}
          onEnd={edit.onEnd}
        />
      </ReplayWords>
    );

    return press === undefined ? (
      <h1 className={`${TITLE} ${TITLE_EDIT}`}>{field}</h1>
    ) : (
      <h1 className={`${TITLE_PRESS_HEADING} ${seat.heading}`}>
        <span className={`${TITLE_EDIT_PRESS} ${seat.inset}`}>
          {mark}
          {field}
        </span>
      </h1>
    );
  }

  if (press !== undefined) {
    return (
      <h1 className={`${TITLE_PRESS_HEADING} ${seat.heading}`}>
        <Tooltip label={press.label} card={press.card}>
          <button
            type="button"
            className={`${TITLE_PRESS} ${seat.inset}`}
            aria-expanded={press.open}
            onClick={press.onPress}
            {...menu?.contextMenu}
            onKeyDown={menu?.keyMenu}
          >
            {mark}
            <OneLine className="min-w-0" words={title}>
              <ReplayWords masked={masked}>{title}</ReplayWords>
            </OneLine>
          </button>
        </Tooltip>
      </h1>
    );
  }

  return (
    <OneLine as={ONE_LINE_ELEMENT.H1} hint={wholeWordsHint(title)} className={TITLE} words={title}>
      <ReplayWords masked={masked}>{title}</ReplayWords>
    </OneLine>
  );
}

function ToolbarTitleButton({
  title,
  masked,
  trigger,
  start,
  end,
}: {
  title: string;
  masked: boolean;
  trigger: ToolbarTitleTrigger;
  start: ReactNode;
  end: ReactNode;
}): React.JSX.Element {
  return (
    <h1 className={TITLE_PRESS_HEADING}>
      <button type="button" className={TITLE_TRIGGER} {...trigger}>
        {said(start) ? <span className={TITLE_MARK}>{start}</span> : null}
        <OneLine className="min-w-0" words={title}>
          <ReplayWords masked={masked}>{title}</ReplayWords>
        </OneLine>
        {said(end) ? <span className={TITLE_MARK}>{end}</span> : null}
        <span className={TITLE_CHEVRON}>
          <ChevronDownIcon />
        </span>
      </button>
    </h1>
  );
}

const TITLE_MENU = "ui-toolbar-title-menu w-fit min-w-0 max-w-full rounded-control";

function TitleMenu({
  menu,
  crumbs,
  children,
}: {
  menu: ToolbarTitleMenu | undefined;
  crumbs: boolean;
  children: ReactNode;
}): React.JSX.Element {
  if (menu === undefined) return <>{children}</>;

  if (crumbs) {
    return (
      // biome-ignore lint/a11y/useSemanticElements: the box groups a trail's crumbs and the page's name, not a form's fields, so it is no `<fieldset>`.
      <div role="group" className={TITLE_MENU} {...menu.contextMenu} onKeyDown={menu.keyMenu}>
        {children}
      </div>
    );
  }

  return (
    // biome-ignore lint/a11y/useSemanticElements: the box holds the page's heading, which a <button> may not hold.
    <div
      role="button"
      aria-haspopup="menu"
      className={TITLE_MENU}
      tabIndex={0}
      {...menu.contextMenu}
      onKeyDown={menu.keyMenu}
    >
      {children}
    </div>
  );
}

function placeCrumb(place: ToolbarPlace): Crumb {
  const onPress = () => place.onPress();

  return place.icon === undefined
    ? { label: place.label, labelReplayMasked: place.labelReplayMasked, onPress }
    : {
        label: place.label,
        labelReplayMasked: place.labelReplayMasked,
        icon: place.icon,
        onPress,
      };
}

function ToolbarTrail({
  trail,
  title,
  masked,
  shown,
  end,
}: {
  trail: readonly ToolbarPlace[];
  title: string;
  masked: boolean;
  shown?: boolean | undefined;
  end?: ReactNode;
}): React.JSX.Element {
  const own: Crumb[] =
    title === "" || end !== undefined
      ? []
      : [{ label: title, labelReplayMasked: masked, current: true, shown }];

  return (
    <Breadcrumbs
      label={TRAIL_LABEL}
      variant={BREADCRUMBS_VARIANT.TITLE}
      crumbs={[...trail.map(placeCrumb), ...own]}
      end={end}
    />
  );
}

function ToolbarPickedUp({ pickUp }: { pickUp: ToolbarPickUp }): React.JSX.Element {
  return (
    <span
      className="ui-toolbar-pick-up"
      data-shown={pickUp.shown ? "true" : "false"}
      aria-hidden={pickUp.shown ? undefined : "true"}
    >
      <OneLine hint={pickUp.shown ? wholeWordsHint(pickUp.name) : undefined} className={TITLE}>
        <ReplayPrivate>{pickUp.name}</ReplayPrivate>
      </OneLine>
    </span>
  );
}

export function ToolbarBadge(props: BadgeProps): React.JSX.Element {
  return (
    <span className="ui-toolbar-badge">
      <Badge {...props} />
    </span>
  );
}

export function Toolbar({
  lead,
  title,
  titleStart,
  titleEnd,
  titlePress,
  titleMenu,
  titleTrigger,
  titleEdit,
  titleReplayMasked = false,
  trail,
  pickUp,
  detail,
  tag,
  actions,
  start,
  end,
  look,
  corners,
  place,
  measure,
  folded,
  wrapHeading,
}: ToolbarProps): React.JSX.Element {
  const frame = useRef<HTMLElement>(null);
  const wrapped = useWrapWhenCut(frame, HEADING_SEAT, wrapHeading === true);
  const heading = useRef<HTMLDivElement>(null);
  const leading = useRef<HTMLDivElement>(null);
  const refocus = useRef(false);
  useLayoutEffect(() => {
    if (titleEdit !== undefined || !refocus.current) return;
    refocus.current = false;
    heading.current?.querySelector<HTMLElement>(TITLE_FOCUS)?.focus();
  });

  const edit: ToolbarTitleEdit | undefined =
    titleEdit === undefined
      ? undefined
      : {
          ...titleEdit,
          onEnd: (end) => {
            refocus.current = end.byKey;
            titleEdit.onEnd(end);
          },
        };

  const within = titleEdit?.holding === undefined ? undefined : [leading];

  const titleButton =
    titleTrigger !== undefined && titleEdit === undefined && Predicate.isString(title) ? (
      <ToolbarTitleButton
        title={title}
        masked={titleReplayMasked}
        trigger={titleTrigger}
        start={titleStart}
        end={titleEnd}
      />
    ) : undefined;

  const startMark = titleButton === undefined ? titleStart : undefined;
  const endMark = titleButton === undefined ? titleEnd : undefined;

  const crumbs = trail !== undefined && trail.length > 0 && titleEdit === undefined;

  return (
    <ToolbarFrame
      frameRef={frame}
      wrapped={wrapped}
      start={start}
      end={end}
      look={look}
      corners={corners}
      place={place}
      measure={measure}
      folded={folded}
      wrapHeading={wrapHeading}
    >
      {said(lead) ? (
        <div ref={leading} className={LEAD}>
          {lead}
        </div>
      ) : null}
      <div
        ref={heading}
        className="ui-toolbar-heading"
        data-marked={said(startMark) || said(endMark) ? "true" : undefined}
      >
        {said(startMark) ? <span className={TITLE_MARK}>{startMark}</span> : null}
        <TitleMenu
          menu={titlePress === undefined && titleEdit === undefined ? titleMenu : undefined}
          crumbs={crumbs}
        >
          {titleButton !== undefined ? (
            titleButton
          ) : crumbs && Predicate.isString(title) && title !== "" ? (
            <ToolbarTrail
              trail={trail}
              title={title}
              masked={titleReplayMasked}
              end={
                titlePress === undefined ? undefined : (
                  <ToolbarTitle
                    title={title}
                    masked={titleReplayMasked}
                    press={titlePress}
                    menu={titleMenu}
                  />
                )
              }
            />
          ) : crumbs && !said(title) && pickUp !== undefined ? (
            <ToolbarTrail trail={trail} title={pickUp.name} masked shown={pickUp.shown} />
          ) : said(title) ? (
            <ToolbarTitle
              title={title}
              masked={titleReplayMasked}
              press={titlePress}
              menu={titleMenu}
              edit={edit}
              within={within}
            />
          ) : pickUp !== undefined && pickUp.name !== "" ? (
            <ToolbarPickedUp pickUp={pickUp} />
          ) : null}
        </TitleMenu>
        {said(endMark) ? <span className={TITLE_MARK}>{endMark}</span> : null}
        {said(detail) ? <OneLine className={DETAIL}>{detail}</OneLine> : null}
        {said(tag) ? <span className={TAG}>{tag}</span> : null}
      </div>
      {said(actions) ? <div className={ACTIONS}>{actions}</div> : null}
    </ToolbarFrame>
  );
}

export function NotFound({
  thing,
  bar,
  action,
}: {
  thing: NotFoundThing;
  bar?: ToolbarProps | undefined;
  action?: EmptyStateAction | undefined;
}): React.JSX.Element {
  const state = (
    <EmptyState icon={<NotFoundIcon />} title={NOT_FOUND_TITLE} action={action}>
      {`This ${thing} doesn't exist, or you don't have access to it.`}
    </EmptyState>
  );

  if (bar === undefined) return state;

  return (
    <Fill as={FILL_ELEMENT.SECTION} aria-label={NOT_FOUND_TITLE}>
      <Toolbar {...bar} />
      {state}
    </Fill>
  );
}
