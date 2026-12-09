import type { LIVE_READ } from "@repo/features/live-wire";
import { Effect, Option, Schema, type Scope } from "effect";
import { type AppHeldById, NO_KEYS_HELD } from "./app-state.js";
import type { ComputerUseStatus } from "./contract/index.js";
import { type HeldFetch, heldFetch } from "./held-fetch.js";
import { type HeldKeptStore, keptHeld, NOT_STORED } from "./held-kept.js";
import type { ActRefused } from "./host-acts.js";
import type { WindowFocus } from "./window-focus.js";

const KEPT_ACCOUNTS = 4;

const computerUseStatusSchema = Schema.Struct({
  permissions: Schema.Struct({ screenRecording: Schema.Boolean, accessibility: Schema.Boolean }),
});

export interface ComputerUseReadDependencies {
  readonly status: Effect.Effect<ComputerUseStatus, ActRefused>;
  readonly accountId: () => string | undefined;
  readonly focus: WindowFocus;
  readonly held?: HeldKeptStore | undefined;
  readonly tell: (slice: AppHeldById<ComputerUseStatus>) => void;
}

export function computerUseRead(
  dependencies: ComputerUseReadDependencies,
): Effect.Effect<HeldFetch<string, ComputerUseStatus>, never, Scope.Scope> {
  const { held: store, accountId } = dependencies;

  return heldFetch<typeof LIVE_READ.COMPUTER_USE_STATUS, string>({
    kept:
      store === undefined
        ? NOT_STORED
        : keptHeld(store, {
            read: "computer-use-status",
            version: 1,
            entries: KEPT_ACCOUNTS,
            keyOf: (userId: string) => userId,
            schema: computerUseStatusSchema,
            keptOf: (status: ComputerUseStatus) => status,
            rowsOf: (status): ComputerUseStatus => status,
          }),
    empty: NO_KEYS_HELD,
    path: (userId) => [userId],
    gate: () => accountId() !== undefined,
    focus: dependencies.focus,
    fetch: (userId) =>
      userId === accountId()
        ? Effect.map(dependencies.status, Option.some).pipe(
            Effect.orElseSucceed(() => Option.none()),
          )
        : Effect.succeed(Option.none()),
    tell: dependencies.tell,
  });
}
