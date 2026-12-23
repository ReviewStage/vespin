export const TOKEN = {
  WORD: "word",
  QUOTED: "quoted",
  STRING: "string",
  NUMBER: "number",
  SYMBOL: "symbol",
} as const;

export interface Token {
  readonly kind: (typeof TOKEN)[keyof typeof TOKEN];
  readonly text: string;
  readonly line: number;
}

export interface LineComment {
  readonly text: string;
  readonly line: number;
}

export interface Statement {
  readonly tokens: readonly Token[];
  readonly comments: readonly LineComment[];
}

const SPACE = /\s+/y;
const LINE_COMMENT = /--[^\n]*/y;
const BLOCK_COMMENT_EDGE = /\/\*|\*\//g;
const DOLLAR_TAG = /\$(?:[A-Za-z_\u0080-\uffff][\w\u0080-\uffff]*)?\$/y;
const ESCAPE_STRING = /[eE]'(?:[^'\\]|\\[\s\S]|'')*'/y;
const PLAIN_STRING = /(?:[bBxXnN]|[uU]&)?'(?:[^']|'')*'/y;
const QUOTED_NAME = /(?:[uU]&)?"(?:[^"]|"")*"/y;
const WORD = /[A-Za-z_\u0080-\uffff][\w$\u0080-\uffff]*/y;
const NUMBER = /\d[\w.]*/y;
const SYMBOL = /::|[\s\S]/y;

export class SqlUnreadable extends Error {}

function blockCommentEnd(source: string, start: number, line: number): number {
  const edge = new RegExp(BLOCK_COMMENT_EDGE);
  edge.lastIndex = start;
  let depth = 0;

  for (let found = edge.exec(source); found !== null; found = edge.exec(source)) {
    depth += found[0] === "/*" ? 1 : -1;

    if (depth === 0) return edge.lastIndex;
  }

  throw new SqlUnreadable(`line ${line}: a block comment never ends`);
}

export function readStatements(source: string): Statement[] {
  const statements: Statement[] = [];
  let tokens: Token[] = [];
  let comments: LineComment[] = [];
  let at = 0;
  let line = 1;

  const take = (pattern: RegExp): string | undefined => {
    pattern.lastIndex = at;

    return pattern.exec(source)?.[0];
  };

  const advance = (length: number): void => {
    line += source.slice(at, at + length).split("\n").length - 1;
    at += length;
  };

  const push = (kind: Token["kind"], text: string, length: number): void => {
    tokens.push({ kind, text, line });
    advance(length);
  };

  const endStatement = (): void => {
    if (tokens.length === 0) return;
    statements.push({ tokens, comments });
    tokens = [];
    comments = [];
  };

  while (at < source.length) {
    const space = take(SPACE);

    if (space !== undefined) {
      advance(space.length);
      continue;
    }

    const comment = take(LINE_COMMENT);

    if (comment !== undefined) {
      comments.push({ text: comment.trimEnd(), line });
      advance(comment.length);
      continue;
    }

    if (source.startsWith("/*", at)) {
      advance(blockCommentEnd(source, at, line) - at);
      continue;
    }

    const tag = take(DOLLAR_TAG);

    if (tag !== undefined) {
      const end = source.indexOf(tag, at + tag.length);

      if (end === -1) throw new SqlUnreadable(`line ${line}: ${tag} never closes`);
      push(TOKEN.STRING, source.slice(at + tag.length, end), end + tag.length - at);
      continue;
    }

    const escaped = take(ESCAPE_STRING);

    if (escaped !== undefined) {
      push(TOKEN.STRING, escaped.slice(2, -1), escaped.length);
      continue;
    }

    const string = take(PLAIN_STRING);

    if (string !== undefined) {
      const text = string.slice(string.indexOf("'") + 1, -1).replaceAll("''", "'");
      push(TOKEN.STRING, text, string.length);
      continue;
    }

    const quoted = take(QUOTED_NAME);

    if (quoted !== undefined) {
      const text = quoted.slice(quoted.indexOf('"') + 1, -1).replaceAll('""', '"');
      push(TOKEN.QUOTED, text, quoted.length);
      continue;
    }

    const word = take(WORD);

    if (word !== undefined) {
      push(TOKEN.WORD, word.toLowerCase(), word.length);
      continue;
    }

    const number = take(NUMBER);

    if (number !== undefined) {
      push(TOKEN.NUMBER, number, number.length);
      continue;
    }

    const symbol = take(SYMBOL) ?? "";

    if (symbol === "'" || symbol === '"') {
      throw new SqlUnreadable(`line ${line}: ${symbol} never closes`);
    }

    if (symbol === ";") {
      advance(1);
      endStatement();
      continue;
    }

    push(TOKEN.SYMBOL, symbol, symbol.length);
  }

  endStatement();

  return statements;
}
