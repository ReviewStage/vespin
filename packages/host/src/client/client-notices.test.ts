import { expect, it } from "@effect/vitest";
import { ACCOUNT_PROVIDER, ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import { SYNC_FAMILY, type SyncSwitch } from "@repo/features/sync-families";
import { APP_SETTING_DEFAULTS, NO_EXPERIMENTS, SOUND_WHEN } from "@repo/settings";
import type { CompletionSound } from "@repo/wire/app-settings";
import { Duration, Effect, Stream } from "effect";
import { TestClock } from "effect/testing";
import { type AgentNotice, AgentNoticeDoors, NOTICE_KIND } from "../agent-notices.js";
import { POOL_INDEX, POOL_KIND } from "../pool-rows.js";
import { testAppState } from "../testing/app-state.js";
import { linkClientNotices } from "./client-notices.js";

const ASK_WAITED = Duration.seconds(10);

const NO_FOLLOWS = {
  POOL_ROWS_FOLLOW: { hold: () => Effect.void, retry: () => Effect.void },
  LATER_FOLLOW: { hold: () => Effect.void, retry: () => Effect.void },
};

const DEVICE_THREADS = [POOL_KIND.MANAGER_THREAD, POOL_INDEX.WHOLE, "user-dana"].join();

const settle = Effect.repeat(Effect.yieldNow, { times: 20 });

const askedWith = (turnNotifications: boolean) =>
  Effect.scoped(
    Effect.gen(function* () {
      const posted: AgentNotice[] = [];
      const chimed: CompletionSound[] = [];
      const state = testAppState();
      state.update({
        settings: {
          stored: { ...APP_SETTING_DEFAULTS, soundWhen: SOUND_WHEN.BACKGROUND, turnNotifications },
          experiments: NO_EXPERIMENTS,
          accountRead: true,
        },
      });
      yield* linkClientNotices({
        state,
        host: {
          on: () => () => undefined,
          workspacesRefresh: () => Effect.void,
        },
        acts: NO_FOLLOWS,
        accountInboxFollow: Effect.void,
        taskList: Effect.succeed(Stream.never),
        presenter: { openMachineCommandAsk: () => undefined, openPlace: () => undefined },
        onPanelFocusChanged: () => () => undefined,
        report: () => undefined,
        remindsLater: false,
      }).pipe(
        Effect.provideService(AgentNoticeDoors, {
          post: (notice) => posted.push(notice),
          badge: () => undefined,
          waitingCount: () => undefined,
          chime: (sound) => chimed.push(sound),
        }),
      );
      yield* settle;
      state.update({
        machineCommands: {
          asks: [{ id: "ask-1", command: "ls", askedAt: 0, expiresAt: 60_000 }],
        },
      });
      yield* settle;
      yield* TestClock.adjust(ASK_WAITED);
      yield* settle;

      return { posted: posted.map(({ subject }) => subject), chimed };
    }),
  );

it.effect(
  "a command waiting on this Mac chimes once either way, and is posted to the system only where notifications are on",
  () =>
    Effect.gen(function* () {
      const chimed = [APP_SETTING_DEFAULTS.askSound];
      expect(yield* askedWith(false)).toEqual({ posted: [], chimed });
      expect(yield* askedWith(true)).toEqual({
        posted: [{ kind: NOTICE_KIND.MACHINE_COMMAND_ASK, askId: "ask-1" }],
        chimed,
      });
    }),
);

it.effect(
  "what is saved for later is followed only while notifications are on, and let go as the client closes",
  () =>
    Effect.gen(function* () {
      let holders = 0;

      const laterHold = Effect.acquireRelease(
        Effect.sync(() => {
          holders += 1;
        }),
        () =>
          Effect.sync(() => {
            holders -= 1;
          }),
      );

      const state = testAppState();

      const notifies = (turnNotifications: boolean) =>
        Effect.andThen(
          Effect.sync(() =>
            state.update({
              settings: {
                stored: { ...APP_SETTING_DEFAULTS, turnNotifications },
                experiments: NO_EXPERIMENTS,
                accountRead: true,
              },
            }),
          ),
          Effect.andThen(
            settle,
            Effect.sync(() => holders),
          ),
        );

      const linked = Effect.gen(function* () {
        yield* linkClientNotices({
          state,
          host: { on: () => () => undefined, workspacesRefresh: () => Effect.void },
          acts: {
            ...NO_FOLLOWS,
            LATER_FOLLOW: { ...NO_FOLLOWS.LATER_FOLLOW, hold: () => laterHold },
          },
          accountInboxFollow: Effect.void,
          taskList: Effect.succeed(Stream.never),
          presenter: { openMachineCommandAsk: () => undefined, openPlace: () => undefined },
          onPanelFocusChanged: () => () => undefined,
          report: () => undefined,
          remindsLater: true,
        });

        return [yield* notifies(true), yield* notifies(false), yield* notifies(true)];
      }).pipe(
        Effect.provideService(AgentNoticeDoors, {
          post: () => undefined,
          badge: () => undefined,
          waitingCount: () => undefined,
          chime: () => undefined,
        }),
      );

      expect(yield* Effect.scoped(linked)).toEqual([1, 0, 1]);
      expect(holders).toBe(0);
    }),
);

it.effect(
  "the Inbox badge follows the device's threads alone, before its store opens and after",
  () =>
    Effect.gen(function* () {
      const held: string[] = [];

      const holding = (name: string) =>
        Effect.asVoid(
          Effect.acquireRelease(
            Effect.sync(() => held.push(name)),
            () => Effect.sync(() => held.splice(held.indexOf(name), 1)),
          ),
        );

      const state = testAppState();
      state.update({
        account: {
          status: ACCOUNT_STATUS.SIGNED_IN,
          id: "user-dana",
          email: "dana@app.test",
          provider: ACCOUNT_PROVIDER.GITHUB,
        },
      });

      const heldOnceApplied = (syncApplied: readonly SyncSwitch[]) =>
        Effect.gen(function* () {
          state.update({ syncApplied });
          yield* settle;

          return [...held];
        });

      const linked = Effect.gen(function* () {
        yield* linkClientNotices({
          state,
          host: { on: () => () => undefined, workspacesRefresh: () => Effect.void },
          acts: {
            ...NO_FOLLOWS,
            POOL_ROWS_FOLLOW: {
              ...NO_FOLLOWS.POOL_ROWS_FOLLOW,
              hold: ({ kind, index, value }) => holding([kind, index, value].join()),
            },
          },
          accountInboxFollow: Effect.void,
          taskList: Effect.succeed(Stream.never),
          presenter: { openMachineCommandAsk: () => undefined, openPlace: () => undefined },
          onPanelFocusChanged: () => () => undefined,
          report: () => undefined,
          remindsLater: false,
        });

        return [
          yield* heldOnceApplied([]),
          yield* heldOnceApplied([SYNC_FAMILY.MESSAGES.switch]),
          yield* heldOnceApplied([]),
        ];
      }).pipe(
        Effect.provideService(AgentNoticeDoors, {
          post: () => undefined,
          badge: () => undefined,
          waitingCount: () => undefined,
          chime: () => undefined,
        }),
      );

      expect(yield* Effect.scoped(linked)).toEqual([
        [DEVICE_THREADS],
        [DEVICE_THREADS],
        [DEVICE_THREADS],
      ]);
    }),
);

it.effect("coming back refreshes the workspaces only after more than a glance away", () =>
  Effect.scoped(
    Effect.gen(function* () {
      let refreshes = 0;
      let focus: (focused: boolean) => void = () => undefined;

      yield* linkClientNotices({
        state: testAppState(),
        host: {
          on: () => () => undefined,
          workspacesRefresh: () =>
            Effect.sync(() => {
              refreshes += 1;
            }),
        },
        acts: NO_FOLLOWS,
        accountInboxFollow: Effect.void,
        taskList: Effect.succeed(Stream.never),
        presenter: { openMachineCommandAsk: () => undefined, openPlace: () => undefined },
        onPanelFocusChanged: (listener) => {
          const before = focus;

          focus = (focused) => {
            before(focused);
            listener(focused);
          };

          return () => undefined;
        },
        report: () => undefined,
        remindsLater: false,
      }).pipe(
        Effect.provideService(AgentNoticeDoors, {
          post: () => undefined,
          badge: () => undefined,
          waitingCount: () => undefined,
          chime: () => undefined,
        }),
      );

      const refreshedAfter = (away: Duration.Input) =>
        Effect.gen(function* () {
          focus(false);
          yield* TestClock.adjust(away);
          focus(true);
          yield* settle;

          return refreshes;
        });

      focus(true);
      expect(yield* refreshedAfter("2 seconds")).toBe(0);
      expect(yield* refreshedAfter("4 seconds")).toBe(1);
    }),
  ),
);
