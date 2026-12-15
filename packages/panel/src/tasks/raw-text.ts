import { inboxAskingThread } from "@repo/features/inbox-digest";
import type { InboxItem, InboxMessage } from "@repo/features/inbox-wire";
import type { EditVersion } from "@repo/features/manager-chat-view";

export const RAW_TEXT_WORDS = {
  VIEW: "View raw text",
  TITLE: "Raw text",
  TEXT: "Text",
  ASK: "Ask",
  VERSIONS_UNREAD: "Earlier versions could not be read.",
} as const;

export interface RawBlock {
  readonly title: string;
  readonly text: string;
}

export type RawAsk = Pick<InboxMessage, "ask" | "addressedTo">;

export interface RawSource {
  readonly text: string;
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

export function rawTextBlocks(source: RawSource): readonly RawBlock[] {
  const text: RawBlock = { title: RAW_TEXT_WORDS.TEXT, text: source.text };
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
