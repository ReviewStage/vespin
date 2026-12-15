import type { InboxMessage } from "@repo/features/inbox-wire";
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

type RawAsk = Pick<InboxMessage, "ask" | "addressedTo">;

export interface RawSource {
  readonly text: string;
  readonly asks?: readonly RawAsk[] | undefined;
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
  const asked = (source.asks ?? []).filter((each) => each.ask !== undefined);

  const asks = asked.map(
    ({ ask, addressedTo }, at): RawBlock => ({
      title: asked.length === 1 ? RAW_TEXT_WORDS.ASK : `${RAW_TEXT_WORDS.ASK} ${at + 1}`,
      text: JSON.stringify(addressedTo === undefined ? { ask } : { addressedTo, ask }, null, 2),
    }),
  );

  return [{ title: RAW_TEXT_WORDS.TEXT, text: source.text }, ...asks];
}
