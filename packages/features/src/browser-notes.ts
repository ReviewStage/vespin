/**
 * browser-notes.ts -- notes a member wrote on elements they picked in an agent's Browser tab, as the one message the agent is sent: words that say where each element is, a crop of each, and the comment line the transcript draws in their place.
 *
 * The message lists the notes in the order they were picked. Each is the
 * member's words, the page it was picked on by its title and address, since
 * the tab may have moved on before the notes are sent, then what the agent finds the element by: its accessible role and name, as its
 * snapshot prints them, a selector that finds it alone in the page, its ref
 * and tab, which its browser tool acts on while the page stands, its opening tag, its
 * words where they say more than its name, its box in the visible page, and
 * the name of its picture, attached after the words as a JPEG in the order
 * the notes are listed. A message is a member's message like any other, so
 * it is bounded as one: as many notes as a message has files, and words and
 * pictures that fit one message (`notesFit`). The transcript draws the
 * message as a page comment's line, never as the words the agent reads:
 * the page's title, then each note's element quoted over the member's own
 * words (`MessageComment`).
 */

import { COMMENT_LINE_BOUNDS } from "@repo/wire";
import {
  AGENT_ATTACHMENT_TYPE,
  AGENT_BOUNDS,
  type AgentAttachment,
  type MessageComment,
} from "./agent-wire.js";
import type { BrowserLivePickedElement } from "./browser-live-wire.js";
import { cutReply, MESSAGE_BLOCK, messageText } from "./reply-quote.js";

/** The most characters of one note's words. */
export const BROWSER_NOTE_MAX_CHARS = 1_000;

/** The page a note was picked on, as its tab's pane named it then. */
export interface BrowserNotePage {
  readonly title: string;
  readonly address: string;
}

/** One note: the member's words, the element they are on, and the page it stood on when picked. */
export interface BrowserNote {
  readonly words: string;
  readonly element: BrowserLivePickedElement;
  readonly page: BrowserNotePage;
}

/** The message the notes make: its words, each note's picture, and the line the transcript draws in their place. */
export interface BrowserNotesMessage {
  readonly text: string;
  readonly attachments: readonly AgentAttachment[];
  readonly comment: MessageComment;
}

/** A JSON string's quoting, which escapes a quote or a line break inside the words. */
const quoted = (words: string) => JSON.stringify(words);

/** The element by its accessible role and name, `button "Place order"`; its selector where it has neither. */
export function browserNoteElement(element: BrowserLivePickedElement): string {
  if (element.role === "") return element.selector;

  return element.name === "" ? element.role : `${element.role} ${quoted(element.name)}`;
}

/** The picture of the note at a place, from one. */
function pictureName(place: number): string {
  return `note-${String(place)}.jpg`;
}

/** One note's lines, at its place from one. */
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
    `   Picture: ${pictureName(place)}`,
  ];
}

/** The words the notes' line draws: each note's element quoted over its words. */
function commentWords(notes: readonly BrowserNote[]): string {
  return messageText(
    notes.flatMap((note) => [
      { kind: MESSAGE_BLOCK.QUOTE, words: browserNoteElement(note.element) },
      { kind: MESSAGE_BLOCK.WORDS, lines: note.words.trim().split("\n") },
    ]),
  );
}

/** The notes as their line draws them: the first note's page by its title, and their words, which `notesFit` holds within the line's bound. */
function notesComment(notes: readonly BrowserNote[]): MessageComment {
  return {
    title: cutReply(notes[0]?.page.title ?? "", COMMENT_LINE_BOUNDS.TITLE_CHARS),
    words: commentWords(notes),
  };
}

/** The notes as the one message the agent is sent. */
export function browserNotesMessage(notes: readonly BrowserNote[]): BrowserNotesMessage {
  const text = [
    "Notes on elements I picked in your browser:",
    ...notes.map((note, at) => noteLines(note, at + 1).join("\n")),
  ].join("\n\n");

  const attachments = notes.map((note, at) => ({
    name: pictureName(at + 1),
    mediaType: AGENT_ATTACHMENT_TYPE.JPEG,
    data: note.element.crop,
  }));

  return { text, attachments, comment: notesComment(notes) };
}

/** How many bytes a base64 text spells: three in every four characters. */
function bytesOf(base64: string): number {
  return Math.floor((base64.length * 3) / 4);
}

/** Whether the notes fit one message: as many as it has files, words within its bound and within its line's, so the member's words are drawn whole, and pictures within its bytes. */
export function notesFit(notes: readonly BrowserNote[]): boolean {
  const { text, attachments } = browserNotesMessage(notes);
  const bytes = attachments.reduce((sum, attachment) => sum + bytesOf(attachment.data), 0);

  return (
    notes.length <= AGENT_BOUNDS.MAX_ATTACHMENTS &&
    text.length <= AGENT_BOUNDS.MAX_MESSAGE_CHARS &&
    commentWords(notes).length <= COMMENT_LINE_BOUNDS.WORDS_CHARS &&
    bytes <= AGENT_BOUNDS.MAX_ATTACHMENTS_BYTES
  );
}
