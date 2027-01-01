import { Predicate } from "effect";

export const SQLITE_ERROR_CODE = {
  ERROR: "SQLITE_ERROR",
  INTERNAL: "SQLITE_INTERNAL",
  PERM: "SQLITE_PERM",
  ABORT: "SQLITE_ABORT",
  BUSY: "SQLITE_BUSY",
  LOCKED: "SQLITE_LOCKED",
  NOMEM: "SQLITE_NOMEM",
  READONLY: "SQLITE_READONLY",
  INTERRUPT: "SQLITE_INTERRUPT",
  IOERR: "SQLITE_IOERR",
  CORRUPT: "SQLITE_CORRUPT",
  NOTFOUND: "SQLITE_NOTFOUND",
  FULL: "SQLITE_FULL",
  CANTOPEN: "SQLITE_CANTOPEN",
  PROTOCOL: "SQLITE_PROTOCOL",
  EMPTY: "SQLITE_EMPTY",
  SCHEMA: "SQLITE_SCHEMA",
  TOOBIG: "SQLITE_TOOBIG",
  CONSTRAINT: "SQLITE_CONSTRAINT",
  MISMATCH: "SQLITE_MISMATCH",
  MISUSE: "SQLITE_MISUSE",
  NOLFS: "SQLITE_NOLFS",
  AUTH: "SQLITE_AUTH",
  FORMAT: "SQLITE_FORMAT",
  RANGE: "SQLITE_RANGE",
  NOTADB: "SQLITE_NOTADB",
} as const;

export type SqliteErrorCode = (typeof SQLITE_ERROR_CODE)[keyof typeof SQLITE_ERROR_CODE];

const CODES_FROM_ONE = Object.values(SQLITE_ERROR_CODE);

const PRIMARY_CODE_BITS = 0xff;

const NUMBERED_WORDS = /\bError code (\d+)/;

const MAX_CAUSES = 8;

const UNNUMBERED_WORDS: readonly (readonly [words: string, code: SqliteErrorCode])[] = [
  ["database or disk is full", SQLITE_ERROR_CODE.FULL],
  ["database disk image is malformed", SQLITE_ERROR_CODE.CORRUPT],
  ["file is not a database", SQLITE_ERROR_CODE.NOTADB],
  ["disk I/O error", SQLITE_ERROR_CODE.IOERR],
  ["unable to open database file", SQLITE_ERROR_CODE.CANTOPEN],
  ["Could not open database", SQLITE_ERROR_CODE.CANTOPEN],
  ["attempt to write a readonly database", SQLITE_ERROR_CODE.READONLY],
  ["database table is locked", SQLITE_ERROR_CODE.LOCKED],
  ["database is locked", SQLITE_ERROR_CODE.BUSY],
];

function codeIn(words: string): SqliteErrorCode | undefined {
  const numbered = NUMBERED_WORDS.exec(words)?.[1];

  if (numbered !== undefined) return CODES_FROM_ONE[(Number(numbered) & PRIMARY_CODE_BITS) - 1];

  return UNNUMBERED_WORDS.find(([said]) => words.includes(said))?.[1];
}

export function sqliteErrorCodeOf(cause: unknown): SqliteErrorCode | undefined {
  let current = cause;

  for (let depth = 0; depth < MAX_CAUSES && current !== undefined; depth += 1) {
    const code = codeIn(String(current));

    if (code !== undefined) return code;
    current = Predicate.hasProperty(current, "cause") ? current.cause : undefined;
  }

  return undefined;
}
