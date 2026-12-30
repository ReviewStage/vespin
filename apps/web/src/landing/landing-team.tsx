import { PULL_REQUEST_STATE } from "@repo/features/agent-wire";
import { CATCH_UP_WORDS, catchUpLeftWords } from "@repo/features/catch-up-model";
import { FEED_NEED, FEED_NEED_WORDS, INBOX_FEED_WORDS } from "@repo/features/inbox-feed-model";
import { RECOMMENDED } from "@repo/features/inbox-list-model";
import { LATER_LIST_WORDS } from "@repo/features/later-list-words";
import { managerAsk } from "@repo/features/manager-greeting";
import { MANAGER_SHARING_WORDS } from "@repo/features/manager-members-view";
import {
  MANAGER_VIEW,
  MANAGER_VIEW_WORDS,
  type ManagerView,
  managerViewsShown,
} from "@repo/features/manager-overview-model";
import { TASK_STATUS, type TaskStatus } from "@repo/features/task-wire";
import { TIME_LOOK } from "@repo/features/time-look";
import { PULL_REQUEST_GLYPH } from "@repo/panel/entities/pull-request-glyph";
import { TaskStatusMark } from "@repo/panel/entities/task-marks";
import { FeedCard } from "@repo/panel/feed-card";
import { MANAGER_FACE_SIZE } from "@repo/panel/manager-face";
import { ChannelMessage, NewMessagesRule } from "@repo/panel/tasks/channel-message";
import { Time } from "@repo/panel/time";
import {
  AVATAR_SIZE,
  Avatar,
  BackButton,
  BUTTON_SIZE,
  BUTTON_VARIANT,
  Button,
  CallButton,
  CHIP_LOOK,
  CHOICE_BAR_LOOK,
  CHOICE_BAR_SIZE,
  Chip,
  ChipName,
  ChoiceBar,
  type ChoiceItem,
  ComposerBody,
  ComposerFoot,
  ComposerFrame,
  GROUP_LOOK,
  GroupHeader,
  GroupSectionBody,
  IconButton,
  INLINE_REF_LOOK,
  INLINE_REF_NAME,
  InlineRef,
  MicrophoneIcon,
  MoreButton,
  PlusIcon,
  PrivateMark,
  SUBMIT_STATE,
  TEXT_AREA_LOOK,
  Text,
  TextArea,
  TOOLBAR_INSET,
  TOOLBAR_LOOK,
  Toolbar,
  ToolbarBadge,
} from "@repo/ui";
import { CircleDashedIcon, GLYPH, InboxIcon, MessageSquareIcon, PlugIcon } from "@repo/ui/icons";
import type { ReactNode } from "react";
import { TypingCaret } from "./landing-caret";
import {
  type LandingPerson,
  MANAGER,
  type ManagerId,
  ManagerMark,
  TEAM,
  useLandingMember,
} from "./landing-desktop";
import { MINUTE, STORY_NOW, still } from "./landing-story";

const HOME_WORDS = "Home";

const SPEAKER = {
  MEMBER: "member",
  MANAGER: "manager",
} as const;

export type Speaker =
  | { readonly kind: typeof SPEAKER.MEMBER }
  | { readonly kind: typeof SPEAKER.MANAGER; readonly manager: ManagerId };

export const MEMBER_SPEAKER: Speaker = { kind: SPEAKER.MEMBER };

export function managerSpeaker(manager: ManagerId): Speaker {
  return { kind: SPEAKER.MANAGER, manager };
}

function personFace(person: LandingPerson): ReactNode {
  return <Avatar name={person.name} src={person.picture} size={AVATAR_SIZE.CARD} decorative />;
}

export function TeamMessage({
  from,
  ago,
  working = false,
  under,
  children,
}: {
  from: Speaker;
  ago: number;
  working?: boolean | undefined;
  under?: ReactNode;
  children: ReactNode;
}): React.JSX.Element {
  const member = useLandingMember();
  const manager = from.kind === SPEAKER.MANAGER ? from.manager : undefined;

  return (
    <ChannelMessage
      avatar={
        manager === undefined ? (
          personFace(member)
        ) : (
          <ManagerMark manager={manager} size={MANAGER_FACE_SIZE.MESSAGE} working={working} />
        )
      }
      name={manager === undefined ? member.name : TEAM[manager].name}
      at={<Time at={STORY_NOW - ago * MINUTE} look={TIME_LOOK.DAY} now={STORY_NOW} hint={false} />}
      under={under}
    >
      {children}
    </ChannelMessage>
  );
}

export function ManagerRef({ manager }: { manager: ManagerId }): React.JSX.Element {
  return (
    <InlineRef
      look={INLINE_REF_LOOK.PILL}
      glyph={<ManagerMark manager={manager} size={MANAGER_FACE_SIZE.WORDS} />}
      label={TEAM[manager].name}
      hint={false}
    />
  );
}

export function TaskRef({
  name,
  status = TASK_STATUS.IN_PROGRESS,
}: {
  name: string;
  status?: TaskStatus | undefined;
}): React.JSX.Element {
  return (
    <InlineRef
      look={INLINE_REF_LOOK.PILL}
      glyph={<TaskStatusMark status={status} />}
      label={name}
      hint={false}
    />
  );
}

export function PullRequestRef({
  number,
  title,
}: {
  number: number;
  title: string;
}): React.JSX.Element {
  const Glyph = PULL_REQUEST_GLYPH[PULL_REQUEST_STATE.OPEN];

  return (
    <InlineRef
      look={INLINE_REF_LOOK.PILL}
      glyph={<Glyph className="ui-landing-pull-request" />}
      label={`#${number} ${title}`}
      name={INLINE_REF_NAME.WHOLE}
      hint={false}
    />
  );
}

type LandingChoice = {
  readonly value: string;
  readonly label: string;
  readonly recommended?: boolean | undefined;
};

function AskPresses({
  options,
  picked,
  held = false,
}: {
  options: readonly LandingChoice[];
  picked: string | null;
  held?: boolean | undefined;
}): React.JSX.Element {
  return (
    <span className="ui-landing-ask-presses">
      {options.map((option) => (
        <Button
          key={option.value}
          variant={BUTTON_VARIANT.OUTLINE}
          size={BUTTON_SIZE.COMPACT}
          badge={option.recommended === true ? RECOMMENDED : undefined}
          pressed={picked === option.value}
          readOnly={held}
          onClick={held ? undefined : still}
        >
          {option.label}
        </Button>
      ))}
    </span>
  );
}

export function ChatComposer({
  label,
  words = "",
  typing = false,
  rows = 1,
  tools = true,
  ready = false,
  children,
}: {
  label: string;
  words?: string | undefined;
  typing?: boolean | undefined;
  rows?: number | undefined;
  tools?: boolean | undefined;
  ready?: boolean | undefined;
  children?: ReactNode;
}): React.JSX.Element {
  const sendable = ready || words.trim() !== "";

  return (
    <ComposerFrame>
      {children === undefined ? null : <div className="ui-landing-ask-choices">{children}</div>}
      <ComposerBody>
        <div className="ui-hero-composer-field">
          <TypingCaret words={words} typing={typing}>
            <TextArea
              label={label}
              value={words}
              placeholder={label}
              look={TEXT_AREA_LOOK.BARE}
              rows={rows}
              onChange={still}
            />
          </TypingCaret>
        </div>
      </ComposerBody>
      <ComposerFoot
        send={{ label: "Send", empty: !sendable, onSend: sendable ? still : undefined }}
        tools={
          <>
            <IconButton icon={<PlusIcon />} label="Attach files" onClick={still} />
            {tools ? (
              <span className="ui-landing-composer-extra">
                <Chip look={CHIP_LOOK.TOOLBAR} onClick={still}>
                  <ChipName>
                    <span className="ui-hero-chip-words">
                      <span className="ui-hero-cloud">
                        <GLYPH.CLOUD />
                      </span>
                      Cloud
                    </span>
                  </ChipName>
                </Chip>
                <IconButton icon={<PlugIcon />} label="Forward a port" onClick={still} />
              </span>
            ) : null}
          </>
        }
        actions={
          <>
            {tools ? (
              <Chip look={CHIP_LOOK.TOOLBAR} chevron onClick={still}>
                <ChipName>
                  Opus 5.6 <span className="ui-hero-effort">Medium</span>
                </ChipName>
              </Chip>
            ) : null}
            <span className="ui-landing-composer-extra">
              <IconButton icon={<MicrophoneIcon />} label="Dictate" onClick={still} />
            </span>
          </>
        }
      />
    </ComposerFrame>
  );
}

const ADD_A_NOTE = "Add a note";

function PhoneNote({ children }: { children: ReactNode }): React.JSX.Element {
  return (
    <ComposerFrame>
      <div className="ui-landing-ask-choices">{children}</div>
      <div className="ui-landing-phone-note">
        <IconButton icon={<PlusIcon />} label="Add files and more" onClick={still} />
        <TextArea
          label={ADD_A_NOTE}
          value=""
          placeholder={ADD_A_NOTE}
          look={TEXT_AREA_LOOK.BARE}
          rows={1}
          onChange={still}
        />
        <span className="ui-landing-phone-note-end">
          <IconButton icon={<MicrophoneIcon />} label="Dictate" onClick={still} />
          <IconButton
            submit={SUBMIT_STATE.READY}
            variant={BUTTON_VARIANT.INK}
            label="Send"
            onClick={still}
          />
        </span>
      </div>
    </ComposerFrame>
  );
}

export function ManagerComposer({
  manager,
  words,
  typing,
}: {
  manager: ManagerId;
  words?: string | undefined;
  typing?: boolean | undefined;
}): React.JSX.Element {
  return <ChatComposer label={managerAsk(TEAM[manager].name)} words={words} typing={typing} />;
}

export type LandingAsk = {
  readonly manager: ManagerId;
  readonly title: string;
  readonly ago: number;
  readonly words: ReactNode;
  readonly options: readonly LandingChoice[];
};

export type LandingNotice = {
  readonly manager: ManagerId;
  readonly title: string;
  readonly ago: number;
  readonly words: ReactNode;
};

export type LandingAskState = {
  readonly ask: LandingAsk;
  readonly picked: string | null;
  readonly answered: boolean;
};

const THREAD_OPEN = { open: true, onToggle: still } as const;

export function ManagerAskCard({
  ask,
  picked,
  answered,
  alone = false,
}: LandingAskState & { alone?: boolean | undefined }): React.JSX.Element {
  return (
    <FeedCard
      place={TEAM[ask.manager].name}
      title={ask.title}
      glyph={<ManagerMark manager={ask.manager} size={MANAGER_FACE_SIZE.WORDS} />}
      onOpenPlace={still}
      fold={alone ? undefined : THREAD_OPEN}
      unread={!answered}
      need={answered ? undefined : FEED_NEED_WORDS[FEED_NEED.ASK]}
    >
      {answered ? null : <NewMessagesRule />}
      <TeamMessage from={managerSpeaker(ask.manager)} ago={ask.ago}>
        <Text>{ask.words}</Text>
      </TeamMessage>
      {answered ? (
        <TeamMessage from={MEMBER_SPEAKER} ago={0}>
          <AskPresses options={ask.options} picked={picked} held />
        </TeamMessage>
      ) : (
        <div className="ui-landing-ask-reply">
          {alone ? (
            <PhoneNote>
              <AskPresses options={ask.options} picked={picked} />
            </PhoneNote>
          ) : (
            <ChatComposer label={ADD_A_NOTE} tools={false} ready={picked !== null}>
              <AskPresses options={ask.options} picked={picked} />
            </ChatComposer>
          )}
        </div>
      )}
    </FeedCard>
  );
}

function NoticeCard({ notice }: { notice: LandingNotice }): React.JSX.Element {
  return (
    <FeedCard
      place={TEAM[notice.manager].name}
      title={notice.title}
      glyph={<ManagerMark manager={notice.manager} size={MANAGER_FACE_SIZE.WORDS} />}
      onOpenPlace={still}
      fold={THREAD_OPEN}
      unread
    >
      <NewMessagesRule />
      <TeamMessage from={managerSpeaker(notice.manager)} ago={notice.ago}>
        <Text>{notice.words}</Text>
      </TeamMessage>
    </FeedCard>
  );
}

const SECTION_OPEN = { open: true, onOpenChange: still } as const;

function FeedSection({
  label,
  count,
  children,
}: {
  label: string;
  count: number;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <GroupHeader
      look={GROUP_LOOK.SECTION}
      label={label}
      count={count === 0 ? undefined : { value: count }}
      fold={SECTION_OPEN}
    >
      <GroupSectionBody>
        <div className="ui-landing-feed-cards">{children}</div>
      </GroupSectionBody>
    </GroupHeader>
  );
}

export function LandingFeed({
  asks,
  notices = [],
}: {
  asks: readonly LandingAskState[];
  notices?: readonly LandingNotice[] | undefined;
}): React.JSX.Element {
  return (
    <div className="ui-landing-feed">
      <FeedSection
        label={INBOX_FEED_WORDS.NEEDS_YOUR_CALL}
        count={asks.filter((each) => !each.answered).length}
      >
        {asks.map((each) => (
          <ManagerAskCard key={each.ask.title} {...each} />
        ))}
      </FeedSection>
      {notices.length === 0 ? null : (
        <FeedSection label={INBOX_FEED_WORDS.NEEDS_YOUR_LOOK} count={notices.length}>
          {notices.map((notice) => (
            <NoticeCard key={notice.title} notice={notice} />
          ))}
        </FeedSection>
      )}
    </div>
  );
}

const INBOX_VIEW = { FOCUS: "focus", FEED: "feed" } as const;

type InboxView = (typeof INBOX_VIEW)[keyof typeof INBOX_VIEW];

const INBOX_VIEWS: readonly ChoiceItem<InboxView>[] = [
  { value: INBOX_VIEW.FOCUS, label: "Focus", icon: <GLYPH.CARD_STACK /> },
  { value: INBOX_VIEW.FEED, label: "Feed", icon: <GLYPH.INBOX /> },
];

export function LandingInboxHead(): React.JSX.Element {
  return (
    <div className="ui-landing-inbox-head">
      <Toolbar
        title="Inbox"
        end={TOOLBAR_INSET.COLUMN}
        actions={
          <>
            <ChoiceBar
              label="Inbox views"
              items={INBOX_VIEWS}
              value={INBOX_VIEW.FEED}
              look={CHOICE_BAR_LOOK.SEGMENTED}
              size={CHOICE_BAR_SIZE.COMPACT}
              onChange={still}
            />
            <span className="ui-landing-inbox-later">
              <Button
                variant={BUTTON_VARIANT.QUIET}
                size={BUTTON_SIZE.COMPACT}
                icon={<GLYPH.TIME />}
                trailing="1"
                onClick={still}
              >
                {LATER_LIST_WORDS.TITLE}
              </Button>
            </span>
          </>
        }
      />
    </div>
  );
}

export function LandingCatchUpHead({ left }: { left: number }): React.JSX.Element {
  return (
    <Toolbar
      look={TOOLBAR_LOOK.PHONE}
      start={TOOLBAR_INSET.COLUMN}
      end={TOOLBAR_INSET.COLUMN}
      lead={<BackButton label={HOME_WORDS} place={HOME_WORDS} keys={undefined} onBack={still} />}
      title={catchUpLeftWords(left)}
      actions={<MoreButton thing={CATCH_UP_WORDS.TITLE} onClick={still} />}
    />
  );
}

const MANAGER_VIEWS: readonly ChoiceItem<ManagerView>[] = [
  {
    value: MANAGER_VIEW.MESSAGES,
    label: MANAGER_VIEW_WORDS[MANAGER_VIEW.MESSAGES],
    icon: <MessageSquareIcon />,
  },
  { value: MANAGER_VIEW.INBOX, label: MANAGER_VIEW_WORDS[MANAGER_VIEW.INBOX], icon: <InboxIcon /> },
  {
    value: MANAGER_VIEW.CHAT_PINS,
    label: MANAGER_VIEW_WORDS[MANAGER_VIEW.CHAT_PINS],
    icon: <GLYPH.PIN />,
  },
  {
    value: MANAGER_VIEW.OVERVIEW,
    label: MANAGER_VIEW_WORDS[MANAGER_VIEW.OVERVIEW],
    icon: <CircleDashedIcon />,
  },
];

export interface ManagerHolds {
  readonly open: number;
  readonly pinned: number;
}

const HOLDS_NOTHING: ManagerHolds = { open: 0, pinned: 0 };

function managerTabs(holds: ManagerHolds): readonly ChoiceItem<ManagerView>[] {
  const inbox = holds.open > 0;
  const pinned = holds.pinned > 0;

  const shown = managerViewsShown({
    view: MANAGER_VIEW.MESSAGES,
    inbox,
    pinned,
    overview: inbox || pinned,
  });

  return MANAGER_VIEWS.flatMap((view) => {
    if (!shown.includes(view.value)) return [];

    if (view.value === MANAGER_VIEW.INBOX) return [{ ...view, count: String(holds.open) }];

    if (view.value === MANAGER_VIEW.CHAT_PINS) return [{ ...view, count: String(holds.pinned) }];

    return [view];
  });
}

export function ManagerPageHead({
  manager,
  holds = HOLDS_NOTHING,
}: {
  manager: ManagerId;
  holds?: ManagerHolds | undefined;
}): React.JSX.Element {
  return (
    <div className="ui-landing-manager-head">
      <Toolbar
        lead={<ManagerMark manager={manager} />}
        title={TEAM[manager].name}
        tag={
          manager === MANAGER.CHIEF ? (
            <>
              <span className="ui-landing-head-extra">
                <ToolbarBadge icon={<GLYPH.PRIVATE_CHANNEL />}>
                  {MANAGER_SHARING_WORDS.ONLY_YOU}
                </ToolbarBadge>
              </span>
              <span className="ui-landing-head-narrow">
                <PrivateMark label={MANAGER_SHARING_WORDS.ONLY_YOU} />
              </span>
            </>
          ) : undefined
        }
        actions={
          <>
            <CallButton onPress={still} />
            <MoreButton thing="Manager" onClick={still} />
          </>
        }
      />
      <div className="ui-landing-manager-tabs">
        <ChoiceBar
          label={MANAGER_VIEW_WORDS.LABEL}
          items={managerTabs(holds)}
          value={MANAGER_VIEW.MESSAGES}
          look={CHOICE_BAR_LOOK.UNDERLINE}
          onChange={still}
        />
      </div>
    </div>
  );
}
