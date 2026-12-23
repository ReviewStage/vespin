import { readStatements, type Statement, TOKEN, type Token } from "./tokens.ts";

export const OPERATION = {
  CREATE_TABLE: "create-table",
  RENAME_TABLE: "rename-table",
  RENAME_COLUMN: "rename-column",
  CREATE_INDEX: "create-index",
  ADD_CONSTRAINT: "add-constraint",
  ADD_COLUMN: "add-column",
  SET_NOT_NULL: "set-not-null",
  SET_TYPE: "set-type",
  VALIDATE: "validate",
  DROP_CONSTRAINT: "drop-constraint",
  DROP_COLUMN: "drop-column",
  DROP_TABLE: "drop-table",
  DROP_INDEX: "drop-index",
  DROP_OTHER: "drop-other",
  REINDEX: "reindex",
  CLUSTER: "cluster",
  VACUUM: "vacuum",
  DO: "do",
  CALL: "call",
  SESSION: "session",
  OTHER: "other",
} as const;

export const CONSTRAINT = {
  FOREIGN_KEY: "foreign key",
  CHECK: "check",
  NOT_NULL: "not null",
  INDEX: "index",
  OTHER: "other",
} as const;

export interface AddedConstraint {
  readonly type: (typeof CONSTRAINT)[keyof typeof CONSTRAINT];
  readonly notValid: boolean;
  readonly requires: string | undefined;
}

export type Operation =
  | {
      readonly kind: typeof OPERATION.CREATE_TABLE;
      readonly table: string;
      readonly guarded: boolean;
    }
  | { readonly kind: typeof OPERATION.RENAME_TABLE; readonly table: string; readonly to: string }
  | {
      readonly kind: typeof OPERATION.RENAME_COLUMN;
      readonly table: string;
      readonly column: string;
      readonly to: string;
    }
  | {
      readonly kind: typeof OPERATION.CREATE_INDEX;
      readonly table: string;
      readonly concurrently: boolean;
      readonly guarded: boolean;
    }
  | {
      readonly kind: typeof OPERATION.ADD_CONSTRAINT;
      readonly table: string;
      readonly name: string;
      readonly constraint: AddedConstraint;
    }
  | {
      readonly kind: typeof OPERATION.ADD_COLUMN;
      readonly table: string;
      readonly column: string;
      readonly volatile: string | undefined;
      readonly constraints: readonly AddedConstraint[];
    }
  | {
      readonly kind: typeof OPERATION.SET_NOT_NULL;
      readonly table: string;
      readonly column: string;
    }
  | {
      readonly kind: typeof OPERATION.SET_TYPE;
      readonly table: string;
      readonly column: string;
      readonly type: string;
      readonly converted: boolean;
    }
  | {
      readonly kind: typeof OPERATION.VALIDATE | typeof OPERATION.DROP_CONSTRAINT;
      readonly table: string;
      readonly name: string;
      readonly guarded: boolean;
    }
  | {
      readonly kind: typeof OPERATION.DROP_COLUMN;
      readonly table: string;
      readonly column: string;
      readonly guarded: boolean;
    }
  | {
      readonly kind: typeof OPERATION.DROP_TABLE;
      readonly table: string;
      readonly guarded: boolean;
    }
  | {
      readonly kind: typeof OPERATION.DROP_INDEX;
      readonly concurrently: boolean;
      readonly guarded: boolean;
    }
  | { readonly kind: typeof OPERATION.DROP_OTHER; readonly guarded: boolean }
  | { readonly kind: typeof OPERATION.REINDEX; readonly concurrently: boolean }
  | { readonly kind: typeof OPERATION.VACUUM; readonly full: boolean }
  | { readonly kind: typeof OPERATION.DO; readonly body: string }
  | {
      readonly kind:
        | typeof OPERATION.CLUSTER
        | typeof OPERATION.CALL
        | typeof OPERATION.SESSION
        | typeof OPERATION.OTHER;
    };

export const isWord = (token: Token | undefined, text: string): boolean =>
  token?.kind === TOKEN.WORD && token.text === text;

export const isSymbol = (token: Token | undefined, text: string): boolean =>
  token?.kind === TOKEN.SYMBOL && token.text === text;

export function hasWords(tokens: readonly Token[], ...words: readonly string[]): boolean {
  return tokens.some((_, start) =>
    words.every((word, offset) => isWord(tokens[start + offset], word)),
  );
}

class Reader {
  readonly #tokens: readonly Token[];
  #at = 0;

  constructor(tokens: readonly Token[]) {
    this.#tokens = tokens;
  }

  words(...words: readonly string[]): boolean {
    if (!words.every((word, offset) => isWord(this.#tokens[this.#at + offset], word))) return false;
    this.#at += words.length;

    return true;
  }

  symbol(text: string): boolean {
    if (!isSymbol(this.#tokens[this.#at], text)) return false;
    this.#at += 1;

    return true;
  }

  name(): string {
    const parts = [this.#next()];

    while (this.symbol(".")) parts.push(this.#next());

    return parts.length > 1 && parts[0] === "public" ? parts.slice(1).join(".") : parts.join(".");
  }

  peeks(...words: readonly string[]): boolean {
    return words.some((word) => isWord(this.#tokens[this.#at], word));
  }

  rest(): readonly Token[] {
    return this.#tokens.slice(this.#at);
  }

  #next(): string {
    const token = this.#tokens[this.#at];
    this.#at += 1;

    return token?.text ?? "";
  }
}

export function depths(tokens: readonly Token[]): number[] {
  let depth = 0;

  return tokens.map((token) => {
    if (isSymbol(token, ")") || isSymbol(token, "]")) depth -= 1;
    const own = depth;

    if (isSymbol(token, "(") || isSymbol(token, "[")) depth += 1;

    return own;
  });
}

const topLevel = (tokens: readonly Token[]): Token[] => {
  const depth = depths(tokens);

  return tokens.filter((_, index) => depth[index] === 0);
};

export function commaSeparated(tokens: readonly Token[]): Token[][] {
  const depth = depths(tokens);
  const parts: Token[][] = [[]];

  for (const [index, token] of tokens.entries()) {
    if (depth[index] === 0 && isSymbol(token, ",")) parts.push([]);
    else parts.at(-1)?.push(token);
  }

  return parts;
}

function notNullColumn(expression: readonly Token[]): string | undefined {
  const bare = expression.filter((token) => !isSymbol(token, "(") && !isSymbol(token, ")"));
  const name = bare.slice(0, -3);

  if (!hasWords(bare.slice(-3), "is", "not", "null") || name.length === 0) return undefined;

  if (name.some((token, index) => isSymbol(token, ".") !== (index % 2 === 1))) return undefined;

  return name.at(-1)?.text;
}

function constraintOf(tokens: readonly Token[]): AddedConstraint {
  const reader = new Reader(tokens);
  const flat = topLevel(tokens);
  const notValid = hasWords(flat, "not", "valid");

  if (reader.words("foreign", "key")) {
    return { type: CONSTRAINT.FOREIGN_KEY, notValid, requires: undefined };
  }

  if (reader.words("check")) {
    const rest = reader.rest();
    const depth = depths(rest);
    const end = rest.findIndex((token, index) => depth[index] === 0 && isSymbol(token, ")"));

    return { type: CONSTRAINT.CHECK, notValid, requires: notNullColumn(rest.slice(0, end + 1)) };
  }

  if (reader.words("not", "null")) {
    return { type: CONSTRAINT.NOT_NULL, notValid, requires: reader.name() };
  }

  const attachesIndex =
    hasWords(flat, "using", "index") && !hasWords(flat, "using", "index", "tablespace");

  const buildsIndex = reader.peeks("unique", "primary", "exclude") && !attachesIndex;

  return {
    type: buildsIndex ? CONSTRAINT.INDEX : CONSTRAINT.OTHER,
    notValid,
    requires: undefined,
  };
}

const COLUMN_CONSTRAINT_WORDS: ReadonlySet<string> = new Set([
  "not",
  "null",
  "constraint",
  "check",
  "unique",
  "primary",
  "references",
  "generated",
  "collate",
]);

const STEADY_CALLS: ReadonlySet<string> = new Set([
  "now",
  "transaction_timestamp",
  "statement_timestamp",
  "current_timestamp",
  "current_time",
  "localtimestamp",
  "localtime",
  "cast",
  "coalesce",
  "date_trunc",
  "timezone",
  "make_interval",
  "to_jsonb",
  "to_json",
  "jsonb_build_object",
  "jsonb_build_array",
  "json_build_object",
  "json_build_array",
  "lower",
  "upper",
  "and",
  "or",
  "not",
  "in",
]);

const SERIAL = /^(?:small|big)?serial[248]?$/;

export function defaultOf(definition: readonly Token[]): readonly Token[] | undefined {
  const depth = depths(definition);

  const start = definition.findIndex(
    (token, index) => depth[index] === 0 && isWord(token, "default"),
  );

  if (start === -1) return undefined;

  const end = definition.findIndex(
    (token, index) =>
      index > start + 1 &&
      depth[index] === 0 &&
      token.kind === TOKEN.WORD &&
      COLUMN_CONSTRAINT_WORDS.has(token.text),
  );

  return definition.slice(start + 1, end === -1 ? undefined : end);
}

function volatileCall(expression: readonly Token[]): string | undefined {
  const call = expression.find(
    (token, index) =>
      (token.kind === TOKEN.WORD || token.kind === TOKEN.QUOTED) &&
      isSymbol(expression[index + 1], "(") &&
      !isSymbol(expression[index - 1], "::") &&
      !STEADY_CALLS.has(token.text),
  );

  return call && `${call.text}()`;
}

function addedColumn(table: string, reader: Reader): Operation {
  reader.words("if", "not", "exists");
  const column = reader.name();
  const definition = reader.rest();
  const flat = topLevel(definition);
  const value = defaultOf(definition);
  const type = definition[0];
  const constraints: AddedConstraint[] = [];
  let volatile = value && volatileCall(value);

  if (type?.kind === TOKEN.WORD && SERIAL.test(type.text)) volatile = type.text;

  if (hasWords(flat, "as", "identity")) volatile = "an identity";

  if (hasWords(flat, "generated") && hasWords(flat, "stored")) volatile = "a stored expression";

  if (hasWords(flat, "check")) {
    constraints.push({ type: CONSTRAINT.CHECK, notValid: false, requires: undefined });
  }

  if (hasWords(flat, "references") && value !== undefined && !isWord(value[0], "null")) {
    constraints.push({ type: CONSTRAINT.FOREIGN_KEY, notValid: false, requires: undefined });
  }

  if (hasWords(flat, "unique") || hasWords(flat, "primary", "key")) {
    constraints.push({ type: CONSTRAINT.INDEX, notValid: false, requires: undefined });
  }

  return { kind: OPERATION.ADD_COLUMN, table, column, volatile, constraints };
}

function tableAction(table: string, tokens: readonly Token[]): Operation {
  const reader = new Reader(tokens);

  if (reader.words("rename", "to")) {
    return { kind: OPERATION.RENAME_TABLE, table, to: reader.name() };
  }

  if (reader.words("rename") && !reader.peeks("constraint")) {
    reader.words("column");

    const column = reader.name();
    reader.words("to");

    return { kind: OPERATION.RENAME_COLUMN, table, column, to: reader.name() };
  }

  if (reader.words("validate", "constraint")) {
    return { kind: OPERATION.VALIDATE, table, name: reader.name(), guarded: true };
  }

  if (reader.words("add", "constraint")) {
    const name = reader.name();

    return { kind: OPERATION.ADD_CONSTRAINT, table, name, constraint: constraintOf(reader.rest()) };
  }

  if (reader.words("add")) {
    if (reader.peeks("foreign", "check", "not", "unique", "primary", "exclude")) {
      const constraint = constraintOf(reader.rest());

      return { kind: OPERATION.ADD_CONSTRAINT, table, name: "", constraint };
    }

    reader.words("column");

    return addedColumn(table, reader);
  }

  if (reader.words("drop", "constraint")) {
    const guarded = reader.words("if", "exists");

    return { kind: OPERATION.DROP_CONSTRAINT, table, name: reader.name(), guarded };
  }

  if (reader.words("drop")) {
    reader.words("column");
    const guarded = reader.words("if", "exists");

    return { kind: OPERATION.DROP_COLUMN, table, column: reader.name(), guarded };
  }

  if (reader.words("alter") && !reader.peeks("constraint")) {
    reader.words("column");
    const column = reader.name();

    if (reader.words("set", "not", "null")) {
      return { kind: OPERATION.SET_NOT_NULL, table, column };
    }

    if (reader.words("set", "data", "type") || reader.words("type")) {
      const definition = reader.rest();
      const using = definition.findIndex((token) => isWord(token, "using"));
      const type = using === -1 ? definition : definition.slice(0, using);

      return {
        kind: OPERATION.SET_TYPE,
        table,
        column,
        type: type.map((token) => token.text).join(" "),
        converted: using !== -1,
      };
    }
  }

  return { kind: OPERATION.OTHER };
}

function created(reader: Reader): Operation[] {
  reader.words("or", "replace");
  const unique = reader.words("unique");

  if (reader.words("index")) {
    const concurrently = reader.words("concurrently");
    const guarded = reader.words("if", "not", "exists");

    if (!reader.words("on")) {
      reader.name();
      reader.words("on");
    }

    reader.words("only");

    return [{ kind: OPERATION.CREATE_INDEX, table: reader.name(), concurrently, guarded }];
  }

  if (unique) return [{ kind: OPERATION.OTHER }];

  if (!reader.words("global")) reader.words("local");

  if (!reader.words("temporary") && !reader.words("temp")) reader.words("unlogged");

  if (reader.words("table") || reader.words("materialized", "view")) {
    const guarded = reader.words("if", "not", "exists");

    return [{ kind: OPERATION.CREATE_TABLE, table: reader.name(), guarded }];
  }

  return [{ kind: OPERATION.OTHER }];
}

function dropped(reader: Reader): Operation[] {
  if (reader.words("index")) {
    const concurrently = reader.words("concurrently");

    return [{ kind: OPERATION.DROP_INDEX, concurrently, guarded: reader.words("if", "exists") }];
  }

  if (reader.words("table")) {
    const guarded = reader.words("if", "exists");

    return commaSeparated(reader.rest()).map((name) => ({
      kind: OPERATION.DROP_TABLE,
      table: new Reader(name).name(),
      guarded,
    }));
  }

  return [{ kind: OPERATION.DROP_OTHER, guarded: hasWords(reader.rest(), "if", "exists") }];
}

export function operationsOf({ tokens }: Statement): Operation[] {
  const reader = new Reader(tokens);

  if (reader.words("create")) return created(reader);

  if (reader.words("drop")) return dropped(reader);

  if (reader.words("alter", "table")) {
    reader.words("if", "exists");
    reader.words("only");
    const table = reader.name();
    reader.symbol("*");

    return commaSeparated(reader.rest()).map((action) => tableAction(table, action));
  }

  if (reader.words("reindex")) {
    return [{ kind: OPERATION.REINDEX, concurrently: hasWords(tokens, "concurrently") }];
  }

  if (reader.words("cluster")) return [{ kind: OPERATION.CLUSTER }];

  if (reader.words("vacuum")) return [{ kind: OPERATION.VACUUM, full: hasWords(tokens, "full") }];

  if (reader.words("do")) {
    const body = tokens.find((token) => token.kind === TOKEN.STRING)?.text ?? "";

    return [{ kind: OPERATION.DO, body }];
  }

  if (reader.words("call")) return [{ kind: OPERATION.CALL }];

  if (reader.words("set") || reader.words("reset") || reader.words("analyze")) {
    return [{ kind: OPERATION.SESSION }];
  }

  return [{ kind: OPERATION.OTHER }];
}

const DDL_STARTS: ReadonlySet<string> = new Set(["create", "alter", "drop", "reindex"]);
const BLOCK_OPENERS: ReadonlySet<string> = new Set(["begin", "then", "else", "loop"]);

export function operationsInBlock(body: string): Operation[] {
  return readStatements(body).flatMap((statement) => {
    const start = statement.tokens.findIndex(
      (token, index) =>
        token.kind === TOKEN.WORD &&
        DDL_STARTS.has(token.text) &&
        (index === 0 || BLOCK_OPENERS.has(statement.tokens[index - 1]?.text ?? "")),
    );

    return start === -1
      ? []
      : operationsOf({ ...statement, tokens: statement.tokens.slice(start) });
  });
}
