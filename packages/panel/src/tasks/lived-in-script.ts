import { LIVED_IN_PICTURE } from "@repo/demo/pictures";
import {
  type InboxSpec,
  LIVED_IN_MANAGER_KEY,
  LIVED_IN_MANAGERS,
  livedInManagerId,
  type StorySpec,
  type TranscriptSpec,
} from "@repo/demo/stories";
import { LIVED_IN_ORG, LIVED_IN_REPOSITORY, LIVED_IN_SLUG } from "@repo/demo/workspace";
import { AGENT_STATUS, CHECK_SUMMARY } from "@repo/features/agent-wire";
import { SETUP_CARD } from "@repo/features/inbox-wire";
import { SKILL_SETUP_KEY } from "@repo/features/installed-skill-wire";
import { INTEGRATION_PROVIDER } from "@repo/features/integration-wire";
import { MENTION_KIND, mentionMarkdown } from "@repo/features/mention-link";
import { TASK_PRIORITY, TASK_STATUS } from "@repo/features/task-wire";
import { SANDBOX_SETUP_ASK_KEY } from "@repo/features/workspace-sandbox-setup-wire";
import {
  LIVED_IN_SCENARIO,
  LIVED_IN_SCENARIO_NAME,
  type LivedInScenarioName,
} from "./lived-in-variant.js";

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
  LATER: "later",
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
  readonly pictures?: readonly ScriptedPicture[];
  readonly ask?: InboxSpec;
  readonly apart?: true;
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
  | { readonly kind: typeof BEAT_STEP.REST; readonly after: number }
  | { readonly kind: typeof BEAT_STEP.LATER; readonly after: number; readonly minutes: number };

export const STORY_CLOCK = {
  STEPPED: "stepped",
  REAL: "real",
} as const;

type StoryClock = (typeof STORY_CLOCK)[keyof typeof STORY_CLOCK];

export interface Beat {
  readonly name: string;
  readonly when: ChatTrigger | InboxAnswerTrigger;
  readonly plays: readonly BeatStep[];
}

const SECOND = 1000;

interface FeaturePiece {
  readonly n: number;
  readonly task: string;
  readonly title: string;
  readonly goal: string;
  readonly pullRequest: NonNullable<NonNullable<StorySpec["agent"]>["pullRequest"]>;
  readonly transcript: TranscriptSpec;
}

function featureStory(piece: FeaturePiece): StorySpec {
  return {
    n: piece.n,
    task: {
      name: piece.task,
      status: TASK_STATUS.IN_PROGRESS,
      priority: TASK_PRIORITY.MEDIUM,
      assignee: "DEAN",
      createdAgo: 0,
      updatedAgo: 0,
      description: `## Context\n\n- Part of dragging workspaces in the rail into your own order.\n\n## Goal\n\n- ${piece.goal}`,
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

const SAVED_ORDER = featureStory({
  n: 71,
  task: "Saved workspace order",
  title: "Keep each account's workspace order",
  goal: "The rail's workspace order is kept on the account, so every device shows the same order.",
  pullRequest: {
    number: 15241,
    title: "feat(settings,service): keep each account's workspace order across devices",
    checks: CHECK_SUMMARY.PASSING,
    additions: 318,
    deletions: 12,
    changedFiles: 9,
  },
  transcript: {
    brief:
      "Keep the order of the workspaces in the rail on the account, so every device shows the same order.",
    search: [
      'rg -n "workspaces:" packages/settings/src/schema.ts',
      "Find where the account's settings list workspaces",
      "packages/settings/src/schema.ts:412:  workspaces: Schema.Array(WorkspaceEntry),",
    ],
    finding:
      "The order rides on the account's settings snapshot, so every signed-in device reads the same list. A workspace joined later lands at the end, and one left drops out.",
    test: [
      "pnpm exec vitest run packages/settings/src/workspace-order.test.ts",
      "Run the workspace order tests",
      "Test Files  1 passed (1)\n     Tests  11 passed (11)",
    ],
    wrapUp: "Opened #15241. It waits for your review with #15242.",
  },
});

const RAIL_DRAG = featureStory({
  n: 72,
  task: "Drag workspaces in the rail",
  title: "Drag to reorder workspaces in the rail",
  goal: "Dragging a workspace in the rail moves it, with a line where it will land.",
  pullRequest: {
    number: 15242,
    title: "feat(panel,ui): drag to reorder workspaces in the rail",
    checks: CHECK_SUMMARY.PASSING,
    additions: 264,
    deletions: 31,
    changedFiles: 7,
  },
  transcript: {
    brief:
      "Let a member drag a workspace in the rail on the left to move it, and save the new order.",
    search: [
      'rg -n "WorkspaceRail" packages/panel/src/desktop',
      "Find the workspace rail",
      "packages/panel/src/desktop/workspace-rail.tsx:58:export function WorkspaceRail({ workspaces }: WorkspaceRailProps) {",
    ],
    finding:
      "Each workspace in the rail becomes draggable. A line shows where it will land, and dropping it saves the order through the account's settings.",
    test: [
      "pnpm exec vitest run packages/panel/src/desktop/workspace-order.test.ts",
      "Run the rail order tests",
      "Test Files  1 passed (1)\n     Tests  8 passed (8)",
    ],
    wrapUp: "Opened #15242 with a recording of the rail.",
  },
});

const MENTION_PLACE = { workspace: LIVED_IN_SLUG, repository: LIVED_IN_REPOSITORY.VESPIN } as const;

const PRODUCT_MANAGER = LIVED_IN_MANAGERS.find(
  (manager) => manager.key === LIVED_IN_MANAGER_KEY.PRODUCT,
);

const PRODUCT_CHIP =
  PRODUCT_MANAGER === undefined
    ? "Product"
    : mentionMarkdown(
        { kind: MENTION_KIND.AGENT, agentId: livedInManagerId(PRODUCT_MANAGER) },
        PRODUCT_MANAGER.title,
        MENTION_PLACE,
      );

function pullRequestChip(story: StorySpec): string {
  const pullRequest = story.agent?.pullRequest;

  if (pullRequest === undefined) return story.task.name;

  return mentionMarkdown(
    {
      kind: MENTION_KIND.LINK,
      provider: INTEGRATION_PROVIDER.GITHUB,
      url: `https://github.com/${LIVED_IN_REPOSITORY.VESPIN}/pull/${pullRequest.number}`,
    },
    `#${pullRequest.number} ${story.agent?.title ?? story.task.name}`,
    MENTION_PLACE,
  );
}

const SAVED_ORDER_CHIP = pullRequestChip(SAVED_ORDER);

const RAIL_DRAG_CHIP = pullRequestChip(RAIL_DRAG);

export const SHIP_ASK_TITLE = "Merge #15241 and #15242?";

const APPROVE_TO_MERGE = "Approve to merge";

const NOT_YET = "Not yet";

export const MERGEABLE_ASK_TITLE = "Arm auto-merge on your 18 mergeable PRs?";

const CHECK_FIRST = "Check with their agents first";

const ARM_ALL = "Arm all 18";

const WORKSPACE_REORDER_BEATS: readonly Beat[] = [
  {
    name: "Chief of Staff hands workspace reordering to Product, which builds it in two pieces",
    when: {
      kind: BEAT_TRIGGER.CHAT,
      agent: SCRIPTED_AGENT.CHIEF_OF_STAFF,
      gist: [
        "reorder workspace",
        "reorder the workspace",
        "reorder my workspace",
        "drag workspace",
        "drag the workspace",
        "drag to reorder",
        "order of the workspace",
        "workspace order",
      ],
    },
    plays: [
      { kind: BEAT_STEP.WORK, after: 0.6 * SECOND },
      {
        kind: BEAT_STEP.START,
        after: 3.4 * SECOND,
        manager: LIVED_IN_MANAGER_KEY.PRODUCT,
        story: SAVED_ORDER,
      },
      {
        kind: BEAT_STEP.START,
        after: 0.5 * SECOND,
        manager: LIVED_IN_MANAGER_KEY.PRODUCT,
        story: RAIL_DRAG,
      },
      {
        kind: BEAT_STEP.SAY,
        after: 1.2 * SECOND,
        text: `On it. I handed this to ${PRODUCT_CHIP}, which has two agents on it:\n- **Saved order:** your workspace order is kept on your account, so every device shows the same rail.\n- **Dragging:** drag a workspace in the rail to move it, with a line where it will land.\n\nNothing merges until you've seen it. I'll bring both PRs back here with a recording for you to review.`,
      },
      { kind: BEAT_STEP.REST, after: 0.2 * SECOND },
      { kind: BEAT_STEP.LATER, after: 10 * SECOND, minutes: 23 },
      { kind: BEAT_STEP.WORK, after: 2 * SECOND },
      { kind: BEAT_STEP.FINISH, after: 4.3 * SECOND, story: SAVED_ORDER.n },
      { kind: BEAT_STEP.FINISH, after: 0.4 * SECOND, story: RAIL_DRAG.n },
      {
        kind: BEAT_STEP.SAY,
        after: 0.8 * SECOND,
        text: `Both PRs are ready and CI passes:\n- ${SAVED_ORDER_CHIP}: your workspace order is kept on your account, so every device shows the same rail.\n- ${RAIL_DRAG_CHIP}: drag a workspace in the rail to move it, with a line where it will land.\n\nHere it is in the app:`,
        pictures: [
          { id: LIVED_IN_PICTURE.RAIL_DRAG_VIDEO, caption: "Dragging workspaces in the rail" },
        ],
        ask: {
          title: SHIP_ASK_TITLE,
          thread: [
            {
              ago: 0,
              text: SHIP_ASK_TITLE,
              options: [APPROVE_TO_MERGE, NOT_YET],
              recommended: APPROVE_TO_MERGE,
            },
          ],
        },
      },
    ],
  },
  {
    name: "Chief of Staff merges both PRs once Dean approves, and wraps up",
    when: { kind: BEAT_TRIGGER.INBOX_ANSWER, title: SHIP_ASK_TITLE, chose: APPROVE_TO_MERGE },
    plays: [
      { kind: BEAT_STEP.WORK, after: 0.6 * SECOND },
      { kind: BEAT_STEP.LATER, after: 9 * SECOND, minutes: 2 },
      { kind: BEAT_STEP.MERGE, after: 0.4 * SECOND, stories: [SAVED_ORDER.n, RAIL_DRAG.n] },
      {
        kind: BEAT_STEP.SAY,
        after: 2 * SECOND,
        text: `Merged ${SAVED_ORDER_CHIP} and ${RAIL_DRAG_CHIP}. Dragging workspaces in the rail ships in the next desktop release, and your order follows you to every device. ${PRODUCT_CHIP} closed its tasks.`,
      },
    ],
  },
  {
    name: "Chief of Staff holds both PRs",
    when: { kind: BEAT_TRIGGER.INBOX_ANSWER, title: SHIP_ASK_TITLE, chose: NOT_YET },
    plays: [
      { kind: BEAT_STEP.WORK, after: 0.6 * SECOND },
      {
        kind: BEAT_STEP.SAY,
        after: 1.8 * SECOND,
        text: `OK, I'll hold ${SAVED_ORDER_CHIP} and ${RAIL_DRAG_CHIP}. Nothing merges until you say so.`,
      },
    ],
  },
];

const STANDING_BEATS: readonly Beat[] = [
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

const SETUP_REPOSITORY = LIVED_IN_REPOSITORY.VESPIN;

export const SETUP_SCRIPT = [
  "corepack enable",
  "pnpm install --frozen-lockfile",
  "sudo apt-get install -y postgresql-client",
  "cp .env.example .env",
  "docker compose up -d --wait postgres",
  "pnpm db:migrate && pnpm db:seed",
].join("\n");

export const SETUP_RUN_ACTION = { label: "Dev server", command: "pnpm dev" } as const;

const SETUP_SKILL_SHA = "8c2e4a1f9b3d7e6a5c4b3a2f1e0d9c8b7a6f5e4d";

export const SETUP_SKILL = {
  name: "pr-review",
  description: "Review a pull request against REVIEW.md and post findings as inline comments.",
  owner: LIVED_IN_ORG,
  repo: "agent-skills",
  path: "skills/pr-review",
  sha: SETUP_SKILL_SHA,
} as const;

const SETUP_SKILL_COMMAND = `npx skills add https://github.com/${SETUP_SKILL.owner}/${SETUP_SKILL.repo}/tree/${SETUP_SKILL.sha}/${SETUP_SKILL.path} --skill ${SETUP_SKILL.name}`;

export const SETUP_ASK_TITLE = {
  SCRIPT: "Save the setup script for ReviewStage/vespin?",
  RUN_ACTION: "Add the Dev server run action?",
  SKILL: "Install pr-review for everyone in the workspace?",
} as const;

const SETUP_CARD_BEATS: readonly BeatStep[] = [
  { kind: BEAT_STEP.WORK, after: 0.6 * SECOND },
  {
    kind: BEAT_STEP.SAY,
    after: 3.2 * SECOND,
    apart: true,
    text: "I ran the repo's setup in a fresh cloud sandbox until `pnpm test` passed. Three changes are ready; each one saves when you approve it.\n\n**Setup script.** Runs once when an agent's sandbox starts: dependencies, the Postgres client, and a migrated, seeded database.",
    ask: {
      title: SETUP_ASK_TITLE.SCRIPT,
      thread: [
        {
          ago: 0,
          text: SETUP_ASK_TITLE.SCRIPT,
          setup: {
            card: SETUP_CARD.CONFIRM,
            key: SANDBOX_SETUP_ASK_KEY.SCRIPT,
            title: "Setup script",
            proposal: {
              tool: "edit_sandbox_setup",
              input: { target: "setup", script: SETUP_SCRIPT },
              output: { status: "accepted", repository: SETUP_REPOSITORY, replaced: "" },
            },
          },
        },
      ],
    },
  },
  {
    kind: BEAT_STEP.SAY,
    after: 0.8 * SECOND,
    apart: true,
    text: "**Run action.** Starts the dev server from a task's Run menu, in the cloud or on your Mac.",
    ask: {
      title: SETUP_ASK_TITLE.RUN_ACTION,
      thread: [
        {
          ago: 0,
          text: SETUP_ASK_TITLE.RUN_ACTION,
          setup: {
            card: SETUP_CARD.CONFIRM,
            key: SANDBOX_SETUP_ASK_KEY.RUN_ACTION,
            title: SETUP_RUN_ACTION.label,
            proposal: {
              tool: "edit_run_action",
              input: { edit: { operation: "add", ...SETUP_RUN_ACTION } },
              output: { status: "accepted", repository: SETUP_REPOSITORY },
            },
          },
        },
      ],
    },
  },
  {
    kind: BEAT_STEP.SAY,
    after: 0.8 * SECOND,
    apart: true,
    text: "**Skill.** Reviews a pull request against `REVIEW.md`, so every agent checks its own PR the same way before asking you.",
    ask: {
      title: SETUP_ASK_TITLE.SKILL,
      thread: [
        {
          ago: 0,
          text: SETUP_ASK_TITLE.SKILL,
          setup: {
            card: SETUP_CARD.CONFIRM,
            key: SKILL_SETUP_KEY.INSTALL_WORKSPACE,
            title: SETUP_SKILL.name,
            detail: `For everyone in the workspace: ${SETUP_SKILL.name}`,
            change: { from: "", to: SETUP_SKILL_COMMAND },
          },
        },
      ],
    },
  },
];

export const SETUP_CARDS_ASK =
  "Set up ReviewStage/vespin for cloud agents, so a new agent can run the tests and the dev server without asking me.";

const SETUP_CARDS_BEATS: readonly Beat[] = [
  {
    name: "Chief of Staff proposes the setup script, a run action, and a skill as cards to approve",
    when: {
      kind: BEAT_TRIGGER.CHAT,
      agent: SCRIPTED_AGENT.CHIEF_OF_STAFF,
      gist: ["set up", "setup", "cloud agents", "cloud environment", "sandbox"],
    },
    plays: SETUP_CARD_BEATS,
  },
];

export interface LivedInScenario {
  readonly purpose: string;
  readonly variant: number;
  readonly storyClock: StoryClock;
  readonly beats: readonly Beat[];
  readonly opening?: string;
  readonly setupFresh?: true;
}

export const LIVED_IN_SCENARIOS: Readonly<Record<LivedInScenarioName, LivedInScenario>> = {
  [LIVED_IN_SCENARIO.LAUNCH_REORDER]: {
    purpose:
      "The launch video: the Chief of Staff builds workspace reordering in #15241 and #15242, and the Inbox approvals answer.",
    variant: 0,
    storyClock: STORY_CLOCK.STEPPED,
    beats: [...WORKSPACE_REORDER_BEATS, ...STANDING_BEATS],
  },
  [LIVED_IN_SCENARIO.TIP_CLIPS]: {
    purpose:
      "The sidebar tip clips: the standing Inbox approvals and Chief of Staff answers, on a clock that never jumps.",
    variant: 0,
    storyClock: STORY_CLOCK.REAL,
    beats: STANDING_BEATS,
  },
  [LIVED_IN_SCENARIO.SETUP_CARDS]: {
    purpose:
      "Setup cards: the Chief of Staff has proposed a setup script, a run action, and a skill, each ready to approve, and Settings shows what was approved.",
    variant: 0,
    storyClock: STORY_CLOCK.REAL,
    beats: [...SETUP_CARDS_BEATS, ...STANDING_BEATS],
    opening: SETUP_CARDS_ASK,
    setupFresh: true,
  },
  [LIVED_IN_SCENARIO.SETUP_CARDS_LIVE]: {
    purpose:
      "Setup cards, typed live: ask the Chief of Staff to set the repo up for cloud agents and it answers with the three cards.",
    variant: 0,
    storyClock: STORY_CLOCK.REAL,
    beats: [...SETUP_CARDS_BEATS, ...STANDING_BEATS],
    setupFresh: true,
  },
};

export const LIVED_IN_PLAYING: LivedInScenario = LIVED_IN_SCENARIOS[LIVED_IN_SCENARIO_NAME];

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
