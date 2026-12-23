import { MODEL_PROVIDER } from "@repo/features/models-wire";
import { THEME } from "@repo/settings";
import { useEffect, useRef, useState } from "react";
import { cssCustomProperties } from "../../css.js";
import { PROFILE, surfaceAttributes } from "../../tokens/surface.js";
import { Text } from "../text/text.js";
import {
  DESKTOP_PLACE,
  DesktopFrame,
  DesktopSidebar,
  MANAGER,
  type ManagerId,
  ROSTER_AGENTS,
  type RosterAgent,
} from "./landing-desktop.js";
import { DemoPointer, usePointer } from "./landing-pointer.js";
import { useTimeline, useTyping } from "./landing-story.js";
import {
  type LandingAsk,
  LandingFeed,
  LandingInboxHead,
  type LandingNotice,
  ManagerComposer,
  ManagerPageHead,
  ManagerRef,
  MEMBER_SPEAKER,
  managerSpeaker,
  PullRequestRef,
  TaskRef,
  TeamMessage,
} from "./landing-team.js";

const APP_SURFACE = surfaceAttributes(PROFILE.DESKTOP, THEME.DARK);

const LEAST_WIDTH = 1040;

const STORY_TASK = { ID: "reminders", NAME: "Invite reminders" } as const;

const ASK_WORDS = "Remind invitees after three days, and let invites be withdrawn.";

const WITHDRAW = { SENDER: "sender", ADMINS: "admins" } as const;

const QUESTION: LandingAsk = {
  manager: MANAGER.BACKEND,
  title: "Who can withdraw an invite?",
  ago: 1,
  words:
    "Invite reminders is in. Before its agent wires up withdrawing: who should be able to withdraw an invite?",
  options: [
    { value: WITHDRAW.SENDER, label: "The sender or any admin", recommended: true },
    { value: WITHDRAW.ADMINS, label: "Only admins" },
  ],
};

const NOTICES: readonly LandingNotice[] = [
  {
    manager: MANAGER.FRONTEND,
    title: "Onboarding checklist",
    ago: 14,
    words: "The onboarding checklist's pull request is open, and its checks pass.",
  },
];

const BEAT = {
  REST: 0,
  AIM_FIELD: 1,
  TYPE: 2,
  AIM_SEND: 3,
  SENT: 4,
  REPLY: 5,
  WORK: 6,
  ASKED: 7,
  AIM_INBOX: 8,
  INBOX: 9,
  AIM_PICK: 10,
  PICK: 11,
  AIM_ANSWER: 12,
  ANSWER: 13,
  AIM_CHIEF: 14,
  CHIEF: 15,
  SETTLE: 16,
} as const;

const STORY_BEATS: readonly number[] = [
  1100, 700, 3000, 700, 900, 1600, 900, 1000, 700, 900, 700, 600, 700, 1000, 800, 2600, 1200,
];

const POINTER_AIM = new Map<number, string | null>([
  [BEAT.REST, null],
  [BEAT.AIM_FIELD, ".ui-hero-chat textarea"],
  [BEAT.AIM_SEND, '.ui-hero-chat button[aria-label="Send"]'],
  [BEAT.REPLY, null],
  [BEAT.AIM_INBOX, ".ui-hero-app .sidebar-places > :first-child"],
  [BEAT.AIM_PICK, ".ui-hero-feed .ui-landing-ask-presses > :first-child"],
  [BEAT.AIM_ANSWER, '.ui-hero-feed .ui-landing-ask-reply button[aria-label="Send"]'],
  [BEAT.AIM_CHIEF, '.ui-hero-app nav[aria-label="Chief of Staff"] li'],
  [BEAT.SETTLE, null],
]);

const PRESSES: ReadonlySet<number> = new Set([
  BEAT.TYPE,
  BEAT.SENT,
  BEAT.INBOX,
  BEAT.PICK,
  BEAT.ANSWER,
  BEAT.CHIEF,
]);

const VIEW = { CHIEF: "chief", INBOX: "inbox" } as const;

type View = (typeof VIEW)[keyof typeof VIEW];

function pointerTarget(beat: number): string | null {
  for (let at = beat; at >= 0; at -= 1) {
    const aim = POINTER_AIM.get(at);

    if (aim !== undefined) return aim;
  }

  return null;
}

function storyView(beat: number): View {
  return beat >= BEAT.INBOX && beat < BEAT.CHIEF ? VIEW.INBOX : VIEW.CHIEF;
}

function storyAgents(beat: number): readonly RosterAgent[] {
  if (beat < BEAT.REPLY) return ROSTER_AGENTS;

  const done = beat >= BEAT.CHIEF;
  const asking = beat >= BEAT.ASKED && beat < BEAT.ANSWER;

  const story: RosterAgent = {
    id: STORY_TASK.ID,
    name: STORY_TASK.NAME,
    manager: MANAGER.BACKEND,
    provider: MODEL_PROVIDER.ANTHROPIC,
    working: !done && !asking,
    waits: asking ? 1 : 0,
    ago: 0,
  };

  return [story, ...ROSTER_AGENTS];
}

function storyWorking(beat: number): readonly ManagerId[] {
  if (beat === BEAT.SENT) return [MANAGER.CHIEF];

  if (beat >= BEAT.REPLY && beat < BEAT.CHIEF) return [MANAGER.BACKEND];

  return [];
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

function WindowLights(): React.JSX.Element {
  return (
    <span className="ui-hero-lights" aria-hidden="true">
      <i />
      <i />
      <i />
    </span>
  );
}

function ChiefPage({ beat, draft }: { beat: number; draft: string }): React.JSX.Element {
  const reached = (at: number) => beat >= at;

  return (
    <section className="ui-hero-sheet ui-hero-chat" aria-label="Chief of Staff">
      <ManagerPageHead manager={MANAGER.CHIEF} />
      <div className="ui-hero-log">
        <span className="ui-hero-log-room" aria-hidden="true" />
        <div className="ui-hero-log-lines">
          <TeamMessage from={managerSpeaker(MANAGER.CHIEF)} ago={180}>
            <Text>
              Morning. <ManagerRef manager={MANAGER.BACKEND} /> is two sub-tasks from staying under
              GitHub's rate limit, and <ManagerRef manager={MANAGER.FRONTEND} /> is on the
              onboarding checklist. Nothing needs you yet.
            </Text>
          </TeamMessage>
          {reached(BEAT.SENT) ? (
            <div className="ui-landing-enter">
              <TeamMessage from={MEMBER_SPEAKER} ago={2}>
                <Text>{ASK_WORDS}</Text>
              </TeamMessage>
            </div>
          ) : null}
          {reached(BEAT.REPLY) ? (
            <div className="ui-landing-enter">
              <TeamMessage from={managerSpeaker(MANAGER.CHIEF)} ago={2}>
                <Text>
                  On it. That's backend work, so I handed it to{" "}
                  <ManagerRef manager={MANAGER.BACKEND} /> as <TaskRef name={STORY_TASK.NAME} />.
                  I'll check in when it's ready.
                </Text>
              </TeamMessage>
            </div>
          ) : null}
          {reached(BEAT.CHIEF) ? (
            <div className="ui-landing-enter">
              <TeamMessage from={managerSpeaker(MANAGER.CHIEF)} ago={0}>
                <Text>
                  <TaskRef name={STORY_TASK.NAME} /> is ready for review: invitees get one reminder
                  after three days, and the sender or any admin can withdraw an invite:{" "}
                  <PullRequestRef number={218} title="feat(invites): reminders and withdrawal" />.
                </Text>
              </TeamMessage>
            </div>
          ) : null}
        </div>
      </div>
      <div className="ui-hero-agent-foot">
        <ManagerComposer manager={MANAGER.CHIEF} words={draft} typing={beat === BEAT.TYPE} />
      </div>
    </section>
  );
}

function InboxPage({ beat }: { beat: number }): React.JSX.Element {
  const answered = beat >= BEAT.ANSWER;

  return (
    <section className="ui-hero-sheet ui-hero-feed" aria-label="Inbox">
      <LandingInboxHead />
      <LandingFeed
        asks={[
          {
            ask: QUESTION,
            picked: beat >= BEAT.PICK ? WITHDRAW.SENDER : null,
            answered,
          },
        ]}
        notices={NOTICES}
      />
    </section>
  );
}

export function LandingHeroApp(): React.JSX.Element {
  const fit = useAppFit();
  const app = useRef<HTMLDivElement>(null);
  const beat = useTimeline(app, STORY_BEATS);
  const typed = useTyping(ASK_WORDS, beat === BEAT.TYPE, false);
  const view = storyView(beat);
  const point = usePointer(fit.ref, pointerTarget(beat), beat);
  const draft = beat === BEAT.TYPE ? typed : beat === BEAT.AIM_SEND ? ASK_WORDS : "";

  return (
    <section
      ref={fit.ref}
      className="ui-hero-app-room"
      role="img"
      aria-label="The Mac app: you ask your Chief of Staff for a change, it hands the work to the Backend Engineer Manager, you answer the Manager's question in the Inbox, and the Chief of Staff reports the pull request"
      style={fit.style}
      data-scaled={fit.scale < 1}
    >
      <div ref={app} className="ui-hero-app" inert {...APP_SURFACE}>
        <DesktopFrame
          lights={<WindowLights />}
          sidebar={
            <DesktopSidebar
              place={view === VIEW.INBOX ? DESKTOP_PLACE.INBOX : DESKTOP_PLACE.MANAGER}
              manager={MANAGER.CHIEF}
              unread={beat >= BEAT.ASKED && beat < BEAT.ANSWER}
              agents={storyAgents(beat)}
              working={storyWorking(beat)}
            />
          }
        >
          {view === VIEW.INBOX ? (
            <InboxPage beat={beat} />
          ) : (
            <ChiefPage beat={beat} draft={draft} />
          )}
        </DesktopFrame>
      </div>
      <DemoPointer point={point} pressed={PRESSES.has(beat)} />
    </section>
  );
}
