import {
  INTEGRATION_NAME,
  INTEGRATION_PROVIDER,
  type IntegrationProvider,
} from "@repo/features/integration-wire";
import { MANAGER_CHAT_INTRO, managerChatIntro } from "@repo/features/manager-greeting";
import { MANAGER_VISIBILITY_WORDS } from "@repo/features/manager-members-view";
import {
  MANAGER_TEMPLATE_DRAFT,
  MANAGER_TEMPLATES,
  type ManagerTemplate,
} from "@repo/features/manager-templates";
import { MODEL_PROVIDER } from "@repo/features/models-wire";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { dayRuleText } from "@repo/features/time-format";
import { THEME } from "@repo/settings";
import { type ReactNode, useRef } from "react";
import { cssCustomProperties } from "../../css.js";
import { GLYPH, InboxIcon, ListTodoIcon, ZapIcon } from "../../icons/icons.js";
import { SearchIcon } from "../../icons/lucide-glyphs.js";
import { HarnessMark } from "../../marks/harness-mark.js";
import { ProductMark } from "../../marks/product-mark.js";
import { MARK_PROVIDER, PROVIDER_MARK_SIZE, ProviderMark } from "../../marks/provider-mark.js";
import { PROFILE, surfaceAttributes } from "../../tokens/surface.js";
import { AVATAR_SIZE } from "../avatar/avatar.js";
import { Badge } from "../badge/badge.js";
import { BarItem, BarItems } from "../bar-item/bar-item.js";
import { BUTTON_SIZE, BUTTON_VARIANT, Button } from "../button/button.js";
import { CARD_LOOK, Card } from "../card/card.js";
import { CHOICE_BAR_LOOK, ChoiceBar } from "../choice-bar/choice-bar.js";
import {
  CHOICE_DENSITY,
  CHOICE_LOOK,
  CHOICE_SELECT,
  ChoiceList,
  type ChoiceOption,
} from "../choice-list/choice-list.js";
import { CODE_CARD_TITLE, CodeCard } from "../code-card/code-card.js";
import { Comment, type CommentAuthor } from "../comment/comment.js";
import { FormField } from "../form-field/form-field.js";
import { LabeledRule } from "../labeled-rule/labeled-rule.js";
import {
  MANAGER_FACE_SIZE,
  ManagerFace,
  ManagerFaceNewSeat,
} from "../manager-face/manager-face.js";
import { TEXT_ELEMENT, TEXT_TONE, Text } from "../text/text.js";
import { TEXT_VARIANT } from "../text/text-role.js";
import { TextArea, TextField } from "../text-field/text-field.js";
import {
  DESKTOP_PLACE,
  DesktopFrame,
  DesktopSidebar,
  LandingSearch,
  MANAGER,
  type ManagerId,
  ManagerMark,
  TEAM,
  useLandingMember,
  WorkspaceFace,
} from "./landing-desktop.js";
import { LandingPhone, LandingWindow } from "./landing-devices.js";
import { heldStill } from "./landing-paint.js";
import { DemoPointer, usePointer } from "./landing-pointer.js";
import { MINUTE, STORY_NOW, still, useStory, useTimeline, useTyping } from "./landing-story.js";
import {
  ChatComposer,
  type LandingAsk,
  LandingFeed,
  LandingInboxHead,
  type LandingNotice,
  ManagerComposer,
  type ManagerHolds,
  ManagerPageHead,
  ManagerRef,
  MEMBER_SPEAKER,
  managerSpeaker,
  PullRequestRef,
  TaskRef,
  TeamMessage,
} from "./landing-team.js";

export const LANDING_SCENE = {
  CHIEF: "chief",
  MANAGERS: "managers",
  INBOX: "inbox",
  STARTS: "starts",
  KEYS: "keys",
  INTEGRATIONS: "integrations",
  DEVICES: "devices",
} as const;

export type LandingScene = (typeof LANDING_SCENE)[keyof typeof LANDING_SCENE];

const DESKTOP_SURFACE = surfaceAttributes(PROFILE.DESKTOP, THEME.DARK);

const SEND = 'button[aria-label="Send"]';

const CHIEF_ASK =
  "Next up: SAML sign-in for the enterprise plan, and a fix for the flaky billing export test.";

const CHIEF_TASK = { SSO: "SAML sign-in", FLAKY: "Quarantine the billing export test" } as const;

const SSO_PULL_REQUEST = { NUMBER: 224, TITLE: "feat(auth): SAML sign-in" } as const;

const CHIEF_BEAT = {
  REST: 0,
  AIM_FIELD: 1,
  TYPE: 2,
  AIM_SEND: 3,
  SENT: 4,
  REPLY: 5,
  CHECK_IN: 6,
  HOLD: 7,
} as const;

const CHIEF_BEATS: readonly number[] = [1200, 600, 2900, 600, 1000, 2600, 3400, 800];

const CHIEF_AIM = new Map<number, string | null>([
  [CHIEF_BEAT.REST, null],
  [CHIEF_BEAT.AIM_FIELD, ".ui-landing-chat textarea"],
  [CHIEF_BEAT.AIM_SEND, `.ui-landing-chat ${SEND}`],
  [CHIEF_BEAT.REPLY, null],
]);

const CHIEF_PRESSES: ReadonlySet<number> = new Set([CHIEF_BEAT.TYPE, CHIEF_BEAT.SENT]);

const PICKED = "backend";

const PICKED_TEMPLATE = MANAGER_TEMPLATE_DRAFT[PICKED];

const SCRATCH = "scratch";

const START_OPTIONS: readonly ChoiceOption<typeof SCRATCH | ManagerTemplate>[] = [
  {
    value: SCRATCH,
    label: "Start from scratch",
    mark: <ManagerFaceNewSeat size={MANAGER_FACE_SIZE.MESSAGE} />,
  },
  ...MANAGER_TEMPLATES.map((template) => {
    const draft = MANAGER_TEMPLATE_DRAFT[template];

    return {
      value: template,
      label: draft.name,
      mark: <ManagerFace face={draft.face} size={MANAGER_FACE_SIZE.MESSAGE} />,
      below: (
        <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
          {draft.charter}
        </Text>
      ),
    };
  }),
];

const VISIBILITY = { PUBLIC: "public", PRIVATE: "private" } as const;

const VISIBILITY_ITEMS = [
  { value: VISIBILITY.PUBLIC, label: MANAGER_VISIBILITY_WORDS.PUBLIC },
  {
    value: VISIBILITY.PRIVATE,
    label: MANAGER_VISIBILITY_WORDS.PRIVATE,
    icon: <GLYPH.PRIVATE_CHANNEL />,
  },
];

const STARTER = { ISSUES: "issues", ENDPOINTS: "endpoints", MIGRATION: "migration" } as const;

const STARTERS = [
  { value: STARTER.ISSUES, label: "Look over open backend issues" },
  { value: STARTER.ENDPOINTS, label: "Find the slowest endpoints" },
  { value: STARTER.MIGRATION, label: "Check the next migration" },
] as const;

const MANAGERS_BEAT = {
  GRID: 0,
  AIM_TEMPLATE: 1,
  PICK: 2,
  FORM: 3,
  AIM_CREATE: 4,
  CREATE: 5,
  HELLO: 6,
  CHARGE: 7,
  STARTERS: 8,
} as const;

const MANAGERS_BEATS: readonly number[] = [1500, 800, 450, 1500, 700, 450, 700, 800, 3400];

const MANAGERS_AIM = new Map<number, string | null>([
  [MANAGERS_BEAT.GRID, null],
  [MANAGERS_BEAT.AIM_TEMPLATE, `.ui-landing-templates button[data-value="${PICKED}"]`],
  [MANAGERS_BEAT.AIM_CREATE, ".ui-landing-new-manager-acts > :last-child"],
  [MANAGERS_BEAT.HELLO, null],
]);

const MANAGERS_PRESSES: ReadonlySet<number> = new Set([MANAGERS_BEAT.PICK, MANAGERS_BEAT.CREATE]);

const PROGRESS = { ACCOUNT: "account", DEVICE: "device" } as const;

const INBOX_ASK: LandingAsk = {
  manager: MANAGER.FRONTEND,
  title: "Save checklist progress per account?",
  ago: 4,
  words:
    "The onboarding checklist can save progress per device or per account. Per account needs a migration. Which should it be?",
  options: [
    { value: PROGRESS.ACCOUNT, label: "Per account", recommended: true },
    { value: PROGRESS.DEVICE, label: "Per device" },
  ],
};

const INBOX_BEAT = {
  REST: 0,
  AIM_PICK: 1,
  PICK: 2,
  AIM_SEND: 3,
  SEND: 4,
  ANSWERED: 5,
} as const;

const INBOX_BEATS: readonly number[] = [1600, 800, 600, 700, 500, 2800];

const INBOX_AIM = new Map<number, string | null>([
  [INBOX_BEAT.REST, null],
  [INBOX_BEAT.AIM_PICK, ".ui-landing-ask-presses > :first-child"],
  [INBOX_BEAT.AIM_SEND, `.ui-landing-ask-reply ${SEND}`],
  [INBOX_BEAT.ANSWERED, null],
]);

const INBOX_PRESSES: ReadonlySet<number> = new Set([INBOX_BEAT.PICK, INBOX_BEAT.SEND]);

const STARTS_BEAT = 1700;

const STARTS_STORY = { STEPS: 7, LAST: 5, TURN: 6 } as const;

const SLACK = {
  CHANNEL: "#eng",
  CHECK_IN:
    "Morning. SAML sign-in has a pull request up, and the billing export test is quarantined. One call for you: should SAML be on for every enterprise workspace, or opt-in?",
  REPLY: "Opt-in for now. Admins can turn it on in workspace settings.",
  ANSWER:
    "Got it. Backend Engineer is putting SAML behind that setting. I'll post here when it merges.",
  MERGED: "Merged acme/relay#224: SAML sign-in, opt-in per workspace.",
} as const;

const START = {
  COMMAND: 'vespin task create "Invite link" -F bug.md --start',
  ANSWER: [
    "Created ACME-58 Invite link in acme/relay.",
    "Started agent 4f1c9a2e on anthropic/claude-opus-5.5 (high).",
  ],
} as const;

const ACK_REACTION = "👀";

const KEY_GRID = { COLUMNS: 7, ROWS: 3 } as const;

const KEY_HUB = KEY_GRID.COLUMNS + Math.floor(KEY_GRID.COLUMNS / 2);

const KEY_TILES: readonly number[] = Array.from(
  { length: KEY_GRID.COLUMNS * KEY_GRID.ROWS },
  (_, place) => place,
);

const TILE = { HUB: "hub", BLANK: "blank" } as const;

const { HUB, BLANK } = TILE;

const TOOL = INTEGRATION_PROVIDER;

type WallTile = IntegrationProvider | (typeof TILE)[keyof typeof TILE];

const INTEGRATION_WALL: readonly (readonly WallTile[])[] = [
  [BLANK, TOOL.GOOGLE_CALENDAR, TOOL.NOTION, TOOL.LINEAR, TOOL.SENTRY, TOOL.POSTHOG, BLANK],
  [
    TOOL.STRIPE,
    TOOL.NEON,
    TOOL.GMAIL,
    TOOL.GITHUB,
    HUB,
    TOOL.SLACK,
    TOOL.VERCEL,
    TOOL.GOOGLE_DRIVE,
    TOOL.SUPABASE,
  ],
  [BLANK, TOOL.EXECUTOR, TOOL.GRANOLA, TOOL.RESEND, TOOL.MERCURY, TOOL.YCOMBINATOR, BLANK],
];

const INTEGRATION_NAMES = INTEGRATION_WALL.flat()
  .flatMap((tile) => (tile === BLANK || tile === HUB ? [] : [INTEGRATION_NAME[tile]]))
  .join(", ");

function pointerAt(aims: ReadonlyMap<number, string | null>, beat: number): string | null {
  for (let at = beat; at >= 0; at -= 1) {
    const aim = aims.get(at);

    if (aim !== undefined) return aim;
  }

  return null;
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

function CardSearch(): React.JSX.Element {
  return (
    <div className="ui-landing-card-search">
      <LandingSearch />
    </div>
  );
}

function ColumnCard({ children }: { children: ReactNode }): React.JSX.Element {
  return (
    <div className="ui-landing-card">
      <CardSearch />
      <div className="ui-landing-card-sheet">{children}</div>
    </div>
  );
}

function Entering({ shown, children }: { shown: boolean; children: ReactNode }): ReactNode {
  return shown ? <div className="ui-landing-enter">{children}</div> : null;
}

const CHIEF_HOLDS: ManagerHolds = { open: 1, pinned: 2 };

const STARTER_HOLDS: ManagerHolds = { open: 1, pinned: 0 };

function ChatPage({
  manager,
  holds,
  composer,
  children,
}: {
  manager: ManagerId;
  holds?: ManagerHolds | undefined;
  composer: ReactNode;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <section className="ui-landing-chat" aria-label={TEAM[manager].name}>
      <ManagerPageHead manager={manager} holds={holds} />
      <div className="ui-landing-chat-log">
        <span className="ui-landing-chat-room" aria-hidden="true" />
        <div className="ui-landing-chat-lines">{children}</div>
      </div>
      <div className="ui-landing-chat-foot">{composer}</div>
    </section>
  );
}

function ChiefHandOff(): React.JSX.Element {
  return (
    <TeamMessage from={managerSpeaker(MANAGER.CHIEF)} ago={89}>
      <Text>
        Two pieces. SAML is backend work, so it's with <ManagerRef manager={MANAGER.BACKEND} /> as{" "}
        <TaskRef name={CHIEF_TASK.SSO} />. The flaky test goes to{" "}
        <ManagerRef manager={MANAGER.QA} /> as <TaskRef name={CHIEF_TASK.FLAKY} />.
      </Text>
    </TeamMessage>
  );
}

function ChiefCheckIn(): React.JSX.Element {
  return (
    <TeamMessage from={managerSpeaker(MANAGER.CHIEF)} ago={0}>
      <Text>
        Checked in on both. <ManagerRef manager={MANAGER.QA} /> merged the quarantine, and{" "}
        <TaskRef name={CHIEF_TASK.SSO} /> is ready for your review:{" "}
        <PullRequestRef number={SSO_PULL_REQUEST.NUMBER} title={SSO_PULL_REQUEST.TITLE} />.
      </Text>
    </TeamMessage>
  );
}

function ChiefScene(): React.JSX.Element {
  const ref = useRef<HTMLDivElement>(null);
  const beat = useTimeline(ref, CHIEF_BEATS);
  const typed = useTyping(CHIEF_ASK, beat === CHIEF_BEAT.TYPE, false);
  const point = usePointer(ref, pointerAt(CHIEF_AIM, beat), beat);
  const draft = beat === CHIEF_BEAT.TYPE ? typed : beat === CHIEF_BEAT.AIM_SEND ? CHIEF_ASK : "";
  const reached = (at: number) => beat >= at;

  return (
    <div
      ref={ref}
      className="ui-landing-scene ui-landing-closeup"
      role="img"
      aria-label="You tell your Chief of Staff what's next, it hands each piece to a Manager, and later checks in with a pull request"
      {...DESKTOP_SURFACE}
    >
      <div className="ui-landing-closeup-cards" inert>
        <ColumnCard>
          <ChatPage
            manager={MANAGER.CHIEF}
            holds={CHIEF_HOLDS}
            composer={
              <ManagerComposer
                manager={MANAGER.CHIEF}
                words={draft}
                typing={beat === CHIEF_BEAT.TYPE}
              />
            }
          >
            <TeamMessage from={managerSpeaker(MANAGER.CHIEF)} ago={240}>
              <Text>
                Morning. <ManagerRef manager={MANAGER.FRONTEND} /> shipped the onboarding checklist
                overnight. Nothing needs you yet.
              </Text>
            </TeamMessage>
            <Entering shown={reached(CHIEF_BEAT.SENT)}>
              <TeamMessage from={MEMBER_SPEAKER} ago={90}>
                <Text>{CHIEF_ASK}</Text>
              </TeamMessage>
            </Entering>
            <Entering shown={reached(CHIEF_BEAT.REPLY)}>
              <ChiefHandOff />
            </Entering>
            <Entering shown={reached(CHIEF_BEAT.CHECK_IN)}>
              <ChiefCheckIn />
            </Entering>
          </ChatPage>
        </ColumnCard>
      </div>
      <DemoPointer point={point} pressed={CHIEF_PRESSES.has(beat)} />
    </div>
  );
}

function StartFrom({ picked }: { picked: boolean }): React.JSX.Element {
  return (
    <div className="ui-landing-templates">
      <ChoiceList
        legend="Start from"
        options={START_OPTIONS}
        value={[picked ? PICKED : SCRATCH]}
        look={CHOICE_LOOK.ROWS}
        density={CHOICE_DENSITY.COMPACT}
        onChange={still}
      />
    </div>
  );
}

function TemplateForm(): React.JSX.Element {
  return (
    <div className="ui-landing-new-manager-form">
      <FormField label="Name">
        {(control) => <TextField field={control} value={PICKED_TEMPLATE.name} onChange={still} />}
      </FormField>
      <FormField label={MANAGER_VISIBILITY_WORDS.LABEL}>
        {() => (
          <div>
            <ChoiceBar
              label={MANAGER_VISIBILITY_WORDS.LABEL}
              look={CHOICE_BAR_LOOK.SEGMENTED}
              value={VISIBILITY.PUBLIC}
              items={VISIBILITY_ITEMS}
              onChange={still}
            />
          </div>
        )}
      </FormField>
      <FormField label="Instructions">
        {(control) => (
          <TextArea
            field={control}
            value={PICKED_TEMPLATE.instructions}
            rows={4}
            onChange={still}
          />
        )}
      </FormField>
    </div>
  );
}

function NewManager({ beat }: { beat: number }): React.JSX.Element {
  return (
    <section className="ui-landing-new-manager" aria-label="New Manager">
      <div className="ui-landing-new-manager-head">
        <Text as={TEXT_ELEMENT.H2} variant={TEXT_VARIANT.DIALOG}>
          New Manager
        </Text>
        <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
          Start from scratch or a template. Everything stays editable in its settings.
        </Text>
      </div>
      {beat >= MANAGERS_BEAT.FORM ? (
        <TemplateForm />
      ) : (
        <StartFrom picked={beat >= MANAGERS_BEAT.PICK} />
      )}
      <div className="ui-landing-new-manager-acts">
        <Button variant={BUTTON_VARIANT.QUIET} onClick={still}>
          Cancel
        </Button>
        <Button
          variant={BUTTON_VARIANT.PRIMARY}
          disabled={beat < MANAGERS_BEAT.PICK}
          onClick={still}
        >
          Create
        </Button>
      </div>
    </section>
  );
}

function ChatIntro({ manager }: { manager: ManagerId }): React.JSX.Element {
  const { name } = TEAM[manager];

  return (
    <>
      <header className="ui-landing-chat-intro">
        <ManagerMark manager={manager} size={MANAGER_FACE_SIZE.HEADER} />
        <Text as={TEXT_ELEMENT.H2} variant={TEXT_VARIANT.TITLE}>
          {name}
        </Text>
        <Text tone={TEXT_TONE.MUTED}>{managerChatIntro(name)}</Text>
        <Button
          variant={BUTTON_VARIANT.OUTLINE}
          size={BUTTON_SIZE.COMPACT}
          icon={<GLYPH.RENAME />}
          onClick={still}
        >
          {MANAGER_CHAT_INTRO.EDIT}
        </Button>
      </header>
      <LabeledRule>{dayRuleText(STORY_NOW, STORY_NOW)}</LabeledRule>
    </>
  );
}

function ManagerHello({ beat }: { beat: number }): React.JSX.Element {
  const reached = (at: number) => beat >= at;

  const composer = reached(MANAGERS_BEAT.STARTERS) ? (
    <ChatComposer label="Add a note" tools={false}>
      <ChoiceList
        legend="Options"
        options={STARTERS}
        value={[]}
        select={CHOICE_SELECT.ONE}
        look={CHOICE_LOOK.MARKED}
        numbered
        onChange={still}
      />
    </ChatComposer>
  ) : (
    <ManagerComposer manager={MANAGER.BACKEND} />
  );

  return (
    <ChatPage
      manager={MANAGER.BACKEND}
      holds={reached(MANAGERS_BEAT.STARTERS) ? STARTER_HOLDS : undefined}
      composer={composer}
    >
      <ChatIntro manager={MANAGER.BACKEND} />
      <TeamMessage from={managerSpeaker(MANAGER.BACKEND)} ago={0}>
        <Text>{`Hi, I'm ${PICKED_TEMPLATE.name}.`}</Text>
      </TeamMessage>
      <Entering shown={reached(MANAGERS_BEAT.CHARGE)}>
        <TeamMessage from={managerSpeaker(MANAGER.BACKEND)} ago={0}>
          <Text>I'll be in charge of APIs, the data model, services, and integrations.</Text>
        </TeamMessage>
      </Entering>
      <Entering shown={reached(MANAGERS_BEAT.STARTERS)}>
        <TeamMessage from={managerSpeaker(MANAGER.BACKEND)} ago={0}>
          <Text>
            How should I get started? I can look over open backend issues, find the slowest
            endpoints, or check the next migration.
          </Text>
        </TeamMessage>
      </Entering>
    </ChatPage>
  );
}

function ManagersScene(): React.JSX.Element {
  const ref = useRef<HTMLDivElement>(null);
  const beat = useTimeline(ref, MANAGERS_BEATS);
  const point = usePointer(ref, pointerAt(MANAGERS_AIM, beat), beat);

  return (
    <div
      ref={ref}
      className="ui-landing-scene ui-landing-closeup"
      role="img"
      aria-label="A Manager made from the Backend Engineer template introduces itself and asks how to get started"
      {...DESKTOP_SURFACE}
    >
      <div className="ui-landing-closeup-cards" inert>
        <ColumnCard>
          {beat >= MANAGERS_BEAT.HELLO ? <ManagerHello beat={beat} /> : <NewManager beat={beat} />}
        </ColumnCard>
      </div>
      <DemoPointer point={point} pressed={MANAGERS_PRESSES.has(beat)} />
    </div>
  );
}

const FEED_NOTICES: readonly LandingNotice[] = [
  {
    manager: MANAGER.QA,
    title: "Billing export test",
    ago: 35,
    words: "Quarantined the billing export test, and filed the flake with its stack trace.",
  },
  {
    manager: MANAGER.BACKEND,
    title: CHIEF_TASK.SSO,
    ago: 80,
    words: (
      <>
        <TaskRef name={CHIEF_TASK.SSO} /> has a pull request up, and its checks pass.
      </>
    ),
  },
];

function InboxFeed({
  picked,
  answered,
}: {
  picked: boolean;
  answered: boolean;
}): React.JSX.Element {
  return (
    <section className="ui-landing-inbox-feed" aria-label="Inbox">
      <LandingInboxHead />
      <LandingFeed
        asks={[
          {
            ask: INBOX_ASK,
            picked: picked ? PROGRESS.ACCOUNT : null,
            answered,
          },
        ]}
        notices={FEED_NOTICES}
      />
    </section>
  );
}

function InboxScene(): React.JSX.Element {
  const ref = useRef<HTMLDivElement>(null);
  const beat = useTimeline(ref, INBOX_BEATS);
  const point = usePointer(ref, pointerAt(INBOX_AIM, beat), beat);

  return (
    <div
      ref={ref}
      className="ui-landing-scene ui-landing-closeup"
      role="img"
      aria-label="The Inbox: a Manager asks you to choose, you pick an option and send it, and the cards below report finished work"
      {...DESKTOP_SURFACE}
    >
      <div className="ui-landing-closeup-cards" inert>
        <ColumnCard>
          <InboxFeed picked={beat >= INBOX_BEAT.PICK} answered={beat >= INBOX_BEAT.ANSWERED} />
        </ColumnCard>
      </div>
      <DemoPointer point={point} pressed={INBOX_PRESSES.has(beat)} />
    </div>
  );
}

function managerAuthor(manager: ManagerId): CommentAuthor {
  return {
    name: TEAM[manager].name,
    face: <ManagerMark manager={manager} size={MANAGER_FACE_SIZE.ROW} />,
  };
}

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

  return (
    <Card look={CARD_LOOK.SURFACE}>
      <div className="ui-landing-starts-cards">
        <span className="ui-landing-crumb">
          <ProviderMark provider={MARK_PROVIDER.SLACK} size={PROVIDER_MARK_SIZE.ICON} />
          {SLACK.CHANNEL}
        </span>
        <Comment author={managerAuthor(MANAGER.CHIEF)} at={STORY_NOW - 30 * MINUTE} now={STORY_NOW}>
          <Text>{SLACK.CHECK_IN}</Text>
        </Comment>
        <StartsPart shown={step >= 1}>
          <Comment author={member} at={STORY_NOW - 20 * MINUTE} now={STORY_NOW}>
            <Text>{SLACK.REPLY}</Text>
            <StartsPart shown={step >= 2}>
              <span className="ui-landing-starts-reactions">
                <Badge>{`${ACK_REACTION} 1`}</Badge>
              </span>
            </StartsPart>
          </Comment>
        </StartsPart>
        <StartsPart shown={step >= 3}>
          <Comment
            author={managerAuthor(MANAGER.CHIEF)}
            at={STORY_NOW - 19 * MINUTE}
            now={STORY_NOW}
          >
            <Text>{SLACK.ANSWER}</Text>
          </Comment>
        </StartsPart>
        <StartsPart shown={step >= 4}>
          <Comment author={managerAuthor(MANAGER.BACKEND)} at={STORY_NOW} now={STORY_NOW}>
            <Text>{SLACK.MERGED}</Text>
          </Comment>
        </StartsPart>
      </div>
    </Card>
  );
}

function StartTerminal({ step }: { step: number }): React.JSX.Element {
  const printed = step >= STARTS_STORY.LAST ? START.ANSWER : START.ANSWER.map(() => " ");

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
  const played = useStory(ref, STARTS_STORY.STEPS, STARTS_BEAT);
  const step = Math.min(played, STARTS_STORY.LAST);
  const turning = played === STARTS_STORY.TURN && !heldStill();

  return (
    <div
      ref={ref}
      className="ui-landing-scene ui-landing-starts"
      role="img"
      aria-label="In Slack, the Chief of Staff posts under its own name, your reply in its thread reaches it, and the Backend Engineer posts the merge; below, a vespin command starts an agent from a terminal"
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

function KeysScene(): React.JSX.Element {
  const marks = new Map<number, ReactNode>([
    [KEY_HUB - 2, <HarnessMark key="claude" provider={MODEL_PROVIDER.ANTHROPIC} />],
    [KEY_HUB - 1, <HarnessMark key="codex" provider={MODEL_PROVIDER.OPENAI} />],
    [KEY_HUB, <ProductMark key="vespin" inherit />],
    [KEY_HUB + 1, <HarnessMark key="gemini" provider={MODEL_PROVIDER.GOOGLE} />],
    [KEY_HUB + 2, <HarnessMark key="cursor" provider={MODEL_PROVIDER.CURSOR} />],
  ]);

  return (
    <div
      className="ui-landing-scene ui-landing-keys"
      role="img"
      aria-label={`Claude's and OpenAI's marks lit left of ${PRODUCT_NAME}'s, and Gemini's and Cursor's right of it`}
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

function WallMark({ tile }: { tile: WallTile }): ReactNode {
  if (tile === BLANK) return null;

  if (tile === HUB) return <ProductMark inherit />;

  return <ProviderMark provider={tile} size={PROVIDER_MARK_SIZE.TILE} />;
}

function tilesFromHub(row: number, rowLength: number, place: number): number {
  return Math.hypot(place - (rowLength - 1) / 2, row - (INTEGRATION_WALL.length - 1) / 2);
}

function IntegrationsScene(): React.JSX.Element {
  return (
    <div
      className="ui-landing-scene ui-landing-integrations"
      role="img"
      aria-label={`${PRODUCT_NAME}'s mark among the tools it connects to: ${INTEGRATION_NAMES}`}
      {...DESKTOP_SURFACE}
    >
      <div className="ui-landing-integration-wall" aria-hidden="true">
        {INTEGRATION_WALL.map((tiles, row) => (
          <div key={tiles.join()} className="ui-landing-integration-row">
            {tiles.map((tile, place) => (
              <span
                key={place}
                className="ui-landing-integration-tile"
                data-hub={tile === HUB || undefined}
                style={cssCustomProperties({
                  "--ui-landing-integration-far": tilesFromHub(row, tiles.length, place),
                })}
              >
                <WallMark tile={tile} />
              </span>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

function DesktopChief(): React.JSX.Element {
  return (
    <DesktopFrame
      sidebar={<DesktopSidebar place={DESKTOP_PLACE.MANAGER} manager={MANAGER.CHIEF} />}
    >
      <ChatPage manager={MANAGER.CHIEF} composer={<ManagerComposer manager={MANAGER.CHIEF} />}>
        <TeamMessage from={MEMBER_SPEAKER} ago={90}>
          <Text>{CHIEF_ASK}</Text>
        </TeamMessage>
        <ChiefHandOff />
        <ChiefCheckIn />
      </ChatPage>
    </DesktopFrame>
  );
}

function PhonePlaces(): React.JSX.Element {
  return (
    <nav className="ui-landing-phone-places" aria-label="Places">
      <BarItems>
        <BarItem icon={<GLYPH.MANAGER />} label={TEAM[MANAGER.CHIEF].name} onPress={still}>
          Chief
        </BarItem>
        <BarItem
          icon={<InboxIcon />}
          current
          count={{ value: 1, noun: "needs you" }}
          onPress={still}
        >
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
  );
}

function PhoneInbox(): React.JSX.Element {
  return (
    <div className="ui-landing-phone-app">
      <LandingInboxHead lead={<WorkspaceFace size={AVATAR_SIZE.ROW} />} />
      <div className="ui-landing-phone-feed">
        <LandingFeed
          asks={[{ ask: INBOX_ASK, picked: null, answered: false }]}
          notices={FEED_NOTICES}
        />
      </div>
      <PhonePlaces />
    </div>
  );
}

function DevicesScene(): React.JSX.Element {
  return (
    <div className="ui-landing-scene ui-landing-devices">
      <div className="ui-landing-devices-window">
        <DesktopWindow label="Your Chief of Staff's chat in the Mac app">
          <DesktopChief />
        </DesktopWindow>
      </div>
      <div className="ui-landing-devices-phone">
        <LandingPhone label="The Inbox on a phone, a Manager's question on top">
          <PhoneInbox />
        </LandingPhone>
      </div>
    </div>
  );
}

const SCENES: Readonly<Record<LandingScene, () => React.JSX.Element>> = {
  [LANDING_SCENE.CHIEF]: ChiefScene,
  [LANDING_SCENE.MANAGERS]: ManagersScene,
  [LANDING_SCENE.INBOX]: InboxScene,
  [LANDING_SCENE.STARTS]: StartsScene,
  [LANDING_SCENE.KEYS]: KeysScene,
  [LANDING_SCENE.INTEGRATIONS]: IntegrationsScene,
  [LANDING_SCENE.DEVICES]: DevicesScene,
};

export function LandingSceneView({ scene }: { scene: LandingScene }): React.JSX.Element {
  const Scene = SCENES[scene];

  return <Scene />;
}
