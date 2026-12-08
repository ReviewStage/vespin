import { AUTOMATION_TRIGGER } from "@repo/features/automation-wire";
import { RESOLVE } from "@repo/features/inbox-ask-words";
import { FEED_NEED, FEED_NEED_WORDS, INBOX_FEED_WORDS } from "@repo/features/inbox-feed-model";
import { INBOX_SETTLED_STANDING } from "@repo/features/inbox-list-model";
import { MODEL_PROVIDER } from "@repo/features/models-wire";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { TASK_STATUS } from "@repo/features/task-wire";
import { THEME } from "@repo/settings";
import { type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { cssCustomProperties } from "../../css.js";
import { GLYPH, ICON_SIZE, InboxIcon, ListTodoIcon, SendIcon, ZapIcon } from "../../icons/icons.js";
import {
  ComposeIcon,
  MicrophoneIcon,
  PlayIcon,
  PlusIcon,
  SearchIcon,
  SidebarIcon,
} from "../../icons/lucide-glyphs.js";
import { FiringGlyph } from "../../marks/firing-glyph.js";
import { HarnessMark } from "../../marks/harness-mark.js";
import { ProductMark } from "../../marks/product-mark.js";
import { MARK_PROVIDER, PROVIDER_MARK_SIZE, ProviderMark } from "../../marks/provider-mark.js";
import { PROFILE, surfaceAttributes } from "../../tokens/surface.js";
import { AVATAR_OUTLINE, AVATAR_SIZE, Avatar } from "../avatar/avatar.js";
import { Badge } from "../badge/badge.js";
import { BarItem, BarItems } from "../bar-item/bar-item.js";
import { BUTTON_VARIANT, Button, IconButton } from "../button/button.js";
import { CARD_LOOK, Card } from "../card/card.js";
import { CHIP_LOOK, CHIP_WIDTH, Chip, ChipName } from "../chip/chip.js";
import { CountParts, linesCount } from "../choice/count-part.js";
import { CHOICE_LOOK, CHOICE_SELECT, ChoiceList } from "../choice-list/choice-list.js";
import { CODE_CARD_TITLE, CodeCard } from "../code-card/code-card.js";
import { Comment } from "../comment/comment.js";
import { ComposerBody } from "../composer-frame/composer-body.js";
import { ComposerFoot } from "../composer-frame/composer-foot.js";
import { ComposerFrame } from "../composer-frame/composer-frame.js";
import { Disclosure, DisclosureBody, DisclosureSummary } from "../disclosure/disclosure.js";
import { FeedCard } from "../feed-card/feed-card.js";
import { FoldingButton } from "../folding-button/folding-button.js";
import { GlyphSlot } from "../glyph-slot/glyph-slot.js";
import { GROUP_LOOK, GroupHeader } from "../group-header/group-header.js";
import { INLINE_REF_LOOK, InlineRef, type InlineRefLook } from "../inline-ref/inline-ref.js";
import type { InlineRefFit } from "../inline-ref/inline-ref-fit.js";
import { LineRow } from "../line-button/line-button.js";
import { LIST_ROW_META, LIST_VARIANT, List, ListRow } from "../list-row/list-row.js";
import { ChannelMessage } from "../message/channel-message.js";
import { MessageFrame } from "../message/message.js";
import { MessageHead } from "../message/message-head.js";
import { MoreButton } from "../more-button/more-button.js";
import { NOTE_LINE_LOOK, NoteLine } from "../note-line/note-line.js";
import { SettingsRow } from "../settings-row/settings-row.js";
import { SETTINGS_SECTION_FRAME, SettingsSection } from "../settings-section/settings-section.js";
import { Switch } from "../switch/switch.js";
import { TABS_GROUND, Tab, Tabs } from "../tabs/tabs.js";
import { TEXT_ELEMENT, TEXT_TONE, Text } from "../text/text.js";
import { TEXT_VARIANT } from "../text/text-role.js";
import { TEXT_AREA_LOOK, TextArea } from "../text-field/text-field.js";
import { TIME_LOOK, Time } from "../time/time.js";
import { Toolbar } from "../toolbar/toolbar.js";
import { TOOLBAR_INSET, TOOLBAR_LOOK } from "../toolbar/toolbar-frame.js";
import { WorkingMark } from "../working-mark/working-mark.js";
import { TypingCaret } from "./landing-caret.js";
import {
  agentFace,
  CHIEF_OF_STAFF,
  DESKTOP_PLACE,
  DesktopSidebar,
  type LandingPerson,
  REPOSITORY,
  SidePanelToggle,
  useLandingMember,
  useLandingTeammate,
} from "./landing-desktop.js";
import { LandingPhone, LandingWindow } from "./landing-devices.js";
import { heldStill } from "./landing-paint.js";
import { DemoPointer, usePointer } from "./landing-pointer.js";
import { MINUTE, STORY_NOW, still, useStory, useTimeline, useTyping } from "./landing-story.js";

const BEAT = { AGENTS: 1800, RUNS: 1700, STARTS: 1600 } as const;

const AGENTS_STORY = { STEPS: 9, LAST: 6, TURN: 8 } as const;

export const LANDING_SCENE = {
  INBOX: "inbox",
  AGENTS: "agents",
  AUTOMATIONS: "automations",
  DEVICES: "devices",
  KEYS: "keys",
  STARTS: "starts",
} as const;

export type LandingScene = (typeof LANDING_SCENE)[keyof typeof LANDING_SCENE];

const DESKTOP_SURFACE = surfaceAttributes(PROFILE.DESKTOP, THEME.DARK);

function AgentPill({
  name,
  look = INLINE_REF_LOOK.PILL,
  fit,
}: {
  name: string;
  look?: InlineRefLook;
  fit?: InlineRefFit | undefined;
}): React.JSX.Element {
  return (
    <InlineRef
      look={look}
      fit={fit}
      glyph={agentFace(name, AVATAR_SIZE.INLINE)}
      label={name}
      hint={false}
    />
  );
}

function DesktopWindow({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <LandingWindow label={label}>
      <div className="ui-landing-desktop" {...DESKTOP_SURFACE}>
        {children}
      </div>
    </LandingWindow>
  );
}

const QUESTION = {
  TITLE: "Who can withdraw an invite?",
  AGENT: "Invite emails",
  WORDS:
    "An invite is a pending membership row, so withdrawing one deletes it. The description leaves open who may.",
  OPTIONS: [
    {
      value: "sender",
      label: "The member who sent it",
      detail: "Admins can't touch someone else's invite.",
    },
    { value: "admin", label: "Any admin", detail: "Senders wait on an admin to take one back." },
    {
      value: "both",
      label: "Both",
      detail: "The sender, or any admin of the workspace.",
      badge: "Recommended",
    },
  ],
  PICK: "both",
  NOTE: "Log who withdrew it.",
} as const;

const MIGRATION = {
  TITLE: "Run the memberships migration on preview?",
  AGENT: "Invite emails",
  WORDS:
    "The pending memberships table is ready. Should I run the migration on the preview database so the accept page can be tried there?",
  OPTIONS: [
    { value: "approve", label: "Approve", badge: "Recommended" },
    { value: "decline", label: "Decline" },
  ],
} as const;

export type LandingAskOption = {
  readonly value: string;
  readonly label: string;
  readonly detail?: string;
  readonly badge?: string;
};

export type LandingAsk = {
  readonly agent: string;
  readonly title: string;
  readonly words: string;
  readonly ago: number;
  readonly options: readonly LandingAskOption[];
};

export type LandingAnswer = {
  readonly pick: string | null;
  readonly note: string;
  readonly typing?: boolean | undefined;
  readonly sent: boolean;
};

const ASKED: LandingAsk = {
  agent: QUESTION.AGENT,
  title: QUESTION.TITLE,
  words: QUESTION.WORDS,
  ago: 1,
  options: QUESTION.OPTIONS,
};

const MIGRATION_ASK: LandingAsk = {
  agent: MIGRATION.AGENT,
  title: MIGRATION.TITLE,
  words: MIGRATION.WORDS,
  ago: 40,
  options: MIGRATION.OPTIONS,
};

const UNANSWERED: LandingAnswer = { pick: null, note: "", sent: false };

function AskChoices({
  options,
  pick,
  readOnly,
}: {
  options: readonly LandingAskOption[];
  pick: string | null;
  readOnly: boolean;
}): React.JSX.Element {
  const pills = options.every((option) => option.detail === undefined);

  return (
    <ChoiceList
      legend="Options"
      options={options}
      value={pick === null ? [] : [pick]}
      select={CHOICE_SELECT.ONE}
      look={pills ? CHOICE_LOOK.PILL : CHOICE_LOOK.MARKED}
      numbered={!readOnly && !pills}
      readOnly={readOnly}
      onChange={still}
    />
  );
}

function ComposerField({
  label,
  placeholder,
  words = "",
  typing = false,
}: {
  label: string;
  placeholder: string;
  words?: string | undefined;
  typing?: boolean | undefined;
}): React.JSX.Element {
  return (
    <ComposerBody>
      <div className="ui-landing-composer-field">
        <TypingCaret words={words} typing={typing}>
          <TextArea
            label={label}
            value={words}
            placeholder={placeholder}
            look={TEXT_AREA_LOOK.BARE}
            rows={1}
            onChange={still}
          />
        </TypingCaret>
      </div>
    </ComposerBody>
  );
}

function ReplyComposer({
  placeholder,
  words,
  sendable,
  typing,
  children,
}: {
  placeholder: string;
  words?: string | undefined;
  sendable: boolean;
  typing?: boolean | undefined;
  children?: ReactNode;
}): React.JSX.Element {
  return (
    <ComposerFrame>
      {children}
      <ComposerField label={placeholder} placeholder={placeholder} words={words} typing={typing} />
      <ComposerFoot
        send={{ label: "Send", empty: !sendable }}
        tools={<IconButton icon={<PlusIcon />} label="Attach files" onClick={still} />}
        actions={<IconButton icon={<MicrophoneIcon />} label="Dictate" onClick={still} />}
      />
    </ComposerFrame>
  );
}

function MessageTime({ ago }: { ago: number }): React.JSX.Element {
  return <Time at={STORY_NOW - ago * MINUTE} now={STORY_NOW} look={TIME_LOOK.DAY} />;
}

export function AskFeedCard({
  ask,
  answer = UNANSWERED,
}: {
  ask: LandingAsk;
  answer?: LandingAnswer | undefined;
}): React.JSX.Element {
  const member = useLandingMember();

  return (
    <FeedCard
      place={ask.agent}
      glyph={agentFace(ask.agent, AVATAR_SIZE.INLINE)}
      title={ask.title}
      onOpenPlace={still}
      unread={!answer.sent}
      need={answer.sent ? undefined : FEED_NEED_WORDS[FEED_NEED.ASK]}
      standing={
        answer.sent
          ? {
              status: TASK_STATUS.DONE,
              label: INBOX_SETTLED_STANDING.ANSWERED,
              settled: INBOX_SETTLED_STANDING.ANSWERED,
            }
          : { status: TASK_STATUS.TODO, label: RESOLVE, press: { onPress: still } }
      }
    >
      <ChannelMessage
        avatar={agentFace(ask.agent, AVATAR_SIZE.CARD)}
        name={ask.agent}
        at={<MessageTime ago={ask.ago} />}
      >
        {ask.words}
      </ChannelMessage>
      {answer.sent ? (
        <div className="ui-landing-enter">
          <ChannelMessage
            avatar={
              <Avatar name={member.name} src={member.picture} size={AVATAR_SIZE.CARD} decorative />
            }
            name={member.name}
            at={<MessageTime ago={0} />}
          >
            <AskChoices options={ask.options} pick={answer.pick} readOnly />
            {answer.note === "" ? null : <p>{answer.note}</p>}
          </ChannelMessage>
        </div>
      ) : (
        <ReplyComposer
          placeholder="Add a note"
          words={answer.note}
          sendable={answer.pick !== null}
          typing={answer.typing}
        >
          <div className="ui-landing-draft-ask">
            <AskChoices options={ask.options} pick={answer.pick} readOnly={false} />
          </div>
        </ReplyComposer>
      )}
    </FeedCard>
  );
}

export function InboxFeed({
  asks,
}: {
  asks: readonly { readonly ask: LandingAsk; readonly answer?: LandingAnswer }[];
}): React.JSX.Element {
  const waiting = asks.filter((each) => each.answer?.sent !== true).length;

  return (
    <div className="ui-landing-feed">
      <GroupHeader
        look={GROUP_LOOK.SECTION}
        label={INBOX_FEED_WORDS.NEEDS_YOU}
        count={waiting === 0 ? undefined : { value: waiting }}
        fold={{ defaultOpen: true }}
      >
        <div className="ui-landing-feed-cards">
          {asks.map((each) => (
            <AskFeedCard key={each.ask.title} ask={each.ask} answer={each.answer} />
          ))}
        </div>
      </GroupHeader>
    </div>
  );
}

function InboxPage(): React.JSX.Element {
  return (
    <div className="ui-landing-app">
      <DesktopSidebar place={DESKTOP_PLACE.INBOX} />
      <div className="ui-landing-main ui-landing-inbox">
        <Toolbar title="Inbox" end={TOOLBAR_INSET.COLUMN} />
        <div className="ui-landing-sheet-start">
          <InboxFeed asks={[{ ask: ASKED }, { ask: MIGRATION_ASK }]} />
        </div>
      </div>
      <SidePanelToggle />
    </div>
  );
}

function ColumnCard({
  bar,
  aside = false,
  children,
}: {
  bar: ReactNode;
  aside?: boolean;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <div className="ui-landing-card" data-aside={aside}>
      {bar}
      <div className="ui-landing-card-sheet">{children}</div>
    </div>
  );
}

const INBOX_BEAT = {
  FEED: 0,
  ARRIVE: 1,
  AIM_PICK: 2,
  PICK: 3,
  AIM_NOTE: 4,
  TYPE: 5,
  AIM_SEND: 6,
  SEND: 7,
  SENT: 8,
  HOLD: 9,
} as const;

const INBOX_DURATIONS: readonly number[] = [900, 1000, 700, 450, 700, 1100, 700, 350, 1400, 1400];

const AIM_TARGET = new Map<number, string | null>([
  [INBOX_BEAT.FEED, null],
  [INBOX_BEAT.AIM_PICK, `.ui-landing-feed [data-value="${QUESTION.PICK}"]`],
  [INBOX_BEAT.AIM_NOTE, ".ui-landing-feed textarea"],
  [INBOX_BEAT.AIM_SEND, '.ui-landing-feed button[aria-label="Send"]'],
  [INBOX_BEAT.SENT, null],
]);

const INBOX_PRESSES: ReadonlySet<number> = new Set([
  INBOX_BEAT.PICK,
  INBOX_BEAT.TYPE,
  INBOX_BEAT.SEND,
]);

function inboxAim(beat: number): string | null {
  for (let at = beat; at >= 0; at -= 1) {
    const aim = AIM_TARGET.get(at);

    if (aim !== undefined) return aim;
  }

  return null;
}

function InboxScene(): React.JSX.Element {
  const ref = useRef<HTMLDivElement>(null);
  const beat = useTimeline(ref, INBOX_DURATIONS);
  const point = usePointer(ref, inboxAim(beat), beat);
  const note = useTyping(QUESTION.NOTE, beat === INBOX_BEAT.TYPE, beat > INBOX_BEAT.TYPE);

  const answer: LandingAnswer = {
    pick: beat >= INBOX_BEAT.PICK ? QUESTION.PICK : null,
    note,
    typing: beat === INBOX_BEAT.TYPE,
    sent: beat >= INBOX_BEAT.SENT,
  };

  const asks =
    beat >= INBOX_BEAT.ARRIVE
      ? [{ ask: ASKED, answer }, { ask: MIGRATION_ASK }]
      : [{ ask: MIGRATION_ASK }];

  return (
    <div
      ref={ref}
      className="ui-landing-scene ui-landing-closeup"
      role="img"
      aria-label="The Inbox: a question arrives, is answered in place, and settled"
      {...DESKTOP_SURFACE}
    >
      <div className="ui-landing-closeup-cards" inert>
        <ColumnCard bar={<Toolbar start={TOOLBAR_INSET.COLUMN} title="Inbox" />}>
          <InboxFeed asks={asks} />
        </ColumnCard>
      </div>
      <DemoPointer point={point} pressed={INBOX_PRESSES.has(beat)} />
    </div>
  );
}

function CallRow({
  icon,
  verb,
  to,
  words,
}: {
  icon: ReactNode;
  verb: string;
  to: ReactNode;
  words?: string;
}): React.JSX.Element {
  return (
    <div className="ui-landing-call ui-landing-enter">
      <LineRow>
        <GlyphSlot size={ICON_SIZE.MEDIUM}>{icon}</GlyphSlot>
        <span className="ui-landing-call-words">
          <span className="ui-landing-call-verb">{verb}</span>
          {to}
          {words === undefined ? null : <span className="ui-landing-call-subject">{words}</span>}
        </span>
      </LineRow>
    </div>
  );
}

function ReceivedMessage({ sender, words }: { sender: string; words: string }): React.JSX.Element {
  return (
    <MessageFrame className="ui-landing-received ui-landing-enter">
      <MessageHead sender={<AgentPill name={sender} look={INLINE_REF_LOOK.WASH} />} />
      <div className="ui-landing-bubble">
        <Text>{words}</Text>
      </div>
    </MessageFrame>
  );
}

function PersonPill({
  person,
  look = INLINE_REF_LOOK.PILL,
}: {
  person: LandingPerson;
  look?: InlineRefLook;
}): React.JSX.Element {
  return (
    <InlineRef
      look={look}
      glyph={
        <Avatar name={person.name} src={person.picture} size={AVATAR_SIZE.INLINE} decorative />
      }
      label={person.name}
      hint={false}
    />
  );
}

function SentMessage({ children }: { children: ReactNode }): React.JSX.Element {
  return (
    <MessageFrame className="ui-landing-sent ui-landing-enter">
      <div className="ui-landing-bubble">
        <Text>{children}</Text>
      </div>
    </MessageFrame>
  );
}

function TeammateMessage({
  person,
  words,
}: {
  person: LandingPerson;
  words: string;
}): React.JSX.Element {
  return (
    <MessageFrame className="ui-landing-received ui-landing-enter">
      <MessageHead sender={<PersonPill person={person} look={INLINE_REF_LOOK.WASH} />} />
      <div className="ui-landing-bubble">
        <Text>{words}</Text>
      </div>
    </MessageFrame>
  );
}

const ACCEPT_PAGE = "Accept page";
const INVITE_EMAILS = "Invite emails";

function TaskTabs({ step }: { step: number }): React.JSX.Element {
  return (
    <span className="ui-landing-tabs">
      <Tabs label="Task" ground={TABS_GROUND.FRAME}>
        <Tab icon={<WorkingMark />} label={INVITE_EMAILS} selected onSelect={still} />
        {step >= 1 ? (
          <Tab
            icon={step >= 4 ? <HarnessMark provider={MODEL_PROVIDER.ANTHROPIC} /> : <WorkingMark />}
            label={ACCEPT_PAGE}
            selected={false}
            onSelect={still}
          />
        ) : null}
      </Tabs>
      <IconButton icon={<PlusIcon />} label="Open a tab" onClick={still} />
    </span>
  );
}

function AgentLog({ step }: { step: number }): React.JSX.Element {
  const teammate = useLandingTeammate();
  const calls = step >= 3 ? 3 : step >= 1 ? 2 : 1;

  return (
    <div className="ui-landing-log">
      <MessageFrame>
        <Text>
          The emails link to the accept page, which isn't built yet, so I'll start an agent on the
          page and wire the emails meanwhile.
        </Text>
      </MessageFrame>
      <Disclosure defaultOpen>
        <DisclosureSummary>{calls === 1 ? "1 tool call" : `${calls} tool calls`}</DisclosureSummary>
        <DisclosureBody>
          <CallRow
            icon={<GLYPH.FILE />}
            verb="Read"
            to={<span className="ui-landing-call-subject">description.md</span>}
          />
          {step >= 1 ? (
            <CallRow
              icon={<PlayIcon />}
              verb="Started an agent"
              to={<AgentPill name={ACCEPT_PAGE} />}
            />
          ) : null}
          {step >= 3 ? (
            <CallRow
              icon={<SendIcon />}
              verb="Messaged"
              to={<AgentPill name={ACCEPT_PAGE} />}
              words="Link the email to /invites/:token."
            />
          ) : null}
        </DisclosureBody>
      </Disclosure>
      {step >= 2 ? (
        <ReceivedMessage
          sender={ACCEPT_PAGE}
          words="The token column is in, and the page is at /invites/:token."
        />
      ) : null}
      {step >= 4 ? (
        <ReceivedMessage sender={ACCEPT_PAGE} words="#216 is ready for review." />
      ) : null}
      {step >= 5 ? (
        <SentMessage>
          <PersonPill person={teammate} /> can you review #216?
        </SentMessage>
      ) : null}
      {step >= 6 ? <TeammateMessage person={teammate} words="Looks good. Merging it now." /> : null}
      <NoteLine look={NOTE_LINE_LOOK.INSET}>
        <span className="ui-landing-working">
          Working…
          <Time at={STORY_NOW - 14 * MINUTE} now={STORY_NOW} look={TIME_LOOK.DURATION} />
        </span>
      </NoteLine>
    </div>
  );
}

export function PullRequestCard({
  title,
  added,
  removed,
}: {
  title: string;
  added: number;
  removed: number;
}): React.JSX.Element {
  return (
    <List label="Pull request" variant={LIST_VARIANT.CARD}>
      <ListRow
        leading={
          <span className="ui-landing-pull-request">
            <GLYPH.PULL_REQUEST />
          </span>
        }
        title={title}
        meta={
          <span className="ui-landing-row-marks">
            <CountParts parts={linesCount(added, removed)} />
          </span>
        }
        onPress={still}
      />
    </List>
  );
}

function LogCard({ step, turning }: { step: number; turning: boolean }): React.JSX.Element {
  const reel = useRef<HTMLDivElement>(null);
  const [by, setBy] = useState(0);

  useLayoutEffect(() => {
    const opening = reel.current?.lastElementChild;

    setBy(turning && opening instanceof HTMLElement ? opening.offsetTop : 0);
  }, [turning]);

  return (
    <ColumnCard
      bar={
        <Toolbar
          start={TOOLBAR_INSET.COLUMN}
          look={TOOLBAR_LOOK.TABS}
          title={<TaskTabs step={turning ? 0 : step} />}
          actions={<MoreButton thing="agent" onClick={still} />}
        />
      }
    >
      <div className="ui-landing-log-sheet">
        <div className="ui-landing-log-turn">
          <div
            ref={reel}
            className="ui-landing-log-reel"
            data-turning={(turning && by > 0) || undefined}
            style={cssCustomProperties({ "--ui-landing-turn-by": `${String(by)}px` })}
          >
            {turning ? <AgentLog key="finished" step={AGENTS_STORY.LAST} /> : null}
            <AgentLog key="on-show" step={turning ? 0 : step} />
          </div>
        </div>
      </div>
    </ColumnCard>
  );
}

function AgentsScene(): React.JSX.Element {
  const ref = useRef<HTMLDivElement>(null);
  const played = useStory(ref, AGENTS_STORY.STEPS, BEAT.AGENTS);
  const step = Math.min(played, AGENTS_STORY.LAST);
  const turning = played === AGENTS_STORY.TURN && !heldStill();

  return (
    <div
      ref={ref}
      className="ui-landing-scene ui-landing-closeup"
      role="img"
      aria-label="A task's agent starting another agent, the two trading messages, and a teammate brought in to review"
      {...DESKTOP_SURFACE}
    >
      <div className="ui-landing-closeup-cards" inert>
        <LogCard step={step} turning={turning} />
      </div>
    </div>
  );
}

type Run = {
  readonly id: string;
  readonly ago: number;
  readonly title: string;
  readonly line: string;
};

const RUNS: readonly Run[] = [
  { id: "231", ago: 60 * 24, title: "Quarantine the billing export test", line: "Finished" },
  { id: "228", ago: 60 * 48, title: "Retry the usage alert webhook once", line: "Finished" },
  { id: "224", ago: 60 * 72, title: "Scheduled run", line: "Nothing flaky found" },
];

const SCHEDULE = {
  kind: AUTOMATION_TRIGGER.SCHEDULE,
  cron: "0 2 * * 1-5",
  timezone: "Europe/London",
} as const;

function FieldChip({ children }: { children: ReactNode }): React.JSX.Element {
  return (
    <Chip look={CHIP_LOOK.FIELD} width={CHIP_WIDTH.MIN_FIELD} chevron onClick={still}>
      <ChipName>{children}</ChipName>
    </Chip>
  );
}

function AutomationBar(): React.JSX.Element {
  return (
    <div className="ui-landing-automation-bar">
      <Toolbar
        title={
          <span className="ui-landing-crumb">
            <ZapIcon />
            Automations
          </span>
        }
        actions={
          <>
            <Text as={TEXT_ELEMENT.SPAN} variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
              Saved
            </Text>
            <FoldingButton
              label="Run now"
              icon={<PlayIcon />}
              variant={BUTTON_VARIANT.OUTLINE}
              onClick={still}
            />
            <Button variant={BUTTON_VARIANT.PRIMARY} disabled onClick={still}>
              Save
            </Button>
            <Switch checked label="Turn off Nightly flaky-test sweep" onChange={still} />
            <MoreButton thing="Automation" onClick={still} />
          </>
        }
      />
    </div>
  );
}

function AutomationSettings(): React.JSX.Element {
  return (
    <div className="ui-landing-automation-page">
      <div className="ui-landing-automation-title">
        <Avatar
          name="Nightly flaky-test sweep"
          outline={AVATAR_OUTLINE.SQUARE}
          size={AVATAR_SIZE.PAGE}
          glyph={<FiringGlyph of={SCHEDULE} />}
          decorative
        />
        <Text variant={TEXT_VARIANT.TITLE} as={TEXT_ELEMENT.H2}>
          Nightly flaky-test sweep
        </Text>
      </div>
      <SettingsSection title="Trigger">
        <SettingsRow label="Type" description="Every weekday at 2:00 AM, Europe/London">
          {() => <FieldChip>Schedule</FieldChip>}
        </SettingsRow>
      </SettingsSection>
      <SettingsSection title="Prompt" frame={SETTINGS_SECTION_FRAME.NONE}>
        <TextArea
          label="Prompt"
          value="Run the suite three times. Quarantine any test that fails once and passes twice, and open a pull request with the fix you'd make."
          rows={3}
          onChange={still}
        />
      </SettingsSection>
      <SettingsSection title="Where it runs">
        <SettingsRow label="Repository">{() => <FieldChip>{REPOSITORY}</FieldChip>}</SettingsRow>
        <SettingsRow label="Model">
          {() => (
            <FieldChip>
              Opus 5.5 <span className="ui-landing-effort">High</span>
            </FieldChip>
          )}
        </SettingsRow>
      </SettingsSection>
    </div>
  );
}

function AutomationRuns({ step }: { step: number }): React.JSX.Element {
  const working = step >= 1 && step < 3;

  const latest: Run = {
    id: "236",
    ago: 0,
    title: step >= 3 ? "Wait for the invite email in the accept test" : "Scheduled run",
    line: "Finished",
  };

  const runs = step >= 1 ? [latest, ...RUNS] : RUNS;

  return (
    <aside className="ui-landing-runs">
      <Text as={TEXT_ELEMENT.H2} variant={TEXT_VARIANT.SECTION} tone={TEXT_TONE.MUTED}>
        Runs
      </Text>
      <List label="Runs">
        {runs.map((run) => {
          const running = run.id === latest.id && working;

          return (
            <ListRow
              key={run.id}
              leading={
                <Avatar
                  name={run.title}
                  outline={AVATAR_OUTLINE.SQUARE}
                  size={AVATAR_SIZE.ROW}
                  glyph={running ? <WorkingMark /> : <FiringGlyph of={SCHEDULE} />}
                  decorative
                />
              }
              title={run.title}
              description={running ? "Working" : run.line}
              meta={<Time at={STORY_NOW - run.ago * MINUTE} now={STORY_NOW} hint={false} />}
              metaAt={LIST_ROW_META.TITLE}
              onPress={still}
            />
          );
        })}
      </List>
    </aside>
  );
}

function AutomationPage({ step }: { step: number }): React.JSX.Element {
  return (
    <div className="ui-landing-app ui-landing-app-folded">
      <div className="ui-landing-main ui-landing-automation">
        <AutomationBar />
        <div className="ui-landing-automation-sheet">
          <AutomationSettings />
          <AutomationRuns step={step} />
        </div>
      </div>
      <span className="ui-landing-title-bar-folded">
        <IconButton icon={<SidebarIcon />} label="Show sidebar" onClick={still} />
        <IconButton icon={<ComposeIcon />} label="New task" onClick={still} />
      </span>
      <SidePanelToggle />
    </div>
  );
}

function AutomationsScene(): React.JSX.Element {
  const ref = useRef<HTMLDivElement>(null);
  const step = useStory(ref, 5, BEAT.RUNS);

  return (
    <div ref={ref} className="ui-landing-scene">
      <DesktopWindow label="An automation's page, a scheduled run firing and finishing">
        <AutomationPage step={step} />
      </DesktopWindow>
    </div>
  );
}

function PhoneInbox(): React.JSX.Element {
  const member = useLandingMember();

  return (
    <div className="ui-landing-phone-app">
      <Toolbar
        look={TOOLBAR_LOOK.PHONE}
        start={TOOLBAR_INSET.COLUMN}
        end={TOOLBAR_INSET.COLUMN}
        lead={<Avatar name={member.name} src={member.picture} size={AVATAR_SIZE.ROW} decorative />}
        title={
          <Text as={TEXT_ELEMENT.H1} variant={TEXT_VARIANT.TOOLBAR_TITLE}>
            Inbox
          </Text>
        }
      />
      <div className="ui-landing-phone-feed">
        <InboxFeed asks={[{ ask: ASKED }, { ask: MIGRATION_ASK }]} />
      </div>
      <nav className="ui-landing-phone-places" aria-label="Places">
        <BarItems>
          <BarItem icon={<GLYPH.MANAGER />} label={CHIEF_OF_STAFF} onPress={still}>
            Chief
          </BarItem>
          <BarItem icon={<InboxIcon />} current count={{ value: 2 }} onPress={still}>
            Inbox
          </BarItem>
          <BarItem icon={<ListTodoIcon />} onPress={still}>
            Tasks
          </BarItem>
          <BarItem icon={<ZapIcon />} onPress={still}>
            Automations
          </BarItem>
          <BarItem icon={<SearchIcon />} onPress={still}>
            Search
          </BarItem>
        </BarItems>
      </nav>
    </div>
  );
}

function DevicesScene(): React.JSX.Element {
  return (
    <div className="ui-landing-scene ui-landing-devices">
      <div className="ui-landing-devices-window">
        <DesktopWindow label="The Inbox in the Mac app">
          <InboxPage />
        </DesktopWindow>
      </div>
      <div className="ui-landing-devices-phone">
        <LandingPhone label="The same Inbox on a phone">
          <PhoneInbox />
        </LandingPhone>
      </div>
    </div>
  );
}

const KEY_GRID = { COLUMNS: 7, ROWS: 3 } as const;

const KEY_HUB = KEY_GRID.COLUMNS + Math.floor(KEY_GRID.COLUMNS / 2);

const KEY_TILES: readonly number[] = Array.from(
  { length: KEY_GRID.COLUMNS * KEY_GRID.ROWS },
  (_, place) => place,
);

function KeysScene(): React.JSX.Element {
  const marks = new Map<number, ReactNode>([
    [KEY_HUB - 1, <HarnessMark key="claude" provider={MODEL_PROVIDER.ANTHROPIC} />],
    [KEY_HUB, <ProductMark key="vespin" inherit />],
    [KEY_HUB + 1, <HarnessMark key="codex" provider={MODEL_PROVIDER.OPENAI} />],
    [KEY_HUB + KEY_GRID.COLUMNS, <HarnessMark key="gemini" provider={MODEL_PROVIDER.GOOGLE} />],
  ]);

  return (
    <div
      className="ui-landing-scene ui-landing-keys"
      role="img"
      aria-label={`Claude's and OpenAI's marks lit either side of ${PRODUCT_NAME}'s, and Gemini's under it`}
      {...DESKTOP_SURFACE}
    >
      <div className="ui-landing-key-grid" inert>
        {KEY_TILES.map((tile) => (
          <span
            key={tile}
            className="ui-landing-key-tile"
            data-lit={marks.has(tile) || undefined}
            data-hub={tile === KEY_HUB || undefined}
          >
            {marks.get(tile)}
          </span>
        ))}
      </div>
    </div>
  );
}

const STARTS_STORY = { STEPS: 6, LAST: 4, TURN: 5 } as const;

const START = {
  CHANNEL: "#eng-web",
  ASK: "the invite link 404s on staging, can you fix it?",
  REPOSITORY: "acme/relay",
  COMMAND: 'vespin task create "Invite link" -F bug.md --start',
  ANSWER: [
    "Created ACME-58 Invite link in acme/relay.",
    "Started agent 4f1c9a2e on claude-opus-5-5 (high).",
  ],
  REPLY: "The link was built from the production host. Fixed in acme/relay#412.",
} as const;

const STATUS_REACTION = { WORKING: "👀", MERGED: "✅" } as const;

function stillCopy(): Promise<void> {
  return Promise.resolve();
}

function StartsPart({
  shown,
  children,
}: {
  shown: boolean;
  children: ReactNode;
}): React.JSX.Element {
  return <div className={shown ? "ui-landing-enter" : "ui-landing-starts-held"}>{children}</div>;
}

function SlackThread({ step }: { step: number }): React.JSX.Element {
  const member = useLandingMember();
  const reaction = step >= 3 ? STATUS_REACTION.MERGED : STATUS_REACTION.WORKING;

  return (
    <Card look={CARD_LOOK.SURFACE}>
      <div className="ui-landing-starts-cards">
        <span className="ui-landing-crumb">
          <ProviderMark provider={MARK_PROVIDER.SLACK} size={PROVIDER_MARK_SIZE.ICON} />
          {START.CHANNEL}
        </span>
        <Comment author={member} at={STORY_NOW - MINUTE} now={STORY_NOW}>
          <Text>
            <InlineRef look={INLINE_REF_LOOK.PILL} label={`@${PRODUCT_NAME}`} hint={false} />{" "}
            {START.ASK}
          </Text>
          <StartsPart key={reaction} shown={step >= 1}>
            <span className="ui-landing-starts-reactions">
              <Badge>{`${reaction} 1`}</Badge>
            </span>
          </StartsPart>
        </Comment>
        <StartsPart shown={step >= 2}>
          <Comment
            author={{
              name: PRODUCT_NAME,
              outline: AVATAR_OUTLINE.SQUARE,
              glyph: <ProductMark small />,
            }}
            at={STORY_NOW}
            now={STORY_NOW}
          >
            <Text>{START.REPLY}</Text>
          </Comment>
        </StartsPart>
      </div>
    </Card>
  );
}

function StartTerminal({ step }: { step: number }): React.JSX.Element {
  const printed = step >= 1 ? START.ANSWER : START.ANSWER.map(() => " ");

  return (
    <CodeCard
      glyph={<GLYPH.TERMINAL />}
      title="Terminal"
      titleIs={CODE_CARD_TITLE.WORDS}
      code={[`$ ${START.COMMAND}`, ...printed].join("\n")}
      copied={START.COMMAND}
      copy={stillCopy}
    />
  );
}

function StartsCards({ step }: { step: number }): React.JSX.Element {
  return (
    <div className="ui-landing-starts-cards">
      <SlackThread step={step} />
      <StartTerminal step={step} />
    </div>
  );
}

function StartsScene(): React.JSX.Element {
  const ref = useRef<HTMLDivElement>(null);
  const played = useStory(ref, STARTS_STORY.STEPS, BEAT.STARTS);
  const step = Math.min(played, STARTS_STORY.LAST);
  const turning = played === STARTS_STORY.TURN && !heldStill();

  return (
    <div
      ref={ref}
      className="ui-landing-scene ui-landing-starts"
      role="img"
      aria-label={`A Slack message mentioning @${PRODUCT_NAME} and a vespin command in a terminal, each starting an agent`}
      {...DESKTOP_SURFACE}
    >
      <div className="ui-landing-starts-turn" inert>
        <div className="ui-landing-starts-reel" data-turning={turning || undefined}>
          {turning ? (
            <div className="ui-landing-starts-finished">
              <StartsCards step={STARTS_STORY.LAST} />
            </div>
          ) : null}
          <StartsCards key="on-show" step={turning ? 0 : step} />
        </div>
      </div>
    </div>
  );
}

const SCENES: Readonly<Record<LandingScene, () => React.JSX.Element>> = {
  [LANDING_SCENE.INBOX]: InboxScene,
  [LANDING_SCENE.AGENTS]: AgentsScene,
  [LANDING_SCENE.AUTOMATIONS]: AutomationsScene,
  [LANDING_SCENE.DEVICES]: DevicesScene,
  [LANDING_SCENE.KEYS]: KeysScene,
  [LANDING_SCENE.STARTS]: StartsScene,
};

export function LandingSceneView({ scene }: { scene: LandingScene }): React.JSX.Element {
  const Scene = SCENES[scene];

  return <Scene />;
}
