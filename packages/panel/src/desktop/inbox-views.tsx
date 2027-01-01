import { FEATURE_FLAG } from "@repo/features/feature-flags";
import type { InboxAnyHolder, InboxGroup } from "@repo/features/inbox-list-model";
import type { InboxItem } from "@repo/features/inbox-wire";
import { LATER_LIST_WORDS } from "@repo/features/later-list-words";
import { INBOX_VIEW, type InboxView, shownInboxViews } from "@repo/settings/inbox-view";
import {
  BUTTON_SIZE,
  BUTTON_VARIANT,
  Button,
  CHOICE_BAR_LOOK,
  CHOICE_BAR_SIZE,
  ChevronDownIcon,
  ChoiceBar,
  FacesAtRest,
  FILL_ELEMENT,
  Fill,
  KeptShownWithin,
  MailIcon,
  Menu,
  useMenu,
} from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { Schema } from "effect";
import { type ReactNode, useCallback, useState } from "react";
import { useFeatureFlag } from "../feature-flags.js";
import type { InboxMailThread } from "../inbox-route.js";
import {
  InboxFeed,
  type InboxFeedProps,
  useManagerListing,
  type ViewedThread,
} from "../tasks/inbox-feed.js";
import { type FocusStanding, InboxFocus } from "../tasks/inbox-focus.js";
import { InboxMail } from "../tasks/inbox-mail.js";
import { useLaterOverdue } from "../tasks/later-list.js";
import type { AgentsControl } from "../tasks/use-agents.js";
import type { InboxReadMarks } from "../tasks/use-inbox-read-marks.js";
import type { HeldTaskInboxControl } from "../tasks/use-task-inbox.js";
import type { TasksControl } from "../tasks/use-tasks-tab.js";
import { keptKey, useKept } from "../use-kept.js";

const EVERYONE_VIEWS: readonly InboxView[] = [INBOX_VIEW.FOCUS, INBOX_VIEW.FEED];

const SEGMENTS_MOST = EVERYONE_VIEWS.length;

const KEPT_VIEW = keptKey(
  "app.inboxView",
  Schema.fromJsonString(Schema.Literals(Object.values(INBOX_VIEW))),
);

export const INBOX_HEAD_VIEW = {
  ...INBOX_VIEW,
  LATER: "later",
} as const;

export type InboxHeadView = (typeof INBOX_HEAD_VIEW)[keyof typeof INBOX_HEAD_VIEW];

export const INBOX_VIEW_WORDS = {
  LABEL: "Inbox views",
  INBOX: "Inbox",
  [INBOX_HEAD_VIEW.FEED]: "Feed",
  [INBOX_HEAD_VIEW.FOCUS]: "Focus",
  [INBOX_HEAD_VIEW.MAIL]: "Mail",
  [INBOX_HEAD_VIEW.LATER]: LATER_LIST_WORDS.TITLE,
} as const satisfies Record<InboxHeadView, string> & {
  readonly LABEL: string;
  readonly INBOX: string;
};

export const INBOX_VIEW_GLYPH = {
  [INBOX_HEAD_VIEW.FEED]: <GLYPH.INBOX />,
  [INBOX_HEAD_VIEW.FOCUS]: <GLYPH.CARD_STACK />,
  [INBOX_HEAD_VIEW.MAIL]: <MailIcon />,
  [INBOX_HEAD_VIEW.LATER]: <GLYPH.TIME />,
} as const satisfies Record<InboxHeadView, React.ReactNode>;

export interface InboxViewChoice {
  readonly shown: readonly InboxView[];
  readonly view: InboxHeadView;
  readonly last: InboxView;
  readonly onView: (view: InboxView) => void;
  readonly onTurn: (view: InboxHeadView) => void;
  readonly toFeed: (() => void) | undefined;
}

interface InboxViewTurn {
  readonly from: InboxHeadView;
  readonly to: InboxHeadView;
}

export function useInboxView(
  chosenId: string | undefined,
  mail: Pick<InboxMailThread, "thread" | "itemId">,
  phone = false,
): InboxViewChoice {
  const mailThread = mail.thread;
  const mailAllowed = useFeatureFlag(FEATURE_FLAG.INBOX_VIEWS);
  const [chosenView, keepView] = useKept(KEPT_VIEW, INBOX_VIEW.FOCUS);
  const keptView = phone ? INBOX_VIEW.FOCUS : chosenView;
  const wantsMail = keptView === INBOX_VIEW.MAIL || mailThread !== undefined;
  const shown = shownInboxViews(mailAllowed ?? wantsMail);

  const restingView = shown.includes(keptView) ? keptView : INBOX_VIEW.FOCUS;
  const [last, setLast] = useState<InboxView>(restingView);

  const mailOn = mailThread === undefined ? undefined : INBOX_HEAD_VIEW.MAIL;

  const itemView =
    last === INBOX_VIEW.MAIL && mail.itemId === chosenId
      ? INBOX_HEAD_VIEW.MAIL
      : INBOX_HEAD_VIEW.FEED;

  const [turned, setTurned] = useState<InboxHeadView | undefined>(
    chosenId === undefined ? mailOn : itemView,
  );

  const [mailChose, setMailChose] = useState(mailThread);

  const [turnedOver, setTurnedOver] = useState(keptView);
  const [viewChose, setViewChose] = useState(chosenId);
  const [came, setCame] = useState<InboxViewTurn | undefined>(undefined);

  if (keptView !== turnedOver) {
    setTurnedOver(keptView);
    setTurned(undefined);

    if (came !== undefined && came.to !== keptView) setCame(undefined);
  }

  if (chosenId !== viewChose) {
    setViewChose(chosenId);

    if (chosenId !== undefined) setTurned(itemView);
  }

  if (mailThread !== mailChose) {
    setMailChose(mailThread);

    if (mailOn !== undefined) setTurned(mailOn);
  }

  const mailGone = turned === INBOX_HEAD_VIEW.MAIL && !shown.includes(turned);
  const asked = mailGone && mail.itemId !== undefined ? INBOX_HEAD_VIEW.FEED : turned;

  const view =
    asked === INBOX_HEAD_VIEW.LATER || (asked !== undefined && shown.includes(asked))
      ? asked
      : restingView;

  if (view !== INBOX_HEAD_VIEW.LATER && view !== last) setLast(view);

  const onView = useCallback(
    (next: InboxView) => {
      setCame({ from: view, to: next });
      setTurned(undefined);
      keepView(next);
    },
    [keepView, view],
  );

  const onTurn = useCallback(
    (next: InboxHeadView) => {
      setCame({ from: view, to: next });
      setTurned(next);
    },
    [view],
  );

  const fromFeed = came?.from === INBOX_HEAD_VIEW.FEED && came.to === view;
  const toFeed = fromFeed ? () => onTurn(INBOX_HEAD_VIEW.FEED) : undefined;

  return { shown, view, last, onView, onTurn, toFeed };
}

function ViewMenu({
  shown,
  view,
  open,
  onView,
}: {
  shown: readonly InboxView[];
  view: InboxView;
  open: boolean;
  onView: (view: InboxView) => void;
}): React.JSX.Element {
  const menu = useMenu(open);

  return (
    <>
      <Button
        variant={BUTTON_VARIANT.OUTLINE}
        size={BUTTON_SIZE.COMPACT}
        icon={INBOX_VIEW_GLYPH[view]}
        trailing={<ChevronDownIcon />}
        {...menu.trigger()}
      >
        {INBOX_VIEW_WORDS[view]}
      </Button>
      {menu.drawn === undefined ? null : (
        <Menu
          label={INBOX_VIEW_WORDS.LABEL}
          menu={menu.drawn}
          groups={[
            shown.map((each) => ({
              label: INBOX_VIEW_WORDS[each],
              icon: INBOX_VIEW_GLYPH[each],
              checked: each === view,
              onSelect: () => onView(each),
            })),
          ]}
          onClose={menu.close}
        />
      )}
    </>
  );
}

function LaterButton({
  workspaceId,
  on,
  onPress,
}: {
  workspaceId: string | undefined;
  on: boolean;
  onPress: () => void;
}): React.JSX.Element {
  const overdue = useLaterOverdue(workspaceId);

  return (
    <Button
      variant={on ? BUTTON_VARIANT.SUBTLE : BUTTON_VARIANT.QUIET}
      size={BUTTON_SIZE.COMPACT}
      pressed={on}
      icon={INBOX_VIEW_GLYPH[INBOX_HEAD_VIEW.LATER]}
      trailing={overdue === 0 ? undefined : String(overdue)}
      onClick={onPress}
    >
      {INBOX_VIEW_WORDS[INBOX_HEAD_VIEW.LATER]}
    </Button>
  );
}

export function InboxViews({
  choice,
  open,
  later,
}: {
  choice: InboxViewChoice;
  open: boolean;
  later?: { readonly workspaceId: string | undefined } | undefined;
}): React.JSX.Element {
  const { shown, view, last, onView, onTurn } = choice;
  const laterOn = view === INBOX_HEAD_VIEW.LATER;
  const current = laterOn ? last : view;

  return (
    <>
      {shown.length > SEGMENTS_MOST ? (
        <ViewMenu shown={shown} view={current} open={open} onView={onView} />
      ) : (
        <ChoiceBar<InboxView>
          label={INBOX_VIEW_WORDS.LABEL}
          items={shown.map((each) => ({
            value: each,
            label: INBOX_VIEW_WORDS[each],
            icon: INBOX_VIEW_GLYPH[each],
          }))}
          value={laterOn ? undefined : current}
          look={CHOICE_BAR_LOOK.SEGMENTED}
          size={CHOICE_BAR_SIZE.COMPACT}
          onChange={onView}
        />
      )}
      {later === undefined ? null : (
        <LaterButton
          workspaceId={later.workspaceId}
          on={laterOn}
          onPress={() => onTurn(laterOn ? last : INBOX_HEAD_VIEW.LATER)}
        />
      )}
    </>
  );
}

type FeedOnly = Pick<
  InboxFeedProps,
  "workspaceId" | "focus" | "onFeedKeys" | "pagesOlder" | "managerId"
>;

export interface InboxViewPanesProps {
  readonly view: InboxHeadView;
  readonly tasks: TasksControl;
  readonly agents: AgentsControl;
  readonly groups: readonly InboxGroup<InboxAnyHolder>[];
  readonly whole: ReadonlyMap<string, InboxItem>;
  readonly marks: InboxReadMarks;
  readonly reading: boolean;
  readonly failed: boolean;
  readonly onRetry: () => void;
  readonly shown: boolean;
  readonly keysAside: boolean;
  readonly head: ReactNode;
  readonly phoneHead?: ((standing: FocusStanding) => ReactNode) | undefined;
  readonly onViewThread?: ((viewed: ViewedThread) => void) | undefined;
  readonly onLeave: () => void;
  readonly toFeed: (() => void) | undefined;
  readonly feed: FeedOnly;
  readonly mailThread: InboxMailThread;
}

export function InboxViewPanes({
  view,
  tasks,
  agents,
  groups,
  whole,
  marks,
  reading,
  failed,
  onRetry,
  shown,
  keysAside,
  head,
  phoneHead,
  onViewThread,
  onLeave,
  toFeed,
  feed,
  mailThread,
}: InboxViewPanesProps): React.JSX.Element {
  const listing = { tasks, agents, groups, whole, marks, reading, failed, onRetry, head };
  const managerId = feed.managerId;
  const decksShown = shown && !keysAside;

  return (
    <>
      <Fill
        as={FILL_ELEMENT.SECTION}
        className="[&[hidden]]:hidden"
        aria-label={INBOX_VIEW_WORDS.INBOX}
        hidden={view !== INBOX_HEAD_VIEW.FEED}
      >
        <KeptShownWithin shown={view === INBOX_HEAD_VIEW.FEED}>
          <InboxFeed
            {...listing}
            {...feed}
            shown={shown}
            onViewThread={onViewThread}
            keysAside={keysAside}
            findable={view === INBOX_HEAD_VIEW.FEED}
            pagesOlder={view === INBOX_HEAD_VIEW.FEED && feed.pagesOlder === true}
          />
        </KeptShownWithin>
      </Fill>
      {view === INBOX_HEAD_VIEW.FOCUS ? (
        <Fill as={FILL_ELEMENT.SECTION} aria-label={INBOX_VIEW_WORDS[INBOX_HEAD_VIEW.FOCUS]}>
          <InboxFocus
            {...listing}
            managerId={managerId}
            shown={decksShown}
            onViewThread={onViewThread}
            phoneHead={phoneHead}
            onLeave={onLeave}
            toFeed={toFeed}
          />
        </Fill>
      ) : null}
      {view === INBOX_HEAD_VIEW.MAIL ? (
        <Fill as={FILL_ELEMENT.SECTION} aria-label={INBOX_VIEW_WORDS[INBOX_HEAD_VIEW.MAIL]}>
          <InboxMail
            {...listing}
            managerId={managerId}
            shown={decksShown}
            onViewThread={onViewThread}
            toFeed={toFeed}
            thread={mailThread}
          />
        </Fill>
      ) : null}
    </>
  );
}

export function ManagerInboxViews({
  choice,
  tasks,
  agents,
  inbox,
  holder,
  managerId,
  workspaceId,
  shown,
  focus,
  keysAside,
  onFeedKeys,
  mailThread,
}: {
  choice: InboxViewChoice;
  tasks: TasksControl;
  agents: AgentsControl;
  inbox: Pick<HeldTaskInboxControl, "board" | "reading" | "failed" | "onRetry">;
  holder: InboxAnyHolder;
  managerId: string;
  workspaceId: string;
  shown: boolean;
  focus: string | undefined;
  keysAside: boolean;
  onFeedKeys: () => void;
  mailThread: InboxMailThread;
}): React.JSX.Element {
  const { groups, whole, marks } = useManagerListing({
    board: inbox.board,
    holder,
    workspaceId,
    readerId: tasks.me,
  });

  return (
    <FacesAtRest>
      <InboxViewPanes
        view={choice.view}
        tasks={tasks}
        agents={agents}
        groups={groups}
        whole={whole}
        marks={marks}
        reading={inbox.reading}
        failed={inbox.failed}
        onRetry={inbox.onRetry}
        shown={shown}
        keysAside={keysAside}
        head={null}
        onLeave={() => choice.onTurn(INBOX_HEAD_VIEW.FEED)}
        toFeed={choice.toFeed}
        feed={{ managerId, focus, onFeedKeys }}
        mailThread={mailThread}
      />
    </FacesAtRest>
  );
}
