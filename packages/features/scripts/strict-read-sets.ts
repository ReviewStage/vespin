import { execFileSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { argv, env, exit } from "node:process";
import { fileURLToPath } from "node:url";
import { ProcedureContract, type RouterContract } from "@orpc/contract";
import { arrayReadingKnown, strictReadSets } from "@repo/wire";
import { Array as Arr, Schema } from "effect";
import { hostedContract } from "../src/contract/index.js";
import { procedureOutputWire } from "../src/contract/output-wire.js";
import { type AnyLiveRows, getLiveRows } from "../src/live-read.js";

const BASELINE = fileURLToPath(new URL("./strict-read-sets.json", import.meta.url));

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

function rowSets(parts: Readonly<Record<string, AnyLiveRows>> | undefined): ReadonlyArray<string> {
  return Object.entries(parts ?? {}).flatMap(([part, rows]) =>
    strictReadSets(arrayReadingKnown(rows.row)).map((path) => `.rows.${part}${path}`),
  );
}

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

function isPaths(node: ReadSetTree | ReadonlyArray<string>): node is ReadonlyArray<string> {
  return Arr.isArray(node);
}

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
