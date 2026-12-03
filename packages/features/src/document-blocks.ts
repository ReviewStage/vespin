import type { Nodes, PhrasingContent, RootContent } from "mdast";
import { keptMarkdownTree } from "./markdown-tree.js";
import { PILL_RUN, type Pill, pillRuns } from "./pill-words.js";
import { TASK_ITEM_BOX } from "./task-item-box.js";

export const BLOCK_KIND = {
  PARAGRAPH: "paragraph",
  HEADING: "heading",
  BULLET_LIST: "bullet-list",
  ORDERED_LIST: "ordered-list",
  TASK_LIST: "task-list",
  QUOTE: "quote",
  CODE: "code",
  RULE: "rule",
  LOCKED: "locked",
} as const;

export const LOCKED_KIND = {
  TABLE: "table",
  DIAGRAM: "diagram",
  HTML: "html",
  OTHER: "other",
} as const;

export type LockedKind = (typeof LOCKED_KIND)[keyof typeof LOCKED_KIND];

export const INLINE_MARK = {
  STRONG: "strong",
  EMPHASIS: "emphasis",
  STRIKE: "strike",
  CODE: "code",
} as const;

export type InlineMark = (typeof INLINE_MARK)[keyof typeof INLINE_MARK];

export const INLINE_RUN = {
  WORDS: "words",
  PILL: "pill",
  RAW: "raw",
} as const;

export type InlineRun =
  | {
      readonly kind: typeof INLINE_RUN.WORDS;
      readonly text: string;
      readonly marks: readonly InlineMark[];
      readonly link?: string | undefined;
    }
  | { readonly kind: typeof INLINE_RUN.PILL; readonly pill: Pill }
  | { readonly kind: typeof INLINE_RUN.RAW; readonly source: string };

export const LIST_MARKER = {
  BULLET: "bullet",
  ORDERED: "ordered",
  TASK: "task",
} as const;

export type ListMarker = (typeof LIST_MARKER)[keyof typeof LIST_MARKER];

export interface BlockLine {
  readonly runs: readonly InlineRun[];
  readonly checked?: boolean | undefined;
  readonly depth?: number | undefined;
  readonly marker?: ListMarker | undefined;
}

export type BlockContent =
  | {
      readonly kind:
        | typeof BLOCK_KIND.PARAGRAPH
        | typeof BLOCK_KIND.BULLET_LIST
        | typeof BLOCK_KIND.TASK_LIST
        | typeof BLOCK_KIND.QUOTE
        | typeof BLOCK_KIND.RULE;
      readonly lines: readonly BlockLine[];
    }
  | {
      readonly kind: typeof BLOCK_KIND.HEADING;
      readonly level: number;
      readonly lines: readonly BlockLine[];
    }
  | {
      readonly kind: typeof BLOCK_KIND.ORDERED_LIST;
      readonly start: number;
      readonly lines: readonly BlockLine[];
    }
  | {
      readonly kind: typeof BLOCK_KIND.CODE;
      readonly language: string;
      readonly lines: readonly BlockLine[];
    }
  | {
      readonly kind: typeof BLOCK_KIND.LOCKED;
      readonly locked: LockedKind;
      readonly lines: readonly BlockLine[];
    };

export type DocumentBlock = BlockContent & { readonly source: string };

export type EditedBlock = BlockContent & { readonly from?: number | undefined };

const BLOCK_GAP = "\n\n";

const DIAGRAM_LANGUAGE = "mermaid";

const CRLF = "\r\n";

const ESCAPED = /[\\`*[\]~<]/gu;

const EDGE_UNDERSCORE = /(?<![\p{L}\p{N}])_|_(?![\p{L}\p{N}])/gu;

const LINE_START_MARK = /^(#{1,6}\s|>|[-+]\s|\d{1,9}[.)]\s|-{3,}\s*$)/u;

const MARK_ORDER: readonly InlineMark[] = [
  INLINE_MARK.STRIKE,
  INLINE_MARK.STRONG,
  INLINE_MARK.EMPHASIS,
  INLINE_MARK.CODE,
];

const MARK_FENCE: Readonly<Record<Exclude<InlineMark, typeof INLINE_MARK.CODE>, string>> = {
  [INLINE_MARK.STRIKE]: "~~",
  [INLINE_MARK.STRONG]: "**",
  [INLINE_MARK.EMPHASIS]: "_",
};

function placeOf(node: Nodes): { readonly start: number; readonly end: number } | undefined {
  const start = node.position?.start.offset;
  const end = node.position?.end.offset;

  if (start === undefined || end === undefined) return undefined;

  return { start, end };
}

function phrasingRuns(
  markdown: string,
  nodes: readonly PhrasingContent[],
  marks: readonly InlineMark[],
  link: string | undefined,
  files: ReadonlySet<string>,
): InlineRun[] | undefined {
  const runs: InlineRun[] = [];

  for (const node of nodes) {
    const read = phrasingRun(markdown, node, marks, link, files);

    if (read === undefined) return undefined;
    runs.push(...read);
  }

  return runs;
}

function phrasingRun(
  markdown: string,
  node: PhrasingContent,
  marks: readonly InlineMark[],
  link: string | undefined,
  files: ReadonlySet<string>,
): readonly InlineRun[] | undefined {
  const words = (text: string, more: readonly InlineMark[] = []): InlineRun => {
    const run = { kind: INLINE_RUN.WORDS, text, marks: [...marks, ...more] } as const;

    if (link === undefined) return run;

    return { ...run, link };
  };

  switch (node.type) {
    case "text":
      return wordsWithPills(markdown, node, marks, link, files) ?? [words(node.value)];
    case "inlineCode":
      return [words(node.value, [INLINE_MARK.CODE])];
    case "strong":
      return phrasingRuns(markdown, node.children, [...marks, INLINE_MARK.STRONG], link, files);
    case "emphasis":
      return phrasingRuns(markdown, node.children, [...marks, INLINE_MARK.EMPHASIS], link, files);
    case "delete":
      return phrasingRuns(markdown, node.children, [...marks, INLINE_MARK.STRIKE], link, files);
    case "link":
      return linkRuns(markdown, node, marks, files);
    case "image":
    case "break": {
      const place = placeOf(node);

      return place === undefined
        ? undefined
        : [{ kind: INLINE_RUN.RAW, source: markdown.slice(place.start, place.end) }];
    }

    default:
      return undefined;
  }
}

function wordsWithPills(
  markdown: string,
  node: PhrasingContent,
  marks: readonly InlineMark[],
  link: string | undefined,
  files: ReadonlySet<string>,
): readonly InlineRun[] | undefined {
  const place = placeOf(node);

  if (place === undefined || files.size === 0 || link !== undefined) return undefined;
  const read = pillRuns(markdown.slice(place.start, place.end), files);

  if (!read.some((run) => run.kind === PILL_RUN.PILL)) return undefined;

  return read.map((run) =>
    run.kind === PILL_RUN.PILL
      ? { kind: INLINE_RUN.PILL, pill: run.pill }
      : { kind: INLINE_RUN.WORDS, text: run.text, marks: [...marks] },
  );
}

function linkRuns(
  markdown: string,
  node: PhrasingContent & { readonly type: "link" },
  marks: readonly InlineMark[],
  files: ReadonlySet<string>,
): readonly InlineRun[] | undefined {
  const place = placeOf(node);

  if (place === undefined || (node.title ?? null) !== null) return undefined;
  const read = pillRuns(markdown.slice(place.start, place.end), files);
  const [only] = read;

  if (read.length === 1 && only?.kind === PILL_RUN.PILL) {
    return [{ kind: INLINE_RUN.PILL, pill: only.pill }];
  }

  return phrasingRuns(markdown, node.children, marks, node.url, files);
}

function paragraphLines(
  markdown: string,
  nodes: readonly RootContent[],
  files: ReadonlySet<string>,
): BlockLine[] | undefined {
  const lines: BlockLine[] = [];

  for (const node of nodes) {
    if (node.type !== "paragraph") return undefined;
    const runs = phrasingRuns(markdown, node.children, [], undefined, files);

    if (runs === undefined) return undefined;
    lines.push({ runs });
  }

  return lines;
}

function locked(source: string, kind: LockedKind): BlockContent {
  return {
    kind: BLOCK_KIND.LOCKED,
    locked: kind,
    lines: [{ runs: [{ kind: INLINE_RUN.RAW, source }] }],
  };
}

const EMPTY_TASK = new RegExp(`^${TASK_ITEM_BOX.source}$`, "u");

function itemChecked(
  markdown: string,
  item: RootContent & { readonly type: "listItem" },
): boolean | undefined {
  if (item.checked !== null && item.checked !== undefined) return item.checked;
  const [paragraph, ...rest] = item.children;
  const start = paragraph?.position?.start.offset;
  const end = paragraph?.position?.end.offset;

  if (
    rest.length > 0 ||
    paragraph?.type !== "paragraph" ||
    start === undefined ||
    end === undefined
  )
    return undefined;
  const box = EMPTY_TASK.exec(markdown.slice(start, end).trim());

  return box === null ? undefined : box[1]?.toLowerCase() === "x";
}

function listLines(
  markdown: string,
  node: RootContent & { readonly type: "list" },
  files: ReadonlySet<string>,
  depth: number,
): BlockLine[] | undefined {
  const lines: BlockLine[] = [];
  const checks = node.children.map((item) => itemChecked(markdown, item));
  const task = checks.some((checked) => checked !== undefined);

  if (node.ordered === true && (task || (depth > 0 && (node.start ?? 1) !== 1))) return undefined;

  for (const [index, item] of node.children.entries()) {
    const checked = checks[index];
    const [paragraph, ...nested] = item.children;
    const lists = nested.flatMap((child) => (child.type === "list" ? [child] : []));

    if (lists.length < nested.length || paragraph?.type === "list") return undefined;

    const empty = (item.checked === null || item.checked === undefined) && checked !== undefined;

    const [read] =
      paragraph === undefined || empty
        ? [{ runs: [] }]
        : (paragraphLines(markdown, [paragraph], files) ?? []);

    if (read === undefined) return undefined;

    const boxed = (depth === 0 ? task : checked !== undefined)
      ? { ...read, checked: checked === true }
      : read;

    const marker =
      node.ordered === true
        ? LIST_MARKER.ORDERED
        : checked === undefined
          ? LIST_MARKER.BULLET
          : LIST_MARKER.TASK;

    lines.push(depth === 0 ? boxed : { ...boxed, depth, marker });

    for (const list of lists) {
      const inner = listLines(markdown, list, files, depth + 1);

      if (inner === undefined) return undefined;
      lines.push(...inner);
    }
  }

  return lines;
}

function listContent(
  markdown: string,
  node: RootContent & { readonly type: "list" },
  files: ReadonlySet<string>,
): BlockContent | undefined {
  const lines = listLines(markdown, node, files, 0);

  if (lines === undefined) return undefined;

  if (node.ordered === true)
    return { kind: BLOCK_KIND.ORDERED_LIST, start: node.start ?? 1, lines };

  const task = node.children.some((item) => itemChecked(markdown, item) !== undefined);

  return { kind: task ? BLOCK_KIND.TASK_LIST : BLOCK_KIND.BULLET_LIST, lines };
}

function blockContent(
  markdown: string,
  node: RootContent,
  source: string,
  files: ReadonlySet<string>,
): BlockContent {
  const lines = (nodes: readonly RootContent[]) => paragraphLines(markdown, nodes, files);

  switch (node.type) {
    case "paragraph": {
      const read = lines([node]);

      return read === undefined
        ? locked(source, LOCKED_KIND.OTHER)
        : { kind: BLOCK_KIND.PARAGRAPH, lines: read };
    }

    case "heading": {
      const runs = phrasingRuns(markdown, node.children, [], undefined, files);

      return runs === undefined
        ? locked(source, LOCKED_KIND.OTHER)
        : { kind: BLOCK_KIND.HEADING, level: node.depth, lines: [{ runs }] };
    }

    case "list":
      return listContent(markdown, node, files) ?? locked(source, LOCKED_KIND.OTHER);
    case "blockquote": {
      const read = lines(node.children);
      const alert = /^\s*>\s*\[!\w+\]/u.test(source);

      return read === undefined || alert
        ? locked(source, LOCKED_KIND.OTHER)
        : { kind: BLOCK_KIND.QUOTE, lines: read };
    }

    case "code":
      return node.lang === DIAGRAM_LANGUAGE
        ? locked(source, LOCKED_KIND.DIAGRAM)
        : {
            kind: BLOCK_KIND.CODE,
            language: node.lang ?? "",
            lines: [{ runs: [{ kind: INLINE_RUN.WORDS, text: node.value, marks: [] }] }],
          };
    case "thematicBreak":
      return { kind: BLOCK_KIND.RULE, lines: [] };
    case "table":
      return locked(source, LOCKED_KIND.TABLE);
    case "html":
      return locked(source, LOCKED_KIND.HTML);
    default:
      return locked(source, LOCKED_KIND.OTHER);
  }
}

export function documentBlocks(
  markdown: string,
  files: ReadonlySet<string> = new Set(),
): readonly DocumentBlock[] {
  const nodes = keptMarkdownTree(markdown).children.flatMap((node) => {
    const place = placeOf(node);

    return place === undefined ? [] : [{ node, ...place }];
  });

  return nodes.map(({ node }, index) => {
    const start = index === 0 ? 0 : (nodes[index]?.start ?? 0);
    const end = nodes[index + 1]?.start ?? markdown.length;
    const source = markdown.slice(start, end);

    return { ...blockContent(markdown, node, source.trimEnd(), files), source };
  });
}

const CONTENT_KEYS = new WeakMap<DocumentBlock | EditedBlock, string>();

function contentKey(block: DocumentBlock | EditedBlock): string {
  const kept = CONTENT_KEYS.get(block);

  if (kept !== undefined) return kept;
  const key = JSON.stringify({ ...block, source: undefined, from: undefined });
  CONTENT_KEYS.set(block, key);

  return key;
}

function escaped(text: string): string {
  return text
    .replace(ESCAPED, (character) => `\\${character}`)
    .replace(EDGE_UNDERSCORE, "\\_")
    .split("\n")
    .map((line) => (LINE_START_MARK.test(line) ? `\\${line}` : line))
    .join("\n");
}

function codeSpan(text: string): string {
  const longest = Math.max(0, ...(text.match(/`+/gu) ?? []).map((run) => run.length));
  const fence = "`".repeat(longest + 1);
  const pad = text.startsWith("`") || text.endsWith("`") ? " " : "";

  return `${fence}${pad}${text}${pad}${fence}`;
}

function bareRun(run: InlineRun, code: boolean): string {
  if (run.kind === INLINE_RUN.PILL) return run.pill.markdown;

  if (run.kind === INLINE_RUN.RAW) return run.source;

  return code ? codeSpan(run.text) : escaped(run.text);
}

function markedRuns(runs: readonly InlineRun[], depth: number): string {
  const mark = MARK_ORDER[depth];

  if (mark === undefined) {
    return runs
      .map((run) =>
        bareRun(run, run.kind === INLINE_RUN.WORDS && run.marks.includes(INLINE_MARK.CODE)),
      )
      .join("");
  }

  const has = (run: InlineRun) => run.kind === INLINE_RUN.WORDS && run.marks.includes(mark);
  const groups: InlineRun[][] = [];

  for (const run of runs) {
    const last = groups.at(-1);
    const first = last?.[0];

    if (last !== undefined && first !== undefined && has(first) === has(run)) last.push(run);
    else groups.push([run]);
  }

  return groups
    .map((group) => {
      const inner = markedRuns(group, depth + 1);
      const first = group[0];

      if (first === undefined || !has(first) || mark === INLINE_MARK.CODE) return inner;
      const core = inner.trim();

      if (core === "") return inner;
      const lead = inner.slice(0, inner.length - inner.trimStart().length);
      const trail = inner.slice(inner.trimEnd().length);

      return `${lead}${MARK_FENCE[mark]}${core}${MARK_FENCE[mark]}${trail}`;
    })
    .join("");
}

function printRuns(runs: readonly InlineRun[]): string {
  const groups: InlineRun[][] = [];
  const linkOf = (run: InlineRun) => (run.kind === INLINE_RUN.WORDS ? run.link : undefined);

  for (const run of runs) {
    const last = groups.at(-1);
    const first = last?.[0];

    if (last !== undefined && first !== undefined && linkOf(first) === linkOf(run)) last.push(run);
    else groups.push([run]);
  }

  return groups
    .map((group) => {
      const first = group[0];
      const link = first === undefined ? undefined : linkOf(first);
      const inner = markedRuns(group, 0);

      return link === undefined ? inner : `[${inner}](${link})`;
    })
    .join("");
}

function topMarker(kind: BlockContent["kind"]): ListMarker {
  if (kind === BLOCK_KIND.ORDERED_LIST) return LIST_MARKER.ORDERED;

  return kind === BLOCK_KIND.TASK_LIST ? LIST_MARKER.TASK : LIST_MARKER.BULLET;
}

function printList(block: BlockContent, printed: readonly string[]): string {
  const top = topMarker(block.kind);
  const first = block.kind === BLOCK_KIND.ORDERED_LIST ? block.start : 1;
  const columns: number[] = [];
  const markers: ListMarker[] = [];
  const numbers: number[] = [];

  return block.lines
    .map((line, index) => {
      const depth = Math.min(line.depth ?? 0, columns.length);
      const marker = depth === 0 ? top : (line.marker ?? LIST_MARKER.BULLET);
      const lead = depth === 0 ? 0 : (columns[depth - 1] ?? 0);
      const number = markers[depth] === marker ? (numbers[depth] ?? 1) : depth === 0 ? first : 1;

      const mark =
        marker === LIST_MARKER.ORDERED
          ? `${number}. `
          : marker === LIST_MARKER.TASK
            ? `- [${line.checked === true ? "x" : " "}] `
            : "- ";

      columns.length = depth;
      markers.length = depth;
      numbers.length = depth;
      columns.push(lead + (marker === LIST_MARKER.TASK ? 2 : mark.length));
      markers.push(marker);
      numbers.push(number + 1);

      return `${" ".repeat(lead)}${mark}${printed[index] ?? ""}`;
    })
    .join("\n");
}

function printCode(language: string, text: string): string {
  const longest = Math.max(2, ...(text.match(/`+/gu) ?? []).map((run) => run.length));
  const fence = "`".repeat(longest + 1);

  return `${fence}${language}\n${text}\n${fence}`;
}

function printBlock(block: BlockContent): string {
  const lines = block.lines.map((line) => printRuns(line.runs));

  switch (block.kind) {
    case BLOCK_KIND.PARAGRAPH:
      return lines.join(BLOCK_GAP);
    case BLOCK_KIND.HEADING:
      return `${"#".repeat(Math.min(Math.max(block.level, 1), 6))} ${lines.join(" ")}`;
    case BLOCK_KIND.BULLET_LIST:
    case BLOCK_KIND.ORDERED_LIST:
    case BLOCK_KIND.TASK_LIST:
      return printList(block, lines);
    case BLOCK_KIND.QUOTE:
      return lines
        .map((line) =>
          line
            .split("\n")
            .map((part) => `> ${part}`)
            .join("\n"),
        )
        .join("\n>\n");
    case BLOCK_KIND.CODE:
      return printCode(
        block.language,
        block.lines
          .flatMap((line) =>
            line.runs.map((run) => (run.kind === INLINE_RUN.WORDS ? run.text : "")),
          )
          .join(""),
      );
    case BLOCK_KIND.RULE:
      return "---";
    case BLOCK_KIND.LOCKED:
      return block.lines.flatMap((line) => line.runs.map((run) => bareRun(run, false))).join("");
  }
}

export function writtenPieces(
  markdown: string,
  edited: readonly EditedBlock[],
  files: ReadonlySet<string> = new Set(),
  read: readonly DocumentBlock[] = documentBlocks(markdown, files),
): readonly string[] {
  const ending = markdown.includes(CRLF) ? CRLF : "\n";
  const close = markdown.slice(markdown.trimEnd().length);

  return edited.map((block, index) => {
    const original = block.from === undefined ? undefined : read[block.from];
    const last = index === edited.length - 1;

    if (original !== undefined && contentKey(original) === contentKey(block)) {
      const ended = block.from === read.length - 1;

      if (ended === last) return original.source;

      return original.source.trimEnd() + (last ? close : BLOCK_GAP.replaceAll("\n", ending));
    }

    const printed = printBlock(block) + (last ? close.replaceAll(CRLF, "\n") : BLOCK_GAP);

    return ending === CRLF ? printed.replaceAll("\n", CRLF) : printed;
  });
}

export function writtenDocument(
  markdown: string,
  edited: readonly EditedBlock[],
  files: ReadonlySet<string> = new Set(),
  read: readonly DocumentBlock[] = documentBlocks(markdown, files),
): string {
  return writtenPieces(markdown, edited, files, read).join("");
}
