const PLAIN_LANGUAGE = "text";

const LANGUAGE_NAMES: ReadonlyMap<string, string> = new Map([
  ["ts", "TypeScript"],
  ["tsx", "TypeScript"],
  ["js", "JavaScript"],
  ["jsx", "JavaScript"],
  ["py", "Python"],
  ["sh", "Shell"],
  ["bash", "Shell"],
  ["zsh", "Shell"],
  ["rb", "Ruby"],
  ["rs", "Rust"],
  ["go", "Go"],
  ["json", "JSON"],
  ["yaml", "YAML"],
  ["yml", "YAML"],
  ["css", "CSS"],
  ["html", "HTML"],
  ["sql", "SQL"],
  ["md", "Markdown"],
  ["diff", "Diff"],
]);

const LANGUAGE_EXTENSION: ReadonlyMap<string, string> = new Map([
  ["typescript", "ts"],
  ["javascript", "js"],
  ["python", "py"],
  ["rust", "rs"],
  ["shell", "sh"],
  ["ruby", "rb"],
  ["markdown", "md"],
]);

type CodeLanguageResult = {
  readonly id: string;
  readonly extension: string;
  readonly name: string | undefined;
};

export function codeLanguage(language: string): CodeLanguageResult {
  const id = language.toLowerCase();
  const extension = LANGUAGE_EXTENSION.get(id) ?? id;

  return { id, extension, name: LANGUAGE_NAMES.get(extension) };
}

export function codeTitle(language: string): string {
  const { id, name } = codeLanguage(language);

  return name ?? (id === "" ? PLAIN_LANGUAGE : id);
}

export interface CodeLanguageChoice {
  readonly id: string;
  readonly name: string;
}

const PLAIN_CHOICE_NAME = "Plain text";

export const CODE_LANGUAGE_CHOICES: readonly CodeLanguageChoice[] = [
  { id: "", name: PLAIN_CHOICE_NAME },
  ...[...LANGUAGE_NAMES].flatMap(([id, name], at, all) =>
    all.findIndex(([, first]) => first === name) === at ? [{ id, name }] : [],
  ),
];

export function codeLanguageChoice(language: string): CodeLanguageChoice | undefined {
  const { id, name } = codeLanguage(language);

  if (id === "") return CODE_LANGUAGE_CHOICES[0];

  return CODE_LANGUAGE_CHOICES.find((choice) => choice.id !== "" && choice.name === name);
}

export const SUGGESTION_LANGUAGE = "suggestion";

export const SUGGESTED_CHANGE_LANGUAGE = "suggested-change";

export const DIFF_LANGUAGE = "diff";

const SUGGESTION_TITLE = "Suggested change";

const DIFF_HEADER = /^(?:---|\+\+\+)(?:\s|$)/u;

export const CODE_ROW = {
  ADDED: "added",
  REMOVED: "removed",
  CONTEXT: "context",
} as const;

export type CodeRow = (typeof CODE_ROW)[keyof typeof CODE_ROW];

export interface FenceRow {
  readonly kind: CodeRow;
  readonly text: string;
}

export function suggests(language: string): boolean {
  return language === SUGGESTION_LANGUAGE || language === SUGGESTED_CHANGE_LANGUAGE;
}

export function fenceTitle(language: string): string {
  return suggests(language) ? SUGGESTION_TITLE : codeTitle(language);
}

function diffRow(text: string): FenceRow {
  if (DIFF_HEADER.test(text)) return { kind: CODE_ROW.CONTEXT, text };

  if (text.startsWith("-")) return { kind: CODE_ROW.REMOVED, text };

  return { kind: text.startsWith("+") ? CODE_ROW.ADDED : CODE_ROW.CONTEXT, text };
}

export function fenceRows(language: string, code: string): readonly FenceRow[] | undefined {
  const lines = code.split("\n");

  if (language === SUGGESTION_LANGUAGE)
    return lines.map((text) => ({ kind: CODE_ROW.ADDED, text }));

  if (language === SUGGESTED_CHANGE_LANGUAGE) {
    return lines.map((line) => ({
      kind: line.startsWith("-") ? CODE_ROW.REMOVED : CODE_ROW.ADDED,
      text: line.slice(1),
    }));
  }

  return language === DIFF_LANGUAGE ? lines.map(diffRow) : undefined;
}

export function addedText(rows: readonly FenceRow[]): string {
  return rows.flatMap((row) => (row.kind === CODE_ROW.ADDED ? [row.text] : [])).join("\n");
}
