import { ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import { INBOX_SCOPE_KIND } from "@repo/features/agent-view";
import { COMPOSER_DRAFT_PLACE } from "@repo/features/composer-draft-wire";
import {
  INBOX_ASK_STATUS,
  INBOX_REPLY,
  INBOX_STATUS,
  type InboxItem,
} from "@repo/features/inbox-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import { afterEach, describe, expect, test, vi } from "vitest";
import { ACT_KIND } from "./acts.js";
import { type AppStateSnapshot, RUN_PROFILE } from "./app-state.js";
import { initialAppState } from "./client/app-state-store.js";
import { inboxActAnswer, inboxAppState } from "./fixture-inbox.js";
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

function demoTaskItems(): readonly InboxItem[] {
  const rows = inboxSnapshot(undefined, RUN_PROFILE.DEMO)[LIVE_READ.INBOX_ITEMS].rows;

  return Object.values(rows?.[INBOX_SCOPE_KIND.TASK] ?? {}).flat();
}

describe("the demo's Inbox", () => {
  test("keeps an item it closed closed on the next read, and open again once it is taken back", () => {
    const open = demoTaskItems().find((each) => each.status === INBOX_STATUS.OPEN);

    expect(open).toBeDefined();
    const itemId = open?.id ?? "";

    inboxActAnswer(RUN_PROFILE.DEMO, ACT_KIND.AGENTS_INBOX_CLOSE, {
      itemId,
      revision: open?.revision ?? 0,
      clientKey: "close-1",
    });

    expect(demoTaskItems().find((each) => each.id === itemId)?.status).toBe(INBOX_STATUS.CLOSED);

    inboxActAnswer(RUN_PROFILE.DEMO, ACT_KIND.AGENTS_INBOX_TAKE_BACK, {
      itemId,
      clientKey: "take-back-1",
    });

    expect(demoTaskItems().find((each) => each.id === itemId)?.status).toBe(INBOX_STATUS.OPEN);
  });

  test("keeps the note sent with the run's decision on the next read", () => {
    const landed = Date.parse("2026-12-18T12:00:00Z");

    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(landed);

    inboxActAnswer(RUN_PROFILE.DEMO, ACT_KIND.AGENTS_CHAT_SEND, {
      agentId: FIXTURE_IDS.CHIEF_OF_STAFF,
      clientKey: "kickoff-1",
      text: "Ship teammate invitations",
    });
    vi.setSystemTime(landed + 120_000);

    const askOf = (item: InboxItem) =>
      item.thread?.find((each) => each.ask?.status === INBOX_ASK_STATUS.OPEN);

    const offersBoth = (item: InboxItem) => {
      const open = askOf(item)?.ask;

      return (
        open !== undefined &&
        "options" in open &&
        open.options.some((option) => option.label === "Both")
      );
    };

    const asked = demoTaskItems().find(offersBoth);
    const ask = asked === undefined ? undefined : askOf(asked);

    expect(ask).toBeDefined();

    inboxActAnswer(RUN_PROFILE.DEMO, ACT_KIND.AGENTS_INBOX_MESSAGE, {
      itemId: asked?.id ?? "",
      clientKey: "decide-1",
      text: "Admins should be able to clean up stale invites.",
      answers: { ask: ask?.id ?? "", reply: INBOX_REPLY.CHOSE, choices: ["Both"] },
    });

    const reply = demoTaskItems()
      .find((each) => each.id === asked?.id)
      ?.thread?.find((each) => each.clientKey === "decide-1");

    expect(reply?.text).toBe("Admins should be able to clean up stale invites.");
  });

  test("lists a seeded pin the visitor took off no longer under the Release manager's Pinned", () => {
    const pinnedRoots = () =>
      inboxSnapshot(undefined, RUN_PROFILE.DEMO)[LIVE_READ.MANAGER_CHAT_PINS][
        FIXTURE_IDS.MANAGER
      ]?.rows?.threads.map((each) => each.rootId);

    expect(pinnedRoots()).toContain("e0f5a612");

    inboxActAnswer(RUN_PROFILE.DEMO, ACT_KIND.AGENTS_CHAT_PIN, {
      agentId: FIXTURE_IDS.MANAGER,
      messageId: "e0f5a612",
      pinned: false,
    });

    expect(pinnedRoots()).not.toContain("e0f5a612");
  });
});

afterEach(() => {
  vi.useRealTimers();
});
