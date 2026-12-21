import { type InboxSpec, LIVED_IN_MANAGER_KEY } from "./lived-in-stories.js";

export interface ChiefExchange {
  readonly key: string;
  readonly ask: string;
  readonly answer: string;
  readonly opens?: InboxSpec;
  readonly recent?: true;
  readonly requires?: (typeof LIVED_IN_MANAGER_KEY)[keyof typeof LIVED_IN_MANAGER_KEY];
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

interface ChiefThreadLine {
  readonly ago: number;
  readonly text: string;
  readonly from?: "DEAN";
}

export interface ChiefThread extends ChiefThreadLine {
  readonly replies: readonly ChiefThreadLine[];
}

export const LIVED_IN_CHIEF_THREADS: readonly ChiefThread[] = [
  {
    ago: 3 * DAY + 2 * HOUR,
    from: "DEAN",
    text: "I want the iPhone app to be where you answer your agents when you're away from your desk. Right now you can read everything on the phone, but actually answering an ask takes too many taps, and half the time I end up waiting until I'm back at my Mac.\n\nI want the Inbox on iOS to open straight into the asks that need me, one card at a time. Swipe right to take the recommended answer, swipe left to snooze, and tap to open the full thread if I want to write something. Notifications should do the same thing: long-press an ask and pick an option right there without opening the app.\n\nI also want to be able to answer by voice. Hold the mic in the reply box, say what I want, and it sends to that thread.\n\nCharles and I are splitting this. I'm taking the Inbox cards and the notification actions. Charles is taking the voice replies and making sure a reply sent offline still lands once the phone is back online.\n\nCan you get the iOS engineer set up on this?",
    replies: [
      {
        ago: 3 * DAY + 1 * HOUR + 56 * MINUTE,
        text: "I handed it to iOS engineer as a new project, Answer from your phone, with your message word for word.\n\nIt runs your half:\n- **Inbox cards:** the iOS Inbox opens on the asks that need you, one card at a time, swipe right for the recommended answer and left to snooze.\n- **Notification actions:** long-press an ask's notification to pick one of its options without opening the app.\n\nCharles's half is voice replies from the reply box and replies that wait offline until the phone reconnects. I told Charles's Chief of Staff so it can bring him in. iOS engineer will keep both halves on the same reply path, so a swipe, a notification action and a voice reply all answer an ask the same way the desktop does.\n\nBefore building anything, it will write a short plan:\n- which asks a swipe can answer, and what happens to an ask with no recommended answer\n- what a notification shows for an ask with more than three options\n- how a reply sent offline shows while it waits\n- the list of PRs\n\nThe plan will list the decisions you need to make, and iOS engineer will bring them to you in its own chat.\n\nOne thing to know up front: notification actions need a new TestFlight build before anyone can try them, so that half lands with the next ios release, not the next desktop one.",
      },
      {
        ago: 2 * DAY + 22 * HOUR,
        text: "The Answer from your phone plan is ready. Nothing gets built until you answer its questions.\n\n**Decision for you:** iOS engineer has 7 questions in one form in its own chat, each with a recommended answer.\n\nIt has also proposed two pieces to share with Charles's half:\n- **One reply path:** swipes, notification actions and voice replies all send through the same queue, so an offline answer waits the same way whichever way you gave it.\n- **Asks with no recommended answer:** swiping right opens the thread instead of guessing.",
      },
    ],
  },
  {
    ago: 2 * DAY + 5 * HOUR,
    from: "DEAN",
    text: "Can we stop the sidebar from jumping when an agent finishes",
    replies: [
      {
        ago: 2 * DAY + 4 * HOUR + 57 * MINUTE,
        text: "I started an agent on the sidebar jump. Nothing has changed in the app yet.\n\nWhat happens now: when an agent finishes, its row moves from the working group to the bottom of its Manager's list, and every row under it shifts up at once. If you're about to click one, you hit the wrong row. The agent will keep a finished row where it is until you move the mouse out of the sidebar, then let it settle.\n\nWhen it merges I'll send you a before/after recording.",
      },
      {
        ago: 2 * DAY + 3 * HOUR + 25 * MINUTE,
        text: "The sidebar no longer jumps when an agent finishes. #15112 has merged.\n\n- **While you're in the sidebar:** a finished agent's row stays put and only its status changes.\n- **Once you move away:** rows settle into their new order in one short slide.\n- **iOS:** no change was needed, since the iOS sidebar only reorders when you pull to refresh.\n\nThe agent marked the task done.",
      },
    ],
  },
  {
    ago: 1 * DAY + 22 * HOUR,
    from: "DEAN",
    text: "how much did sandboxes cost us last week?",
    replies: [
      {
        ago: 1 * DAY + 21 * HOUR + 58 * MINUTE,
        text: "About $4,200, up 22% from the week before. That's from Infra & costs' Monday cost report.\n- **Running sandboxes:** about $2,900. This tracks how many agents ran, and that was up about 15%.\n- **Paused sandboxes kept warm:** about $700. A paused sandbox stays warm for 60 minutes so a follow-up message starts fast.\n- **Snapshots:** about $600, and that's the part growing fastest. Deleted sandboxes are leaving their snapshots behind.\n\nI haven't checked which sandboxes the leftover snapshots belong to.",
      },
      {
        ago: 1 * DAY + 21 * HOUR + 55 * MINUTE,
        from: "DEAN",
        text: "What would you cut first?",
      },
      {
        ago: 1 * DAY + 21 * HOUR + 53 * MINUTE,
        text: "The snapshots. They're pure waste: nobody can resume a deleted sandbox, so nothing is lost by deleting what it left behind. Cutting them also stops the fastest-growing line instead of trimming a steady one.\n\nThe warm window is a real tradeoff. Shorter saves money, but a reply that comes in after the window waits for a cold start, about 20 seconds instead of 2. I'd look at that second, with numbers on how often replies land between 20 and 60 minutes.\n\n**Decision for you:** start with the snapshots, look at the warm window too, or leave both? I recommend starting with the snapshots.",
      },
      { ago: 1 * DAY + 21 * HOUR + 50 * MINUTE, from: "DEAN", text: "Snapshots first" },
      {
        ago: 1 * DAY + 21 * HOUR + 48 * MINUTE,
        text: "I asked Infra & costs to start on the snapshots. Once it's built:\n- **New deletes:** deleting a sandbox also deletes its snapshots.\n- **What's already there:** a one-time sweep removes snapshots whose sandbox is gone.\n\nIt will also pull the warm-window numbers so you have them when you want to look at it.",
      },
      {
        ago: 1 * DAY + 14 * HOUR,
        text: "The snapshot fix is ready: #15189 is open and its checks pass.\n\n- **What it does:** deleting a sandbox now deletes its snapshots, and a one-time sweep clears about 1.2 TB left behind.\n- **What it saves:** roughly $500 a week at current usage.\n- **Warm window:** Infra & costs has the numbers and asks separately whether to drop it to 20 minutes.\n\nBoth asks are in your Inbox.",
      },
    ],
  },
  {
    ago: 1 * DAY + 3 * HOUR,
    from: "DEAN",
    text: "Toasts are covering the send button when the window is narrow. Please fix",
    replies: [
      {
        ago: 1 * DAY + 2 * HOUR + 57 * MINUTE,
        text: "I started an agent on the toasts. It isn't fixed yet.\n\nToasts sit in the bottom-right corner, and below about 900px wide that's right on top of the composer's send button. The agent will check every place a toast can show, with before and after screenshots at a narrow and a wide window.\n\nWhen it merges, I'll send you the after screenshot.",
      },
      {
        ago: 1 * DAY + 2 * HOUR + 25 * MINUTE,
        text: "The toasts aren't fixed yet; they need your call first. The agent found the composer isn't the only thing they cover. At narrow widths they also sit over the Inbox's answer box and the last row of a long task list.\n\nSo wherever they move, it changes every page. **Decision for you:** which should it be?\n- **A (recommended):** move toasts to the top center, under the window bar. Nothing you type into lives there, and it's where the eye already is after clicking.\n- **B:** keep them bottom-right but lift them above the composer when one is showing. Pages without a composer stay as they are.\n- **C:** keep the corner and just make them shorter-lived, so they're gone before you reach for Send.\n\nThe agent is waiting on your answer.",
      },
      { ago: 1 * DAY + 2 * HOUR + 18 * MINUTE, from: "DEAN", text: "A: top center" },
      {
        ago: 21 * HOUR,
        text: "**Toasts (#15158):** merged. Toasts now show at the top center on every page, and nothing at the bottom is covered.",
      },
    ],
  },
  {
    ago: 9 * HOUR,
    text: "Bug Fixer's nightly Sentry sweep finished:\n\n- **Fixed in v0.63.0:** 14 issues haven't fired since the release went out. Bug Fixer wants to close them, and that ask is in your Inbox.\n- **New overnight:** one, a race when a paused sandbox resumes. Bug Fixer has an agent on it already.\n- **Still open from last week:** none.\n\nCrash reports are down from 61 a day to 23 since v0.63.0. About 1 in 20 of those come from processes the app didn't start; Code health is writing a fix to drop them and will bring it to you. Nothing else needs you.",
    replies: [],
  },
  {
    ago: 7 * HOUR,
    from: "DEAN",
    text: "the toast now covers the task tabs when I rename a task?",
    replies: [
      {
        ago: 6 * HOUR + 57 * MINUTE,
        text: "It does. The toast move (#15158) put toasts at the top center, and on a task page the title and the agent tabs sit right there. Renaming shows a \"Renamed\" toast for 4 seconds, over the tabs you'd click next.\n\nThe toast covers the tabs only on pages with a title row; Home and the Inbox have nothing under it.\n\n**Decision for you:** should toasts sit below the title row on pages that have one? That's task pages and Manager pages. I'd do that. It keeps option A everywhere else and doesn't bring back the composer problem.",
      },
      { ago: 6 * HOUR, from: "DEAN", text: "Yes, below the title row" },
      {
        ago: 5 * HOUR + 58 * MINUTE,
        text: "A small follow-up PR moves toasts below the title row wherever there is one, such as a task page or a Manager's page. Pages without one stay as they are, so the composer stays clear. I'll send you the after screenshots of a task page and a Manager page when it merges.",
      },
      {
        ago: 2 * HOUR,
        text: "Toasts sit below the title row now: #15177 merged. Renaming a task no longer covers its tabs, and pages without a title row still show toasts at the top.\n\nThat finishes the toast fixes, and the agent closed the task.",
      },
    ],
  },
];

export const LIVED_IN_CHIEF_ROLLUP = "rollup";

export const LIVED_IN_CHIEF_EXCHANGES: readonly ChiefExchange[] = [
  {
    key: LIVED_IN_CHIEF_ROLLUP,
    ask: "Hey, can you tell me what all my Managers are working on?",
    answer: "",
  },
  {
    key: "mergeable",
    recent: true,
    ask: "Is there anything we can merge right now?",
    answer:
      "18 of your open PRs could merge now, and none has auto-merge on. I'd ask each PR's agent first whether it's holding on purpose, then arm the rest. The ask is in your Inbox; I haven't touched any PRs yet.",
    opens: {
      title: "Arm auto-merge on your 18 mergeable PRs?",
      thread: [
        {
          ago: 64 * 60_000,
          text: "18 of your open PRs pass CI and could merge now, and none has auto-merge on. Some agents may be holding theirs on purpose, for a review or device screenshots.",
          options: ["Check with their agents first", "Arm all 18"],
          recommended: "Check with their agents first",
        },
      ],
    },
  },
  {
    key: "prs-a-week",
    ask: "How many PRs are we shipping a week?",
    answer:
      "About 1,000 a week lately: 1,027 the week of Nov 16 and 1,002 last week. Last week about half were yours and most of the rest Charles's; the agent bot opened a few dozen.",
  },
  {
    key: "ci-time",
    ask: "How long does CI take on average?",
    answer:
      "About 5 minutes. A passing run averages 4.8 minutes, and 9 in 10 finish within 6. CodeQL runs beside it and takes about 8, so that's closer to how long a PR waits for green.",
  },
  {
    key: "release-blocker",
    requires: LIVED_IN_MANAGER_KEY.RELEASES,
    ask: "What's blocking the release?",
    answer: "Only your go-ahead. v0.64.0 is ready, and its ask is in your Inbox.",
  },
  {
    key: "babysit",
    recent: true,
    requires: LIVED_IN_MANAGER_KEY.RELEASES,
    ask: "Address the review comment on #15196 and push the fix. Then babysit it",
    answer:
      "Pushed the fix for the review comment on #15196 and resolved its thread. Auto-merge is on, and CI is running on the new commit. I'll check back every 10 minutes and only tell you if something breaks.",
  },
  {
    key: "on-my-mac",
    recent: true,
    ask: "GitHub won't let the app push workflow files. Run it on my Mac for me",
    answer:
      "Done: I committed the workflow change from your Mac, and it's on your branch. Auto-merge is on; I'll watch CI and tell you only if it fails.",
  },
];
