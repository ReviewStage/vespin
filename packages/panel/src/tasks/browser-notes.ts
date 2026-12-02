import {
  AGENT_ATTACHMENT_TYPE,
  AGENT_BOUNDS,
  type AgentAttachment,
  type MessageComment,
} from "@repo/features/agent-wire";
import type { BrowserLivePickedElement } from "@repo/features/browser-live-wire";
import { cutReply, MESSAGE_BLOCK, messageText } from "@repo/features/reply-quote";
import { COMMENT_LINE_BOUNDS } from "@repo/wire";

export const BROWSER_NOTE_MAX_CHARS = 1_000;

export interface BrowserNotePage {
  readonly title: string;
  readonly address: string;
}

export type BrowserNoteElement = Omit<BrowserLivePickedElement, "crop">;

export interface BrowserNote {
  readonly words: string;
  readonly element: BrowserNoteElement;
  readonly page: BrowserNotePage;
  readonly attachments: readonly AgentAttachment[];
}

export interface BrowserNotesMessage {
  readonly text: string;
  readonly attachments: readonly AgentAttachment[];
  readonly comment: MessageComment;
}

const quoted = (words: string) => JSON.stringify(words);

export function browserNoteCrop(element: BrowserLivePickedElement): AgentAttachment {
  return { name: "element.jpg", mediaType: AGENT_ATTACHMENT_TYPE.JPEG, data: element.crop };
}

export function browserNoteElement(element: BrowserNoteElement): string {
  if (element.role === "") return element.selector;

  return element.name === "" ? element.role : `${element.role} ${quoted(element.name)}`;
}

function fileName(place: number, file: AgentAttachment): string {
  return `note-${String(place)}-${file.name}`;
}

function noteLines(note: BrowserNote, place: number): readonly string[] {
  const { element } = note;
  const box = element.pageBox;
  const round = (value: number) => String(Math.round(value));
  const saysMore = element.text !== "" && element.text !== element.name;

  return [
    `${String(place)}. ${quoted(note.words.trim())}`,
    `   Page: ${quoted(note.page.title)}, ${note.page.address}`,
    `   Element: ${element.role === "" ? element.selector : `${browserNoteElement(element)}, ${element.selector}`}`,
    `   Ref: ${element.ref} on tab ${element.tab}, until the page reloads`,
    `   Tag: ${element.tag}`,
    ...(saysMore ? [`   Text: ${quoted(element.text)}`] : []),
    `   Box: ${round(box.x)},${round(box.y)} ${round(box.width)}×${round(box.height)} (CSS pixels of the visible page)`,
    ...(note.attachments.length === 0
      ? []
      : [`   Files: ${note.attachments.map((file) => fileName(place, file)).join(", ")}`]),
  ];
}

function commentWords(notes: readonly BrowserNote[], summary: string): string {
  return messageText([
    ...(summary === "" ? [] : [{ kind: MESSAGE_BLOCK.WORDS, lines: summary.split("\n") }]),
    ...notes.flatMap((note) => [
      { kind: MESSAGE_BLOCK.QUOTE, words: browserNoteElement(note.element) },
      { kind: MESSAGE_BLOCK.WORDS, lines: note.words.trim().split("\n") },
    ]),
  ]);
}

function notesComment(notes: readonly BrowserNote[], summary: string): MessageComment {
  return {
    title: cutReply(notes[0]?.page.title ?? "", COMMENT_LINE_BOUNDS.TITLE_CHARS),
    words: commentWords(notes, summary),
  };
}

export function browserNotesMessage(
  notes: readonly BrowserNote[],
  summary = "",
): BrowserNotesMessage {
  const said = summary.trim();

  const text = [
    ...(said === "" ? [] : [said]),
    "Notes on elements I picked in your browser:",
    ...notes.map((note, at) => noteLines(note, at + 1).join("\n")),
  ].join("\n\n");

  const attachments = notes.flatMap((note, at) =>
    note.attachments.map((file) => ({ ...file, name: fileName(at + 1, file) })),
  );

  return { text, attachments, comment: notesComment(notes, said) };
}

function bytesOf(base64: string): number {
  return Math.floor((base64.length * 3) / 4);
}

export function notesFit(notes: readonly BrowserNote[], summary = ""): boolean {
  const { text, attachments, comment } = browserNotesMessage(notes, summary);
  const bytes = attachments.reduce((sum, attachment) => sum + bytesOf(attachment.data), 0);

  return (
    attachments.length <= AGENT_BOUNDS.MAX_ATTACHMENTS &&
    text.length <= AGENT_BOUNDS.MAX_MESSAGE_CHARS &&
    comment.words.length <= COMMENT_LINE_BOUNDS.WORDS_CHARS &&
    bytes <= AGENT_BOUNDS.MAX_ATTACHMENTS_BYTES
  );
}
