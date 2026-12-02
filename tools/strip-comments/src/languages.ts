import { createRequire } from "node:module";
import { basename, extname } from "node:path";
import { createScanner, SyntaxKind } from "jsonc-parser";
import { type JSXChild, parseSync, Visitor } from "oxc-parser";
import { parse as parseHtml } from "parse5";
import postcss from "postcss";
import tokenizer from "postcss/lib/tokenize";
import { type Node, Parser as TreeSitter, Language as TreeSitterLanguage } from "web-tree-sitter";
import { CST, Lexer, parseAllDocuments } from "yaml";
import { type Scan, type Span, stripComments } from "./strip.ts";

const LANGUAGE = {
  SCRIPT: "script",
  CSS: "css",
  JSON: "json",
  YAML: "yaml",
  SHELL: "shell",
  SWIFT: "swift",
  RUBY: "ruby",
  PYTHON: "python",
  HTML: "html",
} as const;

export type Language = (typeof LANGUAGE)[keyof typeof LANGUAGE];

type Grammar = { readonly wasm: string; readonly comments: ReadonlySet<string> };

type TreeToken = { readonly type: string; readonly depth: number; readonly text: string };

type Stripped = { readonly text: string; readonly removed: number };

type HtmlNode = {
  readonly nodeName: string;
  readonly attrs?: readonly { readonly name: string; readonly value: string }[];
  readonly childNodes?: readonly HtmlNode[];
  readonly content?: HtmlNode;
  readonly sourceCodeLocation?: { readonly startOffset: number; readonly endOffset: number } | null;
};

export class ParseError extends Error {}

const EXTENSIONS: ReadonlyMap<string, Language> = new Map([
  [".ts", LANGUAGE.SCRIPT],
  [".tsx", LANGUAGE.SCRIPT],
  [".mts", LANGUAGE.SCRIPT],
  [".cts", LANGUAGE.SCRIPT],
  [".js", LANGUAGE.SCRIPT],
  [".jsx", LANGUAGE.SCRIPT],
  [".mjs", LANGUAGE.SCRIPT],
  [".cjs", LANGUAGE.SCRIPT],
  [".css", LANGUAGE.CSS],
  [".json", LANGUAGE.JSON],
  [".jsonc", LANGUAGE.JSON],
  [".yaml", LANGUAGE.YAML],
  [".yml", LANGUAGE.YAML],
  [".sh", LANGUAGE.SHELL],
  [".bash", LANGUAGE.SHELL],
  [".swift", LANGUAGE.SWIFT],
  [".rb", LANGUAGE.RUBY],
  [".podspec", LANGUAGE.RUBY],
  [".py", LANGUAGE.PYTHON],
  [".html", LANGUAGE.HTML],
]);

const FILE_NAMES: ReadonlyMap<string, Language> = new Map([
  ["Podfile", LANGUAGE.RUBY],
  ["Gemfile", LANGUAGE.RUBY],
  ["Fastfile", LANGUAGE.RUBY],
]);

const SHEBANGS: readonly (readonly [RegExp, Language])[] = [
  [/^#!.*\b(ba|da|z)?sh\b/, LANGUAGE.SHELL],
  [/^#!.*\bnode\b/, LANGUAGE.SCRIPT],
  [/^#!.*\bpython\d*\b/, LANGUAGE.PYTHON],
  [/^#!.*\bruby\b/, LANGUAGE.RUBY],
];

const require = createRequire(import.meta.url);

const GRAMMARS: ReadonlyMap<Language, Grammar> = new Map([
  [
    LANGUAGE.SHELL,
    {
      wasm: require.resolve("@vscode/tree-sitter-wasm/wasm/tree-sitter-bash.wasm"),
      comments: new Set(["comment"]),
    },
  ],
  [
    LANGUAGE.SWIFT,
    {
      wasm: require.resolve("@repomix/tree-sitter-wasms/out/tree-sitter-swift.wasm"),
      comments: new Set(["comment", "multiline_comment"]),
    },
  ],
  [
    LANGUAGE.RUBY,
    {
      wasm: require.resolve("@repomix/tree-sitter-wasms/out/tree-sitter-ruby.wasm"),
      comments: new Set(["comment"]),
    },
  ],
  [
    LANGUAGE.PYTHON,
    {
      wasm: require.resolve("@repomix/tree-sitter-wasms/out/tree-sitter-python.wasm"),
      comments: new Set(["comment"]),
    },
  ],
]);

const INLINE_SCRIPT_TYPES = new Set(["", "module", "text/javascript", "application/javascript"]);

const SCRIPT_FILE = /\.[cm]?[jt]sx?$/;

const parsers = new Map<Language, Promise<TreeSitter>>();

const treeSitterFor = (language: Language, grammar: Grammar): Promise<TreeSitter> => {
  const known = parsers.get(language);

  if (known !== undefined) return known;

  const loading = TreeSitter.init()
    .then(() => TreeSitterLanguage.load(grammar.wasm))
    .then((loaded) => new TreeSitter().setLanguage(loaded));

  parsers.set(language, loading);

  return loading;
};

const isWordText = (child: JSXChild | undefined): boolean =>
  child?.type === "JSXText" && /\S/.test(child.value);

const emptyChildren = (children: readonly JSXChild[]): Span[] =>
  children.flatMap((child, index) => {
    if (child.type !== "JSXExpressionContainer" || child.expression.type !== "JSXEmptyExpression")
      return [];

    if (isWordText(children[index - 1]) && isWordText(children[index + 1])) return [];

    return [{ start: child.start, end: child.end }];
  });

const scriptScan = (path: string, source: string): Scan => {
  const parsed = parseSync(SCRIPT_FILE.test(path) ? path : `${path}.js`, source);

  if (parsed.errors.length > 0) throw new ParseError(parsed.errors[0]?.message ?? "parse error");
  const enclosures: Span[] = [];

  if (/\.[jt]sx$/.test(path)) {
    new Visitor({
      JSXElement: (node) => enclosures.push(...emptyChildren(node.children)),
      JSXFragment: (node) => enclosures.push(...emptyChildren(node.children)),
    }).visit(parsed.program);
  }

  return { comments: parsed.comments.map(({ start, end }) => ({ start, end })), enclosures };
};

const cssScan = (source: string): Scan => {
  const tokens = tokenizer(new postcss.Input(source));
  const comments: Span[] = [];

  while (!tokens.endOfFile()) {
    const [type, , start, end] = tokens.nextToken();

    if (type === "comment" && start !== undefined && end !== undefined)
      comments.push({ start, end: end + 1 });
  }

  return { comments, enclosures: [] };
};

const jsonScan = (source: string): Scan => {
  const scanner = createScanner(source, false);
  const comments: Span[] = [];

  for (let kind = scanner.scan(); kind !== SyntaxKind.EOF; kind = scanner.scan()) {
    if (kind !== SyntaxKind.LineCommentTrivia && kind !== SyntaxKind.BlockCommentTrivia) continue;
    comments.push({
      start: scanner.getTokenOffset(),
      end: scanner.getTokenOffset() + scanner.getTokenLength(),
    });
  }

  return { comments, enclosures: [] };
};

const YAML_UNWRITTEN = new Set(["scalar", "doc-mode", "flow-error-end"]);

const yamlScan = (source: string): Scan => {
  if (parseAllDocuments(source).some((document) => document.errors.length > 0))
    throw new ParseError("YAML syntax error");
  const comments: Span[] = [];
  let offset = 0;
  let inScalar = false;

  for (const lexeme of new Lexer().lex(source)) {
    const type: ReturnType<typeof CST.tokenType> = inScalar ? null : CST.tokenType(lexeme);
    inScalar = type === "scalar";

    if (type === "comment") comments.push({ start: offset, end: offset + lexeme.length });

    if (type === null || !YAML_UNWRITTEN.has(type)) offset += lexeme.length;
  }

  return { comments, enclosures: [] };
};

const shifted = (spans: readonly Span[], offset: number): Span[] =>
  spans.map(({ start, end }) => ({ start: start + offset, end: end + offset }));

const embeddedComments = (element: HtmlNode, source: string): Span[] => {
  const text = element.childNodes?.[0];
  const location = text?.nodeName === "#text" ? text.sourceCodeLocation : undefined;

  if (location === undefined || location === null) return [];
  const body = source.slice(location.startOffset, location.endOffset);

  if (element.nodeName === "style") return shifted(cssScan(body).comments, location.startOffset);
  const type = element.attrs?.find((attribute) => attribute.name === "type")?.value ?? "";

  if (element.nodeName !== "script" || !INLINE_SCRIPT_TYPES.has(type)) return [];

  return shifted(
    scriptScan(type === "module" ? "inline.mjs" : "inline.js", body).comments,
    location.startOffset,
  );
};

const htmlComments = (node: HtmlNode, source: string, comments: Span[]): void => {
  const location = node.sourceCodeLocation;

  if (node.nodeName === "#comment" && location !== undefined && location !== null) {
    comments.push({ start: location.startOffset, end: location.endOffset });

    return;
  }

  comments.push(...embeddedComments(node, source));

  for (const child of [
    ...(node.childNodes ?? []),
    ...(node.content === undefined ? [] : [node.content]),
  ]) {
    htmlComments(child, source, comments);
  }
};

const htmlScan = (source: string): Scan => {
  const comments: Span[] = [];
  htmlComments(parseHtml(source, { sourceCodeLocationInfo: true }), source, comments);

  return { comments, enclosures: [] };
};

const treeComments = (node: Node, types: ReadonlySet<string>, comments: Span[]): void => {
  if (types.has(node.type)) {
    comments.push({ start: node.startIndex, end: node.endIndex });

    return;
  }

  for (const child of node.children) if (child !== null) treeComments(child, types, comments);
};

const treeTokens = (
  node: Node,
  types: ReadonlySet<string>,
  depth: number,
  tokens: TreeToken[],
): void => {
  if (types.has(node.type)) return;

  tokens.push({ type: node.type, depth, text: node.childCount === 0 ? node.text : "" });

  for (const child of node.children)
    if (child !== null) treeTokens(child, types, depth + 1, tokens);
};

const treeSitterRead = async (language: Language, grammar: Grammar, source: string) => {
  const tree = (await treeSitterFor(language, grammar)).parse(source);

  if (tree === null) throw new ParseError("tree-sitter answered no tree");
  const comments: Span[] = [];
  const tokens: TreeToken[] = [];
  treeComments(tree.rootNode, grammar.comments, comments);
  treeTokens(tree.rootNode, grammar.comments, 0, tokens);
  tree.delete();

  return { comments, tokens };
};

const sameTokens = (left: readonly TreeToken[], right: readonly TreeToken[]): boolean =>
  left.length === right.length &&
  left.every(
    (token, index) =>
      right[index]?.type === token.type &&
      right[index]?.depth === token.depth &&
      right[index]?.text === token.text,
  );

const treeSitterStripped = async (
  language: Language,
  grammar: Grammar,
  source: string,
): Promise<Stripped> => {
  const before = await treeSitterRead(language, grammar, source);
  const stripped = stripComments(source, { comments: before.comments, enclosures: [] });

  if (stripped.text === source) return stripped;
  const after = await treeSitterRead(language, grammar, stripped.text);

  if (!sameTokens(before.tokens, after.tokens))
    throw new ParseError("stripping would change the code tree-sitter reads");

  return stripped;
};

export const languageOf = (path: string, source: string): Language | undefined => {
  const byExtension = EXTENSIONS.get(extname(path));

  if (byExtension !== undefined) return byExtension;
  const byName = FILE_NAMES.get(basename(path));

  if (byName !== undefined) return byName;

  if (extname(path) !== "") return undefined;
  const firstLine = source.slice(0, source.indexOf("\n"));

  return SHEBANGS.find(([shebang]) => shebang.test(firstLine))?.[1];
};

const scanOf = (path: string, language: Language, source: string): Scan => {
  if (language === LANGUAGE.CSS) return cssScan(source);

  if (language === LANGUAGE.JSON) return jsonScan(source);

  if (language === LANGUAGE.YAML) return yamlScan(source);

  if (language === LANGUAGE.HTML) return htmlScan(source);

  return scriptScan(path, source);
};

export const strippedSource = async (
  path: string,
  language: Language,
  source: string,
): Promise<Stripped> => {
  const grammar = GRAMMARS.get(language);

  if (grammar !== undefined) return treeSitterStripped(language, grammar, source);

  return stripComments(source, scanOf(path, language, source));
};
