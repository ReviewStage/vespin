import { INPUT_LINE, type InputLine, type RunnerConfig } from "@repo/agent-runner/protocol";
import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import type { Agent } from "@repo/database/models/agent-store";
import { queueRunnerLine } from "@repo/database/models/runner-line-store";
import type { RunnerLineFile } from "@repo/database/schemas/runner-line";
import type { SandboxError } from "@repo/sandbox";
import type { WireValue } from "@repo/wire";
import { Effect, Option } from "effect";
import {
  LaunchRefused,
  type MachineLifecycle,
  type RecordedRunner,
} from "../machine/agent-machine.js";
import type { RunnerContext } from "./runner-context.js";
import { isStoredRunnerFile, type RunnerFile } from "./runner-message.js";

export function line(value: RunnerConfig | InputLine): string {
  return `${JSON.stringify(value)}\n`;
}

function stdinText(lines: readonly InputLine[]): string {
  return lines.map(line).join("");
}

export function stopLine(launch: number): InputLine {
  return { type: INPUT_LINE.STOP, launch };
}

export interface OpenedLine {
  readonly line: InputLine;
  readonly handed: Option.Option<WireValue>;
  readonly taken: Effect.Effect<void, never, DatabaseServices>;
  readonly files: readonly RunnerFile[];
}

interface CarriedLine {
  readonly files: readonly RunnerFile[];
  readonly handed: Option.Option<WireValue>;
}

function carriedFile(file: RunnerFile): RunnerLineFile {
  if (isStoredRunnerFile(file)) return file;

  return {
    path: file.path,
    contents: Buffer.from(file.contents).toString("base64"),
    mode: file.mode,
  };
}

function queuedFor(
  userId: string,
  agentId: string,
  launch: number,
  lines: readonly InputLine[],
  carried?: CarriedLine,
) {
  return Effect.forEach(
    lines,
    (each) =>
      Effect.flatMap(
        queueRunnerLine(userId, {
          agentId,
          launch,
          text: JSON.stringify(each),
          ...(each.type === INPUT_LINE.MESSAGE && each.uuid !== undefined
            ? {
                lineId: each.uuid,
                ...(carried === undefined
                  ? undefined
                  : {
                      files: carried.files.map(carriedFile),
                      ...(Option.isSome(carried.handed)
                        ? { handed: carried.handed.value }
                        : undefined),
                    }),
              }
            : undefined),
        }),
        (place) =>
          Option.isSome(place)
            ? Effect.void
            : Effect.fail(new LaunchRefused({ reason: "no agent" })),
      ),
    { discard: true },
  );
}

export function deliveredTo(
  machine: MachineLifecycle,
  userId: string,
  agentId: string,
  runner: RecordedRunner,
  lines: readonly InputLine[],
): Effect.Effect<void, LaunchRefused | StoreFailure | SandboxError, DatabaseServices> {
  return runner.mark.linesRead === true
    ? queuedFor(userId, agentId, runner.mark.firstSequence, lines)
    : machine.writeLine(runner.handle, stdinText(lines));
}

export function stopWritten(machine: MachineLifecycle, runner: RecordedRunner) {
  return machine.wrote(runner.handle, stdinText([stopLine(runner.mark.firstSequence)]));
}

export const queued = (
  ctx: RunnerContext,
  agent: Agent,
  launch: number,
  lines: readonly InputLine[],
  carried?: CarriedLine,
) => queuedFor(ctx.userId, agent.id, launch, lines, carried);

export const delivered = (
  ctx: RunnerContext,
  agent: Agent,
  runner: RecordedRunner,
  lines: readonly InputLine[],
) => deliveredTo(ctx.machine, ctx.userId, agent.id, runner, lines);
