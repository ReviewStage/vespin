import { expect, it } from "@effect/vitest";
import { APP_SETTING_DEFAULTS, NO_EXPERIMENTS, SOUND_WHEN } from "@repo/settings";
import type { CompletionSound } from "@repo/wire/app-settings";
import { Context, Duration, Effect, Stream } from "effect";
import { TestClock } from "effect/testing";
import { type AgentNotice, AgentNoticeDoors, NOTICE_KIND } from "../agent-notices.js";
import { runModeFor } from "../run-mode.js";
import { AppStateStore, initialAppState } from "./app-state-store.js";
import { linkClientNotices } from "./client-notices.js";

const ASK_WAITED = Duration.seconds(10);

const RUN = {
  launch: {
    captureOutput: undefined,
    profile: "idle",
    captureMode: false,
    fixtureMode: false,
  },
  runMode: runModeFor({ capture: false, fixture: false }),
  appVersion: "1.2.3",
  packaged: true,
  platform: "darwin",
} as const;

const NO_FOLLOWS = {
  AGENTS_MANAGER_THREADS_FOLLOW: { hold: () => Effect.void, retry: () => Effect.void },
  LATER_FOLLOW: { hold: () => Effect.void, retry: () => Effect.void },
};

const settle = Effect.repeat(Effect.yieldNow, { times: 20 });

const askedWith = (turnNotifications: boolean) =>
  Effect.scoped(
    Effect.gen(function* () {
      const posted: AgentNotice[] = [];
      const chimed: CompletionSound[] = [];
      const state = new AppStateStore(initialAppState(RUN, true, []), Context.empty());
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

      const state = new AppStateStore(initialAppState(RUN, true, []), Context.empty());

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
