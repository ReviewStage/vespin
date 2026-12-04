import {
  BLOCK_KIND,
  type BlockContent,
  type BlockLine,
  type DocumentBlock,
  type EditedBlock,
  INLINE_RUN,
  LIST_MARKER,
  type ListMarker,
  LOCKED_KIND,
  type LockedKind,
} from "@repo/features/document-blocks";

export interface FieldLine {
  readonly block: number;
  readonly kind: BlockContent["kind"];
  readonly level?: number | undefined;
  readonly start?: number | undefined;
  readonly language?: string | undefined;
  readonly locked?: LockedKind | undefined;
  readonly checked?: boolean | undefined;
  readonly depth?: number | undefined;
  readonly marker?: ListMarker | undefined;
  readonly from?: number | undefined;
  readonly runs: BlockLine["runs"];
}

const ONE_LINE_KINDS: ReadonlySet<BlockContent["kind"]> = new Set([
  BLOCK_KIND.PARAGRAPH,
  BLOCK_KIND.HEADING,
  BLOCK_KIND.RULE,
  BLOCK_KIND.LOCKED,
]);

const RULE_LINE: BlockLine = { runs: [] };

function blockFacts(
  block: BlockContent,
): Omit<FieldLine, "block" | "from" | "runs" | "checked" | "depth" | "marker"> {
  switch (block.kind) {
    case BLOCK_KIND.HEADING:
      return { kind: block.kind, level: block.level };
    case BLOCK_KIND.ORDERED_LIST:
      return { kind: block.kind, start: block.start };
    case BLOCK_KIND.CODE:
      return { kind: block.kind, language: block.language };
    case BLOCK_KIND.LOCKED:
      return { kind: block.kind, locked: block.locked };
    default:
      return { kind: block.kind };
  }
}

function codeLines(block: BlockContent): readonly BlockLine[] {
  const text = block.lines
    .flatMap((line) => line.runs.map((run) => (run.kind === INLINE_RUN.WORDS ? run.text : "")))
    .join("");

  return text.split("\n").map((line) => ({
    runs: line === "" ? [] : [{ kind: INLINE_RUN.WORDS, text: line, marks: [] }],
  }));
}

function blockLines(
  block: BlockContent,
  key: number,
  from: number | undefined,
): readonly FieldLine[] {
  const facts = blockFacts(block);

  const lines =
    block.kind === BLOCK_KIND.CODE
      ? codeLines(block)
      : block.kind === BLOCK_KIND.RULE
        ? [RULE_LINE]
        : block.lines;

  return lines.map((line): FieldLine => {
    const laid: FieldLine = { ...facts, block: key, from, runs: line.runs };

    const nested =
      line.depth === undefined ? laid : { ...laid, depth: line.depth, marker: line.marker };

    if (line.checked === undefined) return nested;

    return { ...nested, checked: line.checked };
  });
}

export function fieldLines(blocks: readonly DocumentBlock[]): readonly FieldLine[] {
  return blocks.flatMap((block, index) => blockLines(block, index, index));
}

export function editedLines(blocks: readonly EditedBlock[]): readonly FieldLine[] {
  return blocks.flatMap((block, index) => blockLines(block, index, block.from));
}

function blockOf(first: FieldLine, lines: readonly BlockLine[]): BlockContent {
  switch (first.kind) {
    case BLOCK_KIND.HEADING:
      return { kind: first.kind, level: first.level ?? 1, lines };
    case BLOCK_KIND.ORDERED_LIST:
      return { kind: first.kind, start: first.start ?? 1, lines };
    case BLOCK_KIND.CODE: {
      const text = lines
        .map((line) =>
          line.runs.map((run) => (run.kind === INLINE_RUN.WORDS ? run.text : "")).join(""),
        )
        .join("\n");

      return {
        kind: first.kind,
        language: first.language ?? "",
        lines: [{ runs: [{ kind: INLINE_RUN.WORDS, text, marks: [] }] }],
      };
    }

    case BLOCK_KIND.LOCKED:
      return { kind: first.kind, locked: first.locked ?? LOCKED_KIND.OTHER, lines };
    case BLOCK_KIND.RULE:
      return { kind: first.kind, lines: [] };
    default:
      return { kind: first.kind, lines };
  }
}

function blockLine(line: FieldLine): BlockLine {
  const depth = line.depth ?? 0;

  const nested: BlockLine =
    depth > 0
      ? { runs: line.runs, depth, marker: line.marker ?? LIST_MARKER.BULLET }
      : { runs: line.runs };

  const task = depth > 0 ? nested.marker === LIST_MARKER.TASK : line.kind === BLOCK_KIND.TASK_LIST;

  return task ? { ...nested, checked: line.checked === true } : nested;
}

export function editedBlocks(lines: readonly FieldLine[]): readonly EditedBlock[] {
  const groups: FieldLine[][] = [];
  let previous: FieldLine | undefined;

  for (const line of lines) {
    const group = groups.at(-1);
    const same = previous !== undefined && previous.block === line.block;

    if (group !== undefined && same && !ONE_LINE_KINDS.has(line.kind)) {
      group.push(line);
    } else if (same) {
      groups.push([{ ...line, kind: BLOCK_KIND.PARAGRAPH, from: undefined }]);
    } else {
      groups.push([line]);
    }

    previous = line;
  }

  return groups.flatMap((group) => {
    const [first] = group;

    if (first === undefined) return [];
    const block = blockOf(first, group.map(blockLine));

    return [first.from === undefined ? block : { ...block, from: first.from }];
  });
}
