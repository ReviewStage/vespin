import { type FenceRow, fenceRows, fenceTitle } from "@repo/features/code-fence";
import { dateChipText, dateToday } from "@repo/features/date-mention";
import { type Draft, draftKindOf, readDraft } from "@repo/features/draft-text";
import {
  ENTITY_KIND,
  type Entity,
  type EntityKind,
  entityKindName,
  entityOfDestination,
  entityOfMention,
  entityWordHeard,
} from "@repo/features/entity-kind";
import {
  escapedMarkers,
  fileMarker,
  fileMarkers,
  isPictureName,
  nextPictureName,
  pictureName,
  writtenMarkers,
} from "@repo/features/file-marker";
import { githubAutolinks } from "@repo/features/github-autolinks";
import { INTEGRATION_PROVIDER } from "@repo/features/integration-wire";
import {
  LINK_DESTINATION,
  type LinkDestination,
  linkOf,
  openableLinkOf,
  readLink,
} from "@repo/features/link-grammar";
import { githubPageAsked } from "@repo/features/link-standing-model";
import { type AlertKind, alertMarkerOf } from "@repo/features/markdown-alert";
import { markdownTooDeep } from "@repo/features/markdown-nesting";
import { keptMarkdownTree } from "@repo/features/markdown-tree";
import {
  isBareLink,
  LINK_CHIP,
  linkChipOf,
  MENTION_KIND,
  type Mention,
  mentionChipLabel,
  mentionWrittenTitle,
} from "@repo/features/mention-link";
import { DIAGRAM_LANGUAGE } from "@repo/features/mermaid-diagram";
import { placeChipLook } from "@repo/features/place-chip-model";
import { readReplyButtonLink } from "@repo/features/reply-button-wire";
import { Match } from "effect";
import type {
  Blockquote,
  Code,
  Definition,
  Html,
  ImageReference,
  LinkReference,
  List,
  Nodes,
  Paragraph,
  PhrasingContent,
  RootContent,
  Table,
  Text,
} from "mdast";
import { HTML_TOKEN, type HtmlToken, htmlTokens } from "./html-tokens.js";
import { PROSE_SIZE, ROLE_SIZE } from "./tokens/type.js";

export const MARKDOWN_LOOK = {
  MESSAGE: "message",
  CONVERSATION: "conversation",
  LINE: "line",
  STEPPED_BACK: "stepped-back",
} as const;

export type MarkdownLook = (typeof MARKDOWN_LOOK)[keyof typeof MARKDOWN_LOOK];

export interface ProseType {
  readonly fontSize: number;
  readonly lineHeight?: number;
}

export function proseType(look: MarkdownLook): ProseType {
  switch (look) {
    case MARKDOWN_LOOK.LINE:
      return { fontSize: ROLE_SIZE.ROW_LINE };
    case MARKDOWN_LOOK.STEPPED_BACK:
    case MARKDOWN_LOOK.MESSAGE:
      return { fontSize: PROSE_SIZE };
    case MARKDOWN_LOOK.CONVERSATION:
      return { fontSize: ROLE_SIZE.MESSAGE.SIZE, lineHeight: ROLE_SIZE.MESSAGE.LINE_HEIGHT };
  }
}

export const MARKDOWN_BLOCK = {
  HEADING: "heading",
  PARAGRAPH: "paragraph",
  LIST: "list",
  QUOTE: "quote",
  TABLE: "table",
  CODE: "code",
  DRAFT: "draft",
  DIAGRAM: "diagram",
  RULE: "rule",
  PICTURE: "picture",
  ALERT: "alert",
  DETAILS: "details",
} as const;

export const MARKDOWN_RUN = {
  WORDS: "words",
  CODE: "code",
  LINK: "link",
  CHIP: "chip",
  PICTURE: "picture",
  BREAK: "break",
} as const;

export const LINK_TARGET = {
  PLACE: "place",
  WEB: "web",
  NONE: "none",
} as const;

export const COLUMN_ALIGN = {
  START: "start",
  CENTER: "center",
  END: "end",
} as const;

export type ColumnAlign = (typeof COLUMN_ALIGN)[keyof typeof COLUMN_ALIGN];

export type LinkTarget =
  | {
      readonly kind: typeof LINK_TARGET.PLACE;
      readonly workspace: string;
      readonly place: LinkDestination;
      readonly href: string;
    }
  | { readonly kind: typeof LINK_TARGET.WEB; readonly href: string }
  | { readonly kind: typeof LINK_TARGET.NONE };

interface WordMarks {
  readonly strong: boolean;
  readonly emphasis: boolean;
  readonly struck: boolean;
}

export interface MarkdownChip {
  readonly entity: EntityKind;
  readonly name: string;
  readonly heard: string;
  readonly target: LinkTarget;
  readonly github?: string | undefined;
  readonly of?: Entity | undefined;
  readonly bare?: true | undefined;
  readonly written?: string | undefined;
}

export interface MarkedWords {
  readonly from: number;
  readonly to: number;
  readonly id: string;
}

export type MarkdownRun =
  | ({
      readonly kind: typeof MARKDOWN_RUN.WORDS;
      readonly text: string;
      readonly marked?: string | undefined;
    } & WordMarks)
  | {
      readonly kind: typeof MARKDOWN_RUN.CODE;
      readonly text: string;
      readonly marked?: string | undefined;
    }
  | {
      readonly kind: typeof MARKDOWN_RUN.LINK;
      readonly target: LinkTarget;
      readonly runs: readonly MarkdownRun[];
    }
  | { readonly kind: typeof MARKDOWN_RUN.CHIP; readonly chip: MarkdownChip }
  | { readonly kind: typeof MARKDOWN_RUN.PICTURE; readonly name: string }
  | { readonly kind: typeof MARKDOWN_RUN.BREAK };

interface MarkdownListItem {
  readonly checked: boolean | undefined;
  readonly blocks: readonly MarkdownBlock[];
}

interface PictureBlock {
  readonly source: string;
  readonly alt: string;
  readonly caption: string | undefined;
}

export type MarkdownBlock =
  | {
      readonly kind: typeof MARKDOWN_BLOCK.HEADING;
      readonly level: 1 | 2 | 3 | 4 | 5 | 6;
      readonly runs: readonly MarkdownRun[];
    }
  | { readonly kind: typeof MARKDOWN_BLOCK.PARAGRAPH; readonly runs: readonly MarkdownRun[] }
  | {
      readonly kind: typeof MARKDOWN_BLOCK.LIST;
      readonly start: number | undefined;
      readonly items: readonly MarkdownListItem[];
    }
  | { readonly kind: typeof MARKDOWN_BLOCK.QUOTE; readonly blocks: readonly MarkdownBlock[] }
  | {
      readonly kind: typeof MARKDOWN_BLOCK.ALERT;
      readonly alert: AlertKind;
      readonly blocks: readonly MarkdownBlock[];
    }
  | {
      readonly kind: typeof MARKDOWN_BLOCK.TABLE;
      readonly align: readonly ColumnAlign[];
      readonly rows: readonly (readonly (readonly MarkdownRun[])[])[];
    }
  | {
      readonly kind: typeof MARKDOWN_BLOCK.CODE;
      readonly text: string;
      readonly title?: string | undefined;
      readonly rows?: readonly FenceRow[] | undefined;
    }
  | { readonly kind: typeof MARKDOWN_BLOCK.DRAFT; readonly draft: Draft }
  | { readonly kind: typeof MARKDOWN_BLOCK.DIAGRAM; readonly code: string }
  | { readonly kind: typeof MARKDOWN_BLOCK.RULE }
  | ({ readonly kind: typeof MARKDOWN_BLOCK.PICTURE } & PictureBlock)
  | {
      readonly kind: typeof MARKDOWN_BLOCK.DETAILS;
      readonly summary: readonly MarkdownRun[];
      readonly blocks: readonly MarkdownBlock[];
    };

export interface MarkdownReading {
  readonly repository: string | null;
  readonly now: number;
  readonly zone: string;
  readonly typed?: boolean | undefined;
  readonly quoteLines?: boolean | undefined;
  readonly githubWords?: boolean | undefined;
  readonly diagrams?: boolean | undefined;
  readonly pictures?: Pick<ReadonlySet<string>, "has"> | undefined;
  readonly marked?: readonly MarkedWords[] | undefined;
}

const SOFT_BREAK = /\r?\n/gu;

const PICTURE_SOURCE = /^(?:https:\/\/|data:image\/)/u;

const PLAIN: WordMarks = { strong: false, emphasis: false, struck: false };

const ALIGN: Readonly<Record<NonNullable<Table["align"]>[number] & string, ColumnAlign>> = {
  left: COLUMN_ALIGN.START,
  center: COLUMN_ALIGN.CENTER,
  right: COLUMN_ALIGN.END,
};

type Definitions = ReadonlyMap<string, Definition>;

interface SpelledMarker {
  readonly at: number;
  readonly escaped: boolean;
}

interface Reader {
  readonly reading: MarkdownReading;
  readonly definitions: Definitions;
  readonly onDate: (() => void) | undefined;
  readonly pictures: MarkdownReading["pictures"];
  readonly spelled?: readonly SpelledMarker[] | undefined;
  readonly kept?: ReadonlyMap<string, string> | undefined;
  readonly htmlDepth?: number | undefined;
  readonly linked?: boolean | undefined;
}

function folded(identifier: string): string {
  return identifier.trim().replace(/\s+/gu, " ").toLowerCase();
}

function definitionsIn(node: Nodes, found: Map<string, Definition> = new Map()): Definitions {
  if (node.type === "definition") {
    const key = folded(node.identifier);

    if (!found.has(key)) found.set(key, node);
  }

  if ("children" in node) for (const child of node.children) definitionsIn(child, found);

  return found;
}

function wordsOf(node: Nodes): string {
  if (node.type === "image" || node.type === "imageReference") return node.alt ?? "";

  if ("value" in node && node.type !== "yaml") return node.value;

  if ("children" in node) return node.children.map(wordsOf).join("");

  return "";
}

function linkTarget(href: string): LinkTarget {
  const read = readLink(href);

  if (read !== undefined) return { kind: LINK_TARGET.PLACE, ...read, href };

  return openableLinkOf(href) === undefined
    ? { kind: LINK_TARGET.NONE }
    : { kind: LINK_TARGET.WEB, href };
}

function chipOf(
  entity: EntityKind,
  name: string,
  target: LinkTarget,
  of?: Entity | undefined,
): MarkdownChip {
  const word = entityWordHeard(entity, name);

  const chip = { entity, name, heard: word === undefined ? name : `${word} ${name}`, target };

  return of === undefined ? chip : { ...chip, of };
}

const NO_NAMES = {
  tasks: new Map(),
  agents: new Map(),
  agentModels: new Map(),
  pages: new Map(),
  inboxItems: new Map(),
  people: new Map(),
  automations: new Map(),
} as const;

function linkChip(
  href: string,
  label: string,
  { reading, onDate }: Reader,
): MarkdownChip | undefined {
  const chip = linkChipOf(label, href, reading.repository);

  if (chip === undefined) return undefined;

  const bare = isBareLink(label, href) ? ({ bare: true } as const) : {};

  if (chip.kind === LINK_CHIP.PLACE) {
    const look = placeChipLook(chip.link.place, chip.name, NO_NAMES);
    const entity = entityOfDestination(chip.link.place);

    return { ...chipOf(entity.kind, look.name, linkTarget(href), entity), ...bare };
  }

  if (chip.mention.kind === MENTION_KIND.DATE) {
    onDate?.();
    const name = dateChipText(chip.mention, reading.now, reading.zone);

    return chipOf(MENTION_KIND.DATE, name, { kind: LINK_TARGET.NONE });
  }

  const entity = entityOfMention(chip.mention);
  const shown = mentionChipLabel(chip.mention, chip.name);
  const drawn = chipOf(entity.kind, shown, linkTarget(href), entity);
  const github = githubAddressOf(chip.mention);
  const written = "bare" in bare ? undefined : mentionWrittenTitle(chip.mention, chip.name);
  const titled = written === undefined ? bare : { ...bare, written };

  return github === undefined ? { ...drawn, ...titled } : { ...drawn, ...titled, github };
}

function githubAddressOf(mention: Mention): string | undefined {
  if (mention.kind !== MENTION_KIND.LINK || !("provider" in mention)) return undefined;

  if (mention.provider !== INTEGRATION_PROVIDER.GITHUB) return undefined;

  return githubPageAsked(mention.url) === undefined ? undefined : mention.url;
}

function linkRun(
  href: string,
  children: readonly PhrasingContent[],
  marks: WordMarks,
  reader: Reader,
): MarkdownRun {
  const words = children.map(wordsOf).join("");

  return linkRunOf(href, words, () => phrasingRuns(children, marks, inLink(reader)), reader);
}

function linkRunOf(
  href: string,
  words: string,
  runs: () => MarkdownRun[],
  reader: Reader,
): MarkdownRun {
  const button = readReplyButtonLink(href);

  if (button !== undefined) {
    const agentHref = linkOf(
      { kind: LINK_DESTINATION.AGENT, agentId: button.agentId },
      button.workspace,
    );

    return { kind: MARKDOWN_RUN.LINK, target: linkTarget(agentHref), runs: runs() };
  }

  const chip = linkChip(href, words, reader);

  if (chip !== undefined) return { kind: MARKDOWN_RUN.CHIP, chip };

  return { kind: MARKDOWN_RUN.LINK, target: linkTarget(href), runs: runs() };
}

function referenced(node: LinkReference | ImageReference, reader: Reader): Definition | undefined {
  return reader.definitions.get(folded(node.identifier));
}

function wordsRun(text: string, marks: WordMarks): MarkdownRun[] {
  return text === "" ? [] : [{ kind: MARKDOWN_RUN.WORDS, text, ...marks }];
}

function inLink(reader: Reader): Reader {
  return { ...reader, linked: true };
}

function wordsOrLinks(text: string, marks: WordMarks, reader: Reader): MarkdownRun[] {
  if (reader.reading.githubWords !== true || reader.linked === true) return wordsRun(text, marks);
  const runs: MarkdownRun[] = [];
  let at = 0;

  for (const link of githubAutolinks(text, reader.reading.repository)) {
    const written = text.slice(link.start, link.end);
    runs.push(...wordsRun(text.slice(at, link.start), marks));
    runs.push(linkRunOf(link.href, link.label, () => wordsRun(written, marks), reader));
    at = link.end;
  }

  return [...runs, ...wordsRun(text.slice(at), marks)];
}

interface KeptPictures {
  readonly words: string;
  readonly names: ReadonlyMap<string, string>;
}

function picturesKept(words: string, pictures: Pick<ReadonlySet<string>, "has">): KeptPictures {
  const markers = fileMarkers(words);
  let next = Number(/\d+$/u.exec(nextPictureName(markers.map((marker) => marker.name)))?.[0]);
  const names = new Map<string, string>();
  let kept = "";
  let at = 0;

  for (const marker of markers) {
    if (isPictureName(marker.name) || !pictures.has(marker.name)) continue;
    const name = pictureName(next);
    next += 1;
    names.set(name, marker.name);
    kept += words.slice(at, marker.start) + fileMarker(name);
    at = marker.end;
  }

  return { words: kept + words.slice(at), names };
}

function spelledMarkers(words: string): readonly SpelledMarker[] {
  const written = writtenMarkers(words).map((marker) => ({ at: marker.start, escaped: false }));
  const escaped = escapedMarkers(words).map((marker) => ({ at: marker.start + 1, escaped: true }));

  return [...written, ...escaped].sort((first, second) => first.at - second.at);
}

function escapedInWords(node: Text, count: number, reader: Reader): readonly boolean[] {
  const start = node.position?.start.offset;
  const end = node.position?.end.offset;

  if (reader.spelled === undefined || start === undefined || end === undefined) return [];
  const inPlace = reader.spelled.filter((marker) => marker.at >= start && marker.at < end);

  return inPlace.length === count ? inPlace.map((marker) => marker.escaped) : [];
}

function wordsWithPictures(
  node: Text,
  text: string,
  marks: WordMarks,
  reader: Reader,
): MarkdownRun[] {
  const { pictures } = reader;

  if (pictures === undefined) return wordsOrLinks(text, marks, reader);
  const runs: MarkdownRun[] = [];
  const markers = writtenMarkers(text);
  const escaped = escapedInWords(node, markers.length, reader);
  let at = 0;

  for (const [index, marker] of markers.entries()) {
    const name = reader.kept?.get(marker.name) ?? marker.name;

    if (escaped[index] === true || !pictures.has(name)) continue;
    runs.push(...wordsOrLinks(text.slice(at, marker.start), marks, reader));
    runs.push({ kind: MARKDOWN_RUN.PICTURE, name });
    at = marker.end;
  }

  return [...runs, ...wordsOrLinks(text.slice(at), marks, reader)];
}

function markedOver(node: Nodes, marked: readonly MarkedWords[]): string | undefined {
  const from = node.position?.start.offset;
  const to = node.position?.end.offset;

  if (from === undefined || to === undefined) return undefined;

  return marked.find((span) => span.from < to && span.to > from)?.id;
}

function markedRuns(node: Text | Html, runs: MarkdownRun[], reader: Reader): MarkdownRun[] {
  const marked = reader.reading.marked ?? [];
  const from = node.position?.start.offset;
  const to = node.position?.end.offset;
  const [only] = runs;

  if (marked.length === 0 || from === undefined || to === undefined) return runs;

  if (runs.length !== 1 || only?.kind !== MARKDOWN_RUN.WORDS || only.text.length !== to - from) {
    const id = markedOver(node, marked);

    return id === undefined
      ? runs
      : runs.map((run) => (run.kind === MARKDOWN_RUN.WORDS ? { ...run, marked: id } : run));
  }

  const over = marked.filter((span) => span.from < to && span.to > from);

  const cuts = [
    ...new Set([
      0,
      only.text.length,
      ...over.flatMap((span) => [Math.max(span.from, from) - from, Math.min(span.to, to) - from]),
    ]),
  ].sort((one, other) => one - other);

  return cuts.slice(1).map((end, at) => {
    const start = cuts[at] ?? 0;
    const id = over.find((span) => span.from <= from + start && span.to >= from + end)?.id;

    return { ...only, text: only.text.slice(start, end), marked: id };
  });
}

function runsOf(node: PhrasingContent, marks: WordMarks, reader: Reader): MarkdownRun[] {
  const inside = (children: readonly PhrasingContent[], more: Partial<WordMarks>) =>
    phrasingRuns(children, { ...marks, ...more }, reader);

  switch (node.type) {
    case "text":
    case "html": {
      if (node.type === "html" && reader.reading.githubWords === true) {
        return runsOnly(inlinesOf(piecesOf([node]), marks, reader));
      }

      const text = reader.reading.typed === true ? node.value : node.value.replace(SOFT_BREAK, " ");

      return markedRuns(
        node,
        node.type === "html" ? wordsRun(text, marks) : wordsWithPictures(node, text, marks, reader),
        reader,
      );
    }

    case "inlineCode":
      return [
        {
          kind: MARKDOWN_RUN.CODE,
          text: node.value,
          marked: markedOver(node, reader.reading.marked ?? []),
        },
      ];
    case "break":
      return [{ kind: MARKDOWN_RUN.BREAK }];
    case "strong":
      return inside(node.children, { strong: true });
    case "emphasis":
      return inside(node.children, { emphasis: true });
    case "delete":
      return inside(node.children, { struck: true });
    case "link":
      return [linkRun(node.url, node.children, marks, reader)];
    case "linkReference": {
      const definition = referenced(node, reader);

      if (definition === undefined) return inside(node.children, {});

      return [linkRun(definition.url, node.children, marks, reader)];
    }

    case "image":
    case "imageReference":
      return wordsRun(node.alt ?? "", marks);
    case "footnoteReference":
      return wordsRun(`[^${node.label ?? node.identifier}]`, marks);
  }
}

function captionOf(title: string | null | undefined): string | undefined {
  return title === null || title === undefined || title === "" ? undefined : title;
}

function pictureOf(node: PhrasingContent, reader: Reader): PictureBlock | undefined {
  const written = Match.value(node).pipe(
    Match.when({ type: "image" }, (image) => ({ url: image.url, title: image.title })),
    Match.when({ type: "imageReference" }, (reference) => referenced(reference, reader)),
    Match.orElse(() => undefined),
  );

  if (written === undefined || !PICTURE_SOURCE.test(written.url)) return undefined;

  return { source: written.url, alt: wordsOf(node), caption: captionOf(written.title) };
}

function blank(run: MarkdownRun): boolean {
  return (
    run.kind === MARKDOWN_RUN.BREAK || (run.kind === MARKDOWN_RUN.WORDS && run.text.trim() === "")
  );
}

function paragraphBlocks(node: Paragraph, reader: Reader): MarkdownBlock[] {
  const inlines = readsHtmlIn(node.children, reader)
    ? inlinesOf(piecesOf(node.children), PLAIN, reader)
    : node.children.flatMap((child) => nodeInlines(child, PLAIN, reader));

  return inlineBlocks(inlines);
}

function inlineBlocks(inlines: readonly Inline[]): MarkdownBlock[] {
  const blocks: MarkdownBlock[] = [];
  let runs: MarkdownRun[] = [];

  const close = () => {
    if (runs.some((run) => !blank(run))) blocks.push({ kind: MARKDOWN_BLOCK.PARAGRAPH, runs });
    runs = [];
  };

  for (const inline of inlines) {
    if (inline.picture === undefined) {
      runs.push(inline.run);
      continue;
    }

    close();
    blocks.push({ kind: MARKDOWN_BLOCK.PICTURE, ...inline.picture });
  }

  close();

  return blocks;
}

function nodeInlines(node: PhrasingContent, marks: WordMarks, reader: Reader): Inline[] {
  const picture = pictureOf(node, reader);

  if (picture !== undefined) return [{ picture }];

  return runsOf(node, marks, reader).map((run) => ({ run }));
}

function phrasingRuns(
  children: readonly PhrasingContent[],
  marks: WordMarks,
  reader: Reader,
): MarkdownRun[] {
  if (!readsHtmlIn(children, reader))
    return children.flatMap((child) => runsOf(child, marks, reader));

  return runsOnly(inlinesOf(piecesOf(children), marks, reader));
}

function listBlock(node: List, reader: Reader): MarkdownBlock {
  return {
    kind: MARKDOWN_BLOCK.LIST,
    start: node.ordered === true ? (node.start ?? 1) : undefined,
    items: node.children.map((item) => ({
      checked: item.checked ?? undefined,
      blocks: blocksOf(item.children, reader),
    })),
  };
}

function tableBlock(node: Table, reader: Reader): MarkdownBlock {
  const width = node.children[0]?.children.length ?? 0;
  const columns = Array.from({ length: width }, (_, at) => at);

  return {
    kind: MARKDOWN_BLOCK.TABLE,
    align: columns.map((at) => {
      const align = node.align?.[at];

      return align === null || align === undefined ? COLUMN_ALIGN.START : ALIGN[align];
    }),
    rows: node.children.map((row) =>
      columns.map((at) => {
        const cell = row.children[at];

        return cell === undefined ? [] : phrasingRuns(cell.children, PLAIN, reader);
      }),
    ),
  };
}

function quoteBlock(node: Blockquote, outside: Reader): MarkdownBlock {
  const typed = outside.reading.typed === true || outside.reading.quoteLines === true;
  const reader = { ...outside, reading: { ...outside.reading, typed } };
  const [first, ...rest] = node.children;
  const words = first?.type === "paragraph" ? first.children[0] : undefined;
  const marker = words?.type === "text" ? alertMarkerOf(words.value) : undefined;

  const plain = (): MarkdownBlock => ({
    kind: MARKDOWN_BLOCK.QUOTE,
    blocks: blocksOf(node.children, reader),
  });

  if (first?.type !== "paragraph" || words?.type !== "text" || marker === undefined) return plain();
  const after = first.children[1];

  const alone =
    words.value.slice(0, marker.length).endsWith("\n") ||
    after === undefined ||
    after.type === "break";

  if (!alone) return plain();
  const left = words.value.slice(marker.length);
  const kept = [...(left === "" ? [] : [{ ...words, value: left }]), ...first.children.slice(1)];
  const opening = kept.findIndex((child) => child.type !== "break");
  const children = opening === -1 ? [] : kept.slice(opening);
  const opened = children.length === 0 ? rest : [{ ...first, children }, ...rest];

  return { kind: MARKDOWN_BLOCK.ALERT, alert: marker.kind, blocks: blocksOf(opened, reader) };
}

function codeBlock(node: Code, reading: MarkdownReading): MarkdownBlock {
  if (reading.diagrams === true && node.lang === DIAGRAM_LANGUAGE) {
    return { kind: MARKDOWN_BLOCK.DIAGRAM, code: node.value };
  }

  const language = node.lang ?? "";
  const kind = draftKindOf(language);

  if (kind === undefined) {
    return {
      kind: MARKDOWN_BLOCK.CODE,
      text: node.value,
      title: language === "" ? undefined : fenceTitle(language),
      rows: fenceRows(language, node.value),
    };
  }

  return { kind: MARKDOWN_BLOCK.DRAFT, draft: readDraft(kind, node.value) };
}

function blockOf(node: RootContent, reader: Reader): MarkdownBlock[] {
  switch (node.type) {
    case "heading":
      return [
        {
          kind: MARKDOWN_BLOCK.HEADING,
          level: node.depth,
          runs: phrasingRuns(node.children, PLAIN, reader),
        },
      ];
    case "paragraph":
      return paragraphBlocks(node, reader);
    case "list":
      return [listBlock(node, reader)];
    case "blockquote":
      return [quoteBlock(node, reader)];
    case "table":
      return [tableBlock(node, reader)];
    case "code":
      return [codeBlock(node, reader.reading)];
    case "thematicBreak":
      return [{ kind: MARKDOWN_BLOCK.RULE }];
    case "html":
      return reader.reading.githubWords === true
        ? htmlBlocksOf(piecesOf([node]), reader)
        : [
            {
              kind: MARKDOWN_BLOCK.PARAGRAPH,
              runs: markedRuns(node, wordsRun(node.value, PLAIN), reader),
            },
          ];
    case "footnoteDefinition":
      return blocksOf(node.children, reader);
    case "definition":
    case "yaml":
      return [];
    case "listItem":
    case "tableRow":
    case "tableCell":
    case "text":
    case "emphasis":
    case "strong":
    case "delete":
    case "inlineCode":
    case "break":
    case "link":
    case "linkReference":
    case "image":
    case "imageReference":
    case "footnoteReference":
      return [];
  }
}

function blocksOf(nodes: readonly RootContent[], reader: Reader): MarkdownBlock[] {
  if (readsHtmlIn(nodes, reader)) return htmlBlocksOf(piecesOf(nodes), reader);

  return nodes.flatMap((node) => blockOf(node, reader));
}

type Piece<Node> =
  | { readonly node: Node; readonly token?: undefined }
  | { readonly token: HtmlToken; readonly node?: undefined };

type Inline =
  | { readonly run: MarkdownRun; readonly picture?: undefined }
  | { readonly picture: PictureBlock; readonly run?: undefined };

const MARK_TAGS: ReadonlyMap<string, Partial<WordMarks>> = new Map([
  ["b", { strong: true }],
  ["strong", { strong: true }],
  ["i", { emphasis: true }],
  ["em", { emphasis: true }],
  ["s", { struck: true }],
  ["del", { struck: true }],
  ["strike", { struck: true }],
]);

const BOUNDARY_TAGS: ReadonlySet<string> = new Set([
  "p",
  "div",
  "center",
  "section",
  "article",
  "header",
  "footer",
  "figure",
  "figcaption",
  "dl",
  "dt",
  "dd",
  "li",
  "summary",
  "tr",
  "th",
  "td",
]);

const UNSEEN_TAGS: ReadonlySet<string> = new Set(["script", "style", "template", "head", "title"]);

const HEADING_TAGS: ReadonlyMap<string, 1 | 2 | 3 | 4 | 5 | 6> = new Map([
  ["h1", 1],
  ["h2", 2],
  ["h3", 3],
  ["h4", 4],
  ["h5", 5],
  ["h6", 6],
]);

const DETAILS_WORDS = "Details";

const MAX_HTML_DEPTH = 8;

const BLOCK_TAGS: ReadonlySet<string> = new Set([
  "details",
  "table",
  "ul",
  "ol",
  "blockquote",
  "pre",
  "hr",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
]);

const WEB_ADDRESS = /^https?:\/\//iu;

const HTML_SPACE = /[ \t\n\r\f]+/gu;

function deeper(reader: Reader): Reader {
  return { ...reader, htmlDepth: (reader.htmlDepth ?? 0) + 1 };
}

function withinDepth(reader: Reader): boolean {
  return (reader.htmlDepth ?? 0) < MAX_HTML_DEPTH;
}

function isHtml(node: { readonly type: string }): node is Html {
  return node.type === "html";
}

function readsHtmlIn(nodes: readonly { readonly type: string }[], reader: Reader): boolean {
  return reader.reading.githubWords === true && nodes.some(isHtml);
}

function piecesOf<Node extends { readonly type: string }>(nodes: readonly Node[]): Piece<Node>[] {
  return nodes.flatMap((node): Piece<Node>[] =>
    isHtml(node) ? htmlTokens(node.value).map((token) => ({ token })) : [{ node }],
  );
}

function closeAt<Node>(pieces: readonly Piece<Node>[], from: number, name: string): number {
  let depth = 0;

  for (let at = from + 1; at < pieces.length; at += 1) {
    const token = pieces[at]?.token;

    if (token?.kind === HTML_TOKEN.OPEN && token.name === name && !token.alone) depth += 1;

    if (token?.kind === HTML_TOKEN.CLOSE && token.name === name) {
      if (depth === 0) return at;
      depth -= 1;
    }
  }

  return pieces.length;
}

function asInline(pieces: readonly Piece<RootContent>[]): Piece<PhrasingContent>[] {
  return pieces.flatMap((piece): Piece<PhrasingContent>[] => {
    if (piece.token !== undefined) return [{ token: piece.token }];

    if (piece.node.type === "paragraph") return piecesOf(piece.node.children);

    return [{ token: { kind: HTML_TOKEN.TEXT, text: wordsOf(piece.node) } }];
  });
}

function piecesWords(pieces: readonly Piece<PhrasingContent>[]): string {
  return pieces
    .map((piece) => {
      if (piece.node !== undefined) return wordsOf(piece.node);

      return piece.token.kind === HTML_TOKEN.TEXT ? piece.token.text : "";
    })
    .join("");
}

function runsOnly(inlines: readonly Inline[]): MarkdownRun[] {
  return inlines.flatMap((inline) =>
    inline.picture === undefined ? [inline.run] : wordsRun(inline.picture.alt, PLAIN),
  );
}

function trimmedRuns(runs: readonly MarkdownRun[]): MarkdownRun[] {
  const last = runs.length - 1;

  return runs.flatMap((run, at): MarkdownRun[] => {
    if (run.kind !== MARKDOWN_RUN.WORDS) return [run];
    const start = at === 0 ? run.text.trimStart() : run.text;
    const text = at === last ? start.trimEnd() : start;

    return text === "" ? [] : [{ ...run, text }];
  });
}

function tagInlines(token: Extract<HtmlToken, { kind: "open" }>, marks: WordMarks): Inline[] {
  if (token.name === "br") return [{ run: { kind: MARKDOWN_RUN.BREAK } }];

  if (token.name !== "img") return [];
  const source = (token.attributes.get("src") ?? "").trim();
  const alt = token.attributes.get("alt") ?? "";

  if (WEB_ADDRESS.test(source)) {
    return [{ picture: { source, alt, caption: captionOf(token.attributes.get("title")) } }];
  }

  return wordsRun(alt, marks).map((run) => ({ run }));
}

function spanInlines(
  token: Extract<HtmlToken, { kind: "open" }>,
  inner: readonly Piece<PhrasingContent>[],
  marks: WordMarks,
  reader: Reader,
): Inline[] {
  if (token.name === "code") {
    return [
      { run: { kind: MARKDOWN_RUN.CODE, text: piecesWords(inner).replace(HTML_SPACE, " ") } },
    ];
  }

  const runs = () => runsOnly(inlinesOf(inner, marks, inLink(reader)));
  const href = token.attributes.get("href")?.trim();

  if (href === undefined || !WEB_ADDRESS.test(href)) return runs().map((run) => ({ run }));

  return [{ run: linkRunOf(href, piecesWords(inner).trim(), runs, reader) }];
}

function inlinesOf(
  pieces: readonly Piece<PhrasingContent>[],
  marks: WordMarks,
  reader: Reader,
): Inline[] {
  const inlines: Inline[] = [];
  const open: { readonly name: string; readonly marks: Partial<WordMarks> }[] = [];
  const marked = (): WordMarks => Object.assign({}, marks, ...open.map((each) => each.marks));

  for (let at = 0; at < pieces.length; at += 1) {
    const piece = pieces[at];

    if (piece === undefined) continue;

    if (piece.node !== undefined) {
      inlines.push(...nodeInlines(piece.node, marked(), reader));
      continue;
    }

    const { token } = piece;

    if (token.kind === HTML_TOKEN.TEXT) {
      inlines.push(
        ...wordsOrLinks(token.text.replace(HTML_SPACE, " "), marked(), reader).map((run) => ({
          run,
        })),
      );
    } else if (token.kind === HTML_TOKEN.CLOSE) {
      const last = open.findLastIndex((each) => each.name === token.name);

      if (last !== -1) open.splice(last, 1);
    } else if (MARK_TAGS.has(token.name)) {
      if (!token.alone && open.length < MAX_HTML_DEPTH) {
        open.push({ name: token.name, marks: MARK_TAGS.get(token.name) ?? {} });
      }
    } else if (
      (token.name === "a" || token.name === "code") &&
      !token.alone &&
      withinDepth(reader)
    ) {
      const end = closeAt(pieces, at, token.name);
      inlines.push(...spanInlines(token, pieces.slice(at + 1, end), marked(), deeper(reader)));
      at = end;
    } else if (UNSEEN_TAGS.has(token.name) && !token.alone) {
      at = closeAt(pieces, at, token.name);
    } else {
      inlines.push(...tagInlines(token, marked()));
    }
  }

  return inlines;
}

function lineBlocks(pieces: readonly Piece<PhrasingContent>[], reader: Reader): MarkdownBlock[] {
  return inlineBlocks(inlinesOf(pieces, PLAIN, reader)).map((block) =>
    block.kind === MARKDOWN_BLOCK.PARAGRAPH ? { ...block, runs: trimmedRuns(block.runs) } : block,
  );
}

function htmlLine(inner: readonly Piece<RootContent>[], reader: Reader): MarkdownRun[] {
  return trimmedRuns(runsOnly(inlinesOf(asInline(inner), PLAIN, reader)));
}

function wrapped<Node>(
  pieces: readonly Piece<Node>[],
  name: string,
): readonly (readonly Piece<Node>[])[] {
  const found: Piece<Node>[][] = [];

  for (let at = 0; at < pieces.length; at += 1) {
    const token = pieces[at]?.token;

    if (token?.kind !== HTML_TOKEN.OPEN || token.name !== name || token.alone) continue;
    const end = closeAt(pieces, at, name);
    found.push(pieces.slice(at + 1, end));
    at = end;
  }

  return found;
}

function detailsBlock(inner: readonly Piece<RootContent>[], reader: Reader): MarkdownBlock {
  const at = inner.findIndex(
    (piece) => piece.token?.kind === HTML_TOKEN.OPEN && piece.token.name === "summary",
  );

  if (at === -1) {
    return {
      kind: MARKDOWN_BLOCK.DETAILS,
      summary: wordsRun(DETAILS_WORDS, PLAIN),
      blocks: htmlBlocksOf(inner, reader),
    };
  }

  const end = closeAt(inner, at, "summary");
  const folded = [...inner.slice(0, at), ...inner.slice(end + 1)];
  const summary = htmlLine(inner.slice(at + 1, end), reader);

  return { kind: MARKDOWN_BLOCK.DETAILS, summary, blocks: htmlBlocksOf(folded, reader) };
}

function htmlTableBlocks(inner: readonly Piece<RootContent>[], reader: Reader): MarkdownBlock[] {
  const rows = wrapped(inner, "tr").map((row) =>
    cellsOf(row).map((cell) => htmlLine(cell, reader)),
  );

  const width = Math.max(0, ...rows.map((row) => row.length));

  if (width === 0) return [];
  const columns = Array.from({ length: width }, (_, at) => at);

  return [
    {
      kind: MARKDOWN_BLOCK.TABLE,
      align: columns.map(() => COLUMN_ALIGN.START),
      rows: rows.map((row) => columns.map((at) => row[at] ?? [])),
    },
  ];
}

function cellsOf(row: readonly Piece<RootContent>[]): readonly (readonly Piece<RootContent>[])[] {
  const cells: Piece<RootContent>[][] = [];

  for (let at = 0; at < row.length; at += 1) {
    const token = row[at]?.token;

    if (token?.kind !== HTML_TOKEN.OPEN || (token.name !== "th" && token.name !== "td")) continue;
    const end = closeAt(row, at, token.name);
    cells.push(row.slice(at + 1, end));
    at = end;
  }

  return cells;
}

function htmlListBlock(
  token: Extract<HtmlToken, { kind: "open" }>,
  inner: readonly Piece<RootContent>[],
  reader: Reader,
): MarkdownBlock {
  const start = Number.parseInt(token.attributes.get("start") ?? "1", 10);

  return {
    kind: MARKDOWN_BLOCK.LIST,
    start: token.name === "ol" ? (Number.isNaN(start) ? 1 : start) : undefined,
    items: wrapped(inner, "li").map((item) => ({
      checked: undefined,
      blocks: htmlBlocksOf(item, reader),
    })),
  };
}

function htmlTagBlocks(
  token: Extract<HtmlToken, { kind: "open" }>,
  inner: readonly Piece<RootContent>[],
  reader: Reader,
): MarkdownBlock[] | undefined {
  const level = HEADING_TAGS.get(token.name);

  if (level !== undefined) {
    return [{ kind: MARKDOWN_BLOCK.HEADING, level, runs: htmlLine(inner, reader) }];
  }

  switch (token.name) {
    case "details":
      return [detailsBlock(inner, reader)];
    case "table":
      return htmlTableBlocks(inner, reader);
    case "ul":
    case "ol":
      return [htmlListBlock(token, inner, reader)];
    case "blockquote":
      return [{ kind: MARKDOWN_BLOCK.QUOTE, blocks: htmlBlocksOf(inner, reader) }];
    case "pre":
      return [
        { kind: MARKDOWN_BLOCK.CODE, text: piecesWords(asInline(inner)).replace(/^\n/u, "") },
      ];
    case "hr":
      return [{ kind: MARKDOWN_BLOCK.RULE }];
    default:
      return UNSEEN_TAGS.has(token.name) ? [] : undefined;
  }
}

function htmlBlocksOf(pieces: readonly Piece<RootContent>[], reader: Reader): MarkdownBlock[] {
  const blocks: MarkdownBlock[] = [];
  let line: Piece<PhrasingContent>[] = [];

  const close = () => {
    blocks.push(...lineBlocks(line, reader));
    line = [];
  };

  for (let at = 0; at < pieces.length; at += 1) {
    const piece = pieces[at];

    if (piece === undefined) continue;

    if (piece.node !== undefined) {
      close();
      blocks.push(...blockOf(piece.node, reader));
      continue;
    }

    const { token } = piece;

    const block =
      token.kind === HTML_TOKEN.OPEN &&
      (BLOCK_TAGS.has(token.name) || UNSEEN_TAGS.has(token.name)) &&
      withinDepth(reader)
        ? token
        : undefined;

    const end = block === undefined || block.alone ? at : closeAt(pieces, at, block.name);

    const drawn =
      block === undefined
        ? undefined
        : htmlTagBlocks(block, pieces.slice(at + 1, end), deeper(reader));

    if (drawn !== undefined) {
      close();
      blocks.push(...drawn);
      at = end;
    } else if (token.kind !== HTML_TOKEN.TEXT && BOUNDARY_TAGS.has(token.name)) {
      close();
    } else {
      line.push({ token });
    }
  }

  close();

  return blocks;
}

function chipHeardAsWritten(chip: MarkdownChip): string {
  return chip.heard;
}

interface LineHearing {
  readonly chip: (chip: MarkdownChip) => string;
}

function heardRun(run: MarkdownRun, hearing: LineHearing): string {
  switch (run.kind) {
    case MARKDOWN_RUN.WORDS:
    case MARKDOWN_RUN.CODE:
      return run.text;
    case MARKDOWN_RUN.LINK:
      return run.runs.map((each) => heardRun(each, hearing)).join("");
    case MARKDOWN_RUN.CHIP:
      return hearing.chip(run.chip);
    case MARKDOWN_RUN.PICTURE:
      return run.name;
    case MARKDOWN_RUN.BREAK:
      return "\n";
  }
}

function holdsChip(run: MarkdownRun): boolean {
  if (run.kind === MARKDOWN_RUN.LINK) return run.runs.some(holdsChip);

  return run.kind === MARKDOWN_RUN.CHIP || run.kind === MARKDOWN_RUN.PICTURE;
}

const LINK_CARD_KINDS: ReadonlySet<EntityKind> = new Set([
  ENTITY_KIND.PLAN,
  ENTITY_KIND.SECTION,
  ENTITY_KIND.VERSION,
  ENTITY_KIND.COMMENT,
  ENTITY_KIND.PAGE,
  ENTITY_KIND.AGENT,
  ENTITY_KIND.WORKER,
  ENTITY_KIND.CHANGES,
  ENTITY_KIND.PULL_REQUEST,
  ENTITY_KIND.PULL_REQUEST_THREAD,
  ENTITY_KIND.ISSUE,
  ENTITY_KIND.LINK,
  ENTITY_KIND.MESSAGE,
  ENTITY_KIND.INBOX_ITEM,
  ENTITY_KIND.AUTOMATION,
  ENTITY_KIND.AUTOMATION_RUN,
  ENTITY_KIND.REPOSITORY,
]);

function blankRun(run: MarkdownRun): boolean {
  return run.kind === MARKDOWN_RUN.WORDS && run.text.trim() === "";
}

export function lineLinkCard(runs: readonly MarkdownRun[]): MarkdownChip | undefined {
  const shown = runs.filter((run) => !blankRun(run));
  const [only] = shown;

  if (shown.length !== 1 || only?.kind !== MARKDOWN_RUN.CHIP) return undefined;

  return LINK_CARD_KINDS.has(only.chip.entity) && only.chip.target.kind !== LINK_TARGET.NONE
    ? only.chip
    : undefined;
}

export function linkCardLine(chip: MarkdownChip): string {
  if (chip.entity !== ENTITY_KIND.LINK || chip.target.kind !== LINK_TARGET.WEB) {
    return entityKindName(chip.entity);
  }

  return URL.canParse(chip.target.href)
    ? new URL(chip.target.href).host
    : entityKindName(chip.entity);
}

export function heardLine(
  runs: readonly MarkdownRun[],
  chipHeard: (chip: MarkdownChip) => string = chipHeardAsWritten,
): string | undefined {
  const hearing = { chip: chipHeard };

  return runs.some(holdsChip) ? runs.map((run) => heardRun(run, hearing)).join("") : undefined;
}

export function lineWords(runs: readonly MarkdownRun[]): string {
  const hearing = { chip: chipHeardAsWritten };

  return runs.map((run) => heardRun(run, hearing)).join("");
}

export function markdownShows(
  words: string,
  { githubWords }: Pick<MarkdownReading, "githubWords">,
): boolean {
  return markdownBlocks(words, { repository: null, now: 0, zone: "UTC", githubWords }).length > 0;
}

export function markdownPlain(words: string, repository: string | null): boolean {
  const blocks = markdownBlocks(words, { repository, now: 0, zone: "UTC" });
  const [only] = blocks;

  if (blocks.length !== 1 || only?.kind !== MARKDOWN_BLOCK.PARAGRAPH) return false;

  const plain = only.runs.every(
    (run) =>
      run.kind === MARKDOWN_RUN.WORDS &&
      run.marked === undefined &&
      !run.strong &&
      !run.emphasis &&
      !run.struck,
  );

  return (
    plain &&
    only.runs.map((run) => (run.kind === MARKDOWN_RUN.WORDS ? run.text : "")).join("") === words
  );
}

export function markdownBlocks(
  written: string,
  reading: MarkdownReading,
): readonly MarkdownBlock[] {
  return readBlocks(written, reading);
}

function readBlocks(
  written: string,
  reading: MarkdownReading,
  onDate?: () => void,
  pictures = reading.pictures,
): readonly MarkdownBlock[] {
  if (markdownTooDeep(written)) return [{ kind: MARKDOWN_BLOCK.CODE, text: written }];
  const kept = pictures === undefined ? undefined : picturesKept(written, pictures);

  const words = kept?.words ?? written;
  const tree = keptMarkdownTree(words);
  const spelled = kept === undefined ? undefined : spelledMarkers(words);

  const blocks = blocksOf(tree.children, {
    reading,
    definitions: definitionsIn(tree),
    onDate,
    pictures,
    spelled,
    kept: kept?.names,
  });

  const unread =
    blocks.length === 0 &&
    tree.children.length > 0 &&
    tree.children.every((node) => node.type === "definition" || node.type === "yaml");

  return unread
    ? [{ kind: MARKDOWN_BLOCK.PARAGRAPH, runs: wordsRun(written.trim(), PLAIN) }]
    : blocks;
}

const KEPT_BLOCKS_MOST = 256;
const KEPT_CHARACTERS_MOST = 500_000;

type BlockOptions = Pick<
  MarkdownReading,
  "repository" | "typed" | "quoteLines" | "githubWords" | "diagrams" | "marked"
>;

interface KeptBlocks extends BlockOptions {
  readonly written: string;
  readonly blocks: readonly MarkdownBlock[];
  readonly pictured: ReadonlyMap<string, boolean> | undefined;
  readonly calendar: { readonly zone: string; readonly day: string | undefined } | undefined;
}

function sameMarks(first: readonly MarkedWords[] = [], next: readonly MarkedWords[] = []): boolean {
  return (
    first.length === next.length &&
    first.every(({ from, to, id }, at) => {
      const span = next[at];

      return span?.from === from && span.to === to && span.id === id;
    })
  );
}

function sameReading(kept: KeptBlocks, reading: MarkdownReading): boolean {
  const { pictures, marked } = reading;

  if (
    kept.repository !== reading.repository ||
    kept.typed !== (reading.typed === true) ||
    kept.quoteLines !== (reading.quoteLines === true) ||
    kept.githubWords !== (reading.githubWords === true) ||
    kept.diagrams !== (reading.diagrams === true) ||
    !sameMarks(kept.marked, marked) ||
    (kept.pictured === undefined) !== (pictures === undefined)
  ) {
    return false;
  }

  if (pictures !== undefined && kept.pictured !== undefined) {
    for (const [name, has] of kept.pictured) if (pictures.has(name) !== has) return false;
  }

  if (kept.calendar === undefined) return true;
  const { now, zone } = reading;

  return kept.calendar.zone === zone && kept.calendar.day === dateToday(now, zone);
}

export function createMarkdownBlockCache(limit = KEPT_BLOCKS_MOST): typeof markdownBlocks {
  const byWords = new Map<string, Set<KeptBlocks>>();
  const recent = new Set<KeptBlocks>();
  let characters = 0;

  return (written, reading) => {
    if (limit <= 0 || written.length > KEPT_CHARACTERS_MOST)
      return markdownBlocks(written, reading);

    const variants = byWords.get(written) ?? new Set<KeptBlocks>();

    for (const variant of variants) {
      if (!sameReading(variant, reading)) continue;
      recent.delete(variant);
      recent.add(variant);

      return variant.blocks;
    }

    const memberships = new Map<string, boolean>();
    const supplied = reading.pictures;

    const pictures =
      supplied === undefined
        ? undefined
        : {
            has(name: string) {
              const present = supplied.has(name);
              memberships.set(name, present);

              return present;
            },
          };

    let dated = false;

    const onDate = () => {
      dated = true;
    };

    const blocks = readBlocks(written, reading, onDate, pictures);

    const kept: KeptBlocks = {
      written,
      blocks,
      repository: reading.repository,
      typed: reading.typed === true,
      quoteLines: reading.quoteLines === true,
      githubWords: reading.githubWords === true,
      diagrams: reading.diagrams === true,
      marked: reading.marked?.map(({ from, to, id }) => ({ from, to, id })),
      pictured: pictures === undefined ? undefined : memberships,
      calendar: dated
        ? { day: dateToday(reading.now, reading.zone), zone: reading.zone }
        : undefined,
    };

    variants.add(kept);
    byWords.set(written, variants);
    recent.add(kept);
    characters += written.length;

    for (const oldest of recent) {
      if (recent.size <= limit && characters <= KEPT_CHARACTERS_MOST) break;
      recent.delete(oldest);
      characters -= oldest.written.length;
      const siblings = byWords.get(oldest.written);
      siblings?.delete(oldest);

      if (siblings?.size === 0) byWords.delete(oldest.written);
    }

    return blocks;
  };
}

export const cachedMarkdownBlocks = createMarkdownBlockCache();
