import { CODE_ROW, type CodeRow } from "@repo/features/code-fence";

export interface ExcerptRow {
  readonly kind: CodeRow;
  readonly text: string;
  readonly lit: boolean;
  readonly oldLine?: number | undefined;
  readonly newLine?: number | undefined;
}

export interface ExcerptGutter {
  readonly rows: readonly string[];
}

const ROW_HEARD = {
  [CODE_ROW.ADDED]: "Added",
  [CODE_ROW.REMOVED]: "Removed",
} as const;

function padLine(line: number | undefined, digits: number): string {
  return line === undefined ? " ".repeat(digits) : String(line).padStart(digits, " ");
}

export function excerptRowHeard(row: ExcerptRow): string {
  const numbers =
    row.kind === CODE_ROW.ADDED
      ? [row.newLine]
      : row.kind === CODE_ROW.REMOVED
        ? [row.oldLine]
        : [row.oldLine, row.newLine];

  const words = [...numbers.filter((line) => line !== undefined), row.text].join(" ");

  return row.kind === CODE_ROW.ADDED || row.kind === CODE_ROW.REMOVED
    ? `${ROW_HEARD[row.kind]}, ${words}`
    : words;
}

export function excerptGutter(
  rows: readonly Pick<ExcerptRow, "oldLine" | "newLine">[],
): ExcerptGutter | undefined {
  const lines = rows
    .flatMap((row) => [row.oldLine, row.newLine])
    .filter((line) => line !== undefined);

  if (lines.length === 0) return undefined;
  const digits = String(lines.reduce((most, line) => Math.max(most, line))).length;

  return {
    rows: rows.map((row) => `${padLine(row.oldLine, digits)}  ${padLine(row.newLine, digits)}`),
  };
}
