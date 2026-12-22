import { it } from "@effect/vitest";
import { ACCOUNT_PROVIDER, ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import type { LaterLiveRow } from "@repo/features/later-live";
import { LATER_SUBJECT } from "@repo/features/later-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import { runModeFor } from "@repo/host";
import { AgentNoticeDoors } from "@repo/host/agent-notices";
import { AppStateStore, initialAppState } from "@repo/host/client";
import { appSettingsWire, settingsView } from "@repo/settings/testing";
import { Duration, Effect, Stream } from "effect";
import { TestClock } from "effect/testing";
import { expect, vi } from "vitest";
import { linkTabNotices, webNoticeDoors } from "../src/app/web-notices";

const READER = "reader";
const DUE_IN = Duration.minutes(1);

const DUE_ROW: LaterLiveRow = {
  id: "due",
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

    class PostedNotification extends EventTarget {
      static readonly permission = "granted";

      constructor(title: string, options?: NotificationOptions) {
        super();
        posted.push({ title, body: options?.body });
      }
    }

    vi.stubGlobal("Notification", PostedNotification);
    const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    t.onTestFinished(() => {
      vi.unstubAllGlobals();
      visibility.mockRestore();
    });

    yield* linkTabNotices({
      state: yield* signedInTab,
      host: {
        agentAccountInboxFollow: () => Effect.void,
        agentAccountInboxUnfollow: () => Effect.void,
        managerThreadsHold: () => Effect.void,
        managerThreadsUnhold: () => Effect.void,
        laterHold: () => Effect.void,
        laterUnhold: () => Effect.void,
        onAccountInboxChanged: () => () => undefined,
        onAccountChanged: () => () => undefined,
        workspacesRefresh: () => Effect.void,
      },
      taskList: Effect.succeed(Stream.never),
      presenter: { openMachineCommandAsk: () => undefined, openPlace: () => undefined },
      report: () => undefined,
    }).pipe(Effect.provideService(AgentNoticeDoors, webNoticeDoors()));

    yield* Effect.repeat(Effect.yieldNow, { times: 50 });
    expect(posted).toEqual([]);

    yield* TestClock.adjust(DUE_IN);
    yield* Effect.promise(() =>
      vi.waitFor(() =>
        expect(posted).toEqual([{ title: "Reminder", body: "Check the build again" }]),
      ),
    );
  }),
);
