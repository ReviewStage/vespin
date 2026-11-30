// strict-read-sets.ts -- checks that no hosted answer a client decodes holds a strict closed set beyond the baseline, or writes the baseline with `--write`.

import { execFileSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { argv, env, exit } from "node:process";
import { fileURLToPath } from "node:url";
import { ProcedureContract, type RouterContract } from "@orpc/contract";
import { arrayReadingKnown, strictReadSets } from "@repo/wire";
import { Schema } from "effect";
import { hostedContract } from "../src/contract/index.js";
import { procedureOutputWire } from "../src/contract/output-wire.js";
import { type AnyLiveRows, getLiveRows } from "../src/live-read.js";

/**
 * A released desktop, host, CLI, or iOS build reads the service's answers
 * for weeks after the service gains a word, so an answer that reads a closed
 * set strictly refuses itself over that word on every build out there. Each
 * set a client decodes from the service reads through one of `@repo/wire`'s
 * tolerant readers (`lenient-read.ts`). The baseline holds the sets that
 * read strictly before this check stood, by procedure, and only shrinks:
 * a set not in it fails, and so does one in it that no longer reads
 * strictly, until the baseline is written again. With
 * `STRICT_READ_SETS_BASE` naming a git revision, as CI does, a line the
 * baseline holds that the revision's baseline did not fails too, so a
 * `--write` cannot grow it; with none, as on a laptop, that comparison is
 * skipped.
 *
 * Note that the walk reads the schemas the contract declares rather than
 * their source, because a set reaches an answer through modules and
 * packages a file's own lint cannot see, and a send's schema, which stays
 * strict, often sits in the same file.
 */

/** The baseline, beside this script. */
const BASELINE = fileURLToPath(new URL("./strict-read-sets.json", import.meta.url));

/** Each procedure's strict sets, by the procedure's keys in the contract, its sets' paths at the leaf. */
interface ReadSetTree {
  readonly [key: string]: ReadSetTree | ReadonlyArray<string>;
}

const readSetTreeSchema: Schema.Codec<ReadSetTree> = Schema.Record(
  Schema.String,
  Schema.Union([
    Schema.Array(Schema.String),
    Schema.suspend((): Schema.Codec<ReadSetTree> => readSetTreeSchema),
  ]),
);

/**
 * A live read's strict sets in its rows, which its answer carries as JSON
 * text, each under `.rows.<part>`. A reader leaves out a row it cannot read
 * (`rowsReading`), as `arrayReadingKnown` leaves out an item, so a row's
 * kind is excused as an item's is.
 */
function rowSets(parts: Readonly<Record<string, AnyLiveRows>> | undefined): ReadonlyArray<string> {
  return Object.entries(parts ?? {}).flatMap(([part, rows]) =>
    strictReadSets(arrayReadingKnown(rows.row)).map((path) => `.rows.${part}${path}`),
  );
}

/** Each procedure's strict sets beneath a node of the contract, leaving out a procedure that has none. */
function strictSetsBeneath(router: RouterContract): ReadSetTree {
  const tree: Record<string, ReadSetTree | ReadonlyArray<string>> = {};

  if (router instanceof ProcedureContract) return tree;

  for (const [key, child] of Object.entries(router).toSorted(([a], [b]) => a.localeCompare(b))) {
    if (child instanceof ProcedureContract) {
      const wire = procedureOutputWire(child);

      const sets = [
        ...(wire === undefined ? [] : strictReadSets(wire)),
        ...rowSets(getLiveRows(child)),
      ];

      if (sets.length > 0) tree[key] = sets;
    } else {
      const beneath = strictSetsBeneath(child);

      if (Object.keys(beneath).length > 0) tree[key] = beneath;
    }
  }

  return tree;
}

/** The base revision's baseline, or undefined with no base or none there. */
function baseBaseline(): ReadSetTree | undefined {
  const base = env.STRICT_READ_SETS_BASE;

  if (base === undefined || base === "") return undefined;

  const object = `${base}:./strict-read-sets.json`;

  const git = (args: ReadonlyArray<string>) =>
    execFileSync("git", args, {
      cwd: fileURLToPath(new URL(".", import.meta.url)),
      encoding: "utf8",
    });

  try {
    git(["cat-file", "-e", object]);
  } catch {
    return undefined;
  }

  return Schema.decodeUnknownSync(Schema.fromJsonString(readSetTreeSchema))(git(["show", object]));
}

/** Whether a node of the tree is a procedure's paths rather than more keys. */
function isPaths(node: ReadSetTree | ReadonlyArray<string>): node is ReadonlyArray<string> {
  return Array.isArray(node);
}

/** Every procedure's sets as lines, `keys: path`, for a message to name. */
function lines(tree: ReadSetTree, keys: ReadonlyArray<string> = []): ReadonlyArray<string> {
  return Object.entries(tree).flatMap(([key, child]) =>
    isPaths(child)
      ? child.map((path) => `${[...keys, key].join(".")}: ${path}`)
      : lines(child, [...keys, key]),
  );
}

const found = strictSetsBeneath(hostedContract);
const text = `${JSON.stringify(found, null, 2)}\n`;

if (argv.includes("--write")) {
  await writeFile(BASELINE, text);
} else {
  const baseline = Schema.decodeUnknownSync(Schema.fromJsonString(readSetTreeSchema))(
    await readFile(BASELINE, "utf8"),
  );

  const held = new Set(lines(baseline));
  const now = new Set(lines(found));
  const added = [...now].filter((line) => !held.has(line));
  const gone = [...held].filter((line) => !now.has(line));

  for (const line of added) {
    console.error(
      `strict-read-sets: ${line} reads a closed set strictly; read it through a reader of @repo/wire's lenient-read.ts (literalsReadingUnknown, readingUnknownAs, optionalReadingUnknown, arrayReadingKnown with itemKind)`,
    );
  }

  for (const line of gone) {
    console.error(
      `strict-read-sets: ${line} no longer reads strictly; run \`pnpm --filter @repo/features strict-read-sets\` to shrink the baseline`,
    );
  }

  const before = baseBaseline();

  const grown =
    before === undefined ? [] : [...held].filter((line) => !new Set(lines(before)).has(line));

  for (const line of grown) {
    console.error(
      `strict-read-sets: ${line} was added to the baseline, which only shrinks; read it through a reader of @repo/wire's lenient-read.ts instead`,
    );
  }

  if (added.length > 0 || gone.length > 0 || grown.length > 0) exit(1);
}
