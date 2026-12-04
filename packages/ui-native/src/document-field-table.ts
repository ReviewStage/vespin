import type { NativeTable, NativeTableRun } from "./document-field-native.js";
import {
  LINK_TARGET,
  type LinkTarget,
  MARKDOWN_BLOCK,
  MARKDOWN_RUN,
  type MarkdownReading,
  type MarkdownRun,
  markdownBlocks,
} from "./markdown-model.js";

const CELL_MARK = {
  STRONG: "strong",
  EMPHASIS: "emphasis",
  STRIKE: "strike",
  CODE: "code",
} as const;

function addressOf(target: LinkTarget): string | undefined {
  return target.kind === LINK_TARGET.NONE ? undefined : target.href;
}

function cellRuns(run: MarkdownRun, link: string | undefined): readonly NativeTableRun[] {
  switch (run.kind) {
    case MARKDOWN_RUN.WORDS: {
      const marks = [
        ...(run.strong ? [CELL_MARK.STRONG] : []),
        ...(run.emphasis ? [CELL_MARK.EMPHASIS] : []),
        ...(run.struck ? [CELL_MARK.STRIKE] : []),
      ];

      return [{ text: run.text, marks, link }];
    }

    case MARKDOWN_RUN.CODE:
      return [{ text: run.text, marks: [CELL_MARK.CODE], link }];
    case MARKDOWN_RUN.LINK:
      return run.runs.flatMap((inner) => cellRuns(inner, addressOf(run.target)));

    case MARKDOWN_RUN.CHIP:
      return [{ text: run.chip.name, marks: [], link: addressOf(run.chip.target) ?? link }];
    case MARKDOWN_RUN.SUGGESTION:
      return [
        { text: run.suggestion.words, marks: [], link: addressOf(run.suggestion.target) ?? link },
      ];
    case MARKDOWN_RUN.PICTURE:
      return [{ text: run.name, marks: [], link }];
    case MARKDOWN_RUN.BREAK:
      return [{ text: "\n", marks: [], link }];
  }
}

export function fieldTable(source: string, reading: MarkdownReading): NativeTable | undefined {
  const table = markdownBlocks(source, reading).find(
    (block) => block.kind === MARKDOWN_BLOCK.TABLE,
  );

  if (table?.kind !== MARKDOWN_BLOCK.TABLE) return undefined;

  return {
    source,
    align: table.align,
    rows: table.rows.map((row) => ({
      cells: row.map((cell) => ({ runs: cell.flatMap((run) => cellRuns(run, undefined)) })),
    })),
  };
}
