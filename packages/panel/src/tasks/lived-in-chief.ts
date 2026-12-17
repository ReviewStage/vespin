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
    ago: 15 * DAY + 6 * HOUR,
    from: "DEAN",
    text: "I want to reorganize the experience around managers and rethink how they relate to tasks and agents. I want to be able to assign tasks to managers, possibly in addition to humans, so maybe with a separate field. I also want to be able to delegate tasks to agents. I guess that's already how we do it today for agents.\n\nIn the sidebar, I want to show individual agents instead of tasks and group the agents under their corresponding manager. I also don't really want users creating tasks. I want them to mainly talk to managers. In particular, everyone is going to have their own chief of staff manager. That's a special type of manager that gets created when they create their account.\n\nWhen the user first logs into the app after creating their account, they'll have the option to ask their chief of staff to look through their repo and figure out or suggest some managers that would work well for their team.\n\nThe managers will still be shared across everyone, and everyone can see all the managers. You can still pin the managers that you want to pin. We'll also be taking out the new task composer and the new task box on the homepage, and just encouraging everyone to go through their chief of staff or another manager.\n\nCharles and I are going to be working on this reorganization together. I'm going to be handling assigning tasks to managers and reorganizing the sidebar, while Charles is going to be handling creating a chief of staff per user and having the chief of staff suggest managers with a prompt.\n\nLet's create a new manager to handle this project.",
    replies: [
      {
        ago: 15 * DAY + 6 * HOUR - 3 * MINUTE,
        text: "I made a new Manager, Managers-first, to run the reorganization, and gave it your message word for word.\n\nIt runs your half:\n- **Assigning tasks to Managers:** a separate field next to the human assignee.\n- **Sidebar:** agents grouped under their Manager instead of tasks, with pinned Managers kept.\n- **Task creation:** removing the New task composer and the new-task box on Home, steering everyone to their Chief of Staff or another Manager.\n\nCharles's half is a Chief of Staff for every user at sign-up, which on first login offers to read the repo and suggest Managers. I briefed Charles's Chief of Staff so it can tell him. Managers-first will agree with it on the pieces both halves share, such as how a Chief of Staff is marked and what Home shows once the new-task box is gone.\n\nBefore building anything, it will write a short plan:\n- how a task records its Manager\n- what the new sidebar does with tasks that have no agent and agents with no Manager\n- what removing task creation means for the CLI, iOS and agents\n- the list of PRs\n\nThe plan will list the decisions you need to make, and Managers-first will bring them to you in its own chat. Pin it if you want it in your sidebar.\n\nOne thing to know up front: adding a task field changes what released desktop, iOS and CLI builds read from the service. It will have to land in stages, so older apps keep working until they update.",
      },
      {
        ago: 15 * DAY + 3 * HOUR,
        text: "The Managers-first plan is ready. Nothing gets built until you answer its questions.\n\n**Decision for you:** Managers-first has 9 questions in one form in its own chat, each with a recommended answer.\n\nIt has also proposed three pieces to share with Charles's half:\n- **Chief of Staff marker:** a marker on each Chief of Staff Manager saying whose it is.\n- **Task field:** a Manager field on tasks.\n- **Home:** Home's box sends to your Chief of Staff's chat, and Charles's first-login offer is that chat's opening message.",
      },
    ],
  },
  {
    ago: 15 * DAY + 4 * HOUR,
    from: "DEAN",
    text: "Let's remove show more/show less from thread messages",
    replies: [
      {
        ago: 15 * DAY + 4 * HOUR - 2 * MINUTE,
        text: "I started an agent on removing Show more / Show less from thread messages. Nothing has changed in the app yet.\n\nOnce it lands, messages in Manager chat threads and in Inbox threads will show in full instead of cutting off at six lines. Replies still fold behind \"N earlier replies\", since that folds replies, not a message's own text. The agent will also check whether the iOS app cuts off thread messages, and fix that in a separate PR if it does.\n\nWhen it merges I'll send you a before/after screenshot.",
      },
      {
        ago: 15 * DAY + 2 * HOUR + 40 * MINUTE,
        text: 'Thread messages now show in full, with no Show more / Show less. #11874 has merged.\n\n- **Where it applies:** the Inbox feed, the Manager chat thread pane, and replies that are still sending or not delivered.\n- **What stays:** older replies still fold behind "N earlier replies".\n- **iOS:** no change was needed, since the iOS app never cut off message text.\n\nThe agent marked the task done.',
      },
    ],
  },
  {
    ago: 15 * DAY + 2 * HOUR,
    from: "DEAN",
    text: "why does my desktop app notification indicator show 7?",
    replies: [
      {
        ago: 15 * DAY + 2 * HOUR - 3 * MINUTE,
        text: "The Dock badge and the sidebar count different things.\n- **Dock badge (7):** every open Inbox item across all your workspaces. That's every question plus every notice you haven't acknowledged, the Inbox's old \"Open\" count from before the feed.\n- **Sidebar Inbox count (1):** only the feed's \"Needs you\" count, for this workspace.\n\nSo your 7 is probably that 1 plus 6 notices you haven't acknowledged, here or in another workspace. I haven't checked which ones they are.\n\n**Decision for you:** what should the Dock badge count? I recommend \"Needs you\" summed across your workspaces, so it matches the sidebar and only counts what's waiting on you. The other options are Unread, or leaving it as is.",
      },
      {
        ago: 15 * DAY + 2 * HOUR - 6 * MINUTE,
        from: "DEAN",
        text: "What do you think makes sense/what does Slack do?",
      },
      {
        ago: 15 * DAY + 2 * HOUR - 8 * MINUTE,
        text: "As I understand Slack (I didn't look it up just now), its Dock badge shows a number only for mentions and direct messages to you, across all your workspaces. When there's unread activity but nothing aimed at you, it shows a dot instead. When you're caught up, it shows nothing.\n\nI'd copy that:\n- **Number:** your \"Needs you\" count, added up across workspaces, the same number as the sidebar's Inbox count.\n- **Dot:** shown when there's unread activity but nothing needs you.\n- **Nothing:** when you're caught up.\n\nIt reuses counts we already compute and matches the sidebar. Electron can show the dot on the Dock icon directly.\n\n**Decision for you:** Slack-style (number plus dot), \"Needs you\" only with no dot, or leave the badge as it is? I recommend Slack-style.",
      },
      { ago: 15 * DAY + 2 * HOUR - 11 * MINUTE, from: "DEAN", text: "Slack-style" },
      {
        ago: 15 * DAY + 2 * HOUR - 13 * MINUTE,
        text: "I started an agent on the Slack-style Dock badge. Once it's built, the badge will work like this:\n- **A number:** how many items need you, added up across your workspaces. It uses the same logic as the sidebar's Inbox count.\n- **A dot:** shown when nothing needs you but something is unread.\n- **Nothing:** shown when you're caught up.\n\nIt's a desktop app change, so you'll only see it after the next desktop release. If the desktop app can't currently see everything the sidebar counts, the agent will check with me before widening what it sends.",
      },
      {
        ago: 14 * DAY + 20 * HOUR,
        text: "The Slack-style Dock badge has merged (#11901). You'll see it after the next desktop release.\n\n- **What it shows:** the number of threads that need you, across all your workspaces. If nothing needs you but something is unread, it shows a dot. When you're caught up, it shows nothing.\n- **Matches the sidebar:** it counts with the same rule as the sidebar's Inbox count, so the two can't drift apart.\n- **Snoozed threads:** they count only once they're due. Snoozed mentions are now held back in the sidebar count too.\n- **Web app:** the browser tab and the installed web app show the dot as well.\n\nThe agent marked the task done.",
      },
    ],
  },
  {
    ago: 15 * DAY + 1 * HOUR,
    from: "DEAN",
    text: "There's a double border at the top of the task page. Please fix",
    replies: [
      {
        ago: 15 * DAY + 1 * HOUR - 2 * MINUTE,
        text: "I started an agent on the double border. It isn't fixed yet.\n\nThe two lines are the window's top bar border and the task title bar's border. The agent will fix it in the shared page header, so every page draws a single line. It will check the task page and one other page with before and after screenshots.\n\nWhen it merges, I'll send you the after screenshot.",
      },
      {
        ago: 15 * DAY + 30 * MINUTE,
        text: "The double border isn't fixed yet; it needs your call first. The agent found it isn't only on the task page. Every page with a title row draws two lines: the content sheet's top edge right under the window bar, and the title row's own line 48px below it. The Tasks page and Manager pages look the same.\n\nSo whichever line goes, it changes every page. **Decision for you:** which should it be?\n- **A (recommended):** drop the title row's line, so the sheet's top edge is the only one. Rows of tabs keep their underline. This is the smallest change and looks the same on every page.\n- **B:** drop the sheet's top edge instead. The sheet's rounded top corners would then start with nothing across the top, which looks broken.\n- **C:** you actually meant the repeated title. The task name shows in the bar and again as the page's big heading.\n\nThe agent is waiting on your answer.",
      },
      { ago: 15 * DAY + 20 * MINUTE, from: "DEAN", text: "A: drop the title row's line" },
      {
        ago: 14 * DAY + 19 * HOUR,
        text: "**Double border (#11888):** merged. Every page now has one line at the top, and tab rows keep their underline.",
      },
    ],
  },
  {
    ago: 14 * DAY + 18 * HOUR,
    text: "The iOS device-check queue is shrinking now that #11983 has merged:\n\n- **Draft PRs** skip the device check until they're marked ready, unless they have the new `simulators` label.\n- **Merging or closing a PR** now cancels its running check.\n- **Review bots' pushes** no longer start checks. Agents' pushes still do.\n- **Main** now gets a full run of every test nightly at 2:00 AM your time, starting tonight.\n\nThe waiting queue dropped from 38 to 19 right away, with nothing left over from merged or closed PRs, and it should keep falling. Nothing needs you.",
    replies: [],
  },
  {
    ago: 14 * DAY + 17 * HOUR,
    from: "DEAN",
    text: "I thought there was a horizontal bar between task and agent tabs?",
    replies: [
      {
        ago: 14 * DAY + 17 * HOUR - 3 * MINUTE,
        text: "There was a line there, but the double-border fix (#11888) removed it. You picked option A then, \"drop the title row's line\", and that was the line between the task title and the agent tabs. Now a task page has one line at the top, above the title, and the tab row keeps only its underline below the tabs.\n\n**Decision for you:** should that line come back between the title and the tabs, on pages that have tabs? That would be task pages and Manager pages. I'd bring it back. It wouldn't recreate the double border, because the two lines would sit a full row apart.",
      },
      { ago: 14 * DAY + 16 * HOUR, from: "DEAN", text: "Bring it back where tabs follow" },
      {
        ago: 14 * DAY + 16 * HOUR - 2 * MINUTE,
        text: "A small follow-up PR brings it back where a row of tabs sits under the title, such as a task's agents or a Manager's views. Pages without tabs stay as they are, so the double border doesn't return. I'll send you the after screenshots of a task page and a Manager page when it merges.",
      },
      {
        ago: 14 * DAY + 12 * HOUR,
        text: "The line between the title and the tabs is back: #11932 merged. Task and Manager pages show it again. Pages without tabs, like task details, still have no line under the title, so the double border doesn't return.\n\nThat finishes all the header fixes, and the agent closed the task.",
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
