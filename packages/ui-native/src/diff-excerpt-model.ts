import { CODE_ROW, type CodeRow } from "@repo/features/code-fence";

export interface ExcerptRow {
  readonly kind: CodeRow;
  readonly text: string;
  readonly lit: boolean;
  readonly oldLine?: number | undefined;
  readonly newLine?: number | undefined;
}

export interface ExcerptGutter {
  readonly digits: number;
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
  if (row.kind === CODE_ROW.ADDED) {
    return row.newLine === undefined
      ? `${ROW_HEARD[CODE_ROW.ADDED]}, ${row.text}`
      : `${ROW_HEARD[CODE_ROW.ADDED]}, ${row.newLine} ${row.text}`;
  }

  if (row.kind === CODE_ROW.REMOVED) {
    return row.oldLine === undefined
      ? `${ROW_HEARD[CODE_ROW.REMOVED]}, ${row.text}`
      : `${ROW_HEARD[CODE_ROW.REMOVED]}, ${row.oldLine} ${row.text}`;
  }

  const numbers = [row.oldLine, row.newLine].filter((line) => line !== undefined);

  return numbers.length === 0 ? row.text : `${numbers.join(" ")} ${row.text}`;
}

export function excerptGutter(
  rows: readonly Pick<ExcerptRow, "oldLine" | "newLine">[],
): ExcerptGutter | undefined {
  let highest = 0;
  let hasLine = false;

  for (const row of rows) {
    if (row.oldLine !== undefined) {
      hasLine = true;
      highest = Math.max(highest, row.oldLine);
    }

    if (row.newLine !== undefined) {
      hasLine = true;
      highest = Math.max(highest, row.newLine);
    }
  }

  if (!hasLine) return undefined;
  const digits = Math.max(String(highest).length, 1);

  return {
    digits,
    rows: rows.map((row) => `${padLine(row.oldLine, digits)}  ${padLine(row.newLine, digits)}`),
  };
}
