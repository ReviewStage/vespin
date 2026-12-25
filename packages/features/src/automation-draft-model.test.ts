import { Schema } from "effect";
import { expect, test } from "vitest";
import {
  automationDraft,
  createRequestOf,
  DRAFT_FIELD,
  defaultTargetForTrigger,
  draftDailyRuns,
  draftNextRuns,
  draftProblems,
  proposedCreateRequestOf,
  proposedDraft,
  SCHEDULE_KIND,
  sameDraft,
  TRIGGER_CHOICE,
  withIntegrationFilters,
  withTriggerChoice,
} from "./automation-draft-model.js";
import { automationPromptPlaceholder, nextRunWords } from "./automation-editor-words.js";
import {
  AUTOMATION_ACTION,
  AUTOMATION_ACTION_UNREAD,
  AUTOMATION_SCOPE,
  AUTOMATION_TARGET,
  AUTOMATION_TRIGGER,
  automationActionReadSchema,
} from "./automation-wire.js";

const DEFAULTS = {
  timezone: "America/New_York",
  owner: AUTOMATION_SCOPE.PERSONAL,
} as const;

test("a shared blank draft preserves NEW_AGENT for callers that do not opt into trigger-aware defaults", () => {
  const draft = automationDraft(undefined, DEFAULTS);

  expect(draft.target).toBe(AUTOMATION_TARGET.NEW_AGENT);
  expect(draft.archiveSuccessful).toBe(true);
});

test("defaultTargetForTrigger picks Manager for schedules and New agent for event triggers", () => {
  expect(defaultTargetForTrigger(TRIGGER_CHOICE.SCHEDULE)).toBe(AUTOMATION_TARGET.SAME_AGENT);
  expect(defaultTargetForTrigger(TRIGGER_CHOICE.WEBHOOK)).toBe(AUTOMATION_TARGET.NEW_AGENT);
  expect(defaultTargetForTrigger(TRIGGER_CHOICE.GITHUB)).toBe(AUTOMATION_TARGET.NEW_AGENT);
  expect(defaultTargetForTrigger(TRIGGER_CHOICE.SENTRY)).toBe(AUTOMATION_TARGET.NEW_AGENT);
  expect(defaultTargetForTrigger(TRIGGER_CHOICE.SLACK)).toBe(AUTOMATION_TARGET.NEW_AGENT);
});

test("withTriggerChoice follows the trigger default until the runner is explicitly chosen", () => {
  const blank = automationDraft(undefined, DEFAULTS);
  const webhook = withTriggerChoice(blank, TRIGGER_CHOICE.WEBHOOK, true);
  const github = withTriggerChoice(blank, TRIGGER_CHOICE.GITHUB, true);
  const backToSchedule = withTriggerChoice(webhook, TRIGGER_CHOICE.SCHEDULE, true);

  expect(webhook.target).toBe(AUTOMATION_TARGET.NEW_AGENT);
  expect(github.target).toBe(AUTOMATION_TARGET.NEW_AGENT);
  expect(backToSchedule.target).toBe(AUTOMATION_TARGET.SAME_AGENT);

  const locked = { ...blank, target: AUTOMATION_TARGET.SAME_AGENT };
  const kept = withTriggerChoice(locked, TRIGGER_CHOICE.WEBHOOK, false);

  expect(kept.target).toBe(AUTOMATION_TARGET.SAME_AGENT);
});

test("automationPromptPlaceholder names the chosen Manager or falls back to the runner role", () => {
  expect(automationPromptPlaceholder(AUTOMATION_TARGET.SAME_AGENT, "Release manager")).toBe(
    "Tell Release manager what to do each run",
  );
  expect(automationPromptPlaceholder(AUTOMATION_TARGET.SAME_AGENT, undefined)).toBe(
    "Tell the Manager what to do each run",
  );
  expect(automationPromptPlaceholder(AUTOMATION_TARGET.NEW_AGENT, "Release manager")).toBe(
    "Tell the agent what to do each run",
  );
});

test("a Linear draft counts its team, label, and status filters as changes and size-checks them", () => {
  const linear = withTriggerChoice(automationDraft(undefined, DEFAULTS), TRIGGER_CHOICE.LINEAR);
  const now = new Date("2026-12-15T12:00:00Z");

  for (const field of ["team", "label", "status"] as const) {
    expect(sameDraft(linear, withIntegrationFilters(linear, { [field]: ["ENG"] }))).toBe(false);

    const oversized = withIntegrationFilters(linear, { [field]: ["x".repeat(101)] });

    expect(draftProblems(oversized, false, now)[DRAFT_FIELD.FILTERS]).toBeDefined();
  }
});

test("a custom cron may fire every minute", () => {
  const blank = automationDraft(undefined, DEFAULTS);
  const now = new Date("2026-12-15T12:00:30Z");

  const everyMinute = {
    ...blank,
    schedule: { ...blank.schedule, kind: SCHEDULE_KIND.CUSTOM, cron: "* * * * *" },
  };

  expect(draftProblems(everyMinute, false, now)[DRAFT_FIELD.SCHEDULE]).toBeUndefined();
  expect(draftNextRuns(everyMinute, now, 3)).toEqual([
    Date.parse("2026-12-15T12:01:00Z"),
    Date.parse("2026-12-15T12:02:00Z"),
    Date.parse("2026-12-15T12:03:00Z"),
  ]);
});

test("a schedule that runs more than once a day says about how many times", () => {
  const blank = automationDraft(undefined, DEFAULTS);
  const now = new Date("2026-12-15T12:00:30Z");

  const cron = (spelled: string) =>
    draftDailyRuns(
      { ...blank, schedule: { ...blank.schedule, kind: SCHEDULE_KIND.CUSTOM, cron: spelled } },
      now,
    );

  expect(cron("* * * * *")).toBe(1440);
  expect(cron("*/10 * * * *")).toBe(144);
  expect(cron("*/5 9-16 * * 1-5")).toBe(69);
  expect(cron("0 9 * * *")).toBeUndefined();
  expect(cron("0 9 * * 1")).toBeUndefined();
  expect(
    draftDailyRuns(
      {
        ...blank,
        timezone: "UTC",
        schedule: { ...blank.schedule, kind: SCHEDULE_KIND.CUSTOM, cron: "*/15 * 1,15 * *" },
      },
      new Date("2027-01-15T23:30:00Z"),
    ),
  ).toBe(3);
  expect(nextRunWords("Dec 15, 12:01 PM", 1440)).toBe(
    "Next: Dec 15, 12:01 PM · Runs about 1,440 times a day",
  );
});

test("a proposed automation opens as a draft that creates what was proposed", () => {
  const request = {
    repositories: ["acme/storefront"],
    name: "Daily PR digest",
    trigger: {
      kind: AUTOMATION_TRIGGER.SCHEDULE,
      cron: "0 9 * * 1-5",
      timezone: "America/New_York",
    },
    action: { kind: AUTOMATION_ACTION.AGENT, prompt: "Summarize what merged." },
  } as const;

  const draft = proposedDraft(request, {
    timezone: "Europe/Paris",
    owner: AUTOMATION_SCOPE.PERSONAL,
  });

  expect(createRequestOf(draft, "workspace-1")).toEqual({
    workspaceId: "workspace-1",
    repositories: ["acme/storefront"],
    name: "Daily PR digest",
    trigger: request.trigger,
    action: request.action,
    scope: AUTOMATION_SCOPE.PERSONAL,
    target: { kind: AUTOMATION_TARGET.NEW_AGENT },
    archiveSuccessful: true,
  });
});

test("an edited proposal keeps the guards and Slack delivery the editor does not show", () => {
  const guards = { maxConcurrentRuns: 1, dailyRunCap: 3 } as const;

  const request = {
    name: "Nightly triage",
    trigger: { kind: AUTOMATION_TRIGGER.SCHEDULE, cron: "0 2 * * *", timezone: "UTC" },
    action: { kind: AUTOMATION_ACTION.AGENT, prompt: "Triage new issues." },
    guards,
    slackDelivery: false,
  } as const;

  const subject = "5d0c8a8e-3f43-4c39-9a52-2f5ae0f6a1c4";
  const draft = proposedDraft(request, DEFAULTS);

  expect(
    proposedCreateRequestOf({ ...draft, name: "Nightly issue triage" }, "workspace-1", {
      subject,
      request,
    }),
  ).toMatchObject({
    name: "Nightly issue triage",
    guards,
    slackDelivery: false,
    proposal: subject,
  });
});

test("an action with a word a newer service added reads whole as unread, and cannot be saved over", () => {
  const read = Schema.decodeUnknownSync(automationActionReadSchema);
  const choice = { model: "anthropic/claude-opus-5.6", effort: "high", contextWindow: "long" };
  const known = { kind: AUTOMATION_ACTION.AGENT, prompt: "Triage new issues.", choice };

  expect(read(known)).toEqual(known);

  for (const action of [
    { ...known, choice: { ...choice, contextWindow: "endless" } },
    { kind: "workflow", steps: [] },
  ]) {
    const unread = read(action);
    expect(unread.kind).toBe(AUTOMATION_ACTION_UNREAD);

    const saved = automationDraft(
      { name: "Triage", trigger: { kind: AUTOMATION_TRIGGER.WEBHOOK }, action: unread },
      DEFAULTS,
    );

    const typed = { ...saved, prompt: "Triage new issues.", unread: false };

    for (const draft of [saved, typed]) {
      expect(draftProblems(draft, true, new Date("2027-01-15T12:00:00Z"), saved)).toHaveProperty(
        DRAFT_FIELD.PROMPT,
      );
    }
  }
});
