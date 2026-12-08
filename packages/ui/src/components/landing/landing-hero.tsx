import { MANAGER_ROLE } from "@repo/features/agent-wire";
import { managerGreeting } from "@repo/features/manager-greeting";
import { MANAGER_VIEW, MANAGER_VIEW_WORDS } from "@repo/features/manager-overview-model";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { SIDEBAR_AGENT_HEAD } from "@repo/features/sidebar-agents-model";
import { TASK_STATUS, type TaskStatus } from "@repo/features/task-wire";
import { VERB } from "@repo/features/words";
import { THEME } from "@repo/settings";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { cssCustomProperties } from "../../css.js";
import { GLYPH, ICON_SIZE, PlugIcon } from "../../icons/icons.js";
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  ChevronDownIcon,
  CommentsIcon,
  ComposeIcon,
  GearIcon,
  MicrophoneIcon,
  PlayIcon,
  PlusIcon,
  SidebarIcon,
  SidePanelIcon,
} from "../../icons/lucide-glyphs.js";
import { HarnessMark } from "../../marks/harness-mark.js";
import { TaskStatusMark } from "../../marks/task-marks.js";
import { STATUS_TONE } from "../../status-tone.js";
import { PROFILE, surfaceAttributes } from "../../tokens/surface.js";
import { AVATAR_OUTLINE, AVATAR_SIZE, Avatar } from "../avatar/avatar.js";
import { BUTTON_SIZE, IconButton } from "../button/button.js";
import { CHIP_LOOK, Chip, ChipName } from "../chip/chip.js";
import { CHOICE_BAR_LOOK, ChoiceBar } from "../choice-bar/choice-bar.js";
import { ComposerBody } from "../composer-frame/composer-body.js";
import { ComposerFoot } from "../composer-frame/composer-foot.js";
import { ComposerFrame } from "../composer-frame/composer-frame.js";
import { Disclosure, DisclosureBody, DisclosureSummary } from "../disclosure/disclosure.js";
import { GlyphSlot } from "../glyph-slot/glyph-slot.js";
import { GROUP_HEADING, GROUP_LOOK, GroupHeader } from "../group-header/group-header.js";
import { INLINE_REF_LOOK, InlineRef } from "../inline-ref/inline-ref.js";
import { LineRow } from "../line-button/line-button.js";
import { LIST_DENSITY, LIST_VARIANT, List, ListRow } from "../list-row/list-row.js";
import { MANAGER_FACE_SIZE } from "../manager-face/manager-face.js";
import { ChannelMessage } from "../message/channel-message.js";
import { NAV_ITEM_VARIANT, NavItem } from "../nav-item/nav-item.js";
import { PROGRESS_RING_TONE, ProgressRing } from "../progress-ring/progress-ring.js";
import { SidebarAccountRow, SidebarFoot, SidebarRule } from "../sidebar/sidebar.js";
import { TABS_GROUND, Tab, Tabs } from "../tabs/tabs.js";
import { TEXT_ELEMENT, TEXT_TONE, Text } from "../text/text.js";
import { TEXT_VARIANT } from "../text/text-role.js";
import { TEXT_AREA_LOOK, TextArea } from "../text-field/text-field.js";
import { TIME_LOOK, Time } from "../time/time.js";
import { WorkingMark } from "../working-mark/working-mark.js";
import { TypingCaret } from "./landing-caret.js";
import {
  agentFace as agentMark,
  CHIEF_OF_STAFF,
  ChiefOfStaffFace,
  ChiefOfStaffGroup,
  DESKTOP_PLACE,
  DesktopPlaces,
  REPOSITORY,
  SidebarAgentRow,
  useLandingMember,
  WorkspaceFace,
} from "./landing-desktop.js";
import { DemoPointer, usePointer } from "./landing-pointer.js";
import {
  InboxFeed,
  type LandingAnswer,
  type LandingAsk,
  PullRequestCard,
} from "./landing-scenes.js";
import { MINUTE, STORY_NOW, still, useTimeline, useTyping } from "./landing-story.js";

const APP_SURFACE = surfaceAttributes(PROFILE.DESKTOP, THEME.DARK);

const LEAST_WIDTH = 1040;

type View =
  | { readonly place: typeof DESKTOP_PLACE.CHIEF }
  | { readonly place: typeof DESKTOP_PLACE.INBOX }
  | { readonly place: typeof DESKTOP_PLACE.TASK; readonly task: string };

const LINE = {
  YOU: "you",
  AGENT: "agent",
  CALLS: "calls",
  WORKED: "worked",
  WORKING: "working",
} as const;

type Call = {
  readonly id: string;
  readonly icon: ReactNode;
  readonly verb: string;
  readonly subject: string;
};

type Line =
  | {
      readonly kind: typeof LINE.YOU;
      readonly id: string;
      readonly words: string;
      readonly at: string;
      readonly answered?: string;
    }
  | { readonly kind: typeof LINE.AGENT; readonly id: string; readonly words: string }
  | {
      readonly kind: typeof LINE.CALLS;
      readonly id: string;
      readonly calls: readonly Call[];
      readonly open?: boolean;
    }
  | {
      readonly kind: typeof LINE.WORKED;
      readonly id: string;
      readonly seconds: number;
      readonly at: string;
      readonly last?: boolean;
    }
  | { readonly kind: typeof LINE.WORKING; readonly id: string };

type Task = {
  readonly id: string;
  readonly name: string;
  readonly list: (typeof LIST)[keyof typeof LIST];
  readonly status: TaskStatus;
  readonly working: boolean;
  readonly ago: number;
  readonly unread?: boolean;
  readonly progress?: { readonly done: number; readonly total: number };
  readonly agent: string;
  readonly asks?: number;
  readonly lines: readonly Line[];
  readonly pullRequest?: {
    readonly title: string;
    readonly added: number;
    readonly removed: number;
  };
};

const LIST = {
  PINNED: "pinned",
  OTHER: "other",
} as const;

const STORY_TASK = { ID: "reminders", NAME: "Invite reminders" } as const;

const TASKS: readonly Task[] = [
  {
    id: "invites",
    name: "Teammate invitations",
    list: LIST.PINNED,
    status: TASK_STATUS.IN_PROGRESS,
    working: true,
    ago: 0,
    progress: { done: 3, total: 4 },
    agent: "Teammate invitations",
    asks: 1,
    lines: [],
    pullRequest: {
      title: "#217 feat(invites): invite teammates by email",
      added: 412,
      removed: 38,
    },
  },
  {
    id: "cpu",
    name: "Investigate CPU usage spikes",
    list: LIST.PINNED,
    status: TASK_STATUS.IN_PROGRESS,
    working: true,
    ago: 1,
    unread: true,
    progress: { done: 7, total: 23 },
    agent: "CPU spikes",
    lines: [
      {
        kind: LINE.YOU,
        id: "ask",
        words: "The API's CPU spikes every few minutes. Find out why.",
        at: "Today, 3:41 PM",
      },
      {
        kind: LINE.AGENT,
        id: "found",
        words:
          "The spikes line up with the session sweep, which reads every row to find expired ones. I'm adding an index on expiry and batching the sweep.",
      },
      { kind: LINE.WORKING, id: "working" },
    ],
  },
  {
    id: "rate",
    name: "Stay under GitHub's rate limit",
    list: LIST.PINNED,
    status: TASK_STATUS.IN_PROGRESS,
    working: false,
    ago: 3,
    unread: true,
    progress: { done: 7, total: 10 },
    agent: "Rate limits",
    lines: [
      {
        kind: LINE.YOU,
        id: "ask",
        words: "We keep hitting GitHub's rate limit on big repositories.",
        at: "Today, 2:10 PM",
      },
      {
        kind: LINE.AGENT,
        id: "done",
        words:
          "Pull request lists now use conditional requests, so an unchanged page costs nothing against the limit. Seven of ten sub-tasks are merged.",
      },
      { kind: LINE.WORKED, id: "worked", seconds: 54, at: "Today, 2:31 PM", last: true },
    ],
  },
  {
    id: "digest",
    name: "Weekly digest email",
    list: LIST.PINNED,
    status: TASK_STATUS.IN_PROGRESS,
    working: true,
    ago: 8,
    agent: "Digest template",
    lines: [
      {
        kind: LINE.YOU,
        id: "ask",
        words: "Send each member a weekly digest of what merged.",
        at: "Today, 1:05 PM",
      },
      {
        kind: LINE.AGENT,
        id: "plan",
        words:
          "The template lists the week's merged pull requests and finished tasks. I'll send a test once the sender domain is verified; I asked you in the Inbox.",
      },
      { kind: LINE.WORKING, id: "working" },
    ],
  },
  {
    id: "export",
    name: "Billing export",
    list: LIST.OTHER,
    status: TASK_STATUS.IN_PROGRESS,
    working: false,
    ago: 60 * 24,
    progress: { done: 0, total: 7 },
    agent: "Billing export",
    lines: [
      {
        kind: LINE.YOU,
        id: "ask",
        words: "Let owners export a month of invoices as CSV.",
        at: "Yesterday, 5:12 PM",
      },
      {
        kind: LINE.AGENT,
        id: "plan",
        words:
          "I wrote the description with seven sub-tasks. Approve it and I'll start on the first.",
      },
      { kind: LINE.WORKED, id: "worked", seconds: 48, at: "Yesterday, 5:14 PM", last: true },
    ],
  },
  {
    id: "alerts",
    name: "Usage alerts",
    list: LIST.OTHER,
    status: TASK_STATUS.IN_PROGRESS,
    working: false,
    ago: 60 * 24,
    agent: "Usage alerts",
    lines: [
      {
        kind: LINE.YOU,
        id: "ask",
        words: "Email the workspace's owners when usage passes 80% of the plan.",
        at: "Yesterday, 11:20 AM",
      },
      {
        kind: LINE.AGENT,
        id: "done",
        words:
          "Owners get one email per threshold per month, and the alert links to the usage page.",
      },
      { kind: LINE.WORKED, id: "worked", seconds: 32, at: "Yesterday, 11:24 AM", last: true },
    ],
  },
  {
    id: "search",
    name: "Search across tasks",
    list: LIST.OTHER,
    status: TASK_STATUS.IN_PROGRESS,
    working: false,
    ago: 60 * 48,
    progress: { done: 0, total: 6 },
    agent: "Task search",
    lines: [
      {
        kind: LINE.YOU,
        id: "ask",
        words: "Let members search every task's title and description.",
        at: "Wednesday, 9:40 AM",
      },
      {
        kind: LINE.AGENT,
        id: "plan",
        words:
          "Postgres full-text search covers it without a new service. The description has six sub-tasks.",
      },
      { kind: LINE.WORKED, id: "worked", seconds: 41, at: "Wednesday, 9:43 AM", last: true },
    ],
  },
];

const OTHER_NEEDS = 1;

const HERO_ASK: LandingAsk = {
  agent: STORY_TASK.NAME,
  title: "Who can withdraw an invite?",
  words:
    "An invite is a pending memberships row, so withdrawing one deletes it. The description leaves open who may.",
  ago: 0,
  options: [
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
};

function agentFace(name: string): React.JSX.Element {
  return (
    <Avatar
      name={name}
      outline={AVATAR_OUTLINE.SQUARE}
      size={AVATAR_SIZE.INLINE}
      glyph={<HarnessMark provider="anthropic" />}
      decorative
    />
  );
}

function useAppFit() {
  const ref = useRef<HTMLElement>(null);
  const [scale, setScale] = useState(1);
  useEffect(() => {
    const box = ref.current;

    if (!box || typeof ResizeObserver === "undefined") return undefined;

    const watch = new ResizeObserver(([entry]) => {
      const room = entry?.contentRect.width ?? LEAST_WIDTH;
      setScale(room > 0 && room < LEAST_WIDTH ? room / LEAST_WIDTH : 1);
    });

    watch.observe(box);

    return () => watch.disconnect();
  }, []);

  return { ref, scale, style: cssCustomProperties({ "--ui-hero-app-fit": scale }) };
}

function ComposerField({
  label,
  words,
  onWords,
  onSend,
  rows = 1,
  typing = false,
}: {
  label: string;
  words: string;
  onWords: (words: string) => void;
  onSend?: (() => void) | undefined;
  rows?: number | undefined;
  typing?: boolean | undefined;
}): React.JSX.Element {
  return (
    <ComposerBody>
      <div className="ui-hero-composer-field">
        <TypingCaret words={words} typing={typing}>
          <TextArea
            label={label}
            value={words}
            placeholder={label}
            look={TEXT_AREA_LOOK.BARE}
            rows={rows}
            onChange={onWords}
            onSubmit={onSend}
          />
        </TypingCaret>
      </div>
    </ComposerBody>
  );
}

function AgentComposer({
  label,
  words,
  onWords,
  onSend,
  sendable,
  working = false,
  rows,
  head,
  typing,
}: {
  label: string;
  words: string;
  onWords: (words: string) => void;
  onSend: () => void;
  sendable: boolean;
  working?: boolean | undefined;
  rows?: number | undefined;
  head?: ReactNode;
  typing?: boolean | undefined;
}): React.JSX.Element {
  const send = sendable ? onSend : undefined;

  return (
    <ComposerFrame>
      {head}
      <ComposerField
        label={label}
        words={words}
        onWords={onWords}
        onSend={send}
        rows={rows}
        typing={typing}
      />
      <ComposerFoot
        send={{ label: "Send", empty: send === undefined, onSend: send }}
        stop={working && send === undefined ? { label: "Stop", onStop: still } : undefined}
        talk={working ? undefined : { onPress: still }}
        tools={
          <>
            <IconButton icon={<PlusIcon />} label="Attach files" onClick={still} />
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
          </>
        }
        actions={
          <>
            <Chip look={CHIP_LOOK.TOOLBAR} chevron onClick={still}>
              <ChipName>
                Opus 5.5 <span className="ui-hero-effort">Medium</span>
              </ChipName>
            </Chip>
            <span className="ui-hero-context">
              <ProgressRing share={0.34} tone={PROGRESS_RING_TONE.MUTED} />
            </span>
            <IconButton icon={<MicrophoneIcon />} label="Dictate" onClick={still} />
          </>
        }
      />
    </ComposerFrame>
  );
}

function Sidebar({
  view,
  tasks,
  needYou,
}: {
  view: View;
  tasks: readonly Task[];
  needYou: number;
}): React.JSX.Element {
  const member = useLandingMember();
  const openTask = view.place === DESKTOP_PLACE.TASK ? view.task : undefined;

  const row = (task: Task) => (
    <SidebarAgentRow
      key={task.id}
      name={task.agent}
      leading={agentMark(task.agent, AVATAR_SIZE.ROW)}
      working={task.working}
      ago={task.ago}
      current={task.id === openTask}
      unread={task.unread === true}
    />
  );

  return (
    <aside className="ui-hero-sidebar">
      <div className="ui-hero-title-bar">
        <span className="ui-hero-lights" aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
        <IconButton icon={<SidebarIcon />} label="Hide sidebar" onClick={still} />
        <span className="ui-hero-history">
          <IconButton icon={<ArrowLeftIcon />} label="Back" onClick={still} />
          <IconButton icon={<ArrowRightIcon />} label="Forward" disabled onClick={still} />
        </span>
      </div>
      <div className="ui-hero-workspace">
        <NavItem variant={NAV_ITEM_VARIANT.IDENTITY} mark={<ChevronDownIcon />}>
          <span className="ui-hero-workspace-ref">
            <WorkspaceFace size={AVATAR_SIZE.ROW} />
            {PRODUCT_NAME}
          </span>
        </NavItem>
      </div>
      <div className="ui-hero-sidebar-body">
        <DesktopPlaces place={view.place} needYou={needYou} />
        <SidebarRule />
        <ChiefOfStaffGroup current={view.place === DESKTOP_PLACE.CHIEF} ago={0} />
        <nav className="ui-hero-sidebar-group" aria-label={SIDEBAR_AGENT_HEAD.PINNED}>
          <GroupHeader
            heading={GROUP_HEADING.NONE}
            look={GROUP_LOOK.HEADING}
            label={SIDEBAR_AGENT_HEAD.PINNED}
          />
          <List label={SIDEBAR_AGENT_HEAD.PINNED} density={LIST_DENSITY.DENSE}>
            {tasks.filter((task) => task.list === LIST.PINNED).map(row)}
          </List>
        </nav>
        <nav className="ui-hero-sidebar-group" aria-label={SIDEBAR_AGENT_HEAD.OTHER_AGENTS}>
          <GroupHeader
            heading={GROUP_HEADING.NONE}
            look={GROUP_LOOK.HEADING}
            label={SIDEBAR_AGENT_HEAD.OTHER_AGENTS}
          />
          <List label={SIDEBAR_AGENT_HEAD.OTHER_AGENTS} density={LIST_DENSITY.DENSE}>
            {tasks.filter((task) => task.list === LIST.OTHER).map(row)}
          </List>
        </nav>
      </div>
      <SidebarFoot>
        <SidebarAccountRow>
          <NavItem
            variant={NAV_ITEM_VARIANT.IDENTITY}
            icon={
              <Avatar
                name={member.name}
                src={member.picture}
                size={AVATAR_SIZE.ACCOUNT}
                decorative
              />
            }
          >
            {member.name}
          </NavItem>
          <IconButton icon={<CommentsIcon />} label="Send feedback" onClick={still} />
          <IconButton icon={<GearIcon />} label="Settings" onClick={still} />
        </SidebarAccountRow>
      </SidebarFoot>
    </aside>
  );
}

function CallRow({ call }: { call: Call }): React.JSX.Element {
  return (
    <LineRow>
      <GlyphSlot size={ICON_SIZE.MEDIUM}>{call.icon}</GlyphSlot>
      <span className="ui-hero-call-words">
        <span className="ui-hero-call-verb">{call.verb}</span>
        <span className="ui-hero-call-subject">{call.subject}</span>
      </span>
    </LineRow>
  );
}

function WorkedLine({
  seconds,
  at,
  last,
}: {
  seconds: number;
  at: string;
  last: boolean;
}): React.JSX.Element {
  return (
    <div className="ui-hero-worked">
      <Text tone={TEXT_TONE.MUTED} variant={TEXT_VARIANT.CAPTION}>
        Worked for {seconds}s · {at}
      </Text>
      {last ? (
        <span className="ui-hero-turn-acts">
          <IconButton
            icon={<GLYPH.COPY />}
            label="Copy"
            size={BUTTON_SIZE.COMPACT}
            onClick={still}
          />
          <IconButton
            icon={<GLYPH.LINK />}
            label="Copy link"
            size={BUTTON_SIZE.COMPACT}
            onClick={still}
          />
          <IconButton
            icon={<GLYPH.BRANCH />}
            label="Fork from here"
            size={BUTTON_SIZE.COMPACT}
            onClick={still}
          />
          <IconButton
            icon={<GLYPH.RETRY />}
            label={VERB.TRY_AGAIN}
            size={BUTTON_SIZE.COMPACT}
            onClick={still}
          />
        </span>
      ) : null}
    </div>
  );
}

function TranscriptLine({ line }: { line: Line }): React.JSX.Element {
  switch (line.kind) {
    case LINE.YOU:
      return (
        <div className="ui-hero-message ui-hero-message-you ui-hero-enter">
          {line.answered === undefined ? null : (
            <span className="ui-hero-answered">
              <Text as={TEXT_ELEMENT.SPAN} tone={TEXT_TONE.MUTED} variant={TEXT_VARIANT.CAPTION}>
                Answered
              </Text>
              <InlineRef
                look={INLINE_REF_LOOK.PILL}
                glyph={<GLYPH.DECIDE />}
                label={line.answered}
                hint={false}
              />
            </span>
          )}
          <div className="ui-hero-bubble">
            <Text>{line.words}</Text>
          </div>
          <Text tone={TEXT_TONE.MUTED} variant={TEXT_VARIANT.CAPTION}>
            {line.at}
          </Text>
        </div>
      );
    case LINE.AGENT:
      return (
        <div className="ui-hero-message ui-hero-enter">
          <Text>{line.words}</Text>
        </div>
      );
    case LINE.CALLS:
      return (
        <Disclosure defaultOpen={line.open === true}>
          <DisclosureSummary>
            {line.calls.length === 1 ? "1 tool call" : `${line.calls.length} tool calls`}
          </DisclosureSummary>
          <DisclosureBody>
            {line.calls.map((call) => (
              <CallRow key={call.id} call={call} />
            ))}
          </DisclosureBody>
        </Disclosure>
      );
    case LINE.WORKED:
      return <WorkedLine seconds={line.seconds} at={line.at} last={line.last === true} />;
    case LINE.WORKING:
      return (
        <span className="ui-hero-working">
          <span className="text-muted-foreground">Working…</span>
          <Time at={STORY_NOW - 5000} now={STORY_NOW} look={TIME_LOOK.DURATION} />
        </span>
      );
  }
}

function TaskPage({
  task,
  followUp,
  typing,
}: {
  task: Task;
  followUp: string;
  typing: boolean;
}): React.JSX.Element {
  const started = task.lines.length > 0;

  return (
    <div className="ui-hero-page ui-hero-task">
      <div className="ui-hero-bar">
        <span className="ui-hero-task-title">
          <TaskStatusMark status={task.status} />
          {task.name}
        </span>
      </div>
      <div className="ui-hero-task-tabs">
        <span className="ui-hero-tabs">
          <Tabs label="Agents" ground={TABS_GROUND.FRAME}>
            <Tab
              icon={task.working ? <WorkingMark /> : agentFace(task.agent)}
              label={task.agent}
              detail={task.asks === undefined ? undefined : String(task.asks)}
              detailTone={STATUS_TONE.ATTENTION}
              selected
              onSelect={still}
            />
          </Tabs>
          <IconButton icon={<PlusIcon />} label="Open a tab" onClick={still} />
        </span>
        <span className="ui-hero-tabs-end">
          <IconButton icon={<SidePanelIcon />} label="Show side panel" onClick={still} />
        </span>
      </div>
      <section className="ui-hero-sheet ui-hero-agent" aria-label={task.name}>
        <div className="ui-hero-log">
          {started ? <span className="ui-hero-log-room" aria-hidden="true" /> : null}
          {started ? (
            <div className="ui-hero-log-lines">
              {task.lines.map((line) => (
                <TranscriptLine key={line.id} line={line} />
              ))}
            </div>
          ) : (
            <div className="ui-hero-empty">
              <GlyphSlot size={ICON_SIZE.LARGE}>
                <ComposeIcon />
              </GlyphSlot>
              <Text tone={TEXT_TONE.MUTED}>Describe the task to start an agent on it.</Text>
            </div>
          )}
        </div>
        <div className="ui-hero-agent-foot">
          {task.pullRequest === undefined ? null : (
            <PullRequestCard
              title={task.pullRequest.title}
              added={task.pullRequest.added}
              removed={task.pullRequest.removed}
            />
          )}
          {task.asks === undefined ? null : (
            <List label="Inbox" variant={LIST_VARIANT.CARD}>
              <ListRow
                leading={<GLYPH.INBOX />}
                title="Inbox"
                meta={<span className="ui-hero-asks">{task.asks}</span>}
                onPress={still}
              />
            </List>
          )}
          <AgentComposer
            label={started ? "Send a follow-up" : "Ask to make changes"}
            words={followUp}
            onWords={still}
            onSend={still}
            sendable={followUp.trim() !== ""}
            working={task.working}
            typing={typing}
          />
        </div>
      </section>
    </div>
  );
}

const BEAT = {
  CHIEF: 0,
  AIM_FIELD: 1,
  TYPE: 2,
  AIM_START: 3,
  START: 4,
  HANDED: 5,
  AIM_AGENT: 6,
  OPEN_AGENT: 7,
  READ: 8,
  EDIT: 9,
  TEST: 10,
  ASK: 11,
  INBOX: 12,
  AIM_PICK: 13,
  PICK: 14,
  AIM_ANSWER: 15,
  ANSWER: 16,
  AIM_BACK: 17,
  BACK: 18,
  FIX: 19,
  DONE: 20,
  AIM_CHIEF: 21,
  CHIEF_AGAIN: 22,
  SETTLE: 23,
} as const;

const STORY_BEATS: readonly number[] = [
  900, 700, 3300, 700, 900, 1400, 700, 700, 700, 700, 900, 1700, 900, 700, 600, 700, 900, 800, 900,
  1100, 2800, 800, 900, 1000,
];

const STORY_ROW = `.ui-hero-sidebar [aria-label="${SIDEBAR_AGENT_HEAD.OTHER_AGENTS}"] li`;

const CHIEF_ROW = `.ui-hero-sidebar [aria-label="${CHIEF_OF_STAFF}"] li`;

const POINTER_AIM = new Map<number, string | null>([
  [BEAT.CHIEF, null],
  [BEAT.AIM_FIELD, ".ui-hero-chief textarea"],
  [BEAT.TYPE, ".ui-hero-chief textarea"],
  [BEAT.AIM_START, '.ui-hero-chief button[aria-label="Send"]'],
  [BEAT.START, '.ui-hero-chief button[aria-label="Send"]'],
  [BEAT.HANDED, null],
  [BEAT.AIM_AGENT, STORY_ROW],
  [BEAT.ASK, '.ui-hero-agent-foot [aria-label="Inbox"] li'],
  [BEAT.INBOX, '.ui-hero-agent-foot [aria-label="Inbox"] li'],
  [BEAT.AIM_PICK, '.ui-hero-feed [data-value="both"]'],
  [BEAT.PICK, '.ui-hero-feed [data-value="both"]'],
  [BEAT.AIM_ANSWER, '.ui-hero-feed button[aria-label="Send"]'],
  [BEAT.ANSWER, '.ui-hero-feed button[aria-label="Send"]'],
  [BEAT.AIM_BACK, STORY_ROW],
  [BEAT.BACK, STORY_ROW],
  [BEAT.FIX, null],
  [BEAT.AIM_CHIEF, CHIEF_ROW],
  [BEAT.CHIEF_AGAIN, CHIEF_ROW],
  [BEAT.SETTLE, null],
]);

const PRESSES: ReadonlySet<number> = new Set([
  BEAT.TYPE,
  BEAT.START,
  BEAT.OPEN_AGENT,
  BEAT.INBOX,
  BEAT.PICK,
  BEAT.ANSWER,
  BEAT.BACK,
  BEAT.CHIEF_AGAIN,
]);

function pointerTarget(beat: number): string | null {
  for (let at = beat; at >= 0; at -= 1) {
    const aim = POINTER_AIM.get(at);

    if (aim !== undefined) return aim;
  }

  return null;
}

const TASK_ASK = "Remind invitees after three days, and let invites be withdrawn.";

const CHIEF_HANDED = `I started an agent on it in ${REPOSITORY}.`;

const PICKED = "both";

const REMINDER_CALLS: readonly Call[] = [
  { id: "read", icon: <GLYPH.FILE />, verb: "Read", subject: "server/mail/invite-email.tsx" },
  { id: "job", icon: <GLYPH.FILE />, verb: "Edited", subject: "server/jobs/invite-reminders.ts" },
  { id: "test", icon: <PlayIcon />, verb: "Ran", subject: "pnpm test invites" },
];

const WITHDRAW_CALLS: readonly Call[] = [
  {
    id: "route",
    icon: <GLYPH.FILE />,
    verb: "Edited",
    subject: "server/routes/invites/withdraw.ts",
  },
  { id: "test", icon: <PlayIcon />, verb: "Ran", subject: "pnpm test invites" },
];

function storyLines(beat: number): readonly Line[] {
  const lines: Line[] = [{ kind: LINE.YOU, id: "ask", words: TASK_ASK, at: "Today, 4:24 PM" }];
  const reached = (at: number) => beat >= at;

  if (reached(BEAT.READ)) {
    const shown = Math.min(beat - BEAT.READ + 1, REMINDER_CALLS.length);

    lines.push({
      kind: LINE.CALLS,
      id: "reminder-calls",
      calls: REMINDER_CALLS.slice(0, shown),
      open: true,
    });
  }

  if (reached(BEAT.ASK)) {
    lines.push({
      kind: LINE.AGENT,
      id: "ask-withdraw",
      words:
        "The reminder job is in. Before I wire the withdraw route: who should be able to withdraw an invite? I asked in your Inbox.",
    });
  }

  if (reached(BEAT.BACK)) {
    lines.push({
      kind: LINE.YOU,
      id: "answer",
      words: "Chose “Both”.",
      at: "Today, 4:26 PM",
      answered: HERO_ASK.title,
    });
  }

  if (reached(BEAT.FIX)) {
    lines.push({ kind: LINE.CALLS, id: "withdraw-calls", calls: WITHDRAW_CALLS, open: true });
  }

  if (reached(BEAT.DONE)) {
    lines.push({
      kind: LINE.AGENT,
      id: "done",
      words:
        "An invite left unaccepted gets one reminder after three days, and its sender or any admin can withdraw it. #218 is ready for review.",
    });
    lines.push({ kind: LINE.WORKED, id: "worked", seconds: 52, at: "Today, 4:27 PM", last: true });
  }

  const working =
    (reached(BEAT.START) && !reached(BEAT.ASK)) || (reached(BEAT.BACK) && !reached(BEAT.DONE));

  if (working) lines.push({ kind: LINE.WORKING, id: "working" });

  return lines;
}

type StoryTask = { -readonly [Key in keyof Task]: Task[Key] };

function storyTask(beat: number): Task {
  const done = beat >= BEAT.DONE;

  const task: StoryTask = {
    id: STORY_TASK.ID,
    name: STORY_TASK.NAME,
    list: LIST.OTHER,
    status: done ? TASK_STATUS.DONE : TASK_STATUS.IN_PROGRESS,
    working: !done && !(beat >= BEAT.ASK && beat < BEAT.BACK),
    ago: 0,
    agent: STORY_TASK.NAME,
    lines: storyLines(beat),
  };

  if (beat >= BEAT.ASK && beat < BEAT.ANSWER) task.asks = 1;

  if (done)
    task.pullRequest = {
      title: "#218 feat(invites): reminders and withdrawal",
      added: 186,
      removed: 12,
    };

  return task;
}

function storyView(beat: number): View {
  if (beat < BEAT.OPEN_AGENT || beat >= BEAT.CHIEF_AGAIN) return { place: DESKTOP_PLACE.CHIEF };

  if (beat >= BEAT.INBOX && beat < BEAT.BACK) return { place: DESKTOP_PLACE.INBOX };

  return { place: DESKTOP_PLACE.TASK, task: STORY_TASK.ID };
}

const CHIEF_VIEWS = [
  {
    value: MANAGER_VIEW.MESSAGES,
    label: MANAGER_VIEW_WORDS[MANAGER_VIEW.MESSAGES],
    icon: <GLYPH.COMMENT />,
  },
  {
    value: MANAGER_VIEW.INBOX,
    label: MANAGER_VIEW_WORDS[MANAGER_VIEW.INBOX],
    icon: <GLYPH.INBOX />,
  },
  {
    value: MANAGER_VIEW.CHAT_PINS,
    label: MANAGER_VIEW_WORDS[MANAGER_VIEW.CHAT_PINS],
    icon: <GLYPH.PIN />,
  },
  {
    value: MANAGER_VIEW.OVERVIEW,
    label: MANAGER_VIEW_WORDS[MANAGER_VIEW.OVERVIEW],
    icon: <GLYPH.STATUS />,
  },
] as const;

const CHIEF_GREETING = managerGreeting(null, MANAGER_ROLE.CHIEF_OF_STAFF);

function ChiefMessage({ ago, children }: { ago: number; children: ReactNode }): React.JSX.Element {
  return (
    <ChannelMessage
      avatar={<ChiefOfStaffFace size={MANAGER_FACE_SIZE.MESSAGE} />}
      name={CHIEF_OF_STAFF}
      at={<Time at={STORY_NOW - ago * MINUTE} now={STORY_NOW} look={TIME_LOOK.DAY} />}
    >
      {children}
    </ChannelMessage>
  );
}

function ChiefPage({
  draft,
  typing,
  sent,
  handed,
}: {
  draft: string;
  typing: boolean;
  sent: boolean;
  handed: boolean;
}): React.JSX.Element {
  const member = useLandingMember();

  return (
    <div className="ui-hero-page ui-hero-chief">
      <div className="ui-hero-bar">
        <span className="ui-hero-task-title">
          <ChiefOfStaffFace size={MANAGER_FACE_SIZE.ROW} />
          {CHIEF_OF_STAFF}
        </span>
      </div>
      <div className="ui-hero-task-tabs">
        <ChoiceBar
          label={MANAGER_VIEW_WORDS.LABEL}
          items={CHIEF_VIEWS}
          value={MANAGER_VIEW.MESSAGES}
          look={CHOICE_BAR_LOOK.UNDERLINE}
          onChange={still}
        />
      </div>
      <section className="ui-hero-sheet ui-hero-agent" aria-label={CHIEF_OF_STAFF}>
        <div className="ui-hero-log">
          <span className="ui-hero-log-room" aria-hidden="true" />
          <div className="ui-hero-log-lines">
            <ChiefMessage ago={60 * 24}>{CHIEF_GREETING}</ChiefMessage>
            {sent ? (
              <div className="ui-hero-enter">
                <ChannelMessage
                  avatar={
                    <Avatar
                      name={member.name}
                      src={member.picture}
                      size={AVATAR_SIZE.CARD}
                      decorative
                    />
                  }
                  name={member.name}
                  at={<Time at={STORY_NOW} now={STORY_NOW} look={TIME_LOOK.DAY} />}
                >
                  {TASK_ASK}
                </ChannelMessage>
              </div>
            ) : null}
            {handed ? (
              <div className="ui-hero-enter">
                <ChiefMessage ago={0}>
                  {CHIEF_HANDED}
                  <CallRow
                    call={{
                      id: "start",
                      icon: <PlayIcon />,
                      verb: "Started an agent",
                      subject: STORY_TASK.NAME,
                    }}
                  />
                </ChiefMessage>
              </div>
            ) : null}
          </div>
        </div>
        <div className="ui-hero-agent-foot">
          <AgentComposer
            label="Send a follow-up"
            words={draft}
            onWords={still}
            onSend={still}
            sendable={draft.trim() !== ""}
            working={sent && !handed}
            typing={typing}
          />
        </div>
      </section>
    </div>
  );
}

function InboxPage({ answer }: { answer: LandingAnswer }): React.JSX.Element {
  return (
    <div className="ui-hero-page">
      <div className="ui-hero-bar">
        <span className="ui-hero-task-title">Inbox</span>
      </div>
      <section className="ui-hero-sheet ui-hero-feed" aria-label="Inbox">
        <InboxFeed asks={[{ ask: HERO_ASK, answer }]} />
      </section>
    </div>
  );
}

export function LandingHeroApp(): React.JSX.Element {
  const fit = useAppFit();
  const app = useRef<HTMLDivElement>(null);
  const beat = useTimeline(app, STORY_BEATS);
  const typed = useTyping(TASK_ASK, beat === BEAT.TYPE, false);
  const view = storyView(beat);
  const point = usePointer(fit.ref, pointerTarget(beat), beat);
  const started = beat >= BEAT.HANDED;
  const tasks = started ? [storyTask(beat), ...TASKS] : TASKS;

  const answer: LandingAnswer = {
    pick: beat >= BEAT.PICK ? PICKED : null,
    note: "",
    sent: beat >= BEAT.ANSWER,
  };

  const asked = beat >= BEAT.ASK && beat < BEAT.ANSWER;
  const needYou = OTHER_NEEDS + (asked ? 1 : 0);

  const page = (): ReactNode => {
    if (view.place === DESKTOP_PLACE.INBOX) return <InboxPage answer={answer} />;

    if (view.place === DESKTOP_PLACE.CHIEF) {
      return (
        <ChiefPage
          draft={beat === BEAT.TYPE ? typed : beat === BEAT.AIM_START ? TASK_ASK : ""}
          typing={beat === BEAT.TYPE}
          sent={beat >= BEAT.START}
          handed={beat >= BEAT.HANDED}
        />
      );
    }

    const task = tasks.find((each) => each.id === STORY_TASK.ID);

    if (task === undefined) return null;

    return <TaskPage task={task} followUp="" typing={false} />;
  };

  return (
    <section
      ref={fit.ref}
      className="ui-hero-app-room"
      role="img"
      aria-label="The Mac app: the Chief of Staff starts an agent on a task, the agent asks a question in the Inbox, is answered, and opens its pull request"
      style={fit.style}
      data-scaled={fit.scale < 1}
    >
      <div ref={app} className="ui-hero-app" inert {...APP_SURFACE}>
        <Sidebar view={view} tasks={tasks} needYou={needYou} />
        <main className="ui-hero-main" data-page={view.place}>
          {page()}
        </main>
      </div>
      <DemoPointer point={point} pressed={PRESSES.has(beat)} />
    </section>
  );
}
