import { COMPOSER_DRAFT_PLACE } from "@repo/features/composer-draft-wire";
import { MANAGER_CHAT_AUTHOR } from "@repo/features/manager-chat-live";
import { describe, expect, test } from "vitest";
import { type AppStateSnapshot, RUN_PROFILE } from "./app-state.js";
import {
  selectAgentDefault,
  selectHeldChat,
  selectHeldChatThread,
  selectModels,
  selectThreadRoot,
} from "./app-state-reads.js";
import { initialAppState } from "./client/app-state-store.js";
import {
  inboxAppState,
  managerThreadGapAppState,
  pullRequestChipsAppState,
} from "./fixture-inbox.js";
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

  const root = selectThreadRoot(FIXTURE_IDS.MANAGER, linked)(state) ?? linked;
  const thread = selectHeldChatThread(FIXTURE_IDS.MANAGER, root)(state)?.rows;

  expect(root).not.toBe(linked);
  expect(thread?.root?.id).toBe(root);
  expect(thread?.messages).toHaveLength(12);
});

test("a staged root sums up its replies as the service does, and counts one said later", () => {
  const rootOf = (state: AppStateSnapshot) =>
    selectHeldChat(FIXTURE_IDS.MANAGER)(state)?.rows?.messages.find(({ id }) => id === "7b2d40e8");

  const state = inboxSnapshot();
  const thread = selectHeldChatThread(FIXTURE_IDS.MANAGER, "7b2d40e8")(state)?.rows;
  const [answer, ask, question] = thread?.messages ?? [];

  expect(answer?.answers).toBeDefined();
  expect(rootOf(state)?.thread).toEqual({
    count: 2,
    lastAt: ask?.createdAt,
    repliers: [
      {
        kind: MANAGER_CHAT_AUTHOR.PERSON,
        userId: question?.authorUserId,
        name: question?.authorName,
        firstAt: question?.createdAt,
      },
      { kind: MANAGER_CHAT_AUTHOR.AGENT, name: ask?.authorName, firstAt: ask?.createdAt },
    ],
    asked: [ask?.id],
  });
  expect(thread?.root).toEqual(rootOf(state));

  const later = pullRequestChipsAppState(state, true);

  expect(rootOf(later)?.thread?.count).toBe(3);
  expect(rootOf(later)?.thread?.lastAt).toBeGreaterThan(ask?.createdAt ?? 0);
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
