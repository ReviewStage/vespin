import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { env, exit } from "node:process";
import { fileURLToPath } from "node:url";
import { Schema } from "effect";
import { liveContract } from "../src/contract/live.js";
import { getLiveMode, LIVE_MODE } from "../src/live-read.js";
import { LIVE_READ, POOL_LIVE_READ } from "../src/live-wire.js";

const BASELINE = "fetched-reads.json";

const ALLOWED = "fetched-reads-allowed.json";

const READ_STATE = { ...LIVE_MODE, FETCHED: "fetched", POOL: "pool" } as const;

type ReadState = (typeof READ_STATE)[keyof typeof READ_STATE];

const DRAWN_FROM_POOL: ReadonlySet<ReadState> = new Set([
  LIVE_MODE.DELTA,
  LIVE_MODE.CURSOR,
  READ_STATE.POOL,
]);

const baselineSchema = Schema.Struct({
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
  const pool = new Set<string>(Object.values(POOL_LIVE_READ));

  const states = new Map<string, ReadState>(
    Object.values(LIVE_READ).map((name) => [
      name,
      pool.has(name) ? READ_STATE.POOL : READ_STATE.FETCHED,
    ]),
  );

  for (const [name, procedure] of Object.entries(liveContract)) {
    const mode = getLiveMode(procedure);

    if (mode === undefined) throw new Error(`the live read ${name} declares no mode`);
    states.set(name, mode);
  }

  return states;
}

function atBase<Read>(name: string, schema: Schema.Codec<Read>): Read | undefined {
  const base = env.FETCHED_READS_BASE;

  if (base === undefined || base === "") return undefined;
  const object = `${base}:./${name}`;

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

  return Schema.decodeUnknownSync(Schema.fromJsonString(schema))(git(["show", object]));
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
        `${name} is a ${state} read; make it a DELTA or CURSOR read into a stored kind, or a pool read in POOL_LIVE_READ. ${ALLOWED} only shrinks: if it truly can be neither, raise it in review rather than add it there`,
      );
    }
  }

  for (const name of [...Object.keys(baseline.reads), ...Object.keys(allowed)]) {
    if (!states.has(name)) problems.push(`${name} is no live read; delete its row`);
  }

  return problems;
}

function grownProblems(baseline: FetchedBaseline): readonly string[] {
  const before = atBase(BASELINE, baselineSchema);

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

function allowedGrownProblems(allowed: Readonly<Record<string, string>>): readonly string[] {
  const before = atBase(ALLOWED, allowedSchema);

  if (before === undefined) return [];

  return Object.keys(allowed).flatMap((name) =>
    before[name] === undefined
      ? [
          `${name} was added to ${ALLOWED}, which only shrinks; make it a DELTA or CURSOR read, or a pool read, or raise it in review`,
        ]
      : [],
  );
}

const baseline = Schema.decodeUnknownSync(Schema.fromJsonString(baselineSchema))(
  await readFile(scriptPath(BASELINE), "utf8"),
);

const allowed = Schema.decodeUnknownSync(Schema.fromJsonString(allowedSchema))(
  await readFile(scriptPath(ALLOWED), "utf8"),
);

const problems = [
  ...standingProblems(readStates(), baseline, allowed),
  ...grownProblems(baseline),
  ...allowedGrownProblems(allowed),
];

for (const problem of problems) console.error(`fetched-reads: ${problem}`);

if (problems.length > 0) exit(1);
