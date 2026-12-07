import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { env, exit } from "node:process";
import { fileURLToPath } from "node:url";
import { Schema } from "effect";
import { liveContract } from "../src/contract/live.js";
import { getLiveMode, LIVE_MODE } from "../src/live-read.js";
import { LIVE_READ } from "../src/live-wire.js";

const BASELINE = "fetched-reads.json";

const ALLOWED = "fetched-reads-allowed.json";

const READ_STATE = { ...LIVE_MODE, FETCHED: "fetched" } as const;

type ReadState = (typeof READ_STATE)[keyof typeof READ_STATE];

const DRAWN_FROM_POOL: ReadonlySet<ReadState> = new Set([LIVE_MODE.DELTA, LIVE_MODE.CURSOR]);

function isCalendarDay(day: string): boolean {
  const parsed = new Date(`${day}T00:00:00Z`);

  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === day;
}

const isoDay = Schema.String.check(
  Schema.isPattern(/^\d{4}-\d{2}-\d{2}$/u),
  Schema.makeFilter(isCalendarDay, { expected: "a calendar day as YYYY-MM-DD" }),
);

const baselineSchema = Schema.Struct({
  due: Schema.Record(Schema.String, isoDay),
  reads: Schema.Record(
    Schema.String,
    Schema.Struct({
      family: Schema.String,
      state: Schema.Literals(Object.values(READ_STATE)),
    }),
  ),
});

type FetchedBaseline = typeof baselineSchema.Type;

const allowedSchema = Schema.Record(Schema.String, Schema.NonEmptyString);

function scriptPath(name: string): string {
  return fileURLToPath(new URL(`./${name}`, import.meta.url));
}

function readStates(): ReadonlyMap<string, ReadState> {
  const states = new Map<string, ReadState>(
    Object.values(LIVE_READ).map((name) => [name, READ_STATE.FETCHED]),
  );

  for (const [name, procedure] of Object.entries(liveContract)) {
    const mode = getLiveMode(procedure);

    if (mode === undefined) throw new Error(`the live read ${name} declares no mode`);
    states.set(name, mode);
  }

  return states;
}

function baseBaseline(): FetchedBaseline | undefined {
  const base = env.FETCHED_READS_BASE;

  if (base === undefined || base === "") return undefined;
  const object = `${base}:./${BASELINE}`;

  const git = (args: ReadonlyArray<string>) =>
    execFileSync("git", args, { cwd: scriptPath(""), encoding: "utf8", stdio: "pipe" });

  try {
    git(["rev-parse", "--verify", "--quiet", `${base}^{commit}`]);
  } catch {
    throw new Error(`FETCHED_READS_BASE names ${base}, which is no commit this checkout holds`);
  }

  try {
    git(["cat-file", "-e", object]);
  } catch {
    return undefined;
  }

  return Schema.decodeUnknownSync(Schema.fromJsonString(baselineSchema))(git(["show", object]));
}

function standingProblems(
  states: ReadonlyMap<string, ReadState>,
  baseline: FetchedBaseline,
  allowed: Readonly<Record<string, string>>,
): readonly string[] {
  const problems: string[] = [];

  for (const [name, state] of states) {
    const row = baseline.reads[name];

    if (row !== undefined && allowed[name] !== undefined) {
      problems.push(`${name} is on both ${BASELINE} and ${ALLOWED}; keep it on one`);
    } else if (row !== undefined && row.state !== state) {
      problems.push(
        `${name} is now ${state}, where ${BASELINE} holds it as ${row.state}; delete its row once it is a DELTA or CURSOR read into a stored kind`,
      );
    } else if (row === undefined && allowed[name] === undefined && !DRAWN_FROM_POOL.has(state)) {
      problems.push(
        `${name} is a ${state} read; make it a DELTA or CURSOR read into a stored kind, or list it in ${ALLOWED} with the reason no device may keep it`,
      );
    }
  }

  for (const name of [...Object.keys(baseline.reads), ...Object.keys(allowed)]) {
    if (!states.has(name)) problems.push(`${name} is no live read; delete its row`);
  }

  for (const [name, row] of Object.entries(baseline.reads)) {
    if (baseline.due[row.family] === undefined)
      problems.push(`${name}'s family ${row.family} has no date in ${BASELINE}'s due`);
  }

  return problems;
}

function grownProblems(baseline: FetchedBaseline): readonly string[] {
  const before = baseBaseline();

  if (before === undefined) return [];

  return Object.entries(baseline.reads).flatMap(([name, row]) => {
    const held = before.reads[name];

    if (held === undefined)
      return [
        `${name} was added to ${BASELINE}, which only shrinks; draw it from the pool instead`,
      ];

    if (held.state !== row.state || held.family !== row.family)
      return [`${name}'s row in ${BASELINE} was changed; delete it once the read leaves instead`];

    return [];
  });
}

function pastDue(baseline: FetchedBaseline, today: string): readonly string[] {
  return Object.entries(baseline.reads).flatMap(([name, row]) => {
    const due = baseline.due[row.family];

    return due !== undefined && due < today
      ? [
          `${name} is past its family ${row.family}'s date, ${due}; move it to the pool, or change the date in review`,
        ]
      : [];
  });
}

const baseline = Schema.decodeUnknownSync(Schema.fromJsonString(baselineSchema))(
  await readFile(scriptPath(BASELINE), "utf8"),
);

const allowed = Schema.decodeUnknownSync(Schema.fromJsonString(allowedSchema))(
  await readFile(scriptPath(ALLOWED), "utf8"),
);

const problems = [...standingProblems(readStates(), baseline, allowed), ...grownProblems(baseline)];
const late = pastDue(baseline, new Date().toISOString().slice(0, 10));
const lateFails = env.FETCHED_READS_DUE_FAILS === "1";

for (const problem of problems) console.error(`fetched-reads: ${problem}`);

for (const problem of late)
  console.error(`fetched-reads${lateFails ? "" : " (warning)"}: ${problem}`);

if (problems.length > 0 || (lateFails && late.length > 0)) exit(1);
