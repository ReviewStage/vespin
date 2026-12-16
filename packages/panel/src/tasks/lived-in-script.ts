import { AGENT_STATUS, CHECK_SUMMARY } from "@repo/features/agent-wire";
import { TASK_PRIORITY, TASK_STATUS } from "@repo/features/task-wire";
import { LIVED_IN_PICTURE } from "./lived-in-pictures.js";
import { type InboxSpec, LIVED_IN_MANAGER_KEY, type StorySpec } from "./lived-in-stories.js";

export const BEAT_TRIGGER = {
  CHAT: "chat",
  INBOX_ANSWER: "inbox-answer",
} as const;

export const BEAT_STEP = {
  WORK: "work",
  SAY: "say",
  ASK: "ask",
  REPLY: "reply",
  START: "start",
  FINISH: "finish",
  MERGE: "merge",
  REST: "rest",
} as const;

export const SCRIPTED_AGENT = {
  CHIEF_OF_STAFF: "chief-of-staff",
} as const;

interface ChatTrigger {
  readonly kind: typeof BEAT_TRIGGER.CHAT;
  readonly agent: string;
  readonly gist: readonly string[];
}

interface InboxAnswerTrigger {
  readonly kind: typeof BEAT_TRIGGER.INBOX_ANSWER;
  readonly title: string;
  readonly chose: string;
}

export interface ScriptedPicture {
  readonly id: string;
  readonly caption: string;
  readonly before?: string;
}

interface SayStep {
  readonly kind: typeof BEAT_STEP.SAY;
  readonly after: number;
  readonly text: string;
  readonly inThread?: true;
  readonly pictures?: readonly ScriptedPicture[];
  readonly ask?: InboxSpec;
}

export type BeatStep =
  | { readonly kind: typeof BEAT_STEP.WORK; readonly after: number }
  | SayStep
  | { readonly kind: typeof BEAT_STEP.ASK; readonly after: number; readonly ask: InboxSpec }
  | { readonly kind: typeof BEAT_STEP.REPLY; readonly after: number; readonly text: string }
  | {
      readonly kind: typeof BEAT_STEP.START;
      readonly after: number;
      readonly manager: string;
      readonly story: StorySpec;
    }
  | { readonly kind: typeof BEAT_STEP.FINISH; readonly after: number; readonly story: number }
  | {
      readonly kind: typeof BEAT_STEP.MERGE;
      readonly after: number;
      readonly stories?: readonly number[];
    }
  | { readonly kind: typeof BEAT_STEP.REST; readonly after: number };

export interface Beat {
  readonly name: string;
  readonly when: ChatTrigger | InboxAnswerTrigger;
  readonly plays: readonly BeatStep[];
}

const SECOND = 1000;

const DOUBLE_RULE: StorySpec = {
  n: 71,
  task: {
    name: "Sidebar double line",
    status: TASK_STATUS.IN_PROGRESS,
    priority: TASK_PRIORITY.MEDIUM,
    assignee: "DEAN",
    createdAgo: 0,
    updatedAgo: 0,
    description: "## Goal\n\n- The sidebar draws one line under More, not two.",
  },
  agent: {
    title: "Remove the sidebar's double line",
    status: AGENT_STATUS.RUNNING,
    startedBy: "DEAN",
    startedAgo: 0,
    pullRequest: {
      number: 15231,
      title: "fix(panel): draw the sidebar's rule under More once",
      checks: CHECK_SUMMARY.PASSING,
      additions: 3,
      deletions: 9,
      changedFiles: 2,
    },
    transcript: {
      brief: "There's a double line under More in the sidebar. Find out why and draw it once.",
      search: [
        'rg -n "sidebar-rule" packages/panel/src',
        "Find where the sidebar draws its rule",
        'packages/panel/src/sidebar/sidebar-nav.tsx:212:      <hr className="sidebar-rule" />\npackages/panel/src/sidebar/sidebar-managers.tsx:48:      <hr className="sidebar-rule" />',
      ],
      finding:
        "Both the nav and the Managers section draw a rule, so the two stack 3 px apart. The Managers section's own rule goes.",
      test: [
        "pnpm exec vitest run packages/panel/src/sidebar/sidebar-managers.test.ts",
        "Run the sidebar tests",
        "Test Files  1 passed (1)\n     Tests  12 passed (12)",
      ],
      wrapUp: "Opened #15231 with a before/after screenshot of the sidebar.",
    },
  },
};

const SNOOZED_COUNT: StorySpec = {
  n: 72,
  task: {
    name: "Inbox count and snoozed cards",
    status: TASK_STATUS.IN_PROGRESS,
    priority: TASK_PRIORITY.MEDIUM,
    assignee: "DEAN",
    createdAgo: 0,
    updatedAgo: 0,
    description:
      "## Goal\n\n- The sidebar's Inbox count leaves out cards you snoozed until they come back.",
  },
  agent: {
    title: "Leave snoozed cards out of the Inbox count",
    status: AGENT_STATUS.RUNNING,
    startedBy: "DEAN",
    startedAgo: 0,
    pullRequest: {
      number: 15232,
      title: "fix(panel): leave snoozed cards out of the sidebar's Inbox count",
      checks: CHECK_SUMMARY.PASSING,
      additions: 18,
      deletions: 4,
      changedFiles: 3,
    },
    transcript: {
      brief: "The sidebar's Inbox count still includes cards I snoozed. Leave them out.",
      search: [
        'rg -n "needsYouCount" packages/features/src',
        "Find where the Inbox count is made",
        "packages/features/src/inbox-list-model.ts:318:export function needsYouCount(items: readonly InboxItem[]): number {",
      ],
      finding:
        "The count reads every open card and never checks a snooze. It now skips a card until its snooze ends.",
      test: [
        "pnpm exec vitest run packages/features/src/inbox-list-model.test.ts",
        "Run the Inbox list tests",
        "Test Files  1 passed (1)\n     Tests  41 passed (41)",
      ],
      wrapUp: "Opened #15232.",
    },
  },
};

export const SHIP_ASK_TITLE = "Merge #15231 and #15232?";

const APPROVE_TO_MERGE = "Approve to merge";

const NOT_YET = "Not yet";

export const MERGEABLE_ASK_TITLE = "Arm auto-merge on your 18 mergeable PRs?";

const CHECK_FIRST = "Check with their agents first";

const ARM_ALL = "Arm all 18";

export const LIVED_IN_BEATS: readonly Beat[] = [
  {
    name: "Chief of Staff starts two agents on Dean's two UI fixes",
    when: {
      kind: BEAT_TRIGGER.CHAT,
      agent: SCRIPTED_AGENT.CHIEF_OF_STAFF,
      gist: ["double line", "double border", "snoozed"],
    },
    plays: [
      { kind: BEAT_STEP.WORK, after: 0.6 * SECOND },
      {
        kind: BEAT_STEP.START,
        after: 2.2 * SECOND,
        manager: LIVED_IN_MANAGER_KEY.BUG_FIXER,
        story: DOUBLE_RULE,
      },
      {
        kind: BEAT_STEP.START,
        after: 0.5 * SECOND,
        manager: LIVED_IN_MANAGER_KEY.BUG_FIXER,
        story: SNOOZED_COUNT,
      },
      {
        kind: BEAT_STEP.SAY,
        after: 0.9 * SECOND,
        inThread: true,
        text: "On it. I started two agents under Bug Fixer:\n- **Remove the sidebar's double line:** the nav and the Managers section each draw a rule under More.\n- **Leave snoozed cards out of the Inbox count:** the count reads every open card, snoozed ones included.\n\nI'll post a before/after here once their PRs are ready.",
      },
      { kind: BEAT_STEP.REST, after: 0.2 * SECOND },
      { kind: BEAT_STEP.FINISH, after: 6 * SECOND, story: SNOOZED_COUNT.n },
      { kind: BEAT_STEP.FINISH, after: 5 * SECOND, story: DOUBLE_RULE.n },
      { kind: BEAT_STEP.WORK, after: 0.6 * SECOND },
      {
        kind: BEAT_STEP.SAY,
        after: 3.4 * SECOND,
        inThread: true,
        text: "Both PRs are ready and CI passes.\n- **#15231** draws the sidebar's line under More once. Before and after:\n- **#15232** leaves snoozed cards out of the Inbox count until they come back.",
        pictures: [
          { id: LIVED_IN_PICTURE.SIDEBAR_RULE_BEFORE, caption: "Before" },
          {
            id: LIVED_IN_PICTURE.SIDEBAR_RULE_AFTER,
            caption: "After",
            before: LIVED_IN_PICTURE.SIDEBAR_RULE_BEFORE,
          },
        ],
        ask: {
          title: SHIP_ASK_TITLE,
          thread: [
            {
              ago: 0,
              text: "Merge #15231 and #15232?",
              options: [APPROVE_TO_MERGE, NOT_YET],
              recommended: APPROVE_TO_MERGE,
            },
          ],
        },
      },
    ],
  },
  {
    name: "Chief of Staff merges both fixes once they're approved",
    when: { kind: BEAT_TRIGGER.INBOX_ANSWER, title: SHIP_ASK_TITLE, chose: APPROVE_TO_MERGE },
    plays: [
      { kind: BEAT_STEP.WORK, after: 0.6 * SECOND },
      { kind: BEAT_STEP.MERGE, after: 2.2 * SECOND, stories: [DOUBLE_RULE.n, SNOOZED_COUNT.n] },
      {
        kind: BEAT_STEP.SAY,
        after: 0.4 * SECOND,
        inThread: true,
        text: "Merged #15231 and #15232. The double line is gone, and snoozed cards no longer count toward your Inbox. Both ship in v0.64.0 tonight.",
      },
    ],
  },
  {
    name: "Chief of Staff holds both fixes",
    when: { kind: BEAT_TRIGGER.INBOX_ANSWER, title: SHIP_ASK_TITLE, chose: NOT_YET },
    plays: [
      { kind: BEAT_STEP.WORK, after: 0.6 * SECOND },
      {
        kind: BEAT_STEP.SAY,
        after: 1.8 * SECOND,
        inThread: true,
        text: "OK, I'll hold both PRs. Tell me here when you want them in.",
      },
    ],
  },
  {
    name: "Chief of Staff finds 18 PRs that could merge",
    when: {
      kind: BEAT_TRIGGER.CHAT,
      agent: SCRIPTED_AGENT.CHIEF_OF_STAFF,
      gist: [
        "anything we can merge",
        "anything to merge",
        "anything ready to merge",
        "can we merge",
        "what can we merge",
        "what can merge",
        "could merge now",
        "merge right now",
        "ready to merge",
      ],
    },
    plays: [
      { kind: BEAT_STEP.WORK, after: 0.6 * SECOND },
      {
        kind: BEAT_STEP.SAY,
        after: 3.4 * SECOND,
        text: "18 of your open PRs could merge now, and none has auto-merge on. I'd ask each PR's agent first whether it's holding on purpose, then arm the rest. The ask is in your Inbox; I haven't touched any PRs yet.",
      },
      {
        kind: BEAT_STEP.ASK,
        after: 0.4 * SECOND,
        ask: {
          title: MERGEABLE_ASK_TITLE,
          thread: [
            {
              ago: 0,
              text: "18 of your open PRs pass CI and could merge now, and none has auto-merge on. Some agents may be holding theirs on purpose, for a review or device screenshots.",
              options: [CHECK_FIRST, ARM_ALL],
              recommended: CHECK_FIRST,
            },
          ],
        },
      },
    ],
  },
  {
    name: "Chief of Staff says what's blocking the release",
    when: {
      kind: BEAT_TRIGGER.CHAT,
      agent: SCRIPTED_AGENT.CHIEF_OF_STAFF,
      gist: [
        "blocking the release",
        "blocks the release",
        "blocking release",
        "holding up the release",
        "holding the release",
        "release blocked",
        "release stuck",
      ],
    },
    plays: [
      { kind: BEAT_STEP.WORK, after: 0.6 * SECOND },
      {
        kind: BEAT_STEP.SAY,
        after: 2.2 * SECOND,
        text: "Only your go-ahead. v0.64.0 is ready, and its ask is in your Inbox.",
      },
    ],
  },
  {
    name: "Chief of Staff checks with the PRs' agents, then arms the rest",
    when: { kind: BEAT_TRIGGER.INBOX_ANSWER, title: MERGEABLE_ASK_TITLE, chose: CHECK_FIRST },
    plays: [
      { kind: BEAT_STEP.WORK, after: 0.8 * SECOND },
      {
        kind: BEAT_STEP.REPLY,
        after: 3.2 * SECOND,
        text: "Asked all 18 agents. 15 weren't holding, so auto-merge is on for those. 3 wait on a review or device screenshots; I'll tell you when they're ready.",
      },
    ],
  },
  {
    name: "Chief of Staff arms all 18 PRs",
    when: { kind: BEAT_TRIGGER.INBOX_ANSWER, title: MERGEABLE_ASK_TITLE, chose: ARM_ALL },
    plays: [
      { kind: BEAT_STEP.WORK, after: 0.8 * SECOND },
      {
        kind: BEAT_STEP.REPLY,
        after: 2.4 * SECOND,
        text: "Auto-merge is on for all 18. I'll tell you only if one fails CI.",
      },
    ],
  },
  {
    name: "Releases merges the v0.64.0 release once it's approved",
    when: {
      kind: BEAT_TRIGGER.INBOX_ANSWER,
      title: "Ship v0.64.0 tonight?",
      chose: "Ship tonight",
    },
    plays: [
      { kind: BEAT_STEP.WORK, after: 0.8 * SECOND },
      {
        kind: BEAT_STEP.REPLY,
        after: 2.6 * SECOND,
        text: "Merged #15196 and tagged v0.64.0. The release build is running; I'll post here once it's out.",
      },
      { kind: BEAT_STEP.MERGE, after: 0.3 * SECOND },
    ],
  },
  {
    name: "Bug Fixer lands the retry now and the smolvm bump after tonight's image",
    when: {
      kind: BEAT_TRIGGER.INBOX_ANSWER,
      title: "Bump smolvm, or retry in the service too?",
      chose: "Land both",
    },
    plays: [
      { kind: BEAT_STEP.WORK, after: 0.8 * SECOND },
      {
        kind: BEAT_STEP.REPLY,
        after: 2.4 * SECOND,
        text: "On it. The retry lands in #15191 now, and I'll bump smolvm to 1.41.3 as soon as tonight's host image is out.",
      },
    ],
  },
  {
    name: "Bug Fixer drops the retry and only bumps smolvm",
    when: {
      kind: BEAT_TRIGGER.INBOX_ANSWER,
      title: "Bump smolvm, or retry in the service too?",
      chose: "Bump smolvm only",
    },
    plays: [
      { kind: BEAT_STEP.WORK, after: 0.8 * SECOND },
      {
        kind: BEAT_STEP.REPLY,
        after: 2.2 * SECOND,
        text: "OK. I'll take the retry out of #15191 and bump smolvm to 1.41.3 once tonight's host image is out.",
      },
    ],
  },
  {
    name: "Infra merges #15189 once it's approved",
    when: {
      kind: BEAT_TRIGGER.INBOX_ANSWER,
      title: "Merge #15189 and free 1.2 TB of snapshots?",
      chose: "Merge #15189",
    },
    plays: [
      { kind: BEAT_STEP.WORK, after: 0.8 * SECOND },
      {
        kind: BEAT_STEP.REPLY,
        after: 2.6 * SECOND,
        text: "Merged. The snapshot sweep is running now; I'll tell you once the 1.2 TB is freed.",
      },
      { kind: BEAT_STEP.MERGE, after: 0.3 * SECOND },
    ],
  },
];

export function offScriptChat(reply: string): readonly BeatStep[] {
  return [
    { kind: BEAT_STEP.WORK, after: 0.6 * SECOND },
    { kind: BEAT_STEP.SAY, after: 2.4 * SECOND, text: reply },
  ];
}

export const LIVED_IN_OFF_SCRIPT_CHAT_REPLIES: readonly string[] = [
  "On it. I'll look into it and report back here.",
  "Good question. Let me check with the agents and come back to you here.",
  "I'll dig into that now and tell you here once I know.",
];

export const LIVED_IN_OFF_SCRIPT_INBOX: readonly BeatStep[] = [
  { kind: BEAT_STEP.WORK, after: 0.8 * SECOND },
  { kind: BEAT_STEP.REPLY, after: 2.2 * SECOND, text: "Got it. I'll take it from here." },
];
