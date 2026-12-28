import { COMPOSER_DRAFT_PLACE } from "@repo/features/composer-draft-wire";
import { describe, expect, test } from "vitest";
import { type AppStateSnapshot, RUN_PROFILE } from "./app-state.js";
import {
  selectAgentDefault,
  selectHeldChatThread,
  selectModels,
  selectThreadRoot,
} from "./app-state-reads.js";
import { initialAppState } from "./client/app-state-store.js";
import { inboxAppState, managerThreadGapAppState } from "./fixture-inbox.js";
import {
  applyFixtureStage,
  FIXTURE_IDS,
  FIXTURE_STAGE,
  fixtureStageApplies,
  fixtureStageNamed,
  stagedThreadDraft,
} from "./fixture-stage.js";

function inboxSnapshot(
  fixtureStage?: string,
  profile: string = RUN_PROFILE.INBOX,
): AppStateSnapshot {
  const base = initialAppState(
    {
      launch: {
        profile,
        ...(fixtureStage === undefined ? undefined : { fixtureStage }),
        captureMode: false,
        fixtureMode: true,
      },
      runMode: { requiresAccount: false, sendsNetwork: false },
      appVersion: "0.0.0",
      packaged: false,
      platform: "web",
    },
    false,
    [],
  );

  return inboxAppState({ ...base, version: 1, window: { fullScreen: false } }, [
    FIXTURE_IDS.WORKSPACE,
  ]);
}

test("the Inbox fixture offers its new agent default in the model picker", () => {
  const state = inboxSnapshot();
  const choice = selectAgentDefault(FIXTURE_IDS.WORKSPACE)(state);
  const catalog = selectModels(FIXTURE_IDS.WORKSPACE)(state)?.rows;

  expect(catalog?.models.map(({ id }) => id)).toContain(choice?.model);
});

test("a reply linked below the apart thread's first page names that thread's root", () => {
  const linked = "fixture-apart-reply-5";

  const state = managerThreadGapAppState(
    inboxSnapshot(undefined, RUN_PROFILE.INBOX_MANAGER_APART),
    0,
  );

  const root = selectThreadRoot(FIXTURE_IDS.MANAGER, linked)(state);
  const thread = selectHeldChatThread(FIXTURE_IDS.MANAGER, root)(state)?.rows;

  expect(root).not.toBe(linked);
  expect(thread?.root?.id).toBe(root);
  expect(thread?.messages).toHaveLength(12);
});

describe("fixtureStageNamed", () => {
  test("returns the typed stage for known names and undefined otherwise", () => {
    expect(fixtureStageNamed("thread-draft")).toBe(FIXTURE_STAGE.THREAD_DRAFT);
    expect(fixtureStageNamed("nonexistent")).toBeUndefined();
    expect(fixtureStageNamed(null)).toBeUndefined();
    expect(fixtureStageNamed(undefined)).toBeUndefined();
  });
});

describe("applyFixtureStage", () => {
  test("leaves state unchanged when no fixtureStage is set", () => {
    const state = inboxSnapshot();

    expect(applyFixtureStage(state)).toBe(state);
  });

  test("stages an inbox reply draft on the top inbox item for thread-draft", () => {
    const state = inboxSnapshot(FIXTURE_STAGE.THREAD_DRAFT);
    const inboxDraft = stagedThreadDraft(state);

    expect(inboxDraft).toBeDefined();
    expect(inboxDraft?.place.kind).toBe(COMPOSER_DRAFT_PLACE.INBOX);
    expect(inboxDraft?.text).toContain("expired-invite copy");
  });

  test("ignores a stage when applied to an unsupported profile", () => {
    expect(fixtureStageApplies(FIXTURE_STAGE.THREAD_DRAFT, RUN_PROFILE.INBOX)).toBe(true);
    expect(fixtureStageApplies(FIXTURE_STAGE.THREAD_DRAFT, RUN_PROFILE.TASKS)).toBe(false);

    const state = inboxSnapshot(FIXTURE_STAGE.THREAD_DRAFT, RUN_PROFILE.TASKS);

    expect(applyFixtureStage(state)).toBe(state);
    expect(stagedThreadDraft(state)).toBeUndefined();
  });
});
