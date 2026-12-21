import { ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import { COMPOSER_DRAFT_PLACE } from "@repo/features/composer-draft-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import { afterEach, describe, expect, test, vi } from "vitest";
import { type AppStateSnapshot, RUN_PROFILE } from "./app-state.js";
import { initialAppState } from "./client/app-state-store.js";
import { inboxAppState } from "./fixture-inbox.js";
import {
  applyFixtureStage,
  FIXTURE_IDS,
  FIXTURE_STAGE,
  fixtureStageApplies,
  fixtureStageNamed,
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
    const staged = applyFixtureStage(state);

    const userId =
      state.account.status === ACCOUNT_STATUS.SIGNED_IN ? (state.account.id ?? "") : "";

    const drafts = staged[LIVE_READ.COMPOSER_DRAFTS][userId]?.rows ?? [];
    const inboxDraft = drafts.find((row) => row.place.kind === COMPOSER_DRAFT_PLACE.INBOX);

    expect(userId).not.toBe("");
    expect(inboxDraft).toBeDefined();
    expect(inboxDraft?.text).toContain("expired-invite copy");
  });

  test("ignores a stage when applied to an unsupported profile", () => {
    expect(fixtureStageApplies(FIXTURE_STAGE.THREAD_DRAFT, RUN_PROFILE.INBOX)).toBe(true);
    expect(fixtureStageApplies(FIXTURE_STAGE.THREAD_DRAFT, RUN_PROFILE.TASKS)).toBe(false);

    const state = inboxSnapshot(FIXTURE_STAGE.THREAD_DRAFT, RUN_PROFILE.TASKS);

    expect(applyFixtureStage(state)).toBe(state);
  });
});

afterEach(() => {
  vi.useRealTimers();
});
