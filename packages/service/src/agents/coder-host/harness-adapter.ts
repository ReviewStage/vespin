import { type Harness, RUNNER_HARNESS, type RunnerConfig } from "@repo/agent-runner/protocol";
import type { Agent } from "@repo/database/models/agent-store";
import type { WireValue } from "@repo/wire";
import type { Effect } from "effect";
import type { HomeFile, LaunchRefused, MachineLayout } from "../machine/agent-machine.js";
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

export type NativeReader = (message: WireValue, held: NativeHeld) => readonly NativeMoment[];

type AdapterFailure = LaunchRefused | { readonly _tag: string };

interface HarnessAdapter {
  readonly harness: Harness;
  readonly sessionsOnDisk: boolean;
  readonly sessionsInPlace?: true;
  readonly cutsSession?: false;
  readonly launch: (
    agent: Agent,
    layout: MachineLayout,
  ) => Effect.Effect<HarnessLaunch, AdapterFailure, RunnerServices>;
  readonly config: (
    agent: Agent,
    layout: MachineLayout,
    resume: string | undefined,
    firstSequence: number,
    rewindBefore: string | undefined,
  ) => Effect.Effect<RunnerConfig, AdapterFailure, RunnerServices>;
  readonly ahead: (agent: Agent) => Effect.Effect<HarnessAhead, AdapterFailure, RunnerServices>;
  readonly signInFiles?: (
    agent: Agent,
  ) => Effect.Effect<readonly HomeFile[], AdapterFailure, RunnerServices>;
  readonly commandRoute: (name: string) => CommandRoute;
  readonly heldAsWords?: (text: string) => boolean;
  readonly reader: NativeReader;
}

export type LaunchAdapter = Omit<HarnessAdapter, "reader">;

export interface HarnessAdapterOf {
  (options: RunnerSessionsOptions): HarnessAdapter;
  readonly reader: NativeReader;
}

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
