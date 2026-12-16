import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { env, exit } from "node:process";
import { fileURLToPath } from "node:url";
import { Schema } from "effect";
import { liveContract } from "../src/contract/live.js";
import {
  FETCHED_READS_FILE,
  READ_STATE,
  type ReadKinds,
  readStates,
  searchProblems,
  standingProblems,
} from "../src/fetched-read-rule.js";
import { LIVE_READ, POOL_LIVE_READ, SEARCH_HELD_SLOT, SEARCH_LIVE_READ } from "../src/live-wire.js";

const { BASELINE, ALLOWED } = FETCHED_READS_FILE;

const KINDS: ReadKinds = {
  pool: POOL_LIVE_READ,
  search: SEARCH_LIVE_READ,
  heldSlots: SEARCH_HELD_SLOT,
};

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
          `${name} was added to ${ALLOWED}, which only shrinks; make it a DELTA or CURSOR read, a pool read, or a bounded search read, or raise it in review`,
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

const liveReads = Object.values(LIVE_READ);

const problems = [
  ...searchProblems(liveReads, liveContract, KINDS),
  ...standingProblems(readStates(liveReads, liveContract, KINDS), baseline, allowed),
  ...grownProblems(baseline),
  ...allowedGrownProblems(allowed),
];

for (const problem of problems) console.error(`fetched-reads: ${problem}`);

if (problems.length > 0) exit(1);
