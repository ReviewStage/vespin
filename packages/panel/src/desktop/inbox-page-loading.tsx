import { LATER_LIST_WORDS } from "@repo/features/later-list-words";
import {
  CHOICE_BAR_LOOK,
  CHOICE_BAR_SIZE,
  ChoiceBar,
  type ChoiceItem,
  FILL_ELEMENT,
  Fill,
  TOOLBAR_CORNERS,
  TOOLBAR_INSET,
  Toolbar,
} from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import type { ReactNode, Ref } from "react";
import { FIND_PAGE, PageFind } from "../find-in-tab.js";
import { SHELL_ROOM, type ShellRoom } from "../shell-room.js";
import { InboxFeedLoading } from "../tasks/inbox-feed-cards.js";
import { useLaterOverdue } from "../tasks/later-overdue.js";
import { PhoneHead } from "./phone-head.js";

export const INBOX_TITLE = "Inbox";

export const INBOX_VIEW = {
  FEED: "feed",
  LATER: "later",
} as const;

export type InboxView = (typeof INBOX_VIEW)[keyof typeof INBOX_VIEW];

export const INBOX_VIEW_WORDS = {
  LABEL: "Inbox views",
  [INBOX_VIEW.FEED]: "Inbox",
  [INBOX_VIEW.LATER]: LATER_LIST_WORDS.TITLE,
} as const;

function holdView(): void {}

function inboxViews(overdue: number): readonly ChoiceItem<InboxView>[] {
  return [
    { value: INBOX_VIEW.FEED, label: INBOX_VIEW_WORDS[INBOX_VIEW.FEED], icon: <GLYPH.INBOX /> },
    {
      value: INBOX_VIEW.LATER,
      label: INBOX_VIEW_WORDS[INBOX_VIEW.LATER],
      icon: <GLYPH.TIME />,
      ...(overdue === 0 ? undefined : { count: String(overdue) }),
    },
  ];
}

function InboxViews({
  view,
  onView,
}: {
  view: InboxView;
  onView: ((view: InboxView) => void) | undefined;
}): React.JSX.Element {
  const overdue = useLaterOverdue();

  return (
    <ChoiceBar
      label={INBOX_VIEW_WORDS.LABEL}
      items={inboxViews(overdue)}
      value={view}
      look={CHOICE_BAR_LOOK.SEGMENTED}
      size={CHOICE_BAR_SIZE.COMPACT}
      disabled={onView === undefined}
      onChange={onView ?? holdView}
    />
  );
}

export function InboxPageFrame({
  frameRef,
  panelOpen,
  children,
}: {
  frameRef?: Ref<HTMLDivElement>;
  panelOpen: boolean;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <div
      ref={frameRef}
      className="desktop-task relative flex min-h-0 flex-1"
      data-panel-open={String(panelOpen)}
      data-page="inbox"
    >
      {children}
    </div>
  );
}

export function InboxHead({
  room,
  phoneStart,
  view,
  onView,
}: {
  room: ShellRoom;
  phoneStart: ReactNode;
  view: InboxView;
  onView: ((view: InboxView) => void) | undefined;
}): React.JSX.Element {
  const views = <InboxViews view={view} onView={onView} />;
  const title = INBOX_VIEW_WORDS[view];

  return room === SHELL_ROOM.NARROW ? (
    <PhoneHead
      place="inbox"
      start={phoneStart}
      title={title}
      titleReplayUnmasked
      end={views}
      corners={TOOLBAR_CORNERS.FIT}
    />
  ) : (
    <Toolbar title={title} titleReplayUnmasked actions={views} end={TOOLBAR_INSET.COLUMN} />
  );
}

export function InboxPageLoading({
  room = SHELL_ROOM.WIDE,
  phoneStart = null,
}: {
  room?: ShellRoom;
  phoneStart?: ReactNode;
}): React.JSX.Element {
  return (
    <InboxPageFrame panelOpen={false}>
      <PageFind page={FIND_PAGE.INBOX} active={false}>
        <Fill as={FILL_ELEMENT.SECTION} aria-label={INBOX_TITLE}>
          <InboxFeedLoading
            head={
              <InboxHead
                room={room}
                phoneStart={phoneStart}
                view={INBOX_VIEW.FEED}
                onView={undefined}
              />
            }
          />
        </Fill>
      </PageFind>
    </InboxPageFrame>
  );
}
