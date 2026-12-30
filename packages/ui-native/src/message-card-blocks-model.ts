import { linkedMessageOf, MESSAGE_PREVIEW_BOUNDS } from "@repo/features/message-preview-wire";
import {
  LINK_TARGET,
  lineLinkCard,
  MARKDOWN_BLOCK,
  MARKDOWN_RUN,
  type MarkdownBlock,
  type MarkdownChip,
  type MarkdownRun,
} from "./markdown-model.js";

const LINE_END = /\r?\n/u;

interface MessageLink {
  readonly target: string;
  readonly chip: MarkdownChip;
}

interface CardBudget {
  left: number;
}

function messageLinkOf(run: MarkdownRun): MessageLink | undefined {
  if (run.kind !== MARKDOWN_RUN.CHIP || run.chip.target.kind === LINK_TARGET.NONE) return undefined;
  const target = run.chip.target.href;

  return linkedMessageOf(target) === undefined ? undefined : { target, chip: run.chip };
}

function linksIn(runs: readonly MarkdownRun[]): readonly MessageLink[] {
  return runs.flatMap((run) => messageLinkOf(run) ?? []);
}

function blank(run: MarkdownRun): boolean {
  return (
    run.kind === MARKDOWN_RUN.BREAK || (run.kind === MARKDOWN_RUN.WORDS && run.text.trim() === "")
  );
}

function linesOf(runs: readonly MarkdownRun[]): readonly (readonly MarkdownRun[])[] {
  let line: MarkdownRun[] = [];
  const lines = [line];

  const startLine = () => {
    line = [];
    lines.push(line);
  };

  for (const run of runs) {
    if (run.kind === MARKDOWN_RUN.BREAK) startLine();
    else if (run.kind === MARKDOWN_RUN.WORDS) {
      for (const [at, text] of run.text.split(LINE_END).entries()) {
        if (at > 0) startLine();

        if (text !== "") line.push({ ...run, text });
      }
    } else line.push(run);
  }

  return lines;
}

function loneLink(line: readonly MarkdownRun[]): MessageLink | undefined {
  const [only, ...more] = line.filter((run) => !blank(run));

  return only === undefined || more.length > 0 ? undefined : messageLinkOf(only);
}

function cardBlock(
  target: string,
  alone: MarkdownChip | undefined,
  wholeParagraph: boolean,
): MarkdownBlock {
  return { kind: MARKDOWN_BLOCK.MESSAGE, target, alone, wholeParagraph };
}

function paragraphCarded(
  block: Extract<MarkdownBlock, { kind: typeof MARKDOWN_BLOCK.PARAGRAPH }>,
  budget: CardBudget,
): readonly MarkdownBlock[] {
  const found = new Set(linksIn(block.runs).map(({ target }) => target));

  if (found.size === 0) return [block];
  const targets = new Set([...found].slice(0, budget.left));
  budget.left -= targets.size;

  const lines = linesOf(block.runs).map((runs) => ({ runs, lone: loneLink(runs) }));
  const lone = new Set(lines.map((line) => line.lone?.target));

  const withCards = (words: MarkdownBlock, runs: readonly MarkdownRun[]) => [
    words,
    ...linksIn(runs).flatMap(({ target }) =>
      !lone.has(target) && targets.delete(target) ? [cardBlock(target, undefined, false)] : [],
    ),
  ];

  if (!lines.some((line) => line.lone !== undefined && targets.has(line.lone.target))) {
    return withCards(block, block.runs);
  }

  const wholeParagraph = lineLinkCard(block.runs) !== undefined;
  const blocks: MarkdownBlock[] = [];
  let prose: MarkdownRun[] = [];

  const endProse = () => {
    if (!prose.every(blank)) {
      blocks.push(...withCards({ kind: MARKDOWN_BLOCK.PARAGRAPH, runs: prose }, prose));
    }

    prose = [];
  };

  for (const { runs, lone: link } of lines) {
    if (link !== undefined && targets.delete(link.target)) {
      endProse();
      blocks.push(cardBlock(link.target, link.chip, wholeParagraph));
    } else {
      if (prose.length > 0) prose.push({ kind: MARKDOWN_RUN.BREAK });
      prose.push(...runs);
    }
  }

  endProse();

  return blocks;
}

function carded(blocks: readonly MarkdownBlock[], budget: CardBudget): readonly MarkdownBlock[] {
  return blocks.flatMap((block): readonly MarkdownBlock[] => {
    switch (block.kind) {
      case MARKDOWN_BLOCK.PARAGRAPH:
        return paragraphCarded(block, budget);
      case MARKDOWN_BLOCK.QUOTE:
        return [{ ...block, blocks: carded(block.blocks, budget) }];
      case MARKDOWN_BLOCK.LIST:
        return [
          {
            ...block,
            items: block.items.map((item) => ({ ...item, blocks: carded(item.blocks, budget) })),
          },
        ];
      default:
        return [block];
    }
  });
}

export function messageCardBlocks(blocks: readonly MarkdownBlock[]): readonly MarkdownBlock[] {
  return carded(blocks, { left: MESSAGE_PREVIEW_BOUNDS.MAX_CARDS });
}
