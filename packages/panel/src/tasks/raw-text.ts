import { type MarkedPicture, wordsWithPictures } from "@repo/features/chat-picture-places";
import { inboxAskingThread } from "@repo/features/inbox-digest";
import type { InboxItem, InboxMessage } from "@repo/features/inbox-wire";
import type { ManagerChatAttachment } from "@repo/features/manager-chat-live";
import type { EditVersion } from "@repo/features/manager-chat-view";
import { formatBytes } from "@repo/features/number-format";
import {
  SENT_BLOCK,
  SENT_TURN_HARNESS,
  SENT_TURN_SOURCE,
  type SentImageBlock,
  type SentTurn,
  type SentTurnHarness,
  type SentTurnSource,
} from "@repo/features/sent-turn-wire";

export const RAW_TEXT_WORDS = {
  VIEW: "View raw text",
  TITLE: "Raw text",
  TEXT: "Text",
  ASK: "Ask",
  VERSIONS_UNREAD: "Couldn't load earlier versions.",
  SENT: "Sent to the model",
  SENT_UNREAD: "Couldn't read what was sent to the model. Only the agent's owner can see it.",
  UNSENT: "This message didn't reach the model as a turn.",
  INSTRUCTIONS: "Instructions",
  NOT_KEPT: "Not kept as an attachment, so it can't be drawn here.",
  INLINE: "sent inline as base64",
} as const;

const SOURCE_WORDS = {
  [SENT_TURN_SOURCE.TRANSCRIPT]: "Read from Claude Code's transcript of this turn.",
  [SENT_TURN_SOURCE.REBUILT]:
    "Rebuilt now, may differ from what was sent. The time and the message are rebuilt; notes about the task, memories, and changed rules that the turn may have opened with are not.",
} as const satisfies Record<SentTurnSource, string>;

const INSTRUCTIONS_WORDS = {
  [SENT_TURN_HARNESS.CLAUDE_CODE]:
    "Rebuilt now, may differ from what was sent. Appended to Claude Code's own system prompt, which isn't shown.",
  [SENT_TURN_HARNESS.CODEX]:
    "Rebuilt now, may differ from what was sent. Given to Codex as its developer instructions.",
  [SENT_TURN_HARNESS.CURSOR]:
    "Rebuilt now, may differ from what was sent. Put before the session's first message, inside <coder_instructions>.",
  [SENT_TURN_HARNESS.GEMINI]:
    "Rebuilt now, may differ from what was sent. Put before the session's first message, inside <coder_instructions>.",
  [SENT_TURN_HARNESS.GROK_BUILD]: "Rebuilt now, may differ from what was sent.",
  [SENT_TURN_HARNESS.UNKNOWN]: "Rebuilt now, may differ from what was sent.",
} as const satisfies Record<SentTurnHarness, string>;

const INSTRUCTIONS_LEFT_OUT =
  "Leaves out the commit author and the connected apps, which are read at launch.";

export const SENT_ROW = {
  TEXT: "text",
  IMAGE: "image",
} as const;

export type SentRow =
  | { readonly kind: typeof SENT_ROW.TEXT; readonly key: string; readonly block: RawBlock }
  | {
      readonly kind: typeof SENT_ROW.IMAGE;
      readonly key: string;
      readonly title: string;
      readonly caption: string;
      readonly image: SentImageBlock;
    };

export interface SentView {
  readonly source: string;
  readonly rows: readonly SentRow[];
  readonly instructions: RawBlock | undefined;
  readonly instructionsNote: string;
}

function blockTitle(at: number, kind: string): string {
  return `Block ${at + 1} · ${kind}`;
}

function imageCaption(image: SentImageBlock): string {
  const size =
    image.width === undefined || image.height === undefined
      ? []
      : [`${image.width} × ${image.height}`];

  return [
    image.mediaType,
    ...size,
    `${formatBytes(image.byteCount)} (${image.byteCount} bytes)`,
    RAW_TEXT_WORDS.INLINE,
  ].join(" · ");
}

export function sentView(turn: SentTurn): SentView {
  const rows = turn.blocks.map((block, at): SentRow => {
    const key = String(at);

    if (block.type === SENT_BLOCK.TEXT) {
      return {
        kind: SENT_ROW.TEXT,
        key,
        block: { title: blockTitle(at, SENT_BLOCK.TEXT), text: block.text },
      };
    }

    return {
      kind: SENT_ROW.IMAGE,
      key,
      title: blockTitle(at, SENT_BLOCK.IMAGE),
      caption: imageCaption(block),
      image: block,
    };
  });

  return {
    source: SOURCE_WORDS[turn.source],
    rows,
    instructions:
      turn.instructions === ""
        ? undefined
        : { title: RAW_TEXT_WORDS.INSTRUCTIONS, text: turn.instructions },
    instructionsNote: `${INSTRUCTIONS_WORDS[turn.harness]} ${INSTRUCTIONS_LEFT_OUT}`,
  };
}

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
