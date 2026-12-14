import type { CodeRow } from "@repo/features/code-fence";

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

function padLine(line: number | undefined, digits: number): string {
  return line === undefined ? " ".repeat(digits) : String(line).padStart(digits, " ");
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
