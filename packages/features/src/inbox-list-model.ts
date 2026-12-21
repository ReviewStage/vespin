import { Predicate } from "effect";
import { slackAvatarUrl } from "./account-picture.js";
import type { AgentKind } from "./agent-wire.js";
import { ATTACHMENT_VIEW, attachmentView } from "./attachment-model.js";
import { isPlayedType } from "./conversation-picture-wire.js";
import {
  fileMarker,
  fileMarkers,
  filesMarked,
  isPictureName,
  markedPictures,
  markersAsNames,
} from "./file-marker.js";
import { fillInWords, INBOX_BOX_WORDS, WRITE_AN_ANSWER } from "./inbox-ask-words.js";
import {
  INBOX_PICTURE_IN_WORDS,
  inboxAttachmentOf,
  inboxPictureDestination,
} from "./inbox-attachment-link.js";
import {
  type InboxDigest,
  type InboxFields,
  type InboxRow,
  inboxAgentsTurn,
  inboxRowOf,
  inboxRowsOf,
  threadNeedsReader,
} from "./inbox-digest.js";
import {
  answeredAsk,
  answerWords,
  fieldValueWords,
  INBOX_ASK,
  INBOX_ASK_STATUS,
  INBOX_MESSAGE_AUTHOR,
  INBOX_REPLY,
  INBOX_STATUS,
  type InboxAnswers,
  type InboxAsk,
  type InboxForm,
  type InboxFormValue,
  type InboxItem,
  type InboxMessage,
  type InboxReadAsk,
  type InboxReplacement,
  type InboxSlackAuthor,
  inboxWaitsOn,
  optionFileIds,
  optionsCarryMedia,
  recommendedLabels,
} from "./inbox-wire.js";
import type { ReadLink } from "./link-grammar.js";
import type { ManagerFace } from "./manager-face.js";
import { insideCode } from "./mention-link.js";
import { namedPlainLinks, type PlainLinkNames, placesSpelledIn } from "./place-chip-model.js";
import { plainWords } from "./plain-words.js";
import type { RecordingComparisonWire, RecordingMark } from "./recording-wire.js";
import { matchesTokens } from "./search-tokens.js";
import type { TaskSummary } from "./task-wire.js";
import { countWords, loadingWords, readFailedWords, TERM } from "./words.js";
import { type WriteVia, writeViaWords } from "./write-via.js";

export const MARK_ALL_READ = "Mark all as read";

export const INBOX_EARLIER_WORDS = {
  EARLIER_MESSAGES: "Earlier messages",
  READING_EARLIER: loadingWords("earlier messages"),
  EARLIER_NOT_READ: readFailedWords("the thread's earlier messages"),
} as const;

export const INBOX_FEED_EMPTY = {
  NOTHING: "Nothing here",
  NOTHING_UNREAD: "Nothing unread",
  CAUGHT_UP: "You're all caught up",
  CAUGHT_UP_LINE: "Nothing is waiting on you.",
} as const;

export const INBOX_READ_MARK = {
  READ: "Mark as read",
  UNREAD: "Mark as unread",
} as const;

export const READING_INBOX = loadingWords("your inbox");

export const SEARCHING_OLDER_INBOX = "Searching older items…";

export const INBOX_NOT_READ = "Couldn't load the inbox.";

export type InboxKnownAsk = Extract<InboxReadAsk, { type: InboxAsk["type"] }>;

export type InboxDecideAsk = Extract<InboxKnownAsk, { type: typeof INBOX_ASK.DECIDE }>;

export type InboxDoAsk = Extract<InboxKnownAsk, { type: typeof INBOX_ASK.DO }>;

export function knownAsk(ask: InboxReadAsk): ask is InboxKnownAsk {
  return Object.values<string>(INBOX_ASK).includes(ask.type);
}

export function awaitsNod(row: Pick<InboxRow, "status" | "digest">): boolean {
  return row.status === INBOX_STATUS.OPEN && row.digest.openAsks.length === 0;
}

export const RECOMMENDED = "Recommended";

const BUTTON_OPTION_CHARS = 24;

export function decideButtons(ask: Pick<InboxDecideAsk, "options" | "multiple">): boolean {
  return (
    ask.multiple !== true &&
    !optionsCarryMedia(ask) &&
    ask.options.length === 2 &&
    ask.options.every(
      (option) => option.detail === undefined && option.label.length <= BUTTON_OPTION_CHARS,
    )
  );
}

export const ANSWER_TONE = {
  AHEAD: "ahead",
  BACK: "back",
} as const;

export type AnswerTone = (typeof ANSWER_TONE)[keyof typeof ANSWER_TONE];

export interface AnswerStamp {
  readonly tone: AnswerTone;
  readonly words: string;
}

function buttonTone(answers: InboxAnswers, ask: InboxReadAsk | undefined): AnswerTone | undefined {
  if (ask === undefined || !knownAsk(ask) || ask.type !== INBOX_ASK.DECIDE) return undefined;

  if (!decideButtons(ask) || answers.reply !== INBOX_REPLY.CHOSE) return undefined;
  const label = answers.choices?.[0];
  const at = ask.options.findIndex((option) => option.label === label);

  if (label === undefined || at < 0) return undefined;

  return at === 0 ? ANSWER_TONE.AHEAD : ANSWER_TONE.BACK;
}

function toneOf(answers: InboxAnswers, ask: InboxReadAsk | undefined): AnswerTone {
  const button = buttonTone(answers, ask);

  if (button !== undefined) return button;

  return answers.reply === INBOX_REPLY.NOT_DONE || answers.reply === INBOX_REPLY.DECLINED
    ? ANSWER_TONE.BACK
    : ANSWER_TONE.AHEAD;
}

export function sentStamp(answers: InboxAnswers, ask: InboxReadAsk | undefined): AnswerStamp {
  return { tone: toneOf(answers, ask), words: answerWords(answeredAsk(ask, answers)) };
}

export function answerPicksNothing(answers: InboxAnswers): boolean {
  const picks = [answers.steps, answers.choices, answers.values];

  return answers.reply === INBOX_REPLY.ANSWERED && picks.every((each) => (each ?? []).length === 0);
}

export function messageStamp(
  answers: InboxAnswers,
  ask: InboxReadAsk | undefined,
): AnswerStamp | undefined {
  return answerPicksNothing(answers) ? undefined : sentStamp(answers, ask);
}

function closedByMember(item: InboxFields): boolean {
  return (
    item.status === INBOX_STATUS.CLOSED &&
    (item.closedBy !== undefined || item.closedReason === undefined)
  );
}

type InboxMember = NonNullable<InboxItem["answeredBy"]>;

function linksNamed(words: string, links: PlainLinkNames | undefined): string {
  return links === undefined ? words : namedPlainLinks(words, links);
}

const PREVIEW_PART = " · ";

function filesWords(files: readonly unknown[] | undefined): string | undefined {
  const count = files?.length ?? 0;

  if (count === 0) return undefined;

  return count === 1 ? "Sent a file" : `Sent ${count} files`;
}

export function inboxPreview(
  item: InboxRow,
  nameOf: (member: InboxMember | undefined) => string,
  ticked?: readonly number[],
  links?: PlainLinkNames,
): string {
  const line = itemLine(item);

  return linksNamed(previewOf(line, nameOf, ticked, line.words), links);
}

export function inboxPreviewHeard(
  item: InboxRow,
  nameOf: (member: InboxMember | undefined) => string,
  ticked?: readonly number[],
  links?: PlainLinkNames,
): string {
  const line = itemLine(item);

  return linksNamed(previewOf(line, nameOf, ticked, line.heard), links);
}

export const INBOX_LINE = {
  DECIDE: "decide",
  DO: "do",
  ANSWER: "answer",
  SETTLED: "settled",
  RESOLVED: "resolved",
  SAID: "said",
} as const;

export type InboxLineKind = (typeof INBOX_LINE)[keyof typeof INBOX_LINE];

export function inboxLineKind(item: InboxRow): InboxLineKind {
  return itemLine(item).kind;
}

export const INBOX_SETTLED_STANDING = {
  ANSWERED: "Answered",
  STARTED: "Sent",
  RESOLVED: "Resolved",
  WITHDRAWN: "Withdrawn",
} as const;

export function inboxSettledStanding(
  item: InboxRow,
): (typeof INBOX_SETTLED_STANDING)[keyof typeof INBOX_SETTLED_STANDING] {
  if (item.status === INBOX_STATUS.ANSWERED) {
    return item.digest.allMember ? INBOX_SETTLED_STANDING.STARTED : INBOX_SETTLED_STANDING.ANSWERED;
  }

  if (item.closedBy !== undefined) return INBOX_SETTLED_STANDING.RESOLVED;

  return !item.digest.withdrawn && closedByMember(item)
    ? INBOX_SETTLED_STANDING.RESOLVED
    : INBOX_SETTLED_STANDING.WITHDRAWN;
}

function askLine(
  ask: InboxKnownAsk,
  ticked: readonly number[],
  read: (text: string) => string = plainWords,
): string {
  switch (ask.type) {
    case INBOX_ASK.DECIDE:
      return ask.options
        .map((option) =>
          recommendedLabels(ask).includes(option.label)
            ? `${option.label} (${RECOMMENDED.toLowerCase()})`
            : option.label,
        )
        .join(" / ");
    case INBOX_ASK.DO: {
      const steps = ask.steps.map((step) => read(step));

      if (steps.length === 0) return "Tick it when it's done";
      const done = new Set(ticked.filter((at) => at < steps.length));
      const next = steps.find((_, at) => !done.has(at));

      if (next === undefined) return `Every step ticked${PREVIEW_PART}${INBOX_BOX_WORDS.SEND}`;
      const left = steps.length - done.size;

      return `${countWords(left, TERM.STEP)} left${PREVIEW_PART}${next}`;
    }

    case INBOX_ASK.ANSWER:
      return ask.fields === undefined
        ? WRITE_AN_ANSWER
        : fillInWords(ask.fields.map((field) => field.label));
    case INBOX_ASK.SETUP:
      return ask.title;
  }
}

export const INBOX_ASK_LINE = {
  [INBOX_ASK.DECIDE]: INBOX_LINE.DECIDE,
  [INBOX_ASK.DO]: INBOX_LINE.DO,
  [INBOX_ASK.ANSWER]: INBOX_LINE.ANSWER,
  [INBOX_ASK.SETUP]: INBOX_LINE.DO,
} as const satisfies Record<InboxKnownAsk["type"], InboxLineKind>;

interface ItemLine {
  readonly kind: InboxLineKind;
  readonly ask: InboxKnownAsk | undefined;
  readonly words: string;
  readonly heard: string;
  readonly byAgent: boolean;
  readonly member: InboxMember | undefined;
  readonly slackAuthor?: InboxSlackAuthor | undefined;
  readonly via?: WriteVia | undefined;
  readonly pieces: readonly InboxLinePiece[];
}

export type InboxLinePiece = string | InboxMessageFile;

const CHIP_PLACE = { OPEN: "\uE000", CLOSE: "\uE001" } as const;

const CHIP_PLACED = /\uE000(\d+)\uE001/gu;

const CHIP_PLACE_CHARACTERS = /[\uE000\uE001]/gu;

const itemLines = new WeakMap<InboxRow, ItemLine>();

function itemLine(item: InboxRow): ItemLine {
  const held = itemLines.get(item);

  if (held !== undefined) return held;
  const { digest } = item;
  const asking = digest.openAsks.at(-1)?.ask;
  const last = digest.tail.at(-1);

  const resolved =
    item.status === INBOX_STATUS.CLOSED &&
    inboxSettledStanding(item) === INBOX_SETTLED_STANDING.RESOLVED;

  const line: ItemLine = resolved
    ? {
        kind: INBOX_LINE.RESOLVED,
        ask: undefined,
        words: INBOX_SETTLED_STANDING.RESOLVED,
        heard: INBOX_SETTLED_STANDING.RESOLVED,
        byAgent: true,
        member: undefined,
        pieces: [INBOX_SETTLED_STANDING.RESOLVED],
      }
    : asking !== undefined && knownAsk(asking) && !inboxAgentsTurn(item)
      ? {
          kind: INBOX_ASK_LINE[asking.type],
          ask: asking,
          words: askLine(asking, []),
          heard: askLine(asking, []),
          byAgent: true,
          member: undefined,
          pieces: [askLine(asking, [])],
        }
      : {
          kind: last?.answers === undefined ? INBOX_LINE.SAID : INBOX_LINE.SETTLED,
          ask: undefined,
          ...(last === undefined ? { words: "", pieces: [""] } : placedLine(digest, last)),
          heard: last === undefined ? "" : lastWords(digest, last, heardWords),
          byAgent: last === undefined || last.author === INBOX_MESSAGE_AUTHOR.AGENT,
          member: last?.member,
          slackAuthor: last?.slackAuthor,
          via: last?.via,
        };

  itemLines.set(item, line);

  return line;
}

export function inboxLineAsk(item: InboxRow): InboxKnownAsk | undefined {
  return itemLine(item).ask;
}

const INBOX_DID = {
  ASKED: "asked",
  NEEDS_YOU: "needs you",
  ANSWERED: "answered",
  RESOLVED: "resolved",
  WROTE: "wrote",
} as const;

type InboxDid = (typeof INBOX_DID)[keyof typeof INBOX_DID];

type InboxActor =
  | { readonly agent: true }
  | {
      readonly agent: false;
      readonly member: InboxMember | undefined;
      readonly slackAuthor?: InboxSlackAuthor | undefined;
      readonly via?: WriteVia | undefined;
    };

const ACTIVITY_PRESSES_MOST = 4;

const ACTIVITY_PRESS_CHARACTERS_MOST = 28;

export interface InboxActivity {
  readonly kind: InboxLineKind;
  readonly by: InboxActor;
  readonly did: InboxDid;
  readonly needsYou: boolean;
  readonly aside: string | undefined;
  readonly decide: InboxDecideAsk | undefined;
}

function stepsLeft(steps: number): string {
  return `${countWords(steps, TERM.STEP)} left`;
}

function pressable(ask: InboxDecideAsk): boolean {
  const characters = ask.options.reduce((sum, option) => sum + option.label.length, 0);

  return (
    ask.multiple !== true &&
    ask.options.length <= ACTIVITY_PRESSES_MOST &&
    characters <= ACTIVITY_PRESS_CHARACTERS_MOST &&
    ask.options.every((option) => option.detail === undefined) &&
    !optionsCarryMedia(ask)
  );
}

export function inboxActivity(item: InboxRow, readerId: string | undefined): InboxActivity {
  const line = itemLine(item);
  const { ask } = line;

  if (ask !== undefined) {
    const needsYou = needsReader(item, readerId);
    const doing = ask.type === INBOX_ASK.DO;

    return {
      kind: line.kind,
      by: { agent: true },
      did: doing && needsYou ? INBOX_DID.NEEDS_YOU : INBOX_DID.ASKED,
      needsYou,
      aside: doing && ask.steps.length > 0 ? stepsLeft(ask.steps.length) : undefined,
      decide: ask.type === INBOX_ASK.DECIDE && needsYou && pressable(ask) ? ask : undefined,
    };
  }

  if (line.kind === INBOX_LINE.RESOLVED) {
    return {
      kind: line.kind,
      by: { agent: false, member: item.closedBy },
      did: INBOX_DID.RESOLVED,
      needsYou: false,
      aside: undefined,
      decide: undefined,
    };
  }

  return {
    kind: line.kind,
    by: line.byAgent
      ? { agent: true }
      : { agent: false, member: line.member, slackAuthor: line.slackAuthor, via: line.via },
    did: line.kind === INBOX_LINE.SETTLED ? INBOX_DID.ANSWERED : INBOX_DID.WROTE,
    needsYou: false,
    aside: undefined,
    decide: undefined,
  };
}

export function inboxPreviewPieces(
  item: InboxRow,
  nameOf: (member: InboxMember | undefined) => string,
  ticked?: readonly number[],
  links?: PlainLinkNames,
): readonly InboxLinePiece[] {
  const line = itemLine(item);

  if (line.ask !== undefined) {
    return [linksNamed(previewOf(line, nameOf, ticked, line.words), links)];
  }

  const pieces = line.pieces.map((piece) =>
    Predicate.isString(piece) ? linksNamed(piece, links) : piece,
  );

  return line.byAgent ? pieces : [`${lineWriterName(line, nameOf)}: `, ...pieces];
}

export interface InboxPreviewMarkdown {
  readonly words: string;
  readonly files: NonNullable<InboxMessage["files"]>;
}

export function inboxPreviewMarkdown(
  item: InboxRow,
  nameOf: (member: InboxMember | undefined) => string,
): InboxPreviewMarkdown {
  const line = itemLine(item);

  if (line.ask !== undefined) return { words: askLine(line.ask, [], String), files: [] };
  const last = item.digest.tail.at(-1);

  if (line.kind === INBOX_LINE.RESOLVED || last === undefined) {
    return { words: line.words, files: [] };
  }

  return messageMarkdown(item.digest, last, nameOf);
}

export function inboxLatestMarkdown(
  item: InboxRow,
  nameOf: (member: InboxMember | undefined) => string,
): InboxPreviewMarkdown {
  const last = item.digest.tail.at(-1);

  return last === undefined ? { words: "", files: [] } : messageMarkdown(item.digest, last, nameOf);
}

function messageMarkdown(
  digest: InboxDigest,
  last: InboxMessage,
  nameOf: (member: InboxMember | undefined) => string,
): InboxPreviewMarkdown {
  const byAgent = last.author === INBOX_MESSAGE_AUTHOR.AGENT;
  const files = byAgent ? [] : (last.files ?? []);
  const names = files.map((file) => file.name);
  const words = lastWords(digest, last, (text) => filesMarked(text.trim(), names));
  const writer = last.slackAuthor?.name ?? `${nameOf(last.member)}${writeViaWords(last.via)}`;

  return { words: byAgent ? words : `${writer}: ${words}`, files };
}

export function inboxPreviewPlaces(item: InboxRow): readonly ReadLink[] {
  return placesSpelledIn(itemLine(item).words);
}

export function inboxLineFiles(item: InboxRow): readonly InboxMessageFile[] {
  const files = itemLine(item).pieces.filter(
    (piece): piece is InboxMessageFile => !Predicate.isString(piece),
  );

  return [...new Set(files)];
}

type PlacedLineResult = { readonly words: string; readonly pieces: readonly InboxLinePiece[] };

function placedLine(digest: InboxDigest, last: InboxMessage): PlacedLineResult {
  const files = last.author === INBOX_MESSAGE_AUTHOR.AGENT ? [] : (last.files ?? []);

  if (files.length === 0) {
    const words = lastWords(digest, last, plainWords);

    return { words, pieces: [words] };
  }

  const placed = lastWords(digest, last, (text) => plainWords(chipMarked(text, files)));
  const pieces: InboxLinePiece[] = [];
  let at = 0;

  for (const match of placed.matchAll(CHIP_PLACED)) {
    const file = files[Number(match[1])];

    if (file === undefined) continue;
    const before = placed.slice(at, match.index);
    pieces.push(...(before === "" ? [] : [before]), file);
    at = match.index + match[0].length;
  }

  const after = placed.slice(at);

  if (after !== "" || pieces.length === 0) pieces.push(after);

  const words = pieces
    .map((piece) => (Predicate.isString(piece) ? piece : fileMarker(piece.name)))
    .join("");

  return { words, pieces };
}

function chipMarked(text: string, files: readonly InboxMessageFile[]): string {
  const words = text.replace(CHIP_PLACE_CHARACTERS, "");
  let marked = "";
  let at = 0;

  for (const marker of fileMarkers(words)) {
    const index = files.findIndex(
      (file) =>
        file.name === marker.name &&
        (!isPictureName(file.name) || file.mediaType.startsWith("image/")),
    );

    if (index === -1) continue;
    marked += `${words.slice(at, marker.start)}${CHIP_PLACE.OPEN}${String(index)}${CHIP_PLACE.CLOSE}`;
    at = marker.end;
  }

  return marked + words.slice(at);
}

function lineWriterName(
  line: ItemLine,
  nameOf: (member: InboxMember | undefined) => string,
): string {
  return line.slackAuthor?.name ?? `${nameOf(line.member)}${writeViaWords(line.via)}`;
}

function previewOf(
  line: ItemLine,
  nameOf: (member: InboxMember | undefined) => string,
  ticked: readonly number[] | undefined,
  words: string,
): string {
  if (line.ask !== undefined) {
    return ticked === undefined || ticked.length === 0 ? line.words : askLine(line.ask, ticked);
  }

  return line.byAgent ? words : `${lineWriterName(line, nameOf)}: ${words}`;
}

function heardWords(text: string): string {
  return firstWords(markersAsNames(text));
}

function firstWords(text: string): string {
  return (
    text
      .split("\n")
      .map(plainWords)
      .find((line) => line !== "") ?? ""
  );
}

function answerPreviewWords(answers: InboxAnswers, ask: InboxReadAsk | undefined): string {
  const answered = answeredAsk(ask, answers);

  return answered.reply === INBOX_REPLY.CHOSE && answered.picks.length > 0
    ? answered.picks.map((pick) => pick.label).join(", ")
    : answerWords(answered);
}

function lastWords(
  digest: InboxDigest,
  last: InboxMessage,
  read: (text: string) => string,
): string {
  const words = read(last.text);
  const answers = last.answers;

  if (answers === undefined) return words === "" ? (filesWords(last.files) ?? "") : words;
  const stamp = answerPreviewWords(answers, digest.answeredAsk);

  return words === "" ? stamp : `${stamp}${PREVIEW_PART}${words}`;
}

export interface InboxHolder {
  readonly task: TaskSummary;
}

export interface InboxHolderAgent {
  readonly id: string;
  readonly name: string;
  readonly model: string;
  readonly workspaceId: string;
  readonly repository: string | null;
  readonly kind?: AgentKind | undefined;
  readonly face?: ManagerFace | undefined;
}

export interface InboxAgentHolder {
  readonly agent: InboxHolderAgent;
}

export type InboxAnyHolder = InboxHolder | InboxAgentHolder;

export function holderTask(holder: InboxAnyHolder | undefined): TaskSummary | undefined {
  return holder !== undefined && "task" in holder ? holder.task : undefined;
}

export function holderName(holder: InboxAnyHolder): string {
  return "task" in holder ? holder.task.name : holder.agent.name;
}

export function holderWorkspaceId(holder: InboxAnyHolder): string {
  return "task" in holder ? holder.task.workspaceId : holder.agent.workspaceId;
}

export function holderRepository(holder: InboxAnyHolder): string | null {
  return "task" in holder ? holder.task.repository : holder.agent.repository;
}

const keptHolders = new WeakMap<TaskSummary, InboxHolder>();

export function taskHolder(task: TaskSummary): InboxHolder {
  const kept = keptHolders.get(task);

  if (kept !== undefined) return kept;
  const holder: InboxHolder = { task };
  keptHolders.set(task, holder);

  return holder;
}

const keptAgentHolders = new WeakMap<InboxHolderAgent, InboxAgentHolder>();

export function agentHolder(agent: InboxHolderAgent): InboxAgentHolder {
  const kept = keptAgentHolders.get(agent);

  if (kept !== undefined) return kept;
  const holder: InboxAgentHolder = { agent };
  keptAgentHolders.set(agent, holder);

  return holder;
}

function optionWords(options: readonly { label: string; detail?: string }[]): readonly string[] {
  return options.flatMap((option) => [option.label, option.detail ?? ""]);
}

function fieldWords(fields: readonly InboxForm["fields"][number][]): readonly string[] {
  return fields.flatMap((field) => [field.label, ...(field.options ?? [])]);
}

function valueWords(values: readonly InboxFormValue[] | undefined): readonly string[] {
  return (values ?? []).flatMap((each) => [each.label, fieldValueWords(each.value)]);
}

function askWords(ask: InboxReadAsk | undefined): readonly string[] {
  if (ask === undefined || !knownAsk(ask)) return [];

  if (ask.type === INBOX_ASK.DECIDE) return optionWords(ask.options);

  if (ask.type === INBOX_ASK.DO) return ask.steps.map(plainWords);

  if (ask.type === INBOX_ASK.SETUP) return [ask.title, ask.detail ?? ""];

  return fieldWords(ask.fields ?? []);
}

export function inboxMessageWords(message: InboxMessage): readonly string[] {
  return [
    plainWords(markersAsNames(message.text)),
    ...askWords(message.ask),
    ...(message.answers?.choices ?? []),
    ...valueWords(message.answers?.values),
  ].filter((each) => each.length > 0);
}

const itemWords = new WeakMap<InboxItem, readonly string[]>();

function inboxItemWords(item: InboxItem): readonly string[] {
  const kept = itemWords.get(item);

  if (kept !== undefined) return kept;

  const said = (item.thread ?? []).flatMap(inboxMessageWords);
  const words = [item.title, ...said].filter((each) => each.length > 0);
  itemWords.set(item, words);

  return words;
}

export interface InboxSearch {
  readonly tokens: readonly string[];
  readonly wordsOf: (row: InboxRow) => readonly string[];
}

export function inboxSearchWordsOf(
  itemOf: (itemId: string) => InboxItem | undefined,
): (row: InboxRow) => readonly string[] {
  return (row) => {
    const item = itemOf(row.id);

    return item === undefined ? [row.title] : inboxItemWords(item);
  };
}

const NO_KEPT_WORDS: readonly string[] = [];

export function inboxKeptSearchWordsOf(
  keptWords: ReadonlyMap<string, readonly string[]>,
  beyondItemOf: (itemId: string) => InboxItem | undefined,
): (row: InboxRow) => readonly string[] {
  return (row) => {
    const beyond = beyondItemOf(row.id);

    return beyond === undefined
      ? [row.title, ...(keptWords.get(row.id) ?? NO_KEPT_WORDS)]
      : inboxItemWords(beyond);
  };
}

function searchedItem(
  holder: InboxAnyHolder,
  item: InboxRow,
  search: InboxSearch | undefined,
): boolean {
  return (
    search === undefined ||
    search.tokens.length === 0 ||
    matchesTokens([holderName(holder), ...search.wordsOf(item)], search.tokens)
  );
}

export type InboxReads<Item extends InboxFields = InboxRow> = ReadonlyMap<string, readonly Item[]>;

export function inboxGroups<Item extends InboxFields = InboxRow>(
  read: InboxReads<Item>,
  holders: {
    readonly tasks: readonly { readonly taskId: string }[];
    readonly listed: readonly TaskSummary[];
  },
): readonly InboxGroup<InboxHolder, Item>[] {
  const listed = new Map(holders.listed.map((task) => [task.id, task]));

  return holders.tasks.flatMap(({ taskId }) => {
    const task = listed.get(taskId);

    if (task === undefined) return [];

    return [inboxGroup(taskHolder(task), read.get(taskId) ?? NO_ITEMS)];
  });
}

export const INBOX_SHOW = {
  NEEDS_ME: "needs-me",
  OPEN: "to-do",
  ALL: "all",
  REMINDERS: "reminders",
} as const;

export type InboxShow = (typeof INBOX_SHOW)[keyof typeof INBOX_SHOW];

export const INBOX_WHOSE = {
  EVERYONE: "everyone",
  MINE: "mine",
  PERSON: "person",
} as const;

export type InboxWhose =
  | { readonly kind: typeof INBOX_WHOSE.EVERYONE }
  | { readonly kind: typeof INBOX_WHOSE.MINE }
  | { readonly kind: typeof INBOX_WHOSE.PERSON; readonly userId: string; readonly name: string };

const EVERYONES: InboxWhose = { kind: INBOX_WHOSE.EVERYONE };

export const MINE: InboxWhose = { kind: INBOX_WHOSE.MINE };

export interface InboxCounts {
  readonly [INBOX_SHOW.NEEDS_ME]: number;
  readonly [INBOX_SHOW.OPEN]: number;
  readonly [INBOX_SHOW.ALL]: number;
  readonly [INBOX_SHOW.REMINDERS]: number;
}

export interface InboxGroup<
  Holder extends InboxAnyHolder = InboxHolder,
  Item extends InboxFields = InboxRow,
> {
  readonly holder: Holder;
  readonly items: readonly Item[];
}

export interface InboxListed<Holder extends InboxAnyHolder = InboxHolder> {
  readonly holder: Holder;
  readonly item: InboxRow;
}

const NO_ITEMS: readonly never[] = [];

const keptGroups = new WeakMap<InboxAnyHolder, InboxGroup<InboxAnyHolder, InboxFields>>();

const rowGroups = new WeakMap<InboxGroup<InboxAnyHolder, InboxItem>, InboxGroup<InboxAnyHolder>>();

export function inboxGroup<Holder extends InboxAnyHolder, Item extends InboxFields = InboxRow>(
  holder: Holder,
  items: readonly Item[],
): InboxGroup<Holder, Item> {
  const kept = keptGroups.get(holder);

  if (kept?.items === items) {
    // SAFETY: a holder's kept group holds that very holder and these very items, so it is of their own kinds.
    return kept as InboxGroup<Holder, Item>;
  }

  const group = { holder, items };
  keptGroups.set(holder, group);

  return group;
}

export function inboxRowGroups<Holder extends InboxAnyHolder>(
  groups: readonly InboxGroup<Holder, InboxItem>[],
): readonly InboxGroup<Holder>[] {
  return groups.map((group) => {
    const kept = rowGroups.get(group);

    if (kept !== undefined) {
      // SAFETY: a group's kept rows hold that very group's holder, so they are of the holder's own kind.
      return kept as InboxGroup<Holder>;
    }

    const rows = { holder: group.holder, items: inboxRowsOf(group.items) };
    rowGroups.set(group, rows);

    return rows;
  });
}

const keptListed = new WeakMap<InboxRow, InboxListed<InboxAnyHolder>>();

function inboxListed<Holder extends InboxAnyHolder>(
  holder: Holder,
  item: InboxRow,
): InboxListed<Holder> {
  const kept = keptListed.get(item);

  if (kept?.holder === holder) {
    // SAFETY: an item kept under this very holder is listed under the holder's own kind.
    return kept as InboxListed<Holder>;
  }

  const listed = { holder, item };
  keptListed.set(item, listed);

  return listed;
}

export interface InboxListView<Holder extends InboxAnyHolder = InboxHolder> {
  readonly readerId: string | undefined;
  readonly items: readonly InboxListed<Holder>[];
  readonly runs?: InboxRunsView | undefined;
}

export const INBOX_RUN = {
  PINNED: "pinned",
  REST: "rest",
} as const;

export type InboxRun = (typeof INBOX_RUN)[keyof typeof INBOX_RUN];

export const INBOX_RUNS: readonly InboxRun[] = [INBOX_RUN.PINNED, INBOX_RUN.REST];

export const INBOX_RUN_LABEL = {
  [INBOX_RUN.PINNED]: "Pinned",
  [INBOX_RUN.REST]: "Everything else",
} as const satisfies Record<InboxRun, string>;

interface InboxRunsView {
  readonly counts: Readonly<Record<InboxRun, number>>;
  readonly folded: ReadonlySet<InboxRun>;
}

const NO_FOLDS: ReadonlySet<InboxRun> = new Set();

export function readersItem(item: InboxFields, readerId: string | undefined): boolean {
  const waitsOn = inboxWaitsOn(item)?.userId;

  return waitsOn === undefined || readerId === undefined || waitsOn === readerId;
}

function needsReader(item: InboxRow, readerId: string | undefined): boolean {
  return (
    item.status === INBOX_STATUS.OPEN &&
    item.digest.openAsks.length > 0 &&
    readersItem(item, readerId) &&
    !inboxAgentsTurn(item)
  );
}

export function waitsOnReaderNow(
  item: InboxRow,
  readerId: string | undefined,
  now: number,
): boolean {
  return needsReader(item, readerId) && !inboxItemPutOff(item, now);
}

export interface InboxWaiting {
  readonly byTask: ReadonlyMap<string, number>;
  readonly byAgent: ReadonlyMap<string, number>;
  readonly total: number;
}

export const NO_INBOX_WAITING: InboxWaiting = { byTask: new Map(), byAgent: new Map(), total: 0 };

export interface InboxWaitingAt {
  readonly waiting: ReadonlyMap<string | undefined, InboxWaiting>;
  readonly nextReminderDue: number | undefined;
}

function inboxWaitingIn(
  groups: readonly InboxGroup<InboxAnyHolder>[],
  readerId: string | undefined,
  now: number,
): ReadonlyMap<string | undefined, InboxWaiting> {
  const counts = new Map<
    string | undefined,
    { byTask: Map<string, number>; byAgent: Map<string, number>; total: number }
  >();

  const countIn = (workspaceId: string | undefined) => {
    const held = counts.get(workspaceId) ?? { byTask: new Map(), byAgent: new Map(), total: 0 };
    counts.set(workspaceId, held);

    return held;
  };

  for (const { holder, items } of groups) {
    const waiting = items.filter((item) => waitsOnReaderNow(item, readerId, now));

    if (waiting.length === 0) continue;
    const task = holderTask(holder);

    for (const held of [countIn(holderWorkspaceId(holder)), countIn(undefined)]) {
      held.total += waiting.length;

      if (task !== undefined) held.byTask.set(task.id, waiting.length);

      for (const item of waiting)
        held.byAgent.set(item.agentId, (held.byAgent.get(item.agentId) ?? 0) + 1);
    }
  }

  return counts;
}

function inboxNextReminderDue(
  groups: readonly InboxGroup<InboxAnyHolder>[],
  now: number,
): number | undefined {
  let next: number | undefined;

  for (const { items } of groups) {
    for (const { remindAt } of items) {
      if (remindAt !== undefined && remindAt > now && (next === undefined || remindAt < next)) {
        next = remindAt;
      }
    }
  }

  return next;
}

export function inboxWaitingAt(
  groups: readonly InboxGroup<InboxAnyHolder>[],
  readerId: string | undefined,
  now: number,
): InboxWaitingAt {
  return {
    waiting: inboxWaitingIn(groups, readerId, now),
    nextReminderDue: inboxNextReminderDue(groups, now),
  };
}

function sameWaiting(one: InboxWaiting, other: InboxWaiting): boolean {
  const sameCounts = (a: ReadonlyMap<string, number>, b: ReadonlyMap<string, number>) =>
    a.size === b.size && [...a].every(([key, count]) => b.get(key) === count);

  return (
    one.total === other.total &&
    sameCounts(one.byTask, other.byTask) &&
    sameCounts(one.byAgent, other.byAgent)
  );
}

export function inboxWaitingKept(
  previous: ReadonlyMap<string | undefined, InboxWaiting>,
  next: ReadonlyMap<string | undefined, InboxWaiting>,
): ReadonlyMap<string | undefined, InboxWaiting> {
  return new Map(
    [...next].map(([workspaceId, counts]) => {
      const held = previous.get(workspaceId);

      return [workspaceId, held !== undefined && sameWaiting(held, counts) ? held : counts];
    }),
  );
}

export function threadsWords(count: number): string {
  return countWords(count, TERM.THREAD);
}

const AGENT_THREADS_WAITING_WORDS = "Inbox";

export interface AgentThreadsLine {
  readonly words: string;
  readonly waiting: number;
  readonly opens: InboxRow;
}

function postedBy(agentId: string): (item: Pick<InboxFields, "agentId">) => boolean {
  return (item) => item.agentId === agentId;
}

export function agentInboxGroups<Holder extends InboxAnyHolder, Item extends InboxFields>(
  groups: readonly InboxGroup<Holder, Item>[],
  agentId: string,
): InboxGroup<Holder, Item>[] {
  const posts = postedBy(agentId);

  return groups.flatMap((group) => {
    const items = group.items.filter(posts);

    return items.length === 0 ? [] : [{ holder: group.holder, items }];
  });
}

export interface AgentThreadsRead {
  readonly attending: readonly InboxRow[];
  readonly posted: readonly InboxRow[] | undefined;
}

export function agentThreadsLine(
  read: AgentThreadsRead,
  agentId: string,
  readerId: string | undefined,
  now: number,
): AgentThreadsLine | undefined {
  const posts = postedBy(agentId);

  const waiting = read.attending
    .filter(posts)
    .filter((item) => waitsOnReaderNow(item, readerId, now))
    .toSorted((a, b) => a.postedAt - b.postedAt);

  const oldest = waiting[0];

  if (oldest !== undefined) {
    return { words: AGENT_THREADS_WAITING_WORDS, waiting: waiting.length, opens: oldest };
  }

  const posted = read.posted?.filter(posts) ?? [];
  const latest = posted.toSorted((a, b) => b.updatedAt - a.updatedAt)[0];

  return latest === undefined
    ? undefined
    : { words: threadsWords(posted.length), waiting: 0, opens: latest };
}

export function acknowledgedOnOpen(item: InboxRow, readerId: string | undefined): boolean {
  return (
    readerId !== undefined && readersItem(item, readerId) && awaitsNod(item) && !item.needsReply
  );
}

export interface InboxOpened {
  readonly id: string;
  readonly revision: number;
}

export interface InboxOpening {
  readonly opened: InboxOpened;
  readonly nods: boolean;
}

export function nodOnOpen(
  was: InboxOpened | undefined,
  item: InboxRow,
  readerId: string,
  draft: { readonly note: string; readonly attachments: readonly unknown[] },
): InboxOpening {
  if (was !== undefined && was.id === item.id && was.revision === item.revision) {
    return { opened: was, nods: false };
  }

  const empty = draft.note.trim() === "" && draft.attachments.length === 0;

  return {
    opened: { id: item.id, revision: item.revision },
    nods: empty && acknowledgedOnOpen(item, readerId),
  };
}

export function settledOnRead(item: InboxRow, readerId: string | undefined, now: number): boolean {
  return acknowledgedOnOpen(item, readerId) && !inboxItemPutOff(item, now);
}

export function needsYou(
  listed: InboxListed<InboxAnyHolder>,
  readerId: string | undefined,
): boolean {
  return needsReader(listed.item, readerId);
}

export function openItems<Holder extends InboxAnyHolder>(
  groups: readonly InboxGroup<Holder>[],
): readonly InboxListed<Holder>[] {
  return groups
    .flatMap(({ holder, items }) => items.map((item) => inboxListed(holder, item)))
    .filter((listed) => needsYou(listed, undefined))
    .toSorted((a, b) => newestFirst(a.item, b.item));
}

function newestFirst(a: InboxFields, b: InboxFields): number {
  return b.updatedAt - a.updatedAt;
}

export interface InboxPlace {
  readonly at: number;
}

const NO_PLACES: ReadonlyMap<string, InboxPlace> = new Map();

function whoseItem(whose: InboxWhose, item: InboxFields, readerId: string | undefined): boolean {
  switch (whose.kind) {
    case INBOX_WHOSE.EVERYONE:
      return true;
    case INBOX_WHOSE.MINE:
      return readersItem(item, readerId);
    case INBOX_WHOSE.PERSON:
      return inboxWaitsOn(item)?.userId === whose.userId;
  }
}

function narrowedByWhose(show: InboxShow): boolean {
  return show !== INBOX_SHOW.NEEDS_ME;
}

function scopedItem(
  show: InboxShow,
  whose: InboxWhose,
  item: InboxRow,
  readerId: string | undefined,
): boolean {
  return (
    showsItem(show, item, readerId) && (!narrowedByWhose(show) || whoseItem(whose, item, readerId))
  );
}

export function inboxList<Holder extends InboxAnyHolder>(
  tasks: readonly InboxGroup<Holder>[],
  view: {
    readonly show: InboxShow;
    readonly chosen: string | undefined;
    readonly readerId: string | undefined;
    readonly whose?: InboxWhose | undefined;
    readonly search?: InboxSearch | undefined;
    readonly places?: ReadonlyMap<string, InboxPlace> | undefined;
    readonly pinnedFirst?: boolean | undefined;
    readonly folded?: ReadonlySet<InboxRun> | undefined;
  },
): InboxListView<Holder> {
  const { readerId, whose = EVERYONES, search, places = NO_PLACES } = view;
  const pinnedFirst = view.pinnedFirst === true;
  const at = (item: InboxRow): number => places.get(item.id)?.at ?? item.updatedAt;

  const rank = ({ holder }: InboxListed<Holder>): number =>
    pinnedFirst && isPinned(holder) ? 1 : 0;

  const items = tasks
    .flatMap(({ holder, items }) =>
      items
        .filter(
          (item) =>
            (scopedItem(view.show, whose, item, readerId) && searchedItem(holder, item, search)) ||
            item.id === view.chosen,
        )
        .map((item) => inboxListed(holder, item)),
    )
    .toSorted((a, b) => rank(b) - rank(a) || at(b.item) - at(a.item));

  const pinned = pinnedFirst ? items.filter(({ holder }) => isPinned(holder)).length : 0;

  if (pinned === 0) return { items, readerId };

  const folded = (search?.tokens.length ?? 0) > 0 ? NO_FOLDS : (view.folded ?? NO_FOLDS);

  return {
    items,
    readerId,
    runs: {
      counts: { [INBOX_RUN.PINNED]: pinned, [INBOX_RUN.REST]: items.length - pinned },
      folded,
    },
  };
}

function isPinned(holder: InboxAnyHolder): boolean {
  return holderTask(holder)?.pinnedAt !== undefined;
}

function inboxRunOf({ holder }: InboxListed<InboxAnyHolder>): InboxRun {
  return isPinned(holder) ? INBOX_RUN.PINNED : INBOX_RUN.REST;
}

export interface InboxPinnedRun<Holder extends InboxAnyHolder = InboxHolder> {
  readonly run: InboxRun;
  readonly items: readonly InboxListed<Holder>[];
  readonly count: number;
  readonly folded: boolean;
}

export function inboxPinnedRuns<Holder extends InboxAnyHolder>(
  view: InboxListView<Holder>,
): readonly InboxPinnedRun<Holder>[] | undefined {
  const { runs } = view;

  if (runs === undefined) return undefined;

  // SAFETY: an empty list holds no item, so it is a list of any holder's kind.
  const none = NO_LISTED as readonly InboxListed<Holder>[];

  return INBOX_RUNS.flatMap((run) =>
    runs.counts[run] === 0
      ? []
      : [
          {
            run,
            items: runs.folded.has(run)
              ? none
              : view.items.filter((listed) => inboxRunOf(listed) === run),
            count: runs.counts[run],
            folded: runs.folded.has(run),
          },
        ],
  );
}

const NO_LISTED: readonly InboxListed<InboxAnyHolder>[] = [];

export function inboxShownItems<Holder extends InboxAnyHolder>(
  view: InboxListView<Holder>,
  kept?: string,
): readonly InboxListed<Holder>[] {
  const folded = view.runs?.folded;

  if (folded === undefined || folded.size === 0) return view.items;

  return view.items.filter((listed) => !folded.has(inboxRunOf(listed)) || listed.item.id === kept);
}

function inboxItemQuietlySettled(item: InboxFields): boolean {
  return (
    item.status === INBOX_STATUS.CLOSED &&
    item.closedBy === undefined &&
    item.closedReason !== undefined &&
    item.markedUnread !== true &&
    item.settledAt !== undefined &&
    item.updatedAt <= item.settledAt
  );
}

export function isUnread(item: InboxFields): boolean {
  return item.unread === true && !inboxItemQuietlySettled(item);
}

export function hasReminder(item: InboxFields): boolean {
  return item.remindAt !== undefined;
}

export function inboxItemPutOff(
  item: Pick<InboxItem, "remindAt" | "setAside">,
  now: number,
): boolean {
  return item.setAside === true || (item.remindAt !== undefined && item.remindAt > now);
}

export function inboxItemAtNow<Item extends InboxFields>(item: Item, now: number): Item {
  const { remindAt, ...rest } = item;

  if (remindAt === undefined || remindAt > now) return item;

  // SAFETY: every item's reminder is optional, so the item without it, changed later, is of the item's own kind.
  return { ...rest, updatedAt: Math.max(item.updatedAt, remindAt) } as Item;
}

export function inboxAtNow<Holder extends InboxAnyHolder>(
  groups: readonly InboxGroup<Holder>[],
  now: number,
): readonly InboxGroup<Holder>[] {
  return groups.map((group) => {
    const items = group.items.map((item) => inboxItemAtNow(item, now));

    return items.every((item, index) => item === group.items[index]) ? group : { ...group, items };
  });
}

function closedQuietly(item: InboxFields): boolean {
  if (item.status !== INBOX_STATUS.CLOSED || item.markedUnread === true) return false;

  return item.updatedAt <= (item.settledAt ?? item.updatedAt);
}

export function isDone(item: InboxFields): boolean {
  return item.status !== INBOX_STATUS.OPEN && (!isUnread(item) || closedQuietly(item));
}

function heldForLater(item: InboxFields): boolean {
  return hasReminder(item) || item.setAside === true;
}

function showsItem(show: InboxShow, item: InboxRow, readerId: string | undefined): boolean {
  switch (show) {
    case INBOX_SHOW.NEEDS_ME:
      return threadNeedsReader(item, readerId) && !heldForLater(item);
    case INBOX_SHOW.OPEN:
      return !isDone(item) && !inboxAgentsTurn(item) && !heldForLater(item);
    case INBOX_SHOW.ALL:
      return !heldForLater(item);
    case INBOX_SHOW.REMINDERS:
      return heldForLater(item);
  }
}

export function inboxCounts(
  tasks: readonly InboxGroup<InboxAnyHolder>[],
  readerId: string | undefined,
  whose: InboxWhose = EVERYONES,
): InboxCounts {
  const items = tasks.flatMap(({ holder, items }) =>
    items.map((item) => inboxListed(holder, item)),
  );

  const count = (show: InboxShow) =>
    items.filter(({ item }) => scopedItem(show, whose, item, readerId)).length;

  return {
    [INBOX_SHOW.NEEDS_ME]: count(INBOX_SHOW.NEEDS_ME),
    [INBOX_SHOW.OPEN]: count(INBOX_SHOW.OPEN),
    [INBOX_SHOW.ALL]: count(INBOX_SHOW.ALL),
    [INBOX_SHOW.REMINDERS]: count(INBOX_SHOW.REMINDERS),
  };
}

type InboxMessageFile = NonNullable<InboxMessage["files"]>[number];

export interface InboxCommentFiles {
  readonly pictures: readonly InboxMessageFile[];
  readonly others: readonly InboxMessageFile[];
}

export function inboxCommentFiles(
  files: readonly InboxMessageFile[],
  words: string | undefined,
  itemId: string,
): InboxCommentFiles {
  const picture = (file: InboxMessageFile) =>
    attachmentView({ name: file.name, mediaType: file.mediaType, url: "" }) ===
      ATTACHMENT_VIEW.IMAGE || isPlayedType(file.mediaType);

  const drawn = new Set(
    words === undefined ? [] : picturesDrawn(words, itemId).map((each) => each.attachmentId),
  );

  const after = files.filter((file) => !(picture(file) && drawn.has(file.attachmentId)));

  return {
    pictures: after.filter(picture),
    others: after.filter((file) => !picture(file)),
  };
}

function picturesDrawn(
  text: string,
  itemId: string,
): readonly { readonly at: number; readonly attachmentId: string }[] {
  return [...text.matchAll(INBOX_PICTURE_IN_WORDS)].flatMap((match) => {
    if (insideCode(text, match.index)) return [];
    const named = inboxAttachmentOf(inboxPictureDestination(match[2] ?? ""));

    return named?.itemId === itemId ? [{ at: match.index, attachmentId: named.attachmentId }] : [];
  });
}

const MEMBER_WORDS = {
  YOU: "You",
  FORMER: "Former member",
} as const;

export function inboxMemberName(
  member: InboxMember | undefined,
  readerId: string | undefined,
): string {
  if (member === undefined) return MEMBER_WORDS.FORMER;

  return readerId !== undefined && member.userId === readerId ? MEMBER_WORDS.YOU : member.name;
}

export const INBOX_MEDIA = {
  PICTURE: "picture",
  VIDEO: "video",
  AUDIO: "audio",
  FILE: "file",
} as const;

type InboxMediaKind = (typeof INBOX_MEDIA)[keyof typeof INBOX_MEDIA];

interface CarriedSize {
  readonly width?: number;
  readonly height?: number;
}

export interface InboxMessageMedia extends CarriedSize {
  readonly kind: InboxMediaKind;
  readonly attachmentId: string;
  readonly name: string;
  readonly mediaType: string;
  readonly marks?: readonly RecordingMark[] | undefined;
  readonly comparison?: RecordingComparisonWire | undefined;
}

export interface InboxThreadMessage {
  readonly id: string;
  readonly writer: {
    readonly name: string;
    readonly agent: boolean;
    readonly userId?: string | undefined;
    readonly slackPicture?: string | undefined;
    readonly via?: WriteVia | undefined;
  };
  readonly at: number;
  readonly words: string;
  readonly typed: boolean;
  readonly media: readonly InboxMessageMedia[];
  readonly named: ReadonlyMap<string, InboxMessageMedia>;
  readonly drawn: readonly InboxDrawnMedia[];
  readonly stamp?: AnswerStamp | undefined;
  readonly values?: readonly InboxAnswerValue[] | undefined;
}

interface InboxAnswerValue {
  readonly label: string;
  readonly words: string;
}

interface InboxDrawnMedia extends CarriedSize {
  readonly kind: Exclude<InboxMediaKind, typeof INBOX_MEDIA.FILE>;
  readonly attachmentId: string;
  readonly marks?: readonly RecordingMark[] | undefined;
  readonly comparison?: RecordingComparisonWire | undefined;
}

function carriedSize(file: InboxMessageFile | undefined): CarriedSize {
  return file?.width === undefined || file.height === undefined
    ? {}
    : { width: file.width, height: file.height };
}

function mediaKindOf(file: InboxMessageFile): InboxMediaKind {
  const view = attachmentView({ name: file.name, mediaType: file.mediaType, url: "" });

  if (view === ATTACHMENT_VIEW.IMAGE) return INBOX_MEDIA.PICTURE;

  if (view === ATTACHMENT_VIEW.VIDEO) return INBOX_MEDIA.VIDEO;

  if (view === ATTACHMENT_VIEW.AUDIO) return INBOX_MEDIA.AUDIO;

  return INBOX_MEDIA.FILE;
}

const MEMBER_PICTURES = {
  nameOf: (file: InboxMessageFile) => file.name,
  isPicture: (file: InboxMessageFile) => mediaKindOf(file) === INBOX_MEDIA.PICTURE,
  renamed: (file: InboxMessageFile, name: string) => ({ ...file, name }),
};

function threadWriter(
  message: InboxMessage,
  agent: boolean,
  agentName: string,
  readerId: string | undefined,
): InboxThreadMessage["writer"] {
  if (agent) return { name: agentName, agent };
  const { slackAuthor } = message;

  if (slackAuthor === undefined) {
    return {
      name: inboxMemberName(message.member, readerId),
      agent,
      userId: message.member?.userId,
      ...(message.via === undefined ? undefined : { via: message.via }),
    };
  }

  const slackPicture = slackAvatarUrl(slackAuthor.picture);

  return {
    name: slackAuthor.name,
    agent,
    ...(slackPicture === undefined ? undefined : { slackPicture }),
  };
}

export function inboxThreadMessages(
  item: InboxItem,
  agentName: string,
  readerId: string | undefined,
): readonly InboxThreadMessage[] {
  return (item.thread ?? []).map((message) => {
    const agent = message.author === INBOX_MESSAGE_AUTHOR.AGENT;

    const inline = new Set(
      picturesDrawn(message.text, item.id).map(({ attachmentId }) => attachmentId),
    );

    const { words: text, files: sent } = agent
      ? { words: message.text, files: message.files ?? [] }
      : markedPictures(message.text, message.files ?? [], {
          ...MEMBER_PICTURES,
          isPicture: (file) => MEMBER_PICTURES.isPicture(file) && !inline.has(file.attachmentId),
        });

    const carried = new Map(sent.map((file) => [file.attachmentId, file]));

    const drawn = picturesDrawn(text, item.id).map(({ attachmentId }) => {
      const file = carried.get(attachmentId);

      const kind = file === undefined ? INBOX_MEDIA.PICTURE : mediaKindOf(file);

      return {
        kind: kind === INBOX_MEDIA.FILE ? INBOX_MEDIA.PICTURE : kind,
        attachmentId,
        ...carriedSize(file),
        ...(file?.marks === undefined ? undefined : { marks: file.marks }),
        ...(file?.comparison === undefined ? undefined : { comparison: file.comparison }),
      };
    });

    const drawnIds = new Set(drawn.map(({ attachmentId }) => attachmentId));

    const onCard =
      message.ask?.status === INBOX_ASK_STATUS.OPEN ? optionFileIds(message.ask) : new Set();

    const files = inboxCommentFiles(sent, text, item.id);

    const markers = new Set(agent ? [] : fileMarkers(text).map(({ name }) => name));

    const named = new Map<string, InboxMessageMedia>();

    const media = [...files.pictures, ...files.others].flatMap((file): InboxMessageMedia[] => {
      const kind = mediaKindOf(file);
      const drawnInPlace = kind !== INBOX_MEDIA.FILE && drawnIds.has(file.attachmentId);

      if (drawnInPlace || onCard.has(file.attachmentId)) return [];

      const shown: InboxMessageMedia = {
        kind,
        attachmentId: file.attachmentId,
        name: file.name,
        mediaType: file.mediaType,
        ...carriedSize(file),
        ...(file.marks === undefined ? undefined : { marks: file.marks }),
        ...(file.comparison === undefined ? undefined : { comparison: file.comparison }),
      };

      if (kind !== INBOX_MEDIA.PICTURE || !markers.has(file.name) || named.has(file.name)) {
        return [shown];
      }

      named.set(file.name, shown);

      return [];
    });

    const { answers } = message;

    const asked =
      answers === undefined ? undefined : item.thread?.find(({ id }) => id === answers.ask);

    return {
      id: message.id,
      writer: threadWriter(message, agent, agentName, readerId),
      at: message.createdAt,
      words: markersAsNames(text, named),
      typed: !agent,
      media,
      named,
      drawn,
      ...(answers === undefined ? undefined : { stamp: messageStamp(answers, asked?.ask) }),
      ...((answers?.values ?? []).length === 0
        ? undefined
        : {
            values: (answers?.values ?? []).map(({ label, value }) => ({
              label,
              words: fieldValueWords(value),
            })),
          }),
    };
  });
}

export const NEEDS_YOU = {
  LABEL: "Needs you",
  COUNT: { one: "needs you", many: "need you" } satisfies {
    readonly one: string;
    readonly many: string;
  },
  NONE: "Nothing needs you",
} as const;

export function needsYouWords(count: number): string {
  return countWords(count, NEEDS_YOU.COUNT);
}

export function threadsWaitingWords(waiting: number): string {
  return waiting === 1
    ? `1 thread ${NEEDS_YOU.COUNT.one}`
    : `${waiting} threads ${NEEDS_YOU.COUNT.many}`;
}

export function waitingByAgent<Item extends Pick<InboxItem, "agentId">>(
  waiting: readonly Item[],
): ReadonlyMap<string, readonly Item[]> {
  const byAgent = new Map<string, Item[]>();

  for (const item of waiting)
    byAgent.set(item.agentId, [...(byAgent.get(item.agentId) ?? []), item]);

  return byAgent;
}

function resolvedByMember(item: InboxItem): boolean {
  return inboxSettledStanding(inboxRowOf(item)) === INBOX_SETTLED_STANDING.RESOLVED;
}

export const INBOX_THREAD_EVENT = {
  RESOLVED: "resolved",
  WITHDRAWN: "withdrawn",
  REPLACED: "replaced",
} as const;

export const INBOX_EVENT_WORDS = {
  RESOLVED: "resolved this without an answer",
  WITHDREW: "withdrew this ask",
  REPLACED_BY_QUESTION: "replaced this with a newer question",
  REPLACED_BY_MESSAGE: "replaced this with a newer message",
  REPLACED: "replaced this",
} as const;

export interface InboxCloser {
  readonly userId: string;
  readonly name: string | undefined;
}

export type InboxThreadEventLine = { readonly key: string } & (
  | {
      readonly kind: typeof INBOX_THREAD_EVENT.RESOLVED;
      readonly closer: InboxCloser | undefined;
      readonly note: InboxMessage | undefined;
      readonly at: number | undefined;
    }
  | {
      readonly kind: typeof INBOX_THREAD_EVENT.WITHDRAWN;
      readonly reason: string;
      readonly note: InboxMessage | undefined;
      readonly noteChatId: string | undefined;
      readonly at: number | undefined;
    }
  | {
      readonly kind: typeof INBOX_THREAD_EVENT.REPLACED;
      readonly by: InboxMessage | undefined;
      readonly replacement: InboxReplacement | undefined;
      readonly at: number | undefined;
    }
);

export type InboxThreadEventsAfter = ReadonlyMap<number, readonly InboxThreadEventLine[]>;

function standsAfter(
  thread: readonly InboxMessage[],
  from: number,
  at: number | undefined,
): number {
  if (at === undefined) return from;

  return Math.max(
    from,
    thread.findLastIndex((message) => message.createdAt <= at),
  );
}

function closeNote(
  thread: readonly InboxMessage[],
  at: number | undefined,
  closerId: string | undefined,
): InboxMessage | undefined {
  if (at === undefined) return undefined;

  return thread.find(
    (message) =>
      message.author === INBOX_MESSAGE_AUTHOR.MEMBER &&
      message.answers === undefined &&
      message.createdAt === at &&
      (closerId === undefined || message.member?.userId === closerId),
  );
}

function withdrawNote(
  thread: readonly InboxMessage[],
  noteId: string | undefined,
): InboxMessage | undefined {
  return noteId === undefined ? undefined : thread.find((message) => message.id === noteId);
}

function closerOf(
  item: InboxItem,
  closerId: string | undefined,
  note: InboxMessage | undefined,
): InboxCloser | undefined {
  if (closerId === undefined) return note?.member;
  const named = [item.closedBy, note?.member].find((ref) => ref?.userId === closerId);

  return { userId: closerId, name: named?.name };
}

function replacingPost(thread: readonly InboxMessage[], index: number): number {
  const later = (message: InboxMessage, at: number) =>
    at > index && message.author === INBOX_MESSAGE_AUTHOR.AGENT;

  const asked = thread.findIndex((message, at) => later(message, at) && message.ask !== undefined);

  return asked === -1 ? thread.findIndex(later) : asked;
}

function withdrawnByStandingClose(
  item: InboxItem,
  thread: readonly InboxMessage[],
  index: number,
): boolean {
  const ask = thread[index]?.ask;

  if (!resolvedByMember(item) || ask?.status !== INBOX_ASK_STATUS.WITHDRAWN) return false;

  if (ask.withdrawnReason !== undefined) return false;

  if (ask.withdrawnAt !== undefined) return ask.withdrawnAt === item.settledAt;

  return thread.findLastIndex((message) => message.ask !== undefined) === index;
}

function askEvent(
  item: InboxItem,
  thread: readonly InboxMessage[],
  index: number,
): { readonly after: number; readonly line: InboxThreadEventLine } | undefined {
  const message = thread[index];
  const ask = message?.ask;

  if (message === undefined || ask === undefined) return undefined;
  const key = message.id;

  if (ask.status === INBOX_ASK_STATUS.REPLACED) {
    const next = replacingPost(thread, index);
    const by = next === -1 ? undefined : thread[next];
    const replacement = by === undefined ? item.replacedBy : undefined;
    const at = by?.createdAt ?? (replacement === undefined ? undefined : item.settledAt);
    const line = { key, kind: INBOX_THREAD_EVENT.REPLACED, by, replacement, at } as const;

    if (replacement !== undefined) return { after: standsAfter(thread, index, at), line };

    return { after: next === -1 ? index : next - 1, line };
  }

  if (ask.status !== INBOX_ASK_STATUS.WITHDRAWN) return undefined;

  if (ask.withdrawnReason !== undefined) {
    const reason = ask.withdrawnReason;
    const at = ask.withdrawnAt;
    const note = withdrawNote(thread, ask.withdrawnNote?.id);
    const noteChatId = ask.withdrawnNote?.chatId;

    const line = {
      key,
      kind: INBOX_THREAD_EVENT.WITHDRAWN,
      reason,
      note,
      noteChatId,
      at,
    } as const;

    return { after: standsAfter(thread, index, ask.withdrawnAt), line };
  }

  const standing = withdrawnByStandingClose(item, thread, index);
  const at = ask.withdrawnAt ?? (standing ? item.settledAt : undefined);
  const closerId = ask.withdrawnBy ?? (standing ? item.closedBy?.userId : undefined);
  const note = closeNote(thread, at, closerId);

  const line = {
    key,
    kind: INBOX_THREAD_EVENT.RESOLVED,
    closer: closerOf(item, closerId, note),
    note,
    at,
  } as const;

  return { after: standsAfter(thread, index, at), line };
}

export function inboxThreadEvents(
  item: InboxItem,
  thread: readonly InboxMessage[],
): InboxThreadEventsAfter {
  const events = new Map<number, InboxThreadEventLine[]>();

  const add = (after: number, line: InboxThreadEventLine) => {
    events.set(after, [...(events.get(after) ?? []), line]);
  };

  thread.forEach((_, index) => {
    const event = askEvent(item, thread, index);

    if (event !== undefined) add(event.after, event.line);
  });
  const askless = !thread.some((_, index) => withdrawnByStandingClose(item, thread, index));

  if (resolvedByMember(item) && askless) {
    const settled = item.settledAt;

    const after =
      settled === undefined
        ? thread.length - 1
        : thread.findLastIndex((message) => message.createdAt <= settled);

    const note = closeNote(thread, settled, item.closedBy?.userId);
    add(after, {
      key: item.id,
      kind: INBOX_THREAD_EVENT.RESOLVED,
      closer: closerOf(item, item.closedBy?.userId, note),
      note,
      at: settled,
    });
  }

  return events;
}

function eventNotes(
  events: InboxThreadEventsAfter,
  kind: typeof INBOX_THREAD_EVENT.RESOLVED | typeof INBOX_THREAD_EVENT.WITHDRAWN,
): ReadonlySet<string> {
  const notes = new Set<string>();

  for (const lines of events.values()) {
    for (const line of lines) {
      if (line.kind === kind && line.note !== undefined) notes.add(line.note.id);
    }
  }

  return notes;
}

export function inboxCloseNotes(events: InboxThreadEventsAfter): ReadonlySet<string> {
  return eventNotes(events, INBOX_THREAD_EVENT.RESOLVED);
}

export function inboxWithdrawNotes(events: InboxThreadEventsAfter): ReadonlySet<string> {
  return eventNotes(events, INBOX_THREAD_EVENT.WITHDRAWN);
}

export const SETTLED_SAID = {
  RESOLVED: "resolved",
  WITHDREW: "withdrew",
  REPLACED_BY_QUESTION: "replaced-by-question",
  REPLACED_BY_MESSAGE: "replaced-by-message",
  REPLACED: "replaced",
} as const;

export type SettledSaid = (typeof SETTLED_SAID)[keyof typeof SETTLED_SAID];

export const SETTLED_DID = {
  [SETTLED_SAID.RESOLVED]: INBOX_EVENT_WORDS.RESOLVED,
  [SETTLED_SAID.WITHDREW]: INBOX_EVENT_WORDS.WITHDREW,
  [SETTLED_SAID.REPLACED_BY_QUESTION]: INBOX_EVENT_WORDS.REPLACED_BY_QUESTION,
  [SETTLED_SAID.REPLACED_BY_MESSAGE]: INBOX_EVENT_WORDS.REPLACED_BY_MESSAGE,
  [SETTLED_SAID.REPLACED]: INBOX_EVENT_WORDS.REPLACED,
} as const satisfies Record<SettledSaid, string>;

export function inboxReplacedSaid(
  by: InboxMessage | undefined,
  replacement?: InboxReplacement,
): SettledSaid {
  if (replacement !== undefined) return SETTLED_SAID.REPLACED_BY_QUESTION;

  if (by === undefined) return SETTLED_SAID.REPLACED;

  return by.ask === undefined
    ? SETTLED_SAID.REPLACED_BY_MESSAGE
    : SETTLED_SAID.REPLACED_BY_QUESTION;
}

function inboxReplacedDid(
  by: InboxMessage | undefined,
  replacement: InboxReplacement | undefined,
): string {
  return SETTLED_DID[inboxReplacedSaid(by, replacement)];
}

function inboxEventStands(line: InboxThreadEventLine): boolean {
  return line.kind === INBOX_THREAD_EVENT.REPLACED || line.note === undefined;
}

export interface InboxThreadEventShown {
  readonly key: string;
  readonly who: {
    readonly name: string;
    readonly agent: boolean;
    readonly id?: string | undefined;
  };
  readonly did: string;
  readonly at: number | undefined;
  readonly reason?: string | undefined;
  readonly replacement?: InboxReplacement | undefined;
}

const SOMEONE = "Someone";

function closerName(
  closer: InboxCloser | undefined,
  readerId: string | undefined,
  memberName: (userId: string) => string | undefined,
): string {
  if (closer === undefined) return SOMEONE;

  if (readerId !== undefined && closer.userId === readerId) return MEMBER_WORDS.YOU;

  return closer.name ?? memberName(closer.userId) ?? MEMBER_WORDS.FORMER;
}

export interface InboxEventNames {
  readonly agentName: string;
  readonly readerId: string | undefined;
  readonly memberName: (userId: string) => string | undefined;
}

export function inboxEventShown(
  line: InboxThreadEventLine,
  names: InboxEventNames,
): InboxThreadEventShown {
  const at = line.at;
  const agent = { name: names.agentName, agent: true };

  switch (line.kind) {
    case INBOX_THREAD_EVENT.RESOLVED:
      return {
        key: line.key,
        who: {
          name: closerName(line.closer, names.readerId, names.memberName),
          agent: false,
          id: line.closer?.userId,
        },
        did: INBOX_EVENT_WORDS.RESOLVED,
        at,
      };
    case INBOX_THREAD_EVENT.WITHDRAWN:
      return {
        key: line.key,
        who: agent,
        did: INBOX_EVENT_WORDS.WITHDREW,
        at,
        reason: line.reason,
      };
    case INBOX_THREAD_EVENT.REPLACED:
      return {
        key: line.key,
        who: agent,
        did: inboxReplacedDid(line.by, line.replacement),
        at,
        ...(line.replacement === undefined ? undefined : { replacement: line.replacement }),
      };
  }
}

export function inboxThreadEventsShown(
  item: InboxItem,
  names: InboxEventNames,
): ReadonlyMap<number, readonly InboxThreadEventShown[]> {
  const shown = new Map<number, readonly InboxThreadEventShown[]>();

  for (const [after, lines] of inboxThreadEvents(item, item.thread ?? [])) {
    const standing = lines.filter(inboxEventStands);

    if (standing.length > 0)
      shown.set(
        after,
        standing.map((line) => inboxEventShown(line, names)),
      );
  }

  return shown;
}
