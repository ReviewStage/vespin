import { readFile } from "node:fs/promises";
import path from "node:path";
import { argv, exit, stdout } from "node:process";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  isRecord,
  isWireArray,
  valueFromJsonText,
  type WireRecord,
  type WireValue,
} from "@repo/wire";
import { Predicate, Schema } from "effect";
import { HOSTED_API_VERSION } from "../src/client-identity.js";

export interface ContractBreak {
  readonly at: string;
  readonly change: string;
  readonly oldKept: boolean;
}

export interface ContractSnapshot {
  readonly version: number;
  readonly procedures: WireRecord;
}

const SIDE = { INPUT: "input", OUTPUT: "output" } as const;

type Side = (typeof SIDE)[keyof typeof SIDE];

const NO_INPUT: WireRecord = {
  type: "object",
  properties: {},
  required: [],
  additionalProperties: false,
};

const UPPER_BOUNDS: ReadonlySet<string> = new Set([
  "maxLength",
  "maxItems",
  "maximum",
  "exclusiveMaximum",
]);

const LOWER_BOUNDS: ReadonlySet<string> = new Set([
  "minLength",
  "minItems",
  "minimum",
  "exclusiveMinimum",
]);

const COMPARED_APART: ReadonlySet<string> = new Set([
  "additionalProperties",
  "allOf",
  "anyOf",
  "description",
  "enum",
  "items",
  "properties",
  "propertyNames",
  "required",
  "type",
]);

function record(value: WireValue | undefined): WireRecord {
  return isRecord(value) ? value : {};
}

function list(value: WireValue | undefined): readonly WireValue[] {
  return isWireArray(value) ? value : [];
}

function isAnything(node: WireRecord): boolean {
  return Object.keys(node).every((key) => key === "description");
}

function isNever(node: WireRecord): boolean {
  return isRecord(node.not) && isAnything(node.not);
}

function alternatives(node: WireRecord): readonly WireRecord[] {
  if (isWireArray(node.anyOf)) return node.anyOf.flatMap((member) => alternatives(record(member)));

  return isNever(node) ? [] : [node];
}

function requiredWords(node: WireRecord): ReadonlyMap<string, readonly WireValue[]> {
  return new Map(
    list(node.required).flatMap((name) => {
      const words = record(record(node.properties)[String(name)]).enum;

      return isWireArray(words) ? [[String(name), words] as const] : [];
    }),
  );
}

function sameKind(one: WireRecord, other: WireRecord): boolean {
  if (one.type !== other.type)
    return [one.type, other.type].every((type) => type === "integer" || type === "number");

  const words = requiredWords(other);

  return [...requiredWords(one)].every(([name, held]) => {
    const against = words.get(name);

    return against === undefined || held.some((word) => against.includes(word));
  });
}

function boundsOf(node: WireRecord): readonly (readonly [string, WireValue])[] {
  return [node, ...list(node.allOf).map(record)].flatMap((part) =>
    Object.entries(part).filter(([key]) => !COMPARED_APART.has(key)),
  );
}

function holdsBound(
  [key, bound]: readonly [string, WireValue],
  held: readonly (readonly [string, WireValue])[],
): boolean {
  return held.some(([name, value]) => {
    if (name !== key) return false;

    if (Predicate.isNumber(value) && Predicate.isNumber(bound)) {
      if (UPPER_BOUNDS.has(key)) return value <= bound;

      if (LOWER_BOUNDS.has(key)) return value >= bound;
    }

    return JSON.stringify(value) === JSON.stringify(bound);
  });
}

function wordBreaks(
  sent: WireRecord,
  reader: WireRecord,
  side: Side,
  at: string,
): readonly ContractBreak[] {
  if (!isWireArray(reader.enum)) return [];

  if (!isWireArray(sent.enum))
    return [
      side === SIDE.INPUT
        ? { at, change: "now accepts only a closed set", oldKept: false }
        : { at, change: "may now be outside its closed set", oldKept: true },
    ];

  if (side === SIDE.OUTPUT) return [];
  const read = reader.enum;

  return sent.enum.flatMap((word) =>
    read.includes(word)
      ? []
      : [{ at, change: `no longer accepts ${JSON.stringify(word)}`, oldKept: false }],
  );
}

function boundBreaks(
  sent: WireRecord,
  reader: WireRecord,
  side: Side,
  at: string,
): readonly ContractBreak[] {
  if (isWireArray(sent.enum)) return [];
  const held = boundsOf(sent);

  return boundsOf(reader).flatMap((bound) =>
    holdsBound(bound, held)
      ? []
      : [
          {
            at,
            change: side === SIDE.INPUT ? `narrowed its ${bound[0]}` : `loosened its ${bound[0]}`,
            oldKept: side === SIDE.OUTPUT,
          },
        ],
  );
}

function fieldBreaks(
  sent: WireRecord,
  reader: WireRecord,
  side: Side,
  at: string,
): readonly ContractBreak[] {
  const sentFields = record(sent.properties);
  const readFields = record(reader.properties);
  const sentRequired = list(sent.required);
  const readRequired = list(reader.required);

  const names = [...new Set([...Object.keys(readFields), ...Object.keys(sentFields)])].toSorted();

  return names.flatMap((name): readonly ContractBreak[] => {
    const field = `${at}.${name}`;
    const from = sentFields[name];
    const to = readFields[name];
    const needed = readRequired.includes(name);

    if (to === undefined) {
      if (side === SIDE.OUTPUT) return [];

      return isRecord(reader.additionalProperties)
        ? nodeBreaks(record(from), reader.additionalProperties, side, field)
        : [{ at: field, change: "is no longer accepted", oldKept: false }];
    }

    if (from === undefined) {
      if (side === SIDE.OUTPUT) return [{ at: field, change: "was removed", oldKept: false }];

      return needed ? [{ at: field, change: "is newly required", oldKept: false }] : [];
    }

    const optional =
      needed && !sentRequired.includes(name)
        ? [
            side === SIDE.INPUT
              ? { at: field, change: "is newly required", oldKept: false }
              : { at: field, change: "may now be absent", oldKept: true },
          ]
        : [];

    return [...optional, ...nodeBreaks(record(from), record(to), side, field)];
  });
}

function nestedBreaks(
  sent: WireRecord,
  reader: WireRecord,
  side: Side,
  at: string,
): readonly ContractBreak[] {
  const nested = [
    ["items", "[]"],
    ["additionalProperties", "{}"],
    ["propertyNames", "{key}"],
  ] as const;

  return nested.flatMap(([key, suffix]) => {
    const from = sent[key];
    const to = reader[key];

    if (side === SIDE.INPUT && to === false && isRecord(from))
      return [{ at: `${at}${suffix}`, change: "is no longer accepted", oldKept: false }];

    if (!isRecord(to)) return [];

    if (isRecord(from)) return nodeBreaks(from, to, side, `${at}${suffix}`);

    return side === SIDE.OUTPUT && key !== "propertyNames"
      ? [{ at: `${at}${suffix}`, change: "was removed", oldKept: false }]
      : [];
  });
}

function alternativeBreaks(
  sent: WireRecord,
  reader: WireRecord,
  side: Side,
  at: string,
): readonly ContractBreak[] {
  return [
    ...wordBreaks(sent, reader, side, at),
    ...boundBreaks(sent, reader, side, at),
    ...fieldBreaks(sent, reader, side, at),
    ...nestedBreaks(sent, reader, side, at),
    ...(sent.type === "number" && reader.type === "integer"
      ? [
          {
            at,
            change: "went between integer and number",
            oldKept: side === SIDE.OUTPUT,
          },
        ]
      : []),
  ];
}

function nodeBreaks(
  sent: WireRecord,
  reader: WireRecord,
  side: Side,
  at: string,
): readonly ContractBreak[] {
  if (isAnything(reader)) return [];

  if (isAnything(sent))
    return [
      {
        at,
        change: side === SIDE.INPUT ? "no longer accepts any value" : "may now be any value",
        oldKept: side === SIDE.OUTPUT,
      },
    ];

  const senders = alternatives(sent);
  const readers = alternatives(reader);

  const againstAll = (one: WireRecord): readonly ContractBreak[] => {
    const [closest] = readers
      .filter((other) => sameKind(one, other))
      .map((other) => alternativeBreaks(one, other, side, at))
      .toSorted((a, b) => a.length - b.length);

    if (closest !== undefined) return closest;

    if (side === SIDE.OUTPUT && readers.some(({ type }) => type === one.type)) {
      const [replaced = []] = readers
        .flatMap((old) =>
          old.type !== one.type || senders.some((sender) => sameKind(sender, old))
            ? []
            : [alternativeBreaks(one, old, side, at)],
        )
        .toSorted((a, b) => a.length - b.length);

      return replaced;
    }

    return [
      {
        at,
        change:
          side === SIDE.INPUT
            ? `no longer accepts one ${String(one.type)} it did`
            : `may now be ${String(one.type)}`,
        oldKept: false,
      },
    ];
  };

  const found = senders.flatMap(againstAll);

  const oldKept =
    found.length > 0 &&
    side === SIDE.OUTPUT &&
    readers.every((old) =>
      senders.some(
        (one) => sameKind(one, old) && alternativeBreaks(one, old, side, at).length === 0,
      ),
    );

  return oldKept ? found.map((one) => ({ ...one, oldKept })) : found;
}

function outputBreaks(
  before: WireValue | undefined,
  after: WireValue | undefined,
  at: string,
): readonly ContractBreak[] {
  if (!isRecord(before)) return [];

  return isRecord(after)
    ? nodeBreaks(after, before, SIDE.OUTPUT, at)
    : [{ at, change: "was removed", oldKept: false }];
}

function procedureBreaks(
  name: string,
  before: WireRecord,
  after: WireValue | undefined,
): readonly ContractBreak[] {
  if (!isRecord(after)) return [{ at: name, change: "was removed", oldKept: false }];

  const moved = ["method", "path"].flatMap((key) =>
    before[key] === after[key]
      ? []
      : [
          {
            at: name,
            change: `moved its ${key} from ${String(before[key])} to ${String(after[key])}`,
            oldKept: false,
          },
        ],
  );

  const inputOf = ({ input }: WireRecord) => (isRecord(input) ? input : NO_INPUT);

  return [
    ...moved,
    ...nodeBreaks(inputOf(before), inputOf(after), SIDE.INPUT, `${name} input`),
    ...outputBreaks(before.output, after.output, `${name} output`),
    ...Object.entries(record(before.rows)).flatMap(([part, row]) =>
      outputBreaks(row, record(after.rows)[part], `${name} rows.${part}`),
    ),
  ];
}

export function contractBreaks(
  before: ContractSnapshot,
  after: ContractSnapshot,
): readonly ContractBreak[] {
  const versionRose = after.version > before.version;

  return Object.entries(before.procedures)
    .flatMap(([name, procedure]) =>
      procedureBreaks(name, record(procedure), after.procedures[name]),
    )
    .filter(({ oldKept }) => !(versionRose && oldKept));
}

const versionModule = Schema.Struct({ HOSTED_API_VERSION: Schema.Int });

async function snapshotIn(file: string): Promise<WireRecord> {
  const procedures = valueFromJsonText(await readFile(file, "utf8"));

  if (!isRecord(procedures) || Object.keys(procedures).length === 0)
    throw new Error(`${file} holds no contract snapshot`);

  return procedures;
}

if (argv[1] === fileURLToPath(import.meta.url)) {
  const [tag, tree, beforeFile, afterFile] = argv.slice(2);

  if (
    tag === undefined ||
    tree === undefined ||
    beforeFile === undefined ||
    afterFile === undefined
  )
    throw new Error("usage: contract-shape-diff.ts <tag> <its worktree> <its shape> <this shape>");

  const identity = path.join(tree, "packages/features/src/client-identity.ts");

  const { HOSTED_API_VERSION: tagVersion } = Schema.decodeUnknownSync(versionModule)(
    await import(pathToFileURL(identity).href),
  );

  const breaks = contractBreaks(
    { version: tagVersion, procedures: await snapshotIn(beforeFile) },
    { version: HOSTED_API_VERSION, procedures: await snapshotIn(afterFile) },
  );

  for (const { at, change, oldKept } of breaks) {
    console.error(
      `contract-shape: ${at} ${change} since ${tag}; ${oldKept ? "raise HOSTED_API_VERSION, and send the new shape only to clients that name it" : "keep the old shape beside the new one until every client is released"}`,
    );
  }

  if (breaks.length > 0) exit(1);

  stdout.write(`contract-shape: every shape ${tag} uses still stands\n`);
}
