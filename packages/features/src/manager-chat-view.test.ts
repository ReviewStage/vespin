import { describe, expect, it } from "vitest";
import { EMOJI_SKIN_TONE, emojiInKeptTone, emojiToneOf } from "./emoji-model.js";
import { EMOJI_DATA } from "./generated/emoji-data.js";
import { SLACK_EMOJI_NAMES } from "./generated/slack-emoji-names.js";
import { INBOX_MESSAGE_AUTHOR, type InboxMessage } from "./inbox-wire.js";
import { MANAGER_CHAT_REACTION, reactionOfEmoji } from "./manager-chat-live.js";
import {
  chatQuickReaction,
  chatReactionCard,
  chatReactionWords,
  chatRunOpens,
  EDIT_HISTORY_READ,
  type EditVersion,
  editHistoryRead,
  inboxRunMark,
  threadButtonWords,
} from "./manager-chat-view.js";
import { slackEmojiIndex } from "./slack-emoji.js";

const CHARLES = { userId: "user-charles", name: "Charles" } as const;

const ADA = { userId: "user-ada", name: "Ada Lovelace" } as const;

const MINUTE = 60_000;

function said(
  at: number,
  member?: { readonly userId: string; readonly name: string },
): InboxMessage {
  return member === undefined
    ? { id: String(at), author: INBOX_MESSAGE_AUTHOR.AGENT, text: "On it.", createdAt: at }
    : {
        id: String(at),
        author: INBOX_MESSAGE_AUTHOR.MEMBER,
        member,
        text: "Ok",
        createdAt: at,
      };
}

describe("chatRunOpens", () => {
  it("groups an Inbox thread's messages by sender within ten minutes, and opens after a break", () => {
    const thread = [
      said(0),
      said(MINUTE),
      said(2 * MINUTE, CHARLES),
      said(2 * MINUTE + 30_000, CHARLES),
      said(3 * MINUTE, ADA),
      said(4 * MINUTE),
      said(15 * MINUTE),
      said(16 * MINUTE),
    ];

    const [first, second, third, fourth, fifth, sixth, seventh, eighth] = thread.map(inboxRunMark);

    expect(
      chatRunOpens([first, second, third, fourth, fifth, sixth, seventh, undefined, eighth]),
    ).toEqual([true, false, true, false, true, true, true, true, true]);
  });

  it("opens a run at every message carrying a Slack chip, and at the one after it", () => {
    const fromSlack = (at: number) => ({ ...inboxRunMark(said(at, ADA)), slackWritten: true });

    const postedToSlack = (at: number) => ({
      ...inboxRunMark(said(at, ADA)),
      slackMessageUrl: "https://slack.com/archives/C0001/p1764000000000200",
    });

    expect(
      chatRunOpens([
        inboxRunMark(said(0, ADA)),
        fromSlack(MINUTE),
        postedToSlack(2 * MINUTE),
        inboxRunMark(said(3 * MINUTE, ADA)),
        inboxRunMark(said(4 * MINUTE, ADA)),
      ]),
    ).toEqual([true, true, true, true, false]);
  });

  it("never groups two messages whose sender is unknown", () => {
    const gone = (at: number): InboxMessage => ({
      id: String(at),
      author: INBOX_MESSAGE_AUTHOR.MEMBER,
      text: "Ok",
      createdAt: at,
    });

    expect(chatRunOpens([gone(0), gone(MINUTE)].map(inboxRunMark))).toEqual([true, true]);
  });

  it("opens a run for a Slack teammate's answer kept under the owner's account, in either order", () => {
    const hunter: InboxMessage = {
      ...said(MINUTE, CHARLES),
      slackAuthor: { name: "Hunter" },
    };

    expect(chatRunOpens([said(0, CHARLES), hunter].map(inboxRunMark))).toEqual([true, true]);
    expect(chatRunOpens([hunter, said(2 * MINUTE, CHARLES)].map(inboxRunMark))).toEqual([
      true,
      true,
    ]);
  });

  it("opens a run when a member's messages switch between typed and an outside app, or between apps", () => {
    const typed = (at: number) => inboxRunMark(said(at, ADA));
    const via = (at: number, viaClientId: string) => ({ ...typed(at), viaClientId });

    expect(
      chatRunOpens([
        typed(0),
        via(MINUTE, "claude-code"),
        via(2 * MINUTE, "claude-code"),
        via(3 * MINUTE, "cursor"),
        typed(4 * MINUTE),
        typed(5 * MINUTE),
      ]),
    ).toEqual([true, true, false, true, true, false]);
  });
});

describe("threadButtonWords", () => {
  it.each([
    { count: 0, drafted: false, open: false, words: "Reply in thread" },
    { count: 2, drafted: false, open: false, words: "2 replies" },
    { count: 0, drafted: true, open: false, words: "1 draft" },
    { count: 2, drafted: true, open: false, words: "2 replies & 1 draft" },
    { count: 0, drafted: true, open: true, words: "Reply in thread" },
    { count: 2, drafted: true, open: true, words: "2 replies" },
  ])(
    "says $words for $count replies, drafted $drafted, open $open",
    ({ count, drafted, open, words }) => {
      expect(threadButtonWords(count, drafted, open)).toBe(words);
    },
  );
});

describe("chat reactions in a skin tone", () => {
  const index = slackEmojiIndex(SLACK_EMOJI_NAMES, EMOJI_DATA);
  const offered = Object.values(MANAGER_CHAT_REACTION);

  it.each(Object.values(EMOJI_SKIN_TONE))(
    "offers the quick reactions in the kept %s tone, under the name the picker gives them",
    (tone) => {
      const plain = offered.map((kind) => chatQuickReaction(kind, new Map()).emoji);
      const tones = emojiToneOf(plain.map((emoji) => ({ emoji, tone })));

      for (const [at, kind] of offered.entries()) {
        const quick = chatQuickReaction(kind, tones);

        const choice = EMOJI_DATA.flatMap((group) => group.emojis).find(
          (one) => one.emoji === plain[at],
        );

        expect(quick.emoji).toBe(choice && emojiInKeptTone(choice, tones));
        expect(reactionOfEmoji(index, quick.emoji)).toEqual({
          emoji: quick.emoji,
          name: quick.kind,
        });
      }
    },
  );

  it("says who reacted without the tone's Slack suffix", () => {
    const toned = { count: 1, reacted: true, by: [] };
    const thumb = { ...toned, kind: "thumbsup::skin-tone-4", emoji: "👍🏽" };
    const wave = { ...toned, kind: "wave::skin-tone-4", emoji: "👋🏽" };

    expect(chatReactionWords(thumb)).toBe("You reacted with thumbs up");
    expect(chatReactionCard(thumb).what).toBe("reacted with :thumbsup:");
    expect(chatReactionWords(wave)).toBe("You reacted with :wave:");
    expect(chatReactionCard(wave).what).toBe("reacted with :wave:");
  });
});

describe("editHistoryRead", () => {
  const EARLIER: readonly EditVersion[] = [{ text: "Earlier", writtenAt: 1_000 }];

  it("stays reading during the initial fetch and while paused with no data", () => {
    expect(
      editHistoryRead({ isFetching: true, isError: false, versions: undefined, refused: false }),
    ).toEqual({ state: EDIT_HISTORY_READ.READING });

    expect(
      editHistoryRead({ isFetching: false, isError: false, versions: undefined, refused: false }),
    ).toEqual({ state: EDIT_HISTORY_READ.READING });
  });

  it("reads while any refetch runs, even over earlier versions, an error, or a refusal", () => {
    expect(
      editHistoryRead({ isFetching: true, isError: false, versions: EARLIER, refused: false }),
    ).toEqual({ state: EDIT_HISTORY_READ.READING });

    expect(
      editHistoryRead({ isFetching: true, isError: true, versions: undefined, refused: false }),
    ).toEqual({ state: EDIT_HISTORY_READ.READING });

    expect(
      editHistoryRead({ isFetching: true, isError: false, versions: undefined, refused: true }),
    ).toEqual({ state: EDIT_HISTORY_READ.READING });
  });

  it("reports failed when idle after an error or refusal with no versions", () => {
    expect(
      editHistoryRead({ isFetching: false, isError: true, versions: undefined, refused: false }),
    ).toEqual({ state: EDIT_HISTORY_READ.FAILED });

    expect(
      editHistoryRead({ isFetching: false, isError: false, versions: undefined, refused: true }),
    ).toEqual({ state: EDIT_HISTORY_READ.FAILED });
  });

  it("returns the loaded versions once idle, including an empty history", () => {
    expect(
      editHistoryRead({ isFetching: false, isError: false, versions: EARLIER, refused: false }),
    ).toEqual({ state: EDIT_HISTORY_READ.READ, versions: EARLIER });

    expect(
      editHistoryRead({ isFetching: false, isError: false, versions: [], refused: false }),
    ).toEqual({ state: EDIT_HISTORY_READ.READ, versions: [] });
  });
});
