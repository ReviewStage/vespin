import { AGENT_STATUS, CHECK_SUMMARY } from "@repo/features/agent-wire";
import { TASK_PRIORITY, TASK_STATUS } from "@repo/features/task-wire";
import { LIVED_IN_PICTURE } from "./lived-in-pictures.js";
import {
  type InboxSpec,
  LIVED_IN_MANAGER_KEY,
  type StorySpec,
  type TranscriptSpec,
} from "./lived-in-stories.js";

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

interface LinearPiece {
  readonly n: number;
  readonly task: string;
  readonly title: string;
  readonly goal: string;
  readonly pullRequest: NonNullable<NonNullable<StorySpec["agent"]>["pullRequest"]>;
  readonly transcript: TranscriptSpec;
}

function linearStory(piece: LinearPiece): StorySpec {
  return {
    n: piece.n,
    task: {
      name: piece.task,
      status: TASK_STATUS.IN_PROGRESS,
      priority: TASK_PRIORITY.HIGH,
      assignee: "DEAN",
      createdAgo: 0,
      updatedAgo: 0,
      description: `## Context\n\n- Part of starting automations from Linear.\n\n## Goal\n\n- ${piece.goal}`,
    },
    agent: {
      title: piece.title,
      status: AGENT_STATUS.RUNNING,
      startedBy: "DEAN",
      startedAgo: 0,
      pullRequest: piece.pullRequest,
      transcript: piece.transcript,
    },
  };
}

const LINEAR_INSTALL = linearStory({
  n: 71,
  task: "Linear app install",
  title: "Install the Linear app per workspace",
  goal: "A workspace admin installs our Linear app, and the service keeps its token per workspace.",
  pullRequest: {
    number: 14964,
    title: "feat(service): install the Linear app for a workspace",
    checks: CHECK_SUMMARY.PASSING,
    additions: 412,
    deletions: 18,
    changedFiles: 11,
  },
  transcript: {
    brief:
      "Install our Linear app for a workspace through Linear's OAuth, and keep its token per workspace.",
    search: [
      'rg -n "sentryInstall" packages/service/src',
      "Find how the Sentry install is wired",
      'packages/service/src/integrations/sentry-install.ts:42:export const sentryInstall = Effect.fn("sentryInstall")(function* (',
    ],
    finding:
      "Linear's install follows Sentry's: an install address per workspace, a callback that seals the token, and a disconnect that revokes it.",
    test: [
      "pnpm exec vitest run packages/service/src/integrations/linear-install.test.ts",
      "Run the Linear install tests",
      "Test Files  1 passed (1)\n     Tests  14 passed (14)",
    ],
    wrapUp: "Opened #14964. It merges on its own once CI passes.",
  },
});

const LINEAR_WEBHOOKS = linearStory({
  n: 72,
  task: "Linear webhooks",
  title: "Start automations from Linear webhooks",
  goal: "The service accepts Linear's signed webhooks and starts every automation whose trigger they match.",
  pullRequest: {
    number: 14963,
    title: "feat(service): accept Linear webhooks as an automation trigger",
    checks: CHECK_SUMMARY.PASSING,
    additions: 538,
    deletions: 22,
    changedFiles: 13,
  },
  transcript: {
    brief:
      "Accept Linear's webhooks and start the automations whose trigger matches the issue or comment.",
    search: [
      'rg -n "INTEGRATION_TRIGGER_FILTER" packages/features/src',
      "Find the integration trigger filters",
      "packages/features/src/automation-wire.ts:214:export const INTEGRATION_TRIGGER_FILTER = {",
    ],
    finding:
      "Linear signs each delivery with the workspace's webhook secret. A verified issue or comment event is matched on team, labels and status, as Sentry's events are matched on project.",
    test: [
      "pnpm exec vitest run packages/service/src/integrations/linear-webhook.test.ts",
      "Run the Linear webhook tests",
      "Test Files  1 passed (1)\n     Tests  23 passed (23)",
    ],
    wrapUp: "Opened #14963. It merges on its own once CI passes.",
  },
});

const LINEAR_SETTINGS = linearStory({
  n: 73,
  task: "Connect Linear in Settings",
  title: "Connect Linear from Settings",
  goal: "Settings › Workspace has a Linear row an owner or admin connects, which names the connected Linear workspace.",
  pullRequest: {
    number: 14969,
    title: "feat(panel): connect Linear from Settings › Workspace",
    checks: CHECK_SUMMARY.PASSING,
    additions: 296,
    deletions: 12,
    changedFiles: 9,
  },
  transcript: {
    brief:
      "Add a Linear row under Settings › Workspace connections that opens Linear's install page.",
    search: [
      'rg -n "WORKSPACE_SENTRY_INSTALL" packages/panel/src',
      "Find the Sentry row's connect act",
      "packages/panel/src/settings/workspace-connections.tsx:88:  const install = useMutation(actMutation(ACT_KIND.WORKSPACE_SENTRY_INSTALL));",
    ],
    finding:
      "The Linear row sits beside Slack and Sentry. Once installed, it names the Linear workspace and its page offers Disconnect.",
    test: [
      "pnpm exec vitest run packages/panel/src/settings/workspace-connections.test.tsx",
      "Run the workspace connection tests",
      "Test Files  1 passed (1)\n     Tests  9 passed (9)",
    ],
    wrapUp: "Opened #14969. It merges on its own once CI passes.",
  },
});

const LINEAR_EDITOR = linearStory({
  n: 74,
  task: "Linear trigger in the editor",
  title: "Choose Linear as an automation's trigger",
  goal: "The automation editor offers Linear as a trigger, with event, team, label and status filters.",
  pullRequest: {
    number: 14980,
    title: "feat(panel): choose Linear as an automation's trigger",
    checks: CHECK_SUMMARY.PASSING,
    additions: 302,
    deletions: 22,
    changedFiles: 6,
  },
  transcript: {
    brief:
      "Offer Linear in the automation editor's Type menu, with the event and the team, label and status filters the webhooks match on.",
    search: [
      'rg -n "TRIGGER_CHOICE" packages/features/src/automation-draft-model.ts',
      "Find the editor's trigger choices",
      "packages/features/src/automation-draft-model.ts:67:export const TRIGGER_CHOICE = {",
    ],
    finding:
      "Linear joins the Type menu after Slack. Choosing it shows Event, Teams, Labels and Statuses, and a workspace that hasn't connected Linear gets a Connect row instead.",
    test: [
      "pnpm exec vitest run packages/features/src/automation-draft-model.test.ts",
      "Run the automation draft tests",
      "Test Files  1 passed (1)\n     Tests  31 passed (31)",
    ],
    wrapUp: "Opened #14980 with a before/after of the editor.",
  },
});

const LINEAR_BEHIND_THE_SCENES = [LINEAR_INSTALL.n, LINEAR_WEBHOOKS.n, LINEAR_SETTINGS.n];

export const SHIP_ASK_TITLE = "Merge #14980?";

const APPROVE_TO_MERGE = "Approve to merge";

const NOT_YET = "Not yet";

export const MERGEABLE_ASK_TITLE = "Arm auto-merge on your 18 mergeable PRs?";

const CHECK_FIRST = "Check with their agents first";

const ARM_ALL = "Arm all 18";

export const LIVED_IN_BEATS: readonly Beat[] = [
  {
    name: "Chief of Staff hands Linear automations to Product, which builds them in parallel",
    when: {
      kind: BEAT_TRIGGER.CHAT,
      agent: SCRIPTED_AGENT.CHIEF_OF_STAFF,
      gist: [
        "from linear",
        "off linear",
        "linear trigger",
        "linear as a trigger",
        "linear automations",
        "linear issues",
      ],
    },
    plays: [
      { kind: BEAT_STEP.WORK, after: 0.6 * SECOND },
      {
        kind: BEAT_STEP.START,
        after: 2.4 * SECOND,
        manager: LIVED_IN_MANAGER_KEY.PRODUCT,
        story: LINEAR_INSTALL,
      },
      {
        kind: BEAT_STEP.START,
        after: 0.35 * SECOND,
        manager: LIVED_IN_MANAGER_KEY.PRODUCT,
        story: LINEAR_WEBHOOKS,
      },
      {
        kind: BEAT_STEP.START,
        after: 0.35 * SECOND,
        manager: LIVED_IN_MANAGER_KEY.PRODUCT,
        story: LINEAR_SETTINGS,
      },
      {
        kind: BEAT_STEP.START,
        after: 0.35 * SECOND,
        manager: LIVED_IN_MANAGER_KEY.PRODUCT,
        story: LINEAR_EDITOR,
      },
      {
        kind: BEAT_STEP.SAY,
        after: 0.8 * SECOND,
        inThread: true,
        text: "On it. I handed this to Product, which split it into four pieces running in parallel:\n- **Linear app:** the service installs our Linear app per workspace and keeps its token.\n- **Webhooks:** Linear's issue and comment events start the automations they match.\n- **Settings:** a Linear row under Settings › Workspace to connect it.\n- **Automation editor:** Linear as a trigger, filtered by event, team, label and status.\n\nThe first three merge on their own once CI passes. I'll bring you the editor change to look at.",
      },
      { kind: BEAT_STEP.REST, after: 0.2 * SECOND },
      { kind: BEAT_STEP.FINISH, after: 8.5 * SECOND, story: LINEAR_WEBHOOKS.n },
      { kind: BEAT_STEP.FINISH, after: 1.2 * SECOND, story: LINEAR_INSTALL.n },
      { kind: BEAT_STEP.FINISH, after: 1.2 * SECOND, story: LINEAR_SETTINGS.n },
      { kind: BEAT_STEP.MERGE, after: 1.5 * SECOND, stories: LINEAR_BEHIND_THE_SCENES },
      { kind: BEAT_STEP.WORK, after: 0.3 * SECOND },
      {
        kind: BEAT_STEP.SAY,
        after: 1.4 * SECOND,
        inThread: true,
        text: "Merged #14964, #14963 and #14969 on green: the Linear app install, its webhooks and the Settings row.",
      },
      { kind: BEAT_STEP.REST, after: 0.2 * SECOND },
      { kind: BEAT_STEP.FINISH, after: 3 * SECOND, story: LINEAR_EDITOR.n },
      { kind: BEAT_STEP.WORK, after: 0.5 * SECOND },
      {
        kind: BEAT_STEP.SAY,
        after: 3 * SECOND,
        inThread: true,
        text: "The last piece is ready: **#14980** adds Linear to the automation editor's Type menu, with event, team, label and status filters. CI passes. Before and after:",
        pictures: [
          { id: LIVED_IN_PICTURE.LINEAR_TRIGGER_BEFORE, caption: "Before" },
          {
            id: LIVED_IN_PICTURE.LINEAR_TRIGGER_AFTER,
            caption: "After",
            before: LIVED_IN_PICTURE.LINEAR_TRIGGER_BEFORE,
          },
        ],
        ask: {
          title: SHIP_ASK_TITLE,
          thread: [
            {
              ago: 0,
              text: "Merge #14980?",
              options: [APPROVE_TO_MERGE, NOT_YET],
              recommended: APPROVE_TO_MERGE,
            },
          ],
        },
      },
    ],
  },
  {
    name: "Chief of Staff merges the editor change and wraps up Linear automations",
    when: { kind: BEAT_TRIGGER.INBOX_ANSWER, title: SHIP_ASK_TITLE, chose: APPROVE_TO_MERGE },
    plays: [
      { kind: BEAT_STEP.WORK, after: 0.6 * SECOND },
      { kind: BEAT_STEP.MERGE, after: 2.2 * SECOND, stories: [LINEAR_EDITOR.n] },
      {
        kind: BEAT_STEP.SAY,
        after: 0.4 * SECOND,
        inThread: true,
        text: "Merged #14980. Linear automations are done: connect Linear in Settings › Workspace, then pick Linear as an automation's trigger. All four PRs are in, and Product closed its tasks.",
      },
    ],
  },
  {
    name: "Chief of Staff holds the editor change",
    when: { kind: BEAT_TRIGGER.INBOX_ANSWER, title: SHIP_ASK_TITLE, chose: NOT_YET },
    plays: [
      { kind: BEAT_STEP.WORK, after: 0.6 * SECOND },
      {
        kind: BEAT_STEP.SAY,
        after: 1.8 * SECOND,
        inThread: true,
        text: "OK, I'll hold #14980. The other three are already in, so nothing changes for anyone until it merges.",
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
