/**
 * computer-use-read.ts -- whether macOS lets agents see and use apps on this Mac, as Settings holds it under Instant surfaces: asked of the helper, kept by the account reading it.
 *
 * Settings › This Mac reads the two grants macOS holds against the app,
 * Screen Recording and Accessibility, every second while it draws them
 * (`computer-use-section.tsx`). Under Instant surfaces in any of the
 * account's workspaces the host holds that read (`heldFetch`) for the
 * account signed in, and its last answer is kept on the account's disk
 * (`held-kept.ts`), so the page draws the grants at once on a launch while
 * the helper is asked again. Note that it is keyed by the account, so one
 * account's copy is never drawn for another, and that it carries two
 * booleans and nothing else.
 */

import type { LIVE_READ } from "@repo/features/live-wire";
import { Effect, Option, Schema, type Scope } from "effect";
import { type AppHeldById, NO_KEYS_HELD } from "./app-state.js";
import type { ComputerUseStatus } from "./contract/index.js";
import { type HeldFetch, heldFetch } from "./held-fetch.js";
import {
  type ExperimentOn,
  gatedKept,
  type HeldKeptStore,
  keptHeld,
  NOT_STORED,
} from "./held-kept.js";
import type { WindowFocus } from "./window-focus.js";

/** How many accounts' computer use a device keeps, the oldest kept let go first. */
const KEPT_ACCOUNTS = 4;

const computerUseStatusSchema = Schema.Struct({
  permissions: Schema.Struct({ screenRecording: Schema.Boolean, accessibility: Schema.Boolean }),
});

export interface ComputerUseReadDependencies {
  /** One read of the helper, as the status act answers it. */
  readonly status: Effect.Effect<ComputerUseStatus>;
  /** The account signed in, which each key must be to be read; none while nobody is. */
  readonly accountId: () => string | undefined;
  readonly focus: WindowFocus;
  readonly held?: HeldKeptStore | undefined;
  /** Whether Instant surfaces is on in any of the account's workspaces, which keeping it stands behind. */
  readonly instant?: ExperimentOn | undefined;
  readonly tell: (slice: AppHeldById<ComputerUseStatus>) => void;
}

/** Computer use on this Mac, held by the account signed in, and kept by it behind Instant surfaces. */
export function computerUseRead(
  dependencies: ComputerUseReadDependencies,
): Effect.Effect<HeldFetch<string, ComputerUseStatus>, never, Scope.Scope> {
  const { held: store, accountId } = dependencies;

  return heldFetch<typeof LIVE_READ.COMPUTER_USE_STATUS, string>({
    kept: gatedKept(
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
      // Note that this Mac's computer use belongs to the account, not to any one workspace, so it is kept behind Instant surfaces on in any of the account's workspaces.
      () => dependencies.instant?.() === true,
    ),
    empty: NO_KEYS_HELD,
    path: (userId) => [userId],
    gate: () => accountId() !== undefined,
    focus: dependencies.focus,
    // Note that a key held for an account no longer signed in answers nothing, so one account's grants are never laid under another's key.
    fetch: (userId) =>
      userId === accountId()
        ? Effect.map(dependencies.status, Option.some)
        : Effect.succeed(Option.none()),
    tell: dependencies.tell,
  });
}
