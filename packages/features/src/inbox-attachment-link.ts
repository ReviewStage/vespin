import { isLowercaseUuid } from "@repo/wire";
import { type LINK_DESTINATION, type LinkDestination, linkOf } from "./link-grammar.js";
import { isLinkHome } from "./link-home.js";
import { insideCode } from "./mention-link.js";
import { parsedUrl } from "./parsed-url.js";

const FILES_STEP = "files";

const HOLDER_STEPS: ReadonlySet<string> = new Set(["plan", "task", "agent"]);

const INBOX_STEP = "inbox";

const HOLDER_ID = /^[A-Za-z0-9_-]{1,200}$/u;

const MAX_ADDRESS_CHARS = 1_024;

const ALT_CHAR = String.raw`\\.|[^[\]\\\n]`;

const ALT_BRACKETS = String.raw`(?<!!)\[(?:${ALT_CHAR}|(?<!!)\[(?:${ALT_CHAR}){0,1000}\]){0,1000}\]`;

export const INBOX_PICTURE_IN_WORDS = new RegExp(
  String.raw`(?<!\\)!\[((?:${ALT_CHAR}|${ALT_BRACKETS}){0,1000})\]\([ \t]*(<[^<>\n]{1,1024}>|[^\s()<>]{1,1024})`,
  "gu",
);

const SCHEMED = /^[A-Za-z][A-Za-z0-9+.-]*:/u;

const TITLE_CLOSE: ReadonlyMap<string, string> = new Map([
  ['"', '"'],
  ["'", "'"],
  ["(", ")"],
]);

function blanksEndAt(text: string, from: number): number {
  let at = from;

  while (text[at] === " " || text[at] === "\t") at += 1;

  if (text[at] === "\r") at += 1;

  if (text[at] === "\n") at += 1;

  while (text[at] === " " || text[at] === "\t") at += 1;

  return at;
}

function pictureClosedAt(text: string, from: number): number | undefined {
  let at = blanksEndAt(text, from);
  const close = TITLE_CLOSE.get(text[at] ?? "");

  if (close !== undefined && at > from) {
    at += 1;

    while (text[at] !== close) {
      if (at >= text.length || text[at] === "\n" || (close === ")" && text[at] === "(")) {
        return undefined;
      }

      at += text[at] === "\\" ? 2 : 1;
    }

    at = blanksEndAt(text, at + 1);
  }

  return text[at] === ")" ? at + 1 : undefined;
}

export type InboxItemPlace = Extract<
  LinkDestination,
  { readonly kind: typeof LINK_DESTINATION.INBOX_ITEM }
>;

export interface InboxAttachmentRef {
  readonly itemId: string;
  readonly attachmentId: string;
}

export function inboxAttachmentAddress(
  item: InboxItemPlace,
  attachmentId: string,
  workspace: string,
): string {
  return `${linkOf(item, workspace)}/${FILES_STEP}/${attachmentId}`;
}

export function inboxAttachmentOf(address: string): InboxAttachmentRef | undefined {
  const url = address.length > MAX_ADDRESS_CHARS ? undefined : parsedUrl(address);

  if (url === undefined || !isLinkHome(url)) return undefined;

  if (url.search !== "" || url.hash !== "") return undefined;

  const [first, workspace, holder, holderId, inbox, itemId, files, attachmentId, ...rest] =
    url.pathname.split("/");

  const wellFormed =
    first === "" &&
    workspace !== undefined &&
    workspace !== "" &&
    holder !== undefined &&
    HOLDER_STEPS.has(holder) &&
    holderId !== undefined &&
    HOLDER_ID.test(holderId) &&
    inbox === INBOX_STEP &&
    files === FILES_STEP &&
    rest.length === 0;

  if (!wellFormed || itemId === undefined || attachmentId === undefined) return undefined;

  if (!isLowercaseUuid(itemId) || !isLowercaseUuid(attachmentId)) return undefined;

  return { itemId, attachmentId };
}

export function inboxPictureDestination(destination: string): string {
  return destination.startsWith("<") ? destination.slice(1, -1) : destination;
}

export function closedPictureDestinations(text: string): readonly string[] {
  const destinations = new Set<string>();

  for (const match of text.matchAll(INBOX_PICTURE_IN_WORDS)) {
    const destination = inboxPictureDestination(match[2] ?? "");
    const closed = pictureClosedAt(text, match.index + match[0].length);

    if (destination !== "" && closed !== undefined && !insideCode(text, match.index)) {
      destinations.add(destination);
    }
  }

  return [...destinations];
}

export function pictureCaptions(text: string): ReadonlyMap<string, string> {
  const captions = new Map<string, string>();

  for (const match of text.matchAll(INBOX_PICTURE_IN_WORDS)) {
    const destination = inboxPictureDestination(match[2] ?? "");
    const opened = match.index + match[0].length;
    const closed = pictureClosedAt(text, opened);

    if (closed === undefined || insideCode(text, match.index) || captions.has(destination)) {
      continue;
    }

    const title = text
      .slice(opened, closed - 1)
      .trim()
      .slice(1, -1);

    captions.set(
      destination,
      (title.trim() === "" ? (match[1] ?? "") : title).replace(/\\(.)/gu, "$1").trim(),
    );
  }

  return captions;
}

const MAX_UNCLOSED_SHOWN_CHARS = 200;

export function unclosedPictureEmbeds(text: string, most: number): readonly string[] {
  const unclosed: string[] = [];
  let at = 0;

  for (const match of text.matchAll(INBOX_PICTURE_IN_WORDS)) {
    if (unclosed.length >= most) break;

    if (match.index < at) continue;
    const closed = pictureClosedAt(text, match.index + match[0].length);

    if (closed !== undefined) {
      at = closed;
    } else if (!insideCode(text, match.index)) {
      const line = text.slice(match.index).split("\n", 1)[0] ?? "";

      unclosed.push(line.slice(0, MAX_UNCLOSED_SHOWN_CHARS).trimEnd());
    }
  }

  return unclosed;
}

export function inboxSandboxPicturePaths(text: string): readonly string[] {
  return closedPictureDestinations(text).filter((path) => !SCHEMED.test(path));
}

export interface PicturesCut {
  readonly text: string;
  readonly places: ReadonlyMap<string, number>;
}

function picturesCut(text: string, cut: (destination: string) => boolean): PicturesCut {
  const places = new Map<string, number>();
  let kept = "";
  let at = 0;

  for (const match of text.matchAll(INBOX_PICTURE_IN_WORDS)) {
    if (match.index < at) continue;
    const destination = inboxPictureDestination(match[2] ?? "");
    const opened = match.index + match[0].length;
    const closed = pictureClosedAt(text, opened);

    if (insideCode(text, match.index) || closed === undefined || !cut(destination)) continue;

    kept += text.slice(at, match.index);

    if (!places.has(destination)) places.set(destination, kept.length);
    at = closed;
  }

  return { text: kept + text.slice(at), places };
}

export function trimmedWithoutPictures(
  text: string,
  cut: (destination: string) => boolean,
): PicturesCut {
  const whole = picturesCut(text, cut);
  const trimmed = whole.text.trim();
  const lead = whole.text.length - whole.text.trimStart().length;

  const places = new Map(
    [...whole.places].map(([destination, at]) => [
      destination,
      Math.min(Math.max(at - lead, 0), trimmed.length),
    ]),
  );

  return { text: trimmed, places };
}

export function withoutSandboxPictures(text: string, cut: (path: string) => boolean): string {
  return picturesCut(text, (destination) => !SCHEMED.test(destination) && cut(destination)).text;
}
