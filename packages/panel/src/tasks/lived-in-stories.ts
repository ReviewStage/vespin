import {
  AGENT_STATUS,
  type AgentStatus,
  CHECK_SUMMARY,
  type CheckSummary,
} from "@repo/features/agent-wire";
import {
  MANAGER_FACE_CHARACTER,
  MANAGER_FACE_COLOR,
  type ManagerFace,
} from "@repo/features/manager-face";
import { TASK_PRIORITY, TASK_STATUS, type TaskSummary } from "@repo/features/task-wire";
import { LIVED_IN_REPOSITORY, type LivedInPersonKey } from "./lived-in-people.js";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export const LIVED_IN_SECTION = {
  RELEASE: "release",
  RELIABILITY: "reliability",
  INBOX: "inbox",
  IOS: "ios",
} as const;

export type LivedInSectionKey = (typeof LIVED_IN_SECTION)[keyof typeof LIVED_IN_SECTION];

export interface ThreadLine {
  readonly ago: number;
  readonly text: string;
  readonly from?: LivedInPersonKey;
  readonly options?: readonly string[];
  readonly recommended?: string;
}

export interface InboxSpec {
  readonly title: string;
  readonly thread: readonly ThreadLine[];
  readonly read?: true;
}

export interface TranscriptSpec {
  readonly brief: string;
  readonly search: readonly [command: string, description: string, stdout: string];
  readonly finding: string;
  readonly test: readonly [command: string, description: string, stdout?: string];
  readonly wrapUp: string;
  readonly followUp?: readonly [who: LivedInPersonKey, ask: string, reply: string];
}

export interface StorySpec {
  readonly n: number;
  readonly task: {
    readonly name: string;
    readonly status: NonNullable<TaskSummary["status"]>;
    readonly priority: NonNullable<TaskSummary["priority"]>;
    readonly assignee: LivedInPersonKey;
    readonly createdAgo: number;
    readonly updatedAgo: number;
    readonly description: string;
    readonly repository?: string;
  };
  readonly agent?: {
    readonly title: string;
    readonly status: AgentStatus;
    readonly startedBy: LivedInPersonKey;
    readonly startedAgo: number;
    readonly pullRequest?: {
      readonly number: number;
      readonly title: string;
      readonly checks: CheckSummary;
      readonly additions: number;
      readonly deletions: number;
      readonly changedFiles: number;
    };
    readonly transcript: TranscriptSpec;
  };
  readonly section?: LivedInSectionKey;
  readonly inbox?: readonly InboxSpec[];
}

export interface ChatSpec {
  readonly ago: number;
  readonly text: string;
  readonly from?: LivedInPersonKey;
  readonly slack?: true;
}

export interface AutomationSpec {
  readonly name: string;
  readonly cron: string;
  readonly prompt: string;
  readonly lastRun: string;
  readonly lastRunHoursAgo: number;
  readonly nextRunHours: number;
}

export interface ManagerSpec {
  readonly key: string;
  readonly n: number;
  readonly title: string;
  readonly face: ManagerFace;
  readonly owner: LivedInPersonKey;
  readonly createdAgo: number;
  readonly saidAgo: number;
  readonly setup: readonly [ask: string, answer: string];
  readonly chief: readonly [ask: string, answer: string];
  readonly doing: string;
  readonly stories: readonly StorySpec[];
  readonly asks: readonly InboxSpec[];
  readonly chat: readonly ChatSpec[];
  readonly automation?: AutomationSpec;
}

const SHIP_OR_HOLD = ["Ship tonight", "Wait for TestFlight"] as const;

export const LIVED_IN_MANAGER_KEY = {
  RELEASE: "release",
  BUG_TRIAGE: "bug-triage",
  INFRA: "infra",
  MOBILE: "mobile",
  INBOX: "inbox",
  DESIGN: "design",
  DOCS: "docs",
  SECURITY: "security",
  ONBOARDING: "onboarding",
} as const;

export const LIVED_IN_MANAGERS: readonly ManagerSpec[] = [
  {
    key: LIVED_IN_MANAGER_KEY.RELEASE,
    n: 1,
    title: "Release manager",
    face: { character: MANAGER_FACE_CHARACTER.BACKPACK, color: MANAGER_FACE_COLOR.ORANGE },
    owner: "MARCUS",
    createdAgo: 26 * DAY,
    saidAgo: 9 * MINUTE,
    setup: [
      "Set up a Manager for releases. Marcus owns it; it cuts every desktop, host, CLI and iOS release.",
      "Done: Release manager is in the Managers section with Marcus as its owner. It writes CHANGELOG.md, tags each release, and checks every build reached its testers.",
    ],
    chief: [
      "When does v0.64.0 go out?",
      "Tonight at 7 PM Eastern, once you OK it in your Inbox. Release manager has the changelog and six screenshots ready; iOS follows when TestFlight testers have the build.",
    ],
    doing: "Release manager has v0.64.0 ready and waits on your OK to tag it.",
    stories: [
      {
        n: 1,
        task: {
          name: "Cut v0.64.0",
          status: TASK_STATUS.IN_PROGRESS,
          priority: TASK_PRIORITY.HIGH,
          assignee: "MARCUS",
          createdAgo: 5 * HOUR,
          updatedAgo: 9 * MINUTE,
          description:
            "## Goal\n\n- Release v0.64.0, host-v0.27.0 and cli-v0.11.0 from today's `main`.\n\n## Highlights\n\n- Search finds messages as well as tasks, and ⌘K shows message hits.\n- Comment on any picture or page.\n- Sidebar tips.",
        },
        section: LIVED_IN_SECTION.RELEASE,
        agent: {
          title: "Cut the v0.64.0 release",
          status: AGENT_STATUS.RUNNING,
          startedBy: "MARCUS",
          startedAgo: 80 * MINUTE,
          pullRequest: {
            number: 15196,
            title: "chore(release): v0.64.0, host-v0.27.0, and cli-v0.11.0",
            checks: CHECK_SUMMARY.PENDING,
            additions: 118,
            deletions: 6,
            changedFiles: 9,
          },
          transcript: {
            brief:
              "Cut v0.64.0 with host-v0.27.0 and cli-v0.11.0. Write the changelog from what merged since v0.63.0.",
            search: [
              "git log v0.63.0..origin/main --oneline | wc -l",
              "Count what merged since v0.63.0",
              "     212",
            ],
            finding:
              "212 commits since v0.63.0. The headline is message search: Search and ⌘K now find messages. I grouped the rest under Improvements and Fixes and left Experimental features out.",
            test: [
              "pnpm check:affected",
              "Run the checks for what changed",
              "✓ 41 checks passed (3 cached)",
            ],
            wrapUp:
              "Opened #15196 with CHANGELOG.md and the version bumps. Waiting on CI, then on Nora's OK to tag.",
          },
        },
        inbox: [
          {
            title: "Ship v0.64.0 tonight?",
            thread: [
              {
                ago: 9 * MINUTE,
                text: "v0.64.0 is ready: message search, picture comments and sidebar tips, 212 changes in all. The iOS autocorrect fix rides in ios-v0.1.14, which needs a TestFlight build first.",
                options: SHIP_OR_HOLD,
                recommended: "Ship tonight",
              },
            ],
          },
        ],
      },
      {
        n: 2,
        task: {
          name: "Changelog screenshots",
          status: TASK_STATUS.IN_PROGRESS,
          priority: TASK_PRIORITY.MEDIUM,
          assignee: "MARCUS",
          createdAgo: 4 * HOUR,
          updatedAgo: 50 * MINUTE,
          description:
            "## Goal\n\n- One screenshot for each v0.64.0 feature section, taken from the release's own build in fixture mode.",
        },
        section: LIVED_IN_SECTION.RELEASE,
        agent: {
          title: "Take the v0.64.0 changelog shots",
          status: AGENT_STATUS.COMPLETED,
          startedBy: "MARCUS",
          startedAgo: 3 * HOUR,
          pullRequest: {
            number: 15193,
            title: "docs(changelog): screenshots for v0.64.0",
            checks: CHECK_SUMMARY.PASSING,
            additions: 6,
            deletions: 0,
            changedFiles: 6,
          },
          transcript: {
            brief: "Take the changelog screenshots for v0.64.0 on the Mac mini.",
            search: [
              "ls apps/web/public/changelog/0.63.0",
              "See how the last release framed its shots",
              "inbox-routing.png\nmanager-drop.png\nproposal-cards.png",
            ],
            finding:
              "Three sections need a picture: message search, picture comments and sidebar tips. I staged each on the fixture and framed them on the Golden Gate wallpaper.",
            test: [
              "./scripts/changelog-screenshot.sh --check 0.64.0",
              "Check every shot is framed and sized",
              "6 screenshots, 2880 × 1800, framed",
            ],
            wrapUp: "Opened #15193 with six screenshots. Checks pass.",
          },
        },
      },
    ],
    asks: [
      {
        title: "Raise the hosted API floor to 27?",
        thread: [
          {
            ago: 35 * MINUTE,
            text: "Every client released since v0.58.0 sends API 27, and the last request from an older build was nine days ago. Raising the floor lets the service drop the old Inbox shape.",
            options: ["Raise it after v0.64.0", "Wait one more release"],
            recommended: "Raise it after v0.64.0",
          },
        ],
      },
    ],
    chat: [
      {
        ago: 3 * DAY,
        text: "Cut releases end to end. Ask me only when something would break a client still installed.",
        from: "MARCUS",
      },
      {
        ago: 3 * DAY - 2 * MINUTE,
        text: "Understood. I'll tag, publish and watch each build, and post in your Inbox only for a floor raise or a failed build.",
      },
      {
        ago: 70 * MINUTE,
        text: "@Release manager is message search in tonight's build?",
        from: "ELENA",
        slack: true,
      },
      {
        ago: 68 * MINUTE,
        text: "Yes. You can search messages with ⌘K in tonight's build.",
        slack: true,
      },
    ],
    automation: {
      name: "Weekly release notes",
      cron: "0 15 * * 5",
      prompt: "Draft next week's changelog from what merged since the last tag.",
      lastRun: "Changelog draft for v0.64.0",
      lastRunHoursAgo: 5 * 24 + 2,
      nextRunHours: 2 * 24 - 2,
    },
  },
  {
    key: LIVED_IN_MANAGER_KEY.BUG_TRIAGE,
    n: 2,
    title: "Bug triage",
    face: {
      character: MANAGER_FACE_CHARACTER.GHOST,
      color: MANAGER_FACE_COLOR.PURPLE,
      glyph: "bug",
    },
    owner: "SAMI",
    createdAgo: 24 * DAY,
    saidAgo: 14 * MINUTE,
    setup: [
      "Set up a Manager for bugs. Sami owns it; it reads Sentry every night and fixes what it can.",
      "Done: Bug triage is in the Managers section with Sami as its owner. It sweeps Sentry at 2 AM, starts an agent on each new issue, and asks Sami before closing anything.",
    ],
    chief: [
      "Anything on fire?",
      "Nothing users can see. Bug triage has a sandbox resume race that refused 41 commands overnight; its fix is in review.",
    ],
    doing: "Bug triage is fixing a sandbox resume race Sentry caught overnight.",
    stories: [
      {
        n: 3,
        task: {
          name: "Sandbox resume race",
          status: TASK_STATUS.IN_PROGRESS,
          priority: TASK_PRIORITY.URGENT,
          assignee: "SAMI",
          createdAgo: 9 * HOUR,
          updatedAgo: 14 * MINUTE,
          description:
            "## Context\n\n- A command sent while a resumed VM is still settling is refused (`ResumeExecRefused`). Sentry counted 41 overnight.\n\n## Goal\n\n- The service retries a refused command until the VM settles, and smolvm moves to 1.41.3.",
        },
        section: LIVED_IN_SECTION.RELIABILITY,
        agent: {
          title: "Retry commands while a VM resumes",
          status: AGENT_STATUS.COMPLETED,
          startedBy: "SAMI",
          startedAgo: 4 * HOUR,
          pullRequest: {
            number: 15191,
            title: "fix(service): retry host sandbox commands refused while a resumed VM settles",
            checks: CHECK_SUMMARY.FAILING,
            additions: 84,
            deletions: 12,
            changedFiles: 4,
          },
          transcript: {
            brief:
              "Sentry shows `ResumeExecRefused` on 41 sandboxes overnight. Find out why and fix it.",
            search: [
              'rg -n "ResumeExecRefused" packages/service/src',
              "Find where a refused command surfaces",
              "packages/service/src/sandbox/host-exec.ts:118:      return yield* Effect.fail(new ResumeExecRefused({ sandboxId }));",
            ],
            finding:
              "Every refusal came within two seconds of a resume, all on smolvm 1.41.2. smolvm 1.41.3 fixes the race; until every host updates, the service retries a refused command with a short backoff.",
            test: [
              "pnpm exec vitest run packages/service/src/sandbox/host-exec.test.ts",
              "Run the host exec tests",
              "Test Files  1 passed (1)\n     Tests  27 passed (27)",
            ],
            wrapUp:
              "Opened #15191. One check fails: the smolvm bump needs the new host image, which Infra publishes tonight.",
          },
        },
        inbox: [
          {
            title: "Bump smolvm, or retry in the service too?",
            thread: [
              {
                ago: 2 * HOUR,
                text: "The race is fixed in smolvm 1.41.3. Hosts on older builds will still hit it for a week or two.",
              },
              {
                ago: 90 * MINUTE,
                text: "I'd do both. Can we land the retry without waiting for the image?",
                from: "SAMI",
              },
              {
                ago: 14 * MINUTE,
                text: "Sami suggests landing the retry now and the smolvm bump after tonight's host image.",
                options: ["Land both", "Bump smolvm only"],
                recommended: "Land both",
              },
            ],
          },
        ],
      },
      {
        n: 4,
        task: {
          name: "Search author faces",
          status: TASK_STATUS.IN_PROGRESS,
          priority: TASK_PRIORITY.MEDIUM,
          assignee: "PRIYA",
          createdAgo: 2 * DAY,
          updatedAgo: 30 * MINUTE,
          description:
            "## Goal\n\n- Search's rows and its author menu show each author's face, as the rest of the app does.\n- Its filter row sits on a band of its own.",
        },
        agent: {
          title: "Draw authors' faces in Search",
          status: AGENT_STATUS.RUNNING,
          startedBy: "PRIYA",
          startedAgo: 45 * MINUTE,
          pullRequest: {
            number: 15198,
            title: "fix(panel): draw authors' faces in Search's menus and rows",
            checks: CHECK_SUMMARY.PENDING,
            additions: 96,
            deletions: 41,
            changedFiles: 5,
          },
          transcript: {
            brief:
              "Search's rows show initials where everywhere else shows faces. Draw the author's face, and band the filter row.",
            search: [
              'rg -n "AuthorInitials" packages/panel/src/search',
              "Find where Search draws an author",
              "packages/panel/src/search/search-hit-row.tsx:54:      <AuthorInitials name={hit.author.name} />",
            ],
            finding:
              "Search draws initials because its hits carry no picture. The workspace members read already has every face, so the row can look the author up there.",
            test: [
              "pnpm exec vitest run packages/panel/src/search",
              "Run the Search tests",
              "Test Files  6 passed (6)\n     Tests  58 passed (58)",
            ],
            wrapUp: "Faces are in the rows. Doing the author menu next.",
          },
        },
      },
    ],
    asks: [
      {
        title: "Close 14 Sentry issues fixed in v0.63.0?",
        thread: [
          {
            ago: 14 * MINUTE,
            text: "14 issues haven't fired since v0.63.0 shipped three days ago. Two still fire on host-v0.25.0, so I'd keep those open.",
            options: ["Close the 14", "Show me the list"],
            recommended: "Close the 14",
          },
        ],
      },
    ],
    chat: [
      {
        ago: 10 * HOUR,
        text: "Anything new in Sentry overnight?",
        from: "SAMI",
        slack: true,
      },
      {
        ago: 10 * HOUR - 3 * MINUTE,
        text: "One new issue: `ResumeExecRefused` on 41 sandboxes, all on smolvm 1.41.2. I started an agent on it under Sandbox resume race.",
        slack: true,
      },
      {
        ago: 2 * HOUR,
        text: "Thanks. Keep the retry small, we'll drop it once every host is on 1.41.3.",
        from: "SAMI",
      },
      {
        ago: 2 * HOUR - MINUTE,
        text: "Will do. The retry is 30 lines and goes away with one revert.",
      },
    ],
    automation: {
      name: "Nightly Sentry sweep",
      cron: "0 2 * * 1-5",
      prompt:
        "Read last night's new Sentry issues, start an agent on each one you can fix, and tell me what you couldn't.",
      lastRun: "Sentry sweep for Wednesday",
      lastRunHoursAgo: 15,
      nextRunHours: 9,
    },
  },
  {
    key: LIVED_IN_MANAGER_KEY.INFRA,
    n: 3,
    title: "Infra",
    face: { character: MANAGER_FACE_CHARACTER.PLANET, color: MANAGER_FACE_COLOR.TEAL },
    owner: "RUTH",
    createdAgo: 22 * DAY,
    saidAgo: 32 * MINUTE,
    setup: [
      "Set up a Manager for infra. Ruth owns it; it watches CI, sandboxes and what they cost.",
      "Done: Infra is in the Managers section with Ruth as its owner. It reads CI, the sandbox fleet and the Vercel bill, and asks Ruth before any change that costs money.",
    ],
    chief: [
      "Are we OK on sandbox costs this month?",
      "Yes: $1,140 so far against a $1,600 budget. Infra wants to keep paused sandboxes 20 minutes instead of 10, for about $9 a day; it's in your Inbox.",
    ],
    doing: "Infra is chasing two flaky tests that kicked six PRs out of the merge queue.",
    stories: [
      {
        n: 5,
        task: {
          name: "Merge queue flakes",
          status: TASK_STATUS.IN_PROGRESS,
          priority: TASK_PRIORITY.HIGH,
          assignee: "RUTH",
          createdAgo: 30 * HOUR,
          updatedAgo: 20 * MINUTE,
          description:
            "## Context\n\n- Six pull requests left the merge queue yesterday on a test that passed on retry.\n\n## Goal\n\n- Find the flaky tests, fix them or quarantine them, and say which.",
        },
        section: LIVED_IN_SECTION.RELIABILITY,
        agent: {
          title: "Find the merge queue flakes",
          status: AGENT_STATUS.RUNNING,
          startedBy: "RUTH",
          startedAgo: 50 * MINUTE,
          transcript: {
            brief:
              "Six PRs were kicked out of the merge queue yesterday by tests that pass on retry. Find which tests and why.",
            search: [
              "gh run list --workflow ci.yml --status failure --limit 40 --json databaseId,headBranch",
              "List yesterday's failed CI runs",
              "40 runs, 9 on gh-readonly-queue/main/*",
            ],
            finding:
              "Two tests account for all nine queue failures: `draft-prune.test.ts` races the database clock, and `smolvm-socket.test.ts` spins TestClock against a live socket.",
            test: [
              "pnpm exec vitest run packages/database/src/models/__tests__/draft-prune.test.ts --repeat 50",
              "Run the draft prune test 50 times",
            ],
            wrapUp: "",
          },
        },
        inbox: [
          {
            title: "Quarantine two flaky tests while I fix them?",
            thread: [
              {
                ago: 20 * MINUTE,
                text: "Two tests caused all nine merge queue failures yesterday. Fixing both takes about a day; quarantining them now keeps the queue moving.",
                options: ["Quarantine now", "Just fix them"],
                recommended: "Quarantine now",
              },
            ],
          },
        ],
      },
      {
        n: 6,
        task: {
          name: "Orphan snapshot cleanup",
          status: TASK_STATUS.IN_PROGRESS,
          priority: TASK_PRIORITY.MEDIUM,
          assignee: "RUTH",
          createdAgo: 3 * DAY,
          updatedAgo: 3 * HOUR,
          description:
            "## Goal\n\n- Deleting a Vercel sandbox deletes its orphan snapshots too, and a one-time sweep clears the ones already left behind.",
        },
        agent: {
          title: "Delete orphan sandbox snapshots",
          status: AGENT_STATUS.COMPLETED,
          startedBy: "RUTH",
          startedAgo: 5 * HOUR,
          pullRequest: {
            number: 15189,
            title: "fix(sandbox): pass deleteOrphanSnapshots when deleting Vercel sandboxes",
            checks: CHECK_SUMMARY.PASSING,
            additions: 38,
            deletions: 4,
            changedFiles: 3,
          },
          transcript: {
            brief:
              "Our snapshot storage keeps growing. Check whether deleted sandboxes leave snapshots behind.",
            search: [
              'rg -n "sandboxes.delete" packages/sandbox/src',
              "Find where a sandbox is deleted",
              "packages/sandbox/src/vercel-sandbox.ts:212:    yield* client.sandboxes.delete({ sandboxId });",
            ],
            finding:
              "We never pass `deleteOrphanSnapshots`, so every deleted sandbox leaves its snapshots behind: 1.2 TB so far. Passing the flag fixes new deletes, and a one-time sweep clears the rest.",
            test: [
              "pnpm exec vitest run packages/sandbox",
              "Run the sandbox tests",
              "Test Files  11 passed (11)\n     Tests  96 passed (96)",
            ],
            wrapUp: "Opened #15189. Checks pass; the sweep runs once it merges.",
          },
        },
        inbox: [
          {
            title: "Merge #15189 and free 1.2 TB of snapshots?",
            thread: [
              {
                ago: 3 * HOUR,
                text: "Deleted sandboxes have left 1.2 TB of snapshots behind. #15189 stops that and sweeps the rest once. Checks pass.",
                options: ["Merge #15189", "Hold it"],
                recommended: "Merge #15189",
              },
            ],
            read: true,
          },
        ],
      },
    ],
    asks: [
      {
        title: "Keep paused sandboxes warm for 20 minutes?",
        thread: [
          {
            ago: 32 * MINUTE,
            text: "Most resumes come within 12 minutes of a pause. Keeping sandboxes for 20 minutes instead of 10 keeps nine in ten resumes warm, for about $9 more a day.",
            options: ["Raise it to 20 minutes", "Keep 10 minutes"],
            recommended: "Raise it to 20 minutes",
          },
        ],
      },
    ],
    chat: [
      {
        ago: 6 * HOUR,
        text: "@Infra why did CI take 40 minutes this morning?",
        from: "MARCUS",
        slack: true,
      },
      {
        ago: 6 * HOUR - 4 * MINUTE,
        text: "The Mac mini was installing a macOS update from 8:10 to 8:35, so the iOS flows queued behind it. They've drained, and CI is back to 11 minutes.",
        slack: true,
      },
      {
        ago: 32 * MINUTE,
        text: "Posted the idle sweep change in Nora's Inbox; everything else this week fits the budget.",
      },
    ],
    automation: {
      name: "Monday cost report",
      cron: "0 9 * * 1",
      prompt: "Sum last week's sandbox, CI and Vercel spend, and flag anything over budget.",
      lastRun: "Cost report for last week",
      lastRunHoursAgo: 2 * 24 + 8,
      nextRunHours: 5 * 24 - 8,
    },
  },
  {
    key: LIVED_IN_MANAGER_KEY.MOBILE,
    n: 4,
    title: "Mobile",
    face: { character: MANAGER_FACE_CHARACTER.CAT, color: MANAGER_FACE_COLOR.GREEN },
    owner: "PAOLO",
    createdAgo: 20 * DAY,
    saidAgo: 41 * MINUTE,
    setup: [
      "Set up a Manager for the iOS app. Paolo owns it; it ships TestFlight builds and fixes what testers report.",
      "Done: Mobile is in the Managers section with Paolo as its owner. It runs the iOS flows on the Mac mini, cuts ios-v* builds, and reads TestFlight feedback each morning.",
    ],
    chief: [
      "Is the iOS build ready for testers?",
      "Almost. Mobile built ios-v0.1.14 with the autocorrect fix; it waits on your OK to send it to TestFlight.",
    ],
    doing: "Mobile built ios-v0.1.14 and wants to send it to TestFlight.",
    stories: [
      {
        n: 7,
        task: {
          name: "iOS autocorrect fix",
          status: TASK_STATUS.IN_PROGRESS,
          priority: TASK_PRIORITY.HIGH,
          assignee: "PAOLO",
          createdAgo: 2 * DAY,
          updatedAgo: 41 * MINUTE,
          description:
            "## Context\n\n- Picking a mention from the suggestions leaves the keyboard's autocorrect highlight on the old word.\n\n## Goal\n\n- A pick that replaces the typed word clears the highlight.",
          repository: LIVED_IN_REPOSITORY.VESPIN,
        },
        section: LIVED_IN_SECTION.IOS,
        agent: {
          title: "Clear the autocorrect highlight",
          status: AGENT_STATUS.COMPLETED,
          startedBy: "PAOLO",
          startedAgo: 6 * HOUR,
          pullRequest: {
            number: 15194,
            title:
              "fix(mobile): clear the keyboard's autocorrect highlight when a pick replaces the typed word",
            checks: CHECK_SUMMARY.PASSING,
            additions: 52,
            deletions: 9,
            changedFiles: 3,
          },
          transcript: {
            brief:
              "After picking @priya from the suggestions, the keyboard still underlines the word I'd typed. Fix it.",
            search: [
              'rg -n "replaceTypedWord" apps/mobile/src',
              "Find where a pick replaces the word",
              "apps/mobile/src/composer/mention-pick.ts:31:export function replaceTypedWord(field: PillField, pick: Mention) {",
            ],
            finding:
              "The pick swaps the text but never tells the keyboard, so iOS keeps its autocorrect range. Resetting the input's selection after the swap clears it.",
            test: [
              "pnpm --filter @repo/mobile ios:flow mention-pick",
              "Run the mention pick flow on the simulator",
              "✓ mention-pick (iPhone 18 Pro) 14.2 s",
            ],
            wrapUp: "Opened #15194. The flow passes on iPhone and iPad.",
          },
        },
        inbox: [
          {
            title: "Ship the autocorrect fix in ios-v0.1.14?",
            thread: [
              {
                ago: 41 * MINUTE,
                text: "#15194 clears the autocorrect highlight after a mention pick. The iOS flows pass on iPhone and iPad.",
                options: ["Ship it in ios-v0.1.14", "Wait for the next build"],
                recommended: "Ship it in ios-v0.1.14",
              },
            ],
          },
        ],
      },
      {
        n: 8,
        task: {
          name: "Catch up offline banner",
          status: TASK_STATUS.IN_PROGRESS,
          priority: TASK_PRIORITY.MEDIUM,
          assignee: "PAOLO",
          createdAgo: 4 * DAY,
          updatedAgo: 2 * HOUR,
          description:
            "## Goal\n\n- Catch up says when it's offline and keeps answers queued until it reconnects.",
        },
        section: LIVED_IN_SECTION.IOS,
        agent: {
          title: "Show Catch up offline",
          status: AGENT_STATUS.RUNNING,
          startedBy: "PAOLO",
          startedAgo: 2 * HOUR,
          transcript: {
            brief:
              "Catch up shows a spinner forever when the phone is offline. Say it's offline and keep the answers queued.",
            search: [
              'rg -n "useConnection" apps/mobile/src/catch-up',
              "Find what Catch up knows about the connection",
              "apps/mobile/src/catch-up/catch-up-screen.tsx:22:  const connection = useConnection();",
            ],
            finding:
              "Catch up reads the connection but only to retry. A banner from `@repo/ui-native` can say it's offline, and the queued answers already survive a relaunch.",
            test: [
              "pnpm exec vitest run apps/mobile/src/catch-up",
              "Run the Catch up tests",
              "Test Files  4 passed (4)\n     Tests  31 passed (31)",
            ],
            wrapUp: "The banner is in. Checking how it reads in dark mode next.",
            followUp: [
              "PAOLO",
              'Match the wording on desktop: "You\'re offline. Answers send when you reconnect."',
              "Done, same words as the desktop banner.",
            ],
          },
        },
      },
    ],
    asks: [
      {
        title: "Send ios-v0.1.14 to TestFlight testers?",
        thread: [
          {
            ago: 41 * MINUTE,
            text: "ios-v0.1.14 is built with the autocorrect fix and Catch up's offline banner. Every nightly iOS flow passed.",
            options: ["Send to testers", "Hold a day"],
            recommended: "Send to testers",
          },
        ],
      },
    ],
    chat: [
      { ago: 5 * HOUR, text: "How's the iPad sidebar coming along?", from: "PAOLO" },
      {
        ago: 5 * HOUR - 2 * MINUTE,
        text: "Search opens in the Search group now. Next is dropping a file onto a Manager's row, which already works on iPhone.",
      },
      {
        ago: 50 * MINUTE,
        text: "@Mobile testers say the keyboard keeps underlining after a mention",
        from: "PRIYA",
        slack: true,
      },
      {
        ago: 48 * MINUTE,
        text: "Fixed in #15194, which ships in ios-v0.1.14 once Nora sends it to testers.",
        slack: true,
      },
    ],
  },
  {
    key: LIVED_IN_MANAGER_KEY.INBOX,
    n: 5,
    title: "Inbox",
    face: { character: MANAGER_FACE_CHARACTER.SPEECH_BUBBLE, color: MANAGER_FACE_COLOR.BLUE },
    owner: "ELENA",
    createdAgo: 18 * DAY,
    saidAgo: 22 * MINUTE,
    setup: [
      "Set up a Manager for the Inbox. Elena owns it; it makes answering asks faster.",
      "Done: Inbox is in the Managers section with Elena as its owner. It works through Inbox feedback and asks Elena before changing what lands where.",
    ],
    chief: [
      "What's left for keyboard triage?",
      "Only the e key. Inbox needs your call on whether it resolves a card or archives it.",
    ],
    doing: "Inbox is adding j, k and e to Focus.",
    stories: [
      {
        n: 9,
        task: {
          name: "Inbox keyboard triage",
          status: TASK_STATUS.IN_PROGRESS,
          priority: TASK_PRIORITY.HIGH,
          assignee: "ELENA",
          createdAgo: 3 * DAY,
          updatedAgo: 22 * MINUTE,
          description:
            "## Goal\n\n- Move through Focus with j and k, and settle a card with e, without touching the mouse.\n\n## Done when\n\n- The keys show in Keyboard shortcuts and in each card's menu.",
        },
        section: LIVED_IN_SECTION.INBOX,
        agent: {
          title: "Add j, k and e to Focus",
          status: AGENT_STATUS.RUNNING,
          startedBy: "ELENA",
          startedAgo: 70 * MINUTE,
          pullRequest: {
            number: 15199,
            title: "feat(panel): move through Focus with j and k, and settle a card with e",
            checks: CHECK_SUMMARY.PENDING,
            additions: 164,
            deletions: 22,
            changedFiles: 7,
          },
          transcript: {
            brief:
              "Let people triage Focus from the keyboard: j and k to move, e to settle the card.",
            search: [
              'rg -n "useShortcutTarget" packages/panel/src/inbox',
              "Find how Inbox cards take shortcuts",
              "packages/panel/src/inbox/inbox-card.tsx:88:  const target = useShortcutTarget(item.id);",
            ],
            finding:
              "Cards already take a shortcut target, so j and k move it and e acts on it. The menus show e only where it acts on the card, as the shortcut rule asks.",
            test: [
              "pnpm exec vitest run packages/panel/src/inbox",
              "Run the Inbox tests",
              "Test Files  18 passed (18)\n     Tests  204 passed (204)",
            ],
            wrapUp: "j and k work. Waiting on Nora's call on what e does.",
          },
        },
        inbox: [
          {
            title: "Should e resolve a card or archive it?",
            thread: [
              {
                ago: 22 * MINUTE,
                text: "j and k move through Focus. For e: resolving answers the ask and clears the card, while archiving hides it and leaves the ask open.",
                options: ["Resolve", "Archive"],
                recommended: "Resolve",
              },
            ],
          },
        ],
      },
      {
        n: 10,
        task: {
          name: "Needs your look routing",
          status: TASK_STATUS.IN_PROGRESS,
          priority: TASK_PRIORITY.MEDIUM,
          assignee: "ELENA",
          createdAgo: 5 * DAY,
          updatedAgo: 4 * HOUR,
          description:
            "## Goal\n\n- A Manager's message lands in Needs your call when it asks for a decision, and in Needs your look when it only reports.",
        },
        section: LIVED_IN_SECTION.INBOX,
        agent: {
          title: "Route Manager messages in the Inbox",
          status: AGENT_STATUS.COMPLETED,
          startedBy: "ELENA",
          startedAgo: 7 * HOUR,
          pullRequest: {
            number: 15187,
            title:
              "feat(features,panel,mobile): route Manager messages into Needs your call and Needs your look",
            checks: CHECK_SUMMARY.PASSING,
            additions: 241,
            deletions: 88,
            changedFiles: 12,
          },
          transcript: {
            brief:
              "Reports and decisions land in one pile today. Route each Manager message to Needs your call or Needs your look.",
            search: [
              'rg -n "needsReply" packages/features/src/inbox-wire.ts',
              "Find what marks an item as needing a reply",
              "packages/features/src/inbox-wire.ts:204:  needsReply: EffectSchema.Boolean,",
            ],
            finding:
              "An item that carries an open ask already says it needs a reply. Routing on that sends decisions to Needs your call and reports to Needs your look, on desktop and iOS alike.",
            test: [
              "pnpm exec vitest run packages/features/src/inbox",
              "Run the Inbox wire tests",
              "Test Files  9 passed (9)\n     Tests  112 passed (112)",
            ],
            wrapUp: "Opened #15187. Checks pass on desktop and the iOS flows.",
          },
        },
      },
    ],
    asks: [
      {
        title: "Hide a Manager's Inbox tab while it's empty?",
        thread: [
          {
            ago: 3 * HOUR,
            text: "Most Managers hold no Inbox items most of the day, so their Inbox tab is an empty page. Hiding it until an item arrives keeps the header shorter.",
            options: ["Hide it", "Keep it"],
            recommended: "Hide it",
          },
        ],
        read: true,
      },
    ],
    chat: [
      { ago: 2 * DAY, text: "What do people ask for most in the Inbox?", from: "ELENA" },
      {
        ago: 2 * DAY - 3 * MINUTE,
        text: "Keyboard moves. Most answers happen in Focus, and the feedback keeps asking for j and k. I started Inbox keyboard triage for it.",
      },
    ],
  },
  {
    key: LIVED_IN_MANAGER_KEY.DESIGN,
    n: 6,
    title: "Design polish",
    face: { character: MANAGER_FACE_CHARACTER.CAT, color: MANAGER_FACE_COLOR.PINK },
    owner: "ELENA",
    createdAgo: 15 * DAY,
    saidAgo: 55 * MINUTE,
    setup: [
      "Set up a Manager for design polish. Elena owns it; it fixes the small things that look off.",
      "Done: Design polish is in the Managers section with Elena as its owner. It works through the polish list and posts before and after pictures for each change.",
    ],
    chief: [
      "Can the landing page go out with v0.64.0?",
      "Yes, if you pick the hero picture. Design polish has the page ready and asks whether to lead with Managers or the Inbox.",
    ],
    doing: "Design polish is bringing the landing page up to date.",
    stories: [
      {
        n: 11,
        task: {
          name: "Landing page refresh",
          status: TASK_STATUS.IN_PROGRESS,
          priority: TASK_PRIORITY.MEDIUM,
          assignee: "ELENA",
          createdAgo: 2 * DAY,
          updatedAgo: 55 * MINUTE,
          description:
            "## Goal\n\n- The landing page shows today's app: Managers, the Chief of Staff and the Inbox.",
        },
        agent: {
          title: "Bring the landing page up to date",
          status: AGENT_STATUS.RUNNING,
          startedBy: "ELENA",
          startedAgo: 90 * MINUTE,
          pullRequest: {
            number: 15197,
            title: "fix(ui): bring the landing page up to date",
            checks: CHECK_SUMMARY.PENDING,
            additions: 210,
            deletions: 174,
            changedFiles: 11,
          },
          transcript: {
            brief:
              "The landing page still shows Home, which we removed. Show Managers, the Chief of Staff and the Inbox.",
            search: [
              'rg -ln "Home" apps/web/src/landing',
              "Find where the landing page shows Home",
              "apps/web/src/landing/hero.tsx\napps/web/src/landing/feature-grid.tsx",
            ],
            finding:
              "The hero and two feature cards still show Home. I've swapped the cards for Managers and the Inbox; the hero picture needs a call.",
            test: [
              "pnpm see landing --theme light --theme dark",
              "Render the landing page in both themes",
              "artifacts/see/landing/desktop-light.png\nartifacts/see/landing/desktop-dark.png",
            ],
            wrapUp: "Cards are done. Asked Nora which picture leads the hero.",
          },
        },
        inbox: [
          {
            title: "Lead the landing page with Managers or the Inbox?",
            thread: [
              {
                ago: 55 * MINUTE,
                text: "The hero picture is the first thing visitors see. Managers shows the sidebar and a Chief of Staff chat; the Inbox shows a stack of asks.",
                options: ["Managers", "Inbox"],
                recommended: "Managers",
              },
            ],
          },
        ],
      },
      {
        n: 12,
        task: {
          name: "Comment sheet on phones",
          status: TASK_STATUS.IN_PROGRESS,
          priority: TASK_PRIORITY.LOW,
          assignee: "PRIYA",
          createdAgo: 3 * DAY,
          updatedAgo: 6 * HOUR,
          description:
            "## Goal\n\n- Below 640 px, a comment thread opens as a sheet over the page instead of squeezing beside it.",
        },
        agent: {
          title: "Open comment threads as a sheet",
          status: AGENT_STATUS.COMPLETED,
          startedBy: "PRIYA",
          startedAgo: 8 * HOUR,
          pullRequest: {
            number: 15186,
            title: "feat(panel): open a comment thread as a sheet over the page below 640px",
            checks: CHECK_SUMMARY.PASSING,
            additions: 77,
            deletions: 15,
            changedFiles: 4,
          },
          transcript: {
            brief:
              "On a phone, the comment thread squeezes the page to 120 px. Open it as a sheet.",
            search: [
              'rg -n "CommentThreadPane" packages/panel/src/comments',
              "Find the comment thread pane",
              "packages/panel/src/comments/comment-thread-pane.tsx:19:export function CommentThreadPane({ thread }: Props) {",
            ],
            finding:
              "`@repo/ui` already has a sheet that the media viewer uses. Below 640 px the thread opens in it over the page.",
            test: [
              "pnpm see page-comments --viewport phone",
              "Render the page comments on a phone",
              "artifacts/see/page-comments/phone-light.png",
            ],
            wrapUp: "Opened #15186 with phone pictures in both themes.",
          },
        },
      },
    ],
    asks: [
      {
        title: "Use the new empty states everywhere?",
        thread: [
          {
            ago: 5 * HOUR,
            text: "The new empty state for Search reads better than the old one. Six other pages still use the old one; switching them is one small PR.",
            options: ["Switch all six", "Only Search"],
            recommended: "Switch all six",
          },
        ],
        read: true,
      },
    ],
    chat: [
      {
        ago: 90 * MINUTE,
        text: "@Design polish the landing page still shows Home",
        from: "OWEN",
        slack: true,
      },
      {
        ago: 88 * MINUTE,
        text: "On it. An agent is swapping Home for Managers and the Inbox; pictures in an hour.",
        slack: true,
      },
    ],
  },
  {
    key: LIVED_IN_MANAGER_KEY.DOCS,
    n: 7,
    title: "Docs",
    face: { character: MANAGER_FACE_CHARACTER.MUG, color: MANAGER_FACE_COLOR.YELLOW },
    owner: "RUTH",
    createdAgo: 17 * DAY,
    saidAgo: 2 * HOUR,
    setup: [
      "Set up a Manager for docs. Ruth owns it; it keeps the README, the guides and PRIVACY.md current.",
      "Done: Docs is in the Managers section with Ruth as its owner. It reads every merged PR for anything a guide should say, and asks Ruth before changing PRIVACY.md.",
    ],
    chief: [
      "Do the docs cover replying from the CLI yet?",
      "Docs wrote the guide this morning. It waits on your OK to publish, since it's the first guide for outside agents.",
    ],
    doing: "Docs wrote the CLI thread replies guide and wants to publish it.",
    stories: [
      {
        n: 13,
        task: {
          name: "CLI thread replies guide",
          status: TASK_STATUS.IN_PROGRESS,
          priority: TASK_PRIORITY.MEDIUM,
          assignee: "RUTH",
          createdAgo: DAY,
          updatedAgo: 2 * HOUR,
          description:
            "## Goal\n\n- A guide says how an outside agent or the CLI replies inside a Manager's thread, and what teammates see of it.",
        },
        agent: {
          title: "Write the CLI thread replies guide",
          status: AGENT_STATUS.COMPLETED,
          startedBy: "RUTH",
          startedAgo: 4 * HOUR,
          pullRequest: {
            number: 15185,
            title: "docs(docs): say how an outside agent or the CLI replies in a Manager's thread",
            checks: CHECK_SUMMARY.PASSING,
            additions: 96,
            deletions: 3,
            changedFiles: 2,
          },
          transcript: {
            brief:
              "Write a guide for replying in a Manager's thread from the CLI or an outside agent's MCP.",
            search: [
              "vespin thread reply --help",
              "Read the CLI's own help",
              "Usage: vespin thread reply <thread> <text>\n  Reply inside a Manager's thread as yourself.",
            ],
            finding:
              "Replies from the CLI show the app they came through beside the author's name. The guide says that up front, then shows the command and the MCP tool.",
            test: [
              "pnpm docs:check",
              "Check the docs build and links",
              "✓ 84 pages, 0 broken links",
            ],
            wrapUp: "Opened #15185. Waiting on a publish OK.",
          },
        },
        inbox: [
          {
            title: "Publish the CLI thread replies guide?",
            thread: [
              {
                ago: 2 * HOUR,
                text: "The guide is in #15185: the CLI command, the MCP tool, and what teammates see of a reply. It's the first guide written for outside agents.",
                options: ["Publish", "Let me read it first"],
                recommended: "Publish",
              },
            ],
          },
        ],
      },
      {
        n: 14,
        task: {
          name: "Privacy policy trim",
          status: TASK_STATUS.DONE,
          priority: TASK_PRIORITY.MEDIUM,
          assignee: "RUTH",
          createdAgo: 4 * DAY,
          updatedAgo: 2 * DAY,
          description:
            "## Goal\n\n- PRIVACY.md names categories, never features, and stays under 2,000 words.",
        },
        agent: {
          title: "Cut PRIVACY.md to categories",
          status: AGENT_STATUS.COMPLETED,
          startedBy: "RUTH",
          startedAgo: 2 * DAY + 3 * HOUR,
          pullRequest: {
            number: 15126,
            title: "docs(privacy): cut the policy to category level and cap its growth",
            checks: CHECK_SUMMARY.PASSING,
            additions: 61,
            deletions: 203,
            changedFiles: 2,
          },
          transcript: {
            brief: "PRIVACY.md lists features. Cut it to categories and cap it at 2,000 words.",
            search: ["wc -w PRIVACY.md", "Count the policy's words", "3412 PRIVACY.md"],
            finding:
              "Most of the length is per-feature lists. Folding them into their categories brings it to 1,640 words without dropping a recipient.",
            test: [
              "./scripts/repository-checks.sh",
              "Run the repository checks",
              "✓ PRIVACY.md is 1,640 words (limit 2,000)",
            ],
            wrapUp: "Merged #15126.",
          },
        },
      },
    ],
    asks: [],
    chat: [
      {
        ago: 5 * HOUR,
        text: "Write up the CLI thread replies before the release goes out.",
        from: "RUTH",
      },
      { ago: 5 * HOUR - MINUTE, text: "Starting now; I'll post it in your Inbox to publish." },
    ],
  },
  {
    key: LIVED_IN_MANAGER_KEY.SECURITY,
    n: 8,
    title: "Security",
    face: {
      character: MANAGER_FACE_CHARACTER.GHOST,
      color: MANAGER_FACE_COLOR.GRAY,
      glyph: "shield",
    },
    owner: "MARCUS",
    createdAgo: 12 * DAY,
    saidAgo: 75 * MINUTE,
    setup: [
      "Set up a Manager for security. Marcus owns it; it reviews anything that touches credentials or what leaves the app.",
      "Done: Security is in the Managers section with Marcus as its owner. It reviews PRs that touch credentials, Sentry or session replay, and asks Marcus before any change to what we collect.",
    ],
    chief: [
      "Did anything risky merge this week?",
      "No. Security reviewed four PRs that touched credentials or Sentry and asked for one change, now made. It wants your call on crash reports from helper processes.",
    ],
    doing: "Security is dropping crash reports from processes we didn't start.",
    stories: [
      {
        n: 15,
        task: {
          name: "Crash report filtering",
          status: TASK_STATUS.IN_PROGRESS,
          priority: TASK_PRIORITY.HIGH,
          assignee: "MARCUS",
          createdAgo: 2 * DAY,
          updatedAgo: 75 * MINUTE,
          description:
            "## Goal\n\n- Crash reports come only from the app's own processes; a minidump from an unknown child process is dropped on the Mac.",
        },
        agent: {
          title: "Drop minidumps from unknown processes",
          status: AGENT_STATUS.COMPLETED,
          startedBy: "MARCUS",
          startedAgo: 5 * HOUR,
          pullRequest: {
            number: 15184,
            title:
              "fix(desktop,features): drop minidumps from unknown non-Electron child processes",
            checks: CHECK_SUMMARY.PASSING,
            additions: 58,
            deletions: 7,
            changedFiles: 4,
          },
          transcript: {
            brief:
              "Sentry has minidumps from processes that aren't ours, such as a member's own tools. Drop them on the Mac before upload.",
            search: [
              'rg -n "beforeSend" apps/desktop/src/main/crash',
              "Find where crash reports are filtered",
              "apps/desktop/src/main/crash/sentry-main.ts:41:  beforeSend: (event) => scrubbed(event),",
            ],
            finding:
              "Electron uploads a minidump for any child process that crashes. Keeping only the process types we start drops the rest before they leave the Mac.",
            test: [
              "pnpm exec vitest run apps/desktop/src/main/crash",
              "Run the crash report tests",
              "Test Files  3 passed (3)\n     Tests  22 passed (22)",
            ],
            wrapUp: "Opened #15184. Checks pass.",
          },
        },
        inbox: [
          {
            title: "Drop crash reports from processes we didn't start?",
            thread: [
              {
                ago: 75 * MINUTE,
                text: "About 1 in 20 crash reports comes from a process the app didn't start, such as a member's own tools. #15184 drops them on the Mac before upload.",
                options: ["Merge #15184", "Keep collecting them"],
                recommended: "Merge #15184",
              },
            ],
          },
        ],
      },
      {
        n: 16,
        task: {
          name: "Credential shapes check",
          status: TASK_STATUS.TODO,
          priority: TASK_PRIORITY.MEDIUM,
          assignee: "MARCUS",
          createdAgo: 3 * DAY,
          updatedAgo: 20 * HOUR,
          description:
            "## Goal\n\n- The repository check refuses a tracked literal shaped like any provider's credential we connect, not only GitHub's and Anthropic's.",
        },
      },
    ],
    asks: [],
    chat: [
      {
        ago: 26 * HOUR,
        text: "Review anything that touches Sentry before it merges.",
        from: "MARCUS",
      },
      {
        ago: 26 * HOUR - MINUTE,
        text: "Will do. I'll comment on the PR and post here only if something would send member content.",
      },
    ],
  },
  {
    key: LIVED_IN_MANAGER_KEY.ONBOARDING,
    n: 9,
    title: "Onboarding",
    face: { character: MANAGER_FACE_CHARACTER.PLANET, color: MANAGER_FACE_COLOR.PINK },
    owner: "OWEN",
    createdAgo: 10 * DAY,
    saidAgo: 65 * MINUTE,
    setup: [
      "Set up a Manager for onboarding. Owen owns it; it makes a new member's first hour go well.",
      "Done: Onboarding is in the Managers section with Owen as its owner. It watches where new members get stuck and asks Owen before changing anything they see first.",
    ],
    chief: [
      "How are new members finding the app?",
      "Most start a Manager in their first hour. Onboarding added sidebar tips for the features they miss, and asks whether new accounts get them on by default.",
    ],
    doing: "Onboarding shipped sidebar tips and is renaming agents in plain words.",
    stories: [
      {
        n: 17,
        task: {
          name: "Sidebar tips",
          status: TASK_STATUS.IN_PROGRESS,
          priority: TASK_PRIORITY.MEDIUM,
          assignee: "OWEN",
          createdAgo: 4 * DAY,
          updatedAgo: 65 * MINUTE,
          description:
            "## Goal\n\n- The sidebar shows one short tip at a time, with a looping clip, for features new members miss.",
        },
        agent: {
          title: "Show tips in the sidebar",
          status: AGENT_STATUS.COMPLETED,
          startedBy: "OWEN",
          startedAgo: 6 * HOUR,
          pullRequest: {
            number: 15183,
            title: "feat(panel): sidebar tips in a generic SidebarCard",
            checks: CHECK_SUMMARY.PASSING,
            additions: 188,
            deletions: 34,
            changedFiles: 8,
          },
          transcript: {
            brief: "Show a tip card in the sidebar, one at a time, each with a short clip.",
            search: [
              "ls packages/panel/src/tips/clips | head -4",
              "List the recorded clips",
              "automations.dark.mp4\nautomations.light.mp4\nchief-of-staff.dark.mp4\nchief-of-staff.light.mp4",
            ],
            finding:
              "Seven clips are recorded in both themes. The card goes in a generic `SidebarCard` so the update banner can use it too.",
            test: [
              "pnpm exec vitest run packages/panel/src/tips",
              "Run the tips tests",
              "Test Files  3 passed (3)\n     Tests  19 passed (19)",
            ],
            wrapUp: "Opened #15183. Checks pass.",
          },
        },
      },
      {
        n: 18,
        task: {
          name: "Plain agent names",
          status: TASK_STATUS.IN_PROGRESS,
          priority: TASK_PRIORITY.LOW,
          assignee: "OWEN",
          createdAgo: 2 * DAY,
          updatedAgo: 3 * HOUR,
          description:
            "## Goal\n\n- Agents and tasks are named in two to four plain words, never a commit line.",
        },
        agent: {
          title: "Name agents in plain words",
          status: AGENT_STATUS.RUNNING,
          startedBy: "OWEN",
          startedAgo: 3 * HOUR,
          transcript: {
            brief:
              'New members see agent names like "fix(panel): handle null in…". Name agents and tasks in two to four plain words.',
            search: [
              'rg -n "titleFrom" packages/service/src/naming',
              "Find where agents get their names",
              "packages/service/src/naming/agent-title.ts:12:export const titleFrom = (prompt: string) =>",
            ],
            finding:
              "The namer asks for a title but gives no length or style. Asking for two to four plain words, with a few examples, fixes most of them.",
            test: ["pnpm exec vitest run packages/service/src/naming", "Run the naming tests"],
            wrapUp: "",
          },
        },
      },
    ],
    asks: [
      {
        title: "Turn tips on for new accounts?",
        thread: [
          {
            ago: 65 * MINUTE,
            text: "Tips are behind Settings › Experimental today. Turning them on for new accounts shows each new member seven short tips, one at a time; anyone can switch them off.",
            options: ["On for new accounts", "Keep them experimental"],
            recommended: "On for new accounts",
          },
        ],
      },
    ],
    chat: [
      {
        ago: 4 * DAY,
        text: "Where do new members get stuck most?",
        from: "OWEN",
      },
      {
        ago: 4 * DAY - 3 * MINUTE,
        text: "They don't find ⌘K, and few try the Chief of Staff in their first day. Tips in the sidebar would show both.",
      },
    ],
  },
];

export const LIVED_IN_SOLO_STORIES: readonly StorySpec[] = [
  {
    n: 31,
    task: {
      name: "Workspace rules",
      status: TASK_STATUS.IN_PROGRESS,
      priority: TASK_PRIORITY.HIGH,
      assignee: "NORA",
      createdAgo: 3 * DAY,
      updatedAgo: 35 * MINUTE,
      description:
        '## Goal\n\n- Admins pin rules every agent in the workspace follows, such as "never push to main".\n\n## Open questions\n\n- Can a Manager\'s own instructions override a pinned rule?',
    },
    agent: {
      title: "Pin workspace rules for agents",
      status: AGENT_STATUS.RUNNING,
      startedBy: "NORA",
      startedAgo: 55 * MINUTE,
      transcript: {
        brief:
          "Let admins pin workspace rules that go into every agent's instructions, after the repository's own.",
        search: [
          'rg -n "workspace_rule" packages/database/src',
          "Find the rules table",
          'packages/database/src/schema/workspace-rule.ts:8:export const workspaceRule = pgTable("workspace_rule", {',
        ],
        finding:
          "The table and its store are in. Pinned rules go into the instructions after AGENTS.md, so a repository's rule still wins where they disagree.",
        test: [
          "pnpm exec vitest run packages/service/src/instructions",
          "Run the instructions tests",
          "Test Files  7 passed (7)\n     Tests  83 passed (83)",
        ],
        wrapUp: "Asked Nora whether a Manager may override a pinned rule.",
      },
    },
    inbox: [
      {
        title: "Can a Manager override a pinned workspace rule?",
        thread: [
          {
            ago: 35 * MINUTE,
            text: "Pinned rules go into every agent's instructions. Should a Manager's own instructions be able to override one, or do pinned rules always win?",
            options: ["Pinned rules always win", "Managers may override"],
            recommended: "Pinned rules always win",
          },
        ],
      },
    ],
  },
  {
    n: 32,
    task: {
      name: "Message search ranking",
      status: TASK_STATUS.IN_PROGRESS,
      priority: TASK_PRIORITY.MEDIUM,
      assignee: "OWEN",
      createdAgo: 2 * DAY,
      updatedAgo: 4 * HOUR,
      description:
        "## Goal\n\n- A message that matches as well as a task ranks level with it in Search and ⌘K.",
    },
    section: LIVED_IN_SECTION.INBOX,
    agent: {
      title: "Rank message hits level with tasks",
      status: AGENT_STATUS.COMPLETED,
      startedBy: "OWEN",
      startedAgo: 5 * HOUR,
      pullRequest: {
        number: 15192,
        title: "fix(database): rank message search hits level with tasks",
        checks: CHECK_SUMMARY.PASSING,
        additions: 46,
        deletions: 19,
        changedFiles: 3,
      },
      transcript: {
        brief:
          "Message hits always sort below tasks in Search, even exact matches. Rank them fairly.",
        search: [
          'rg -n "ts_rank" packages/database/src/search',
          "Find how hits are ranked",
          "packages/database/src/search/search-query.ts:77:    ts_rank(task.search, query) * 2 as rank,",
        ],
        finding:
          "Task hits are weighted twice as heavily as messages. Dropping the weight and breaking ties by recency puts exact message matches on top.",
        test: [
          "pnpm exec vitest run packages/database/src/search",
          "Run the search tests",
          "Test Files  5 passed (5)\n     Tests  61 passed (61)",
        ],
        wrapUp: "Opened #15192. Checks pass.",
      },
    },
    inbox: [
      {
        title: "Merge #15192: message hits rank fairly",
        thread: [
          {
            ago: 4 * HOUR,
            text: "Exact message matches now rank level with tasks in Search and ⌘K. Checks pass and Owen approved.",
            options: ["Merge #15192", "Hold for the release"],
            recommended: "Merge #15192",
          },
        ],
      },
    ],
  },
  {
    n: 33,
    task: {
      name: "Picture comments",
      status: TASK_STATUS.IN_PROGRESS,
      priority: TASK_PRIORITY.MEDIUM,
      assignee: "PRIYA",
      createdAgo: 4 * DAY,
      updatedAgo: 90 * MINUTE,
      description:
        "## Goal\n\n- Comment on any picture: a screenshot an agent showed, a page, or a picture in a chat.",
    },
    agent: {
      title: "Comment on any picture",
      status: AGENT_STATUS.COMPLETED,
      startedBy: "PRIYA",
      startedAgo: 3 * HOUR,
      pullRequest: {
        number: 15190,
        title: "feat(panel,host): comment on any picture",
        checks: CHECK_SUMMARY.PASSING,
        additions: 312,
        deletions: 40,
        changedFiles: 14,
      },
      transcript: {
        brief:
          "Let members comment on any picture, not only pages: drag a region and start a thread on it.",
        search: [
          'rg -n "commentThreadsOf" packages/panel/src/comments',
          "Find how page comments load",
          "packages/panel/src/comments/use-comment-threads.ts:14:export function commentThreadsOf(pageId: string) {",
        ],
        finding:
          "Threads are keyed by page today. Keying them by attachment as well lets the media viewer reuse the same region picker and thread pane.",
        test: [
          "pnpm exec vitest run packages/panel/src/comments",
          "Run the comment tests",
          "Test Files  8 passed (8)\n     Tests  97 passed (97)",
        ],
        wrapUp: "Opened #15190 with pictures of a thread on a screenshot.",
        followUp: [
          "PRIYA",
          "Show the region only on hover, it covers the picture otherwise.",
          "Done: the region shows on hover or while its thread is open.",
        ],
      },
    },
  },
  {
    n: 34,
    task: {
      name: "Remember agent effort",
      status: TASK_STATUS.IN_PROGRESS,
      priority: TASK_PRIORITY.LOW,
      assignee: "SAMI",
      createdAgo: DAY,
      updatedAgo: 25 * MINUTE,
      description:
        "## Goal\n\n- The effort a member picks for an agent sticks for its later turns, on desktop and iOS.",
    },
    agent: {
      title: "Keep each agent's effort",
      status: AGENT_STATUS.RUNNING,
      startedBy: "SAMI",
      startedAgo: 25 * MINUTE,
      transcript: {
        brief: "The effort picker resets to High after every turn. Keep what the member picked.",
        search: [
          'rg -n "effort:" packages/service/src/agents/turn-start.ts',
          "Find where a turn picks its effort",
          'packages/service/src/agents/turn-start.ts:63:    effort: input.effort ?? "high",',
        ],
        finding:
          "A turn falls back to High when the composer sends no effort. Storing the last pick on the agent and falling back to it fixes desktop and iOS at once.",
        test: ["pnpm exec vitest run packages/service/src/agents", "Run the agent tests"],
        wrapUp: "",
      },
    },
  },
  {
    n: 35,
    task: {
      name: "Memory recall speed",
      status: TASK_STATUS.DONE,
      priority: TASK_PRIORITY.MEDIUM,
      assignee: "RUTH",
      createdAgo: 6 * DAY,
      updatedAgo: 3 * DAY,
      description:
        "## Goal\n\n- `search_memory` answers in under 100 ms through Postgres full-text search.",
    },
    agent: {
      title: "Recall memories with full-text search",
      status: AGENT_STATUS.COMPLETED,
      startedBy: "RUTH",
      startedAgo: 3 * DAY + 2 * HOUR,
      pullRequest: {
        number: 15070,
        title: "feat(service): recall memories through Postgres full-text search",
        checks: CHECK_SUMMARY.PASSING,
        additions: 133,
        deletions: 61,
        changedFiles: 6,
      },
      transcript: {
        brief: "search_memory takes 900 ms on big workspaces. Make it fast.",
        search: [
          "psql -c 'explain analyze select * from memory where text ilike ...'",
          "Time the current memory query",
          "Seq Scan on memory  (actual time=0.04..874.2 rows=31)",
        ],
        finding:
          "The query scans every memory with `ilike`. A full-text column with a GIN index answers the same search in 6 ms.",
        test: [
          "pnpm exec vitest run packages/service/src/memory",
          "Run the memory tests",
          "Test Files  4 passed (4)\n     Tests  44 passed (44)",
        ],
        wrapUp: "Merged #15070. search_memory answers in 6 ms.",
      },
    },
  },
  {
    n: 36,
    task: {
      name: "Drop files on a Manager",
      status: TASK_STATUS.IN_PROGRESS,
      priority: TASK_PRIORITY.MEDIUM,
      assignee: "NORA",
      createdAgo: 2 * DAY,
      updatedAgo: 5 * HOUR,
      description:
        "## Goal\n\n- Drop files, pictures, text or a link onto a Manager's sidebar row to draft it in that Manager's chat.",
    },
    agent: {
      title: "Drop files onto a Manager's row",
      status: AGENT_STATUS.COMPLETED,
      startedBy: "NORA",
      startedAgo: 6 * HOUR,
      pullRequest: {
        number: 15182,
        title: "feat(panel,ui): drop files, pictures, text and links onto a Manager's row",
        checks: CHECK_SUMMARY.PASSING,
        additions: 205,
        deletions: 18,
        changedFiles: 9,
      },
      transcript: {
        brief: "Let me drop a screenshot onto a Manager's row and have it drafted in its chat.",
        search: [
          'rg -n "DropTarget" packages/ui/src',
          "Find a shared drop target",
          "packages/ui/src/drop-target.tsx:9:export function DropTarget({ onDrop, children }: Props) {",
        ],
        finding:
          "`@repo/ui` has a shared drop target now. Each Manager row wraps in one and hands what was dropped to that Manager's composer as a draft.",
        test: [
          "pnpm exec vitest run packages/panel/src/sidebar",
          "Run the sidebar tests",
          "Test Files  12 passed (12)\n     Tests  131 passed (131)",
        ],
        wrapUp: "Opened #15182. Checks pass.",
      },
    },
  },
];

export const LIVED_IN_QUIET_TASKS: readonly StorySpec[] = [
  {
    n: 51,
    task: {
      name: "Slack apps for Managers",
      status: TASK_STATUS.DONE,
      priority: TASK_PRIORITY.MEDIUM,
      assignee: "MARCUS",
      createdAgo: 9 * DAY,
      updatedAgo: 4 * DAY,
      description:
        "## Goal\n\n- Each Manager can post in Slack as its own app, set up from Workspace › Slack.",
    },
  },
  {
    n: 52,
    task: {
      name: "Linear two-way sync",
      status: TASK_STATUS.BACKLOG,
      priority: TASK_PRIORITY.LOW,
      assignee: "OWEN",
      createdAgo: 14 * DAY,
      updatedAgo: 9 * DAY,
      description:
        "## Goal\n\n- A task's status and its Linear issue's status follow each other both ways.",
    },
  },
  {
    n: 53,
    task: {
      name: "Agent cost dashboard",
      status: TASK_STATUS.TODO,
      priority: TASK_PRIORITY.MEDIUM,
      assignee: "RUTH",
      createdAgo: 5 * DAY,
      updatedAgo: 2 * DAY,
      description: "## Goal\n\n- Admins see what each Manager's agents cost this month, by model.",
    },
  },
  {
    n: 54,
    task: {
      name: "Offline Inbox writes",
      status: TASK_STATUS.DONE,
      priority: TASK_PRIORITY.HIGH,
      assignee: "PAOLO",
      createdAgo: 16 * DAY,
      updatedAgo: 8 * DAY,
      description:
        "## Goal\n\n- Answers made offline on iOS are queued and sent once the phone reconnects.",
    },
  },
  {
    n: 55,
    task: {
      name: "Windows build",
      status: TASK_STATUS.BACKLOG,
      priority: TASK_PRIORITY.LOW,
      assignee: "SAMI",
      createdAgo: 25 * DAY,
      updatedAgo: 18 * DAY,
      description: "## Goal\n\n- A signed Windows installer built from the same Electron app.",
    },
  },
  {
    n: 56,
    task: {
      name: "SSO with Okta",
      status: TASK_STATUS.BACKLOG,
      priority: TASK_PRIORITY.MEDIUM,
      assignee: "MARCUS",
      createdAgo: 20 * DAY,
      updatedAgo: 12 * DAY,
      description:
        "## Goal\n\n- Teams on the Business plan sign in through Okta or Google Workspace.",
    },
  },
];
