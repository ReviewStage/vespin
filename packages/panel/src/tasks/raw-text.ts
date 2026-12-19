import { type MarkedPicture, wordsWithPictures } from "@repo/features/chat-picture-places";
import { inboxAskingThread } from "@repo/features/inbox-digest";
import type { InboxItem, InboxMessage } from "@repo/features/inbox-wire";
import type { ManagerChatAttachment } from "@repo/features/manager-chat-live";
import type { EditVersion } from "@repo/features/manager-chat-view";

export const RAW_TEXT_WORDS = {
  VIEW: "View raw text",
  TITLE: "Raw text",
  TEXT: "Text",
  ASK: "Ask",
  VERSIONS_UNREAD: "Couldn't load earlier versions.",
} as const;

export interface RawBlock {
  readonly title: string;
  readonly text: string;
}

export type RawAsk = Pick<InboxMessage, "ask" | "addressedTo">;

export interface RawSource {
  readonly text: string;
  readonly pictures?: readonly ManagerChatAttachment[] | undefined;
  readonly ask?: RawAsk | undefined;
}

export function itemAsk(item: InboxItem): RawAsk | undefined {
  return inboxAskingThread(item).findLast((message) => message.ask !== undefined);
}

function versionTitle(number: number): string {
  return `Version ${number}`;
}

export function rawVersionBlocks(earlier: readonly EditVersion[]): readonly RawBlock[] {
  return earlier.map(
    (version, at): RawBlock => ({ title: versionTitle(earlier.length - at), text: version.text }),
  );
}

function markedPictures(pictures: readonly ManagerChatAttachment[]): readonly MarkedPicture[] {
  return pictures.flatMap((picture) => {
    if (!("id" in picture)) return [];
    const caption = picture.caption ?? "";

    return [{ key: picture.id, name: picture.name ?? caption, caption, at: picture.at }];
  });
}

function sentText({ text, pictures = [] }: RawSource): string {
  const marked = markedPictures(pictures);

  return marked.length === 0 ? text : wordsWithPictures(text, marked).markdown;
}

export function rawTextBlocks(source: RawSource): readonly RawBlock[] {
  const text: RawBlock = { title: RAW_TEXT_WORDS.TEXT, text: sentText(source) };
  const ask = source.ask?.ask;

  if (ask === undefined) return [text];
  const { addressedTo } = source.ask ?? {};

  return [
    text,
    {
      title: RAW_TEXT_WORDS.ASK,
      text: JSON.stringify(addressedTo === undefined ? { ask } : { addressedTo, ask }, null, 2),
    },
  ];
}
