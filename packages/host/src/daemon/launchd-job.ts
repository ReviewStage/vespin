import { Option } from "effect";

const RUNS = /^\s*runs = (\d+)\s*$/mu;

const LAST_EXIT = /^\s*last exit code = (-?\d+)/mu;

const LAST_SIGNAL = /^\s*last terminating signal = .*: (\d+)\s*$/mu;

const QUITS_TO_TELL = 3;

export interface LaunchdJob {
  readonly runs: number;
  readonly lastExit: number | undefined;
  readonly lastSignal: number | undefined;
}

const numberOf = (stated: string | undefined) =>
  stated === undefined ? undefined : Number(stated);

export function launchdJobOf(printed: string): Option.Option<LaunchdJob> {
  const runs = RUNS.exec(printed)?.[1];

  if (runs === undefined) return Option.none();

  return Option.some({
    runs: Number(runs),
    lastExit: numberOf(LAST_EXIT.exec(printed)?.[1]),
    lastSignal: numberOf(LAST_SIGNAL.exec(printed)?.[1]),
  });
}

export function lastRunFailure(job: LaunchdJob): string | undefined {
  if (job.lastSignal !== undefined) return `last terminating signal ${job.lastSignal}`;

  return job.lastExit === undefined || job.lastExit === 0
    ? undefined
    : `last exit code ${job.lastExit}`;
}

export function keepsQuitting(before: LaunchdJob, now: LaunchdJob): boolean {
  return now.runs - before.runs >= QUITS_TO_TELL && lastRunFailure(now) !== undefined;
}
