import { it } from "@effect/vitest";
import { ACCOUNT_PROVIDER, ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import type { LaterLiveRow } from "@repo/features/later-live";
import { LATER_SUBJECT } from "@repo/features/later-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import { runModeFor } from "@repo/host";
import { AgentNoticeDoors } from "@repo/host/agent-notices";
import { AppStateStore, initialAppState, linkClientNotices } from "@repo/host/client";
import { appSettingsWire, settingsView } from "@repo/settings/testing";
import { Deferred, Duration, Effect, Stream } from "effect";
import { TestClock } from "effect/testing";
import { beforeAll, expect, vi } from "vitest";
import { onTabShownChanged, webNoticeDoors } from "../src/app/web-notices";

const READER = "reader";
const DUE_IN = Duration.minutes(1);

beforeAll(() => import("@repo/features/markdown-plain-text"));

const DUE_ROW: LaterLiveRow = {
  id: "due",
  workspaceId: "workspace",
  subject: {
    kind: LATER_SUBJECT.MESSAGE,
    messageId: "message",
    agentId: "agent",
    chatId: null,
    threadRoot: null,
    itemId: "item",
    taskId: "task",
    title: "Ship the release",
    authorUserId: null,
    authorName: "Release manager",
    preview: "Check the build again",
    sentAt: 0,
  },
  savedAt: 0,
  remindAt: Duration.toMillis(DUE_IN),
  completedAt: null,
};

const signedInTab = Effect.map(
  Effect.context<never>(),
  (services) =>
    new AppStateStore(
      {
        ...initialAppState(
          {
            launch: {
              profile: "idle",
              captureMode: false,
              fixtureMode: false,
            },
            runMode: runModeFor({ capture: false, fixture: false }),
            appVersion: "1.2.3",
            packaged: true,
            platform: "web",
          },
          false,
          [],
        ),
        account: {
          status: ACCOUNT_STATUS.SIGNED_IN,
          id: READER,
          email: "reader@example.com",
          provider: ACCOUNT_PROVIDER.GITHUB,
        },
        settings: appSettingsWire(settingsView({ turnNotifications: true })),
        [LIVE_READ.LATER]: { [READER]: { rows: [DUE_ROW] } },
      },
      services,
    ),
);

it.effect("a hidden tab posts a browser notification as a Later reminder comes due", (t) =>
  Effect.gen(function* () {
    const posted: { title: string; body: string | undefined }[] = [];
    const notified = yield* Deferred.make<void>();

    class PostedNotification extends EventTarget {
      static readonly permission = "granted";

      constructor(title: string, options?: NotificationOptions) {
        super();
        posted.push({ title, body: options?.body });
        Deferred.doneUnsafe(notified, Effect.void);
      }
    }

    vi.stubGlobal("Notification", PostedNotification);
    const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    t.onTestFinished(() => {
      vi.unstubAllGlobals();
      visibility.mockRestore();
    });

    yield* linkClientNotices({
      state: yield* signedInTab,
      host: {
        on: () => () => undefined,
        workspacesRefresh: () => Effect.void,
      },
      acts: {
        POOL_ROWS_FOLLOW: { hold: () => Effect.void, retry: () => Effect.void },
        LATER_FOLLOW: { hold: () => Effect.void, retry: () => Effect.void },
      },
      accountInboxFollow: Effect.void,
      taskList: Effect.succeed(Stream.never),
      presenter: { openMachineCommandAsk: () => undefined, openPlace: () => undefined },
      onPanelFocusChanged: onTabShownChanged,
      remindsLater: true,
      report: () => undefined,
    }).pipe(
      Effect.provideService(AgentNoticeDoors, {
        ...webNoticeDoors(),
        waitingCount: () => undefined,
      }),
    );

    yield* Effect.repeat(Effect.yieldNow, { times: 50 });
    expect(posted).toEqual([]);

    yield* TestClock.adjust(DUE_IN);
    yield* Deferred.await(notified);
    expect(posted).toEqual([{ title: "Reminder", body: "Check the build again" }]);
  }),
);
