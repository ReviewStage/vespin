import { type ReactNode, useRef } from "react";
import { cn } from "../../cn.js";
import { said } from "../../said.js";
import { ReplayWords } from "../../session-replay-marks.js";
import { type TitleSeat, useWrapWhenCut } from "../../use-wrap-when-cut.js";
import { Menu, type MenuEntry, useMenu } from "../menu/menu.js";
import { MoreButton, moreLabel } from "../more-button/more-button.js";
import { OneLine } from "../one-line/one-line.js";
import { wholeWordsHint } from "../tooltip/hint.js";

export const PANE_BAR_FRAME = {
  RULED: "ruled",
  BARE: "bare",
} as const;

export type PaneBarFrame = (typeof PANE_BAR_FRAME)[keyof typeof PANE_BAR_FRAME];

const BAR = {
  [PANE_BAR_FRAME.RULED]:
    "ui-pane-bar box-border flex min-h-pane-bar min-w-0 flex-none items-center gap-control-gap border-b border-border px-list-inset py-tight-gap font-sans text-caption text-muted-foreground",
  [PANE_BAR_FRAME.BARE]:
    "ui-pane-bar-bare flex min-w-0 flex-auto items-center gap-control-gap font-sans text-caption text-muted-foreground",
} as const satisfies Record<PaneBarFrame, string>;

export const PANE_BAR_SIZE = {
  REGULAR: "regular",
  HEAD: "head",
} as const;

export type PaneBarSize = (typeof PANE_BAR_SIZE)[keyof typeof PANE_BAR_SIZE];

const TITLE_SIZE = {
  [PANE_BAR_SIZE.REGULAR]: "",
  [PANE_BAR_SIZE.HEAD]: "text-toolbar-title font-toolbar-title",
} as const satisfies Record<PaneBarSize, string>;

export const PANE_BAR_LEAD = {
  ROW: "row",
  CHANNEL_TEXT: "channel-text",
} as const;

export type PaneBarLead = (typeof PANE_BAR_LEAD)[keyof typeof PANE_BAR_LEAD];

const LEAD_INSET = {
  [PANE_BAR_LEAD.ROW]: "pl-row-inset",
  [PANE_BAR_LEAD.CHANNEL_TEXT]: "pl-row-channel-text",
} as const satisfies Record<PaneBarLead, string>;

const LEAD =
  "ui-pane-bar-lead flex min-w-0 flex-initial items-center gap-icon-gap-compact whitespace-nowrap [.ui-pane-bar-start+&]:pl-0";

const START = "ui-pane-bar-start flex flex-none items-center";

const END = "ui-pane-bar-end flex flex-none items-center";
const MARK = "ui-pane-bar-mark flex flex-none items-center [&>svg]:size-control-icon";
const MIDDLE = "ui-pane-bar-middle flex min-w-0 flex-auto items-center gap-control-gap";

const ACTIONS = "ui-pane-bar-actions ml-auto flex flex-none items-center gap-tight-gap";

const LOOSE_ACTIONS = "font-sans text-caption text-muted-foreground";

const WRAPPED = "flex-wrap gap-y-0";

const TITLE_ROW =
  "ui-pane-bar-title-row order-last flex min-h-control min-w-0 basis-full items-center";

const TITLE_SEAT: TitleSeat = { room: ".ui-pane-bar-lead", words: ".ui-pane-bar-title" };

const PATH = "ui-pane-bar-path flex min-w-0 -ml-breadcrumb-pill-inline";

export interface PaneBarMenu {
  readonly thing: string;
  readonly groups: readonly (readonly MenuEntry[])[];
  readonly replayUnmasked?: boolean | undefined;
}

function BarMenu({
  menu,
  drop,
}: {
  menu: PaneBarMenu;
  drop: ReturnType<typeof useMenu>;
}): React.JSX.Element {
  return (
    <>
      <MoreButton thing={menu.thing} {...drop.trigger()} />
      {drop.drawn === undefined ? null : (
        <Menu
          label={moreLabel(menu.thing)}
          menu={drop.drawn}
          groups={menu.groups}
          onClose={drop.close}
          replayUnmasked={menu.replayUnmasked}
        />
      )}
    </>
  );
}

export function PaneBarActions({
  actions,
  menu,
}: {
  actions?: ReactNode;
  menu?: PaneBarMenu | undefined;
}): React.JSX.Element {
  const drop = useMenu(true);

  return (
    <div
      className={cn(ACTIONS, LOOSE_ACTIONS)}
      {...(menu === undefined ? undefined : drop.contextMenu())}
    >
      {actions}
      {menu === undefined ? null : <BarMenu menu={menu} drop={drop} />}
    </div>
  );
}

type PaneBarHeading =
  | { readonly title?: string | undefined; readonly path?: never }
  | { readonly title?: never; readonly path?: ReactNode };

export function PaneBar({
  frame: barFrame = PANE_BAR_FRAME.RULED,
  size = PANE_BAR_SIZE.REGULAR,
  lead = PANE_BAR_LEAD.ROW,
  start,
  mark,
  title,
  path,
  titleReplayUnmasked = false,
  detail,
  middle,
  actions,
  menu,
  end,
}: PaneBarHeading & {
  frame?: PaneBarFrame | undefined;
  size?: PaneBarSize | undefined;
  lead?: PaneBarLead | undefined;
  start?: ReactNode;
  mark?: ReactNode;
  titleReplayUnmasked?: boolean | undefined;
  detail?: ReactNode;
  middle?: ReactNode;
  actions?: ReactNode;
  menu?: PaneBarMenu | undefined;
  end?: ReactNode;
}): React.JSX.Element {
  const frame = useRef<HTMLElement>(null);
  const drop = useMenu(true);
  const titled = title !== undefined && title !== "";
  const wrapped = useWrapWhenCut(frame, TITLE_SEAT, titled && barFrame === PANE_BAR_FRAME.RULED);
  const leads = said(mark) || said(path) || (titled && !wrapped) || said(detail);
  const acts = said(actions) || menu !== undefined || said(end);

  const words = titled ? (
    <OneLine
      className={cn("ui-pane-bar-title flex-initial text-foreground", TITLE_SIZE[size])}
      hint={wholeWordsHint(title)}
      words={title}
    >
      <ReplayWords unmasked={titleReplayUnmasked}>{title}</ReplayWords>
    </OneLine>
  ) : null;

  return (
    <header
      ref={frame}
      className={cn(BAR[barFrame], wrapped && WRAPPED)}
      data-wrapped={wrapped ? "true" : undefined}
      {...(menu === undefined ? undefined : drop.contextMenu())}
    >
      {said(start) ? <div className={START}>{start}</div> : null}
      {leads ? (
        <div className={cn(LEAD, LEAD_INSET[lead])}>
          {said(mark) ? <span className={MARK}>{mark}</span> : null}
          {said(path) ? <div className={PATH}>{path}</div> : null}
          {wrapped ? null : words}
          {said(detail) ? <span className="ui-pane-bar-detail flex-none">{detail}</span> : null}
        </div>
      ) : null}
      {wrapped ? <div className={cn(TITLE_ROW, LEAD_INSET[lead])}>{words}</div> : null}
      {said(middle) ? <div className={MIDDLE}>{middle}</div> : null}
      {acts ? (
        <div className={ACTIONS}>
          {actions}
          {menu === undefined ? null : <BarMenu menu={menu} drop={drop} />}
          {said(end) ? <div className={END}>{end}</div> : null}
        </div>
      ) : null}
    </header>
  );
}
