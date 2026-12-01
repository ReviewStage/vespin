/**
 * harness-adapter.ts -- what the service does differently per native harness, and the one registry of them by `Harness`.
 *
 * Everything a harness's sessions share is `runner-sessions.ts`; an adapter
 * holds only what the harnesses branch on: the credential a launch starts
 * with, its config line, the lines ahead of a message to a live runner, how
 * a `/command` reaches it, and how its runner's raw events are read as
 * transcript moments. Its name, session prefix, and counted harness come from
 * its id. `native-agent-sessions.ts` and `runner-events-app.ts` read
 * `HARNESS_ADAPTERS`, the one place the service switches on `Harness`.
 */

import { type Harness, RUNNER_HARNESS, type RunnerConfig } from "@repo/agent-runner/protocol";
import type { Agent } from "@repo/database/models/agent-store";
import type { WireValue } from "@repo/wire";
import type { Effect } from "effect";
import type { LaunchRefused, MachineLayout } from "../machine/agent-machine.js";
import { claudeCodeMoments } from "../native-events/claude-code-moments.js";
import { codexMoments } from "../native-events/codex-moments.js";
import { cursorMoments } from "../native-events/cursor-moments.js";
import { geminiMoments } from "../native-events/gemini-moments.js";
import type { NativeHeld, NativeMoment } from "../native-events/native-moments.js";
import { claudeCodeAdapter } from "./claude-code-sessions.js";
import { codexAdapter } from "./codex-sessions.js";
import { cursorAdapter } from "./cursor-sessions.js";
import { geminiAdapter } from "./gemini-sessions.js";
import type { CommandRoute } from "./harness-commands.js";
import type {
  HarnessAhead,
  HarnessLaunch,
  RunnerServices,
  RunnerSessionsOptions,
} from "./runner-sessions.js";

/**
 * How a harness's messages are read: one message, as its runner posted it,
 * as the moments of the run, with what the projection holds as it is read.
 */
export type NativeReader = (message: WireValue, held: NativeHeld) => readonly NativeMoment[];

/** What an adapter's effects fail with: `LaunchRefused`, or anything else tagged, which answers as unavailable. */
type AdapterFailure = LaunchRefused | { readonly _tag: string };

/**
 * What a harness's sessions do of their own; everything else is shared
 * (`runner-sessions.ts`). Its effects reach the shared services alone.
 */
interface HarnessAdapter {
  /** Which harness it is: what names it in the log, begins its session ids, and a counted hand-off names (`SERVER_EVENT.AGENT_HANDOFF`). */
  readonly harness: Harness;
  /**
   * Whether it keeps its sessions in files on its machine's disk, as Claude
   * Code's and Codex's CLIs do, so a Mac's launch may resume one the store
   * does not hold whole from there (`MachineLayout`'s `diskSessions`);
   * Cursor's SDK keeps its store in memory and at the service alone.
   */
  readonly sessionsOnDisk: boolean;
  /**
   * Whether it keeps its sessions on its place's drive alone, never at the
   * store, as Gemini's `agy` does (`LINK_AGY_SESSIONS`), so a launch resumes
   * one from there in a sandbox too wherever one is found, a stopped one
   * made again on its drive included, and none found opens a fresh one
   * handed the agent's steps so far; a session its runner finds gone, as on
   * a sandbox made anew on an empty drive, it says lost, and the turn goes on
   * in a fresh one handed them (`GEMINI_SESSION_LOST_DETAIL`).
   */
  readonly sessionsInPlace?: true;
  /** Whether a launch may cut its session before a line a rewind dropped; one that cannot (Gemini's) opens afresh on a rewind, handed the conversation as the rewind cut it. None for one that can. */
  readonly cutsSession?: false;
  /**
   * Whether the launch about to run writes a sign-in of its starter's alone
   * into its place, as Gemini's on its starter's Google AI plan does, read
   * without choosing the launch's payer, so a running place whose run never
   * held one is stopped first and resumed fresh (`runner-sessions.ts`'s
   * `placeStoppedFirst`), ending every shell and process a teammate may have
   * left in it; none for a harness that writes no such sign-in.
   */
  readonly writesSignIn?: (agent: Agent) => Effect.Effect<boolean, AdapterFailure, RunnerServices>;
  /** The credential a launch on a machine of the layout given starts with, read afresh for every launch. */
  readonly launch: (
    agent: Agent,
    layout: MachineLayout,
  ) => Effect.Effect<HarnessLaunch, AdapterFailure, RunnerServices>;
  /** The config line of a launch on a machine of the layout given, resuming the harness's session where one is named, cut before the line a rewind dropped where one waits. */
  readonly config: (
    agent: Agent,
    layout: MachineLayout,
    resume: string | undefined,
    firstSequence: number,
    rewindBefore: string | undefined,
  ) => Effect.Effect<RunnerConfig, AdapterFailure, RunnerServices>;
  /** What goes ahead of a message to a runner already running: the plan asked, then the model line. */
  readonly ahead: (agent: Agent) => Effect.Effect<HarnessAhead, AdapterFailure, RunnerServices>;
  /** How a message opening with the command named is handed to the harness (`harness-commands.ts`). */
  readonly commandRoute: (name: string) => CommandRoute;
  /** Whether a block of words the harness would read as a command is handed it as words, wherever it stands in the message (`claudeCodeHeldAsWords`); none where it holds none. */
  readonly heldAsWords?: (text: string) => boolean;
  /** Its runner's raw events as transcript moments. */
  readonly reader: NativeReader;
}

/** What the shared launch reads of an adapter: all of it but its reader, which the events route reads (`runner-sessions.ts`). */
export type LaunchAdapter = Omit<HarnessAdapter, "reader">;

/**
 * A harness's adapter for one account's sessions. Its reader needs no
 * account, so it stands on the builder too, where the events route reads it.
 */
export interface HarnessAdapterOf {
  (options: RunnerSessionsOptions): HarnessAdapter;
  readonly reader: NativeReader;
}

/**
 * The builder of a harness's adapter: its launch's, under the registry's id
 * for it, with the reader given.
 * Note that the launch's build is called through, never held, because the
 * sessions modules import this one's importers, so their bindings may not
 * stand yet as this module loads.
 */
function adapterOf(
  harness: Harness,
  reader: NativeReader,
  build: (options: RunnerSessionsOptions) => LaunchAdapter,
): HarnessAdapterOf {
  return Object.assign(
    (options: RunnerSessionsOptions): HarnessAdapter => ({ ...build(options), harness, reader }),
    { reader },
  );
}

/** Every native harness's adapter: the one place the service switches on `Harness`. */
export const HARNESS_ADAPTERS = {
  [RUNNER_HARNESS.CLAUDE_CODE]: adapterOf(
    RUNNER_HARNESS.CLAUDE_CODE,
    claudeCodeMoments,
    (options) => claudeCodeAdapter(options),
  ),
  [RUNNER_HARNESS.CODEX]: adapterOf(RUNNER_HARNESS.CODEX, codexMoments, (options) =>
    codexAdapter(options),
  ),
  [RUNNER_HARNESS.CURSOR]: adapterOf(RUNNER_HARNESS.CURSOR, cursorMoments, (options) =>
    cursorAdapter(options),
  ),
  [RUNNER_HARNESS.GEMINI]: adapterOf(RUNNER_HARNESS.GEMINI, geminiMoments, (options) =>
    geminiAdapter(options),
  ),
} as const satisfies Record<Harness, HarnessAdapterOf>;
