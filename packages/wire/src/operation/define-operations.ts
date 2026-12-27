import type { Operation } from "./operation.js";

type UnnamedParameters<Path extends string> =
  Path extends `${infer Before}{${string}}${infer After}`
    ? `${Before}{}${UnnamedParameters<After>}`
    : Path;

type OperationKeys<Entry extends Operation> =
  | Entry["name"]
  | `${Entry["method"]} ${UnnamedParameters<Entry["path"]>}`;

type DuplicateKeys<
  Entries extends readonly Operation[],
  Seen extends string = never,
  Duplicates extends string = never,
> = Entries extends readonly [
  infer First extends Operation,
  ...infer Rest extends readonly Operation[],
]
  ? DuplicateKeys<
      Rest,
      Seen | OperationKeys<First>,
      Duplicates | Extract<OperationKeys<First>, Seen>
    >
  : Duplicates;

type WithoutDuplicates<Entries extends readonly Operation[]> = [DuplicateKeys<Entries>] extends [
  never,
]
  ? unknown
  : { readonly duplicateOperation: DuplicateKeys<Entries> };

export type OperationTable<Entries extends readonly Operation[] = readonly Operation[]> = {
  readonly [Entry in Entries[number] as Entry["name"]]: Entry;
};

const PATH_PARAMETER = /\{[^}]*\}/gu;

function operationKeys({ name, method, path }: Operation): readonly string[] {
  return [name, `${method} ${path.replace(PATH_PARAMETER, "{}")}`];
}

export function defineOperations<const Entries extends readonly Operation[]>(
  entries: Entries & WithoutDuplicates<Entries>,
): OperationTable<Entries> {
  const seen = new Set<string>();

  for (const entry of entries) {
    for (const key of operationKeys(entry)) {
      if (seen.has(key)) throw new Error(`Two operations declare ${key}`);
      seen.add(key);
    }
  }

  // SAFETY: each entry is held under its own name, and no two share one.
  return Object.fromEntries(entries.map((entry) => [entry.name, entry])) as OperationTable<Entries>;
}
