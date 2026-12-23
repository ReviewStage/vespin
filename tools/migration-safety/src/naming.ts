import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  commaSeparated,
  defaultOf,
  depths,
  hasWords,
  isSymbol,
  isWord,
  OPERATION,
  operationsOf,
} from "./operations.ts";
import { type Broken, RULE } from "./rules.ts";
import { type Statement, TOKEN, type Token } from "./tokens.ts";

const BRITISH: ReadonlySet<string> = new Set(
  JSON.parse(
    readFileSync(join(import.meta.dirname, "../../../scripts/british-spellings.json"), "utf8"),
  ),
);

const PLURAL = /(?<!s|u|i)s$/;
const SINGULAR_IN_S: ReadonlySet<string> = new Set(["alias", "atlas", "canvas", "lens", "series"]);
const TIMESTAMPTZ = /^(?:timestamptz|timestamp(?: \( \d+ \))? with time zone)\b/;
const NOW: ReadonlySet<string> = new Set(["now ( )", "current_timestamp"]);

const textOf = (tokens: readonly Token[]): string => tokens.map(({ text }) => text).join(" ");

function parenthesized(tokens: readonly Token[], open: number): readonly Token[] {
  const inside = tokens.slice(open + 1);
  const depth = depths(inside);
  const close = inside.findIndex((token, index) => depth[index] === -1 && isSymbol(token, ")"));

  return inside.slice(0, close === -1 ? undefined : close);
}

function nameBroken(table: string): Broken[] {
  const word = table.split(/[._]/).at(-1) ?? "";

  if (!PLURAL.test(word) || SINGULAR_IN_S.has(word)) return [];

  return [{ rule: RULE.PLURAL, message: `name the table ${table} in the singular` }];
}

function tenantBroken(table: string, column: string): Broken[] {
  if (column !== "workspace_id") return [];

  return [{ rule: RULE.TENANT, message: `name ${table}.workspace_id organization_id` }];
}

function createdAtBroken(table: string, columns: readonly Token[][]): Broken[] {
  const definition = columns.find(([name]) => name?.text === "created_at")?.slice(1) ?? [];

  if (
    TIMESTAMPTZ.test(textOf(definition)) &&
    hasWords(definition, "not", "null") &&
    NOW.has(textOf(defaultOf(definition) ?? []))
  ) {
    return [];
  }

  return [
    {
      rule: RULE.CREATED_AT,
      message: `give ${table} a column created_at timestamptz NOT NULL DEFAULT now()`,
    },
  ];
}

function spellingBroken(tokens: readonly Token[]): Broken[] {
  const values = tokens.flatMap((token, index) =>
    isWord(token, "check") && isSymbol(tokens[index + 1], "(")
      ? parenthesized(tokens, index + 1).filter(({ kind }) => kind === TOKEN.STRING)
      : [],
  );

  return values.flatMap(({ text }) =>
    text.split(/[^A-Za-z]+/).some((word) => BRITISH.has(word.toLowerCase()))
      ? [
          {
            rule: RULE.SPELLING,
            message: `spell the stored value '${text}' in American English`,
          },
        ]
      : [],
  );
}

function tableBroken(table: string, tokens: readonly Token[]): Broken[] {
  const open = tokens.findIndex((token) => isSymbol(token, "("));
  const columns = open === -1 ? [] : commaSeparated(parenthesized(tokens, open));

  return [
    ...nameBroken(table),
    ...columns.flatMap(([name]) => tenantBroken(table, name?.text ?? "")),
    ...(hasWords(tokens, "partition", "of") ? [] : createdAtBroken(table, columns)),
    ...spellingBroken(tokens),
  ];
}

const isStoredTable = (tokens: readonly Token[]): boolean =>
  !tokens
    .slice(0, 3)
    .some((token) => ["temp", "temporary", "materialized"].some((word) => isWord(token, word)));

export function namingBroken(statement: Statement): Broken[] {
  const { tokens } = statement;
  const operations = operationsOf(statement);

  const named = operations.flatMap((operation) => {
    switch (operation.kind) {
      case OPERATION.CREATE_TABLE:
        return isStoredTable(tokens) ? tableBroken(operation.table, tokens) : [];
      case OPERATION.RENAME_TABLE:
        return nameBroken(operation.to);
      case OPERATION.RENAME_COLUMN:
        return tenantBroken(operation.table, operation.to);
      case OPERATION.ADD_COLUMN:
        return tenantBroken(operation.table, operation.column);
      default:
        return [];
    }
  });

  return hasWords(tokens.slice(0, 2), "alter", "table")
    ? [...named, ...spellingBroken(tokens)]
    : named;
}
