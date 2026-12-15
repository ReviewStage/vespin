import { expect, test } from "vitest";
import {
  automationDraft,
  DRAFT_FIELD,
  defaultTargetForTrigger,
  draftProblems,
  sameDraft,
  TRIGGER_CHOICE,
  withIntegrationFilters,
  withTriggerChoice,
} from "./automation-draft-model.js";
import { automationPromptPlaceholder } from "./automation-editor-words.js";
import { AUTOMATION_SCOPE, AUTOMATION_TARGET } from "./automation-wire.js";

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
