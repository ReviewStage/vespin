import { readFile } from "node:fs/promises";
import { exit } from "node:process";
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
import { atBase } from "./at-base.js";

const { BASELINE, ALLOWED } = FETCHED_READS_FILE;
const BASE_VARIABLE = "FETCHED_READS_BASE";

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

function grownProblems(baseline: FetchedBaseline): readonly string[] {
  const before = atBase(BASE_VARIABLE, scriptPath(BASELINE), baselineSchema);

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
  const before = atBase(BASE_VARIABLE, scriptPath(ALLOWED), allowedSchema);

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
