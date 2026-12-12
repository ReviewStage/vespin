import { AGENT_MACHINE } from "@repo/features/agent-wire";
import {
  AUTOMATION_SCOPE,
  AUTOMATION_TRIGGER,
  GITHUB_SENDER,
  GITHUB_TRIGGER_EVENT,
  type GitHubSender,
  type GitHubTriggerEvent,
  PULL_REQUEST_MOMENT,
  type PullRequestMoment,
} from "@repo/features/automation-wire";
import { Result, Schema } from "effect";
import { describe, expect, it } from "vitest";
import { CREATE_AUTOMATION_TOOL, UPDATE_AUTOMATION_TOOL } from "./automation-tools.js";

const decodeCreate = Schema.decodeUnknownResult(CREATE_AUTOMATION_TOOL.inputSchema);
const decodeUpdate = Schema.decodeUnknownResult(UPDATE_AUTOMATION_TOOL.inputSchema);

const BASE_CREATE = {
  name: "Check PRs",
  prompt: "Review the pull request.",
  repositories: ["owner/repo"],
  model: "claude-sonnet",
  effort: "high",
  scope: AUTOMATION_SCOPE.PERSONAL,
  archiveSuccessful: false,
  slackDelivery: false,
  runsOn: { machine: AGENT_MACHINE.VERCEL },
} as const;

const BASE_UPDATE = {
  automationId: "00000000-0000-4000-8000-000000000001",
} as const;

const FLAG = {
  SENDERS: "senders",
  DRAFTS: "drafts",
  FORKS: "forks",
  PRERELEASES: "prereleases",
} as const;

type FlagName = (typeof FLAG)[keyof typeof FLAG];

const ALL_FLAGS: readonly FlagName[] = Object.values(FLAG);

interface GitHubTriggerCandidate {
  readonly kind: typeof AUTOMATION_TRIGGER.GITHUB;
  readonly event: GitHubTriggerEvent;
  readonly senders?: readonly GitHubSender[];
  readonly drafts?: boolean;
  readonly forks?: boolean;
  readonly prereleases?: boolean;
  readonly labels?: readonly string[];
  readonly branches?: readonly string[];
  readonly defaultBranch?: boolean;
  readonly moments?: readonly PullRequestMoment[];
  readonly tags?: readonly string[];
}

const FLAG_FIELD: Readonly<Record<FlagName, Partial<GitHubTriggerCandidate>>> = {
  [FLAG.SENDERS]: { senders: [GITHUB_SENDER.PEOPLE] },
  [FLAG.DRAFTS]: { drafts: false },
  [FLAG.FORKS]: { forks: false },
  [FLAG.PRERELEASES]: { prereleases: false },
};

const EXPECTED_EVENT_FLAGS: Readonly<Record<GitHubTriggerEvent, readonly FlagName[]>> = {
  [GITHUB_TRIGGER_EVENT.PULL_REQUEST_OPENED]: [FLAG.SENDERS, FLAG.DRAFTS, FLAG.FORKS],
  [GITHUB_TRIGGER_EVENT.PULL_REQUEST_LABELED]: [FLAG.SENDERS, FLAG.DRAFTS, FLAG.FORKS],
  [GITHUB_TRIGGER_EVENT.PULL_REQUEST_UPDATED]: [FLAG.SENDERS, FLAG.DRAFTS, FLAG.FORKS],
  [GITHUB_TRIGGER_EVENT.PULL_REQUEST_MERGED]: [FLAG.SENDERS, FLAG.FORKS],
  [GITHUB_TRIGGER_EVENT.ISSUE_OPENED]: [FLAG.SENDERS],
  [GITHUB_TRIGGER_EVENT.ISSUE_LABELED]: [FLAG.SENDERS],
  [GITHUB_TRIGGER_EVENT.PUSH]: [FLAG.SENDERS],
  [GITHUB_TRIGGER_EVENT.RELEASE_PUBLISHED]: [FLAG.SENDERS, FLAG.PRERELEASES],
  [GITHUB_TRIGGER_EVENT.CHECK_FAILED]: [],
};

function triggerWithFlags(
  event: GitHubTriggerEvent,
  flags: readonly FlagName[],
  extra: Partial<GitHubTriggerCandidate> = {},
): GitHubTriggerCandidate {
  const base: GitHubTriggerCandidate = {
    kind: AUTOMATION_TRIGGER.GITHUB,
    event,
  };

  return Object.assign({}, base, ...flags.map((flag) => FLAG_FIELD[flag]), extra);
}

describe("automation tool GitHub trigger input schemas", () => {
  it("accepts every GitHub trigger event with its required flags and optional filters in create and update", () => {
    for (const event of Object.values(GITHUB_TRIGGER_EVENT)) {
      const requiredFlags = EXPECTED_EVENT_FLAGS[event];
      const minimal = triggerWithFlags(event, requiredFlags);
      expect(Result.isSuccess(decodeCreate({ ...BASE_CREATE, trigger: minimal }))).toBe(true);
      expect(Result.isSuccess(decodeUpdate({ ...BASE_UPDATE, trigger: minimal }))).toBe(true);

      const withFilters = triggerWithFlags(event, requiredFlags, {
        labels: ["bug"],
        branches: ["main"],
        defaultBranch: true,
        moments: [PULL_REQUEST_MOMENT.OPENED, PULL_REQUEST_MOMENT.PUSHED],
        tags: ["v1.0.0"],
      });

      expect(Result.isSuccess(decodeCreate({ ...BASE_CREATE, trigger: withFilters }))).toBe(true);
      expect(Result.isSuccess(decodeUpdate({ ...BASE_UPDATE, trigger: withFilters }))).toBe(true);
    }
  });

  it("rejects every GitHub trigger event missing a required flag or carrying a disallowed flag", () => {
    for (const event of Object.values(GITHUB_TRIGGER_EVENT)) {
      const requiredFlags = EXPECTED_EVENT_FLAGS[event];

      for (const missing of requiredFlags) {
        const trigger = triggerWithFlags(
          event,
          requiredFlags.filter((flag) => flag !== missing),
        );

        expect(Result.isFailure(decodeCreate({ ...BASE_CREATE, trigger }))).toBe(true);
        expect(Result.isFailure(decodeUpdate({ ...BASE_UPDATE, trigger }))).toBe(true);
      }

      for (const disallowed of ALL_FLAGS.filter((flag) => !requiredFlags.includes(flag))) {
        const trigger = triggerWithFlags(event, [...requiredFlags, disallowed]);
        expect(Result.isFailure(decodeCreate({ ...BASE_CREATE, trigger }))).toBe(true);
        expect(Result.isFailure(decodeUpdate({ ...BASE_UPDATE, trigger }))).toBe(true);
      }
    }
  });

  it("rejects malformed GitHub trigger shapes", () => {
    const invalidTriggers: readonly unknown[] = [
      { kind: AUTOMATION_TRIGGER.GITHUB, event: "unknown-event", senders: [GITHUB_SENDER.PEOPLE] },
      {
        kind: AUTOMATION_TRIGGER.GITHUB,
        event: GITHUB_TRIGGER_EVENT.PUSH,
        senders: ["not-a-sender"],
      },
      {
        kind: AUTOMATION_TRIGGER.GITHUB,
        event: GITHUB_TRIGGER_EVENT.PULL_REQUEST_UPDATED,
        senders: [GITHUB_SENDER.PEOPLE],
        drafts: false,
        forks: false,
        moments: ["closed"],
      },
      {
        kind: AUTOMATION_TRIGGER.GITHUB,
        event: GITHUB_TRIGGER_EVENT.PULL_REQUEST_OPENED,
        senders: [GITHUB_SENDER.PEOPLE],
        drafts: "yes",
        forks: false,
      },
      {
        kind: AUTOMATION_TRIGGER.GITHUB,
        event: GITHUB_TRIGGER_EVENT.CHECK_FAILED,
        labels: [""],
      },
    ];

    for (const trigger of invalidTriggers) {
      expect(Result.isFailure(decodeCreate({ ...BASE_CREATE, trigger }))).toBe(true);
      expect(Result.isFailure(decodeUpdate({ ...BASE_UPDATE, trigger }))).toBe(true);
    }
  });
});
