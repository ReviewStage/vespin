import { describe, expect, it } from "vitest";
import { INBOX_MESSAGE_AUTHOR, type InboxMessage } from "./inbox-wire.js";
import { chatRunOpens, chatSendingPlaces, inboxRunMark } from "./manager-chat-view.js";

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

  it("never groups two messages whose sender is unknown", () => {
    const gone = (at: number): InboxMessage => ({
      id: String(at),
      author: INBOX_MESSAGE_AUTHOR.MEMBER,
      text: "Ok",
      createdAt: at,
    });

    expect(chatRunOpens([gone(0), gone(MINUTE)].map(inboxRunMark))).toEqual([true, true]);
  });
});

describe("chatSendingPlaces", () => {
  it("joins a reply still sending to the reader's run above it, and opens one after another sender", () => {
    const sending = [
      { clientKey: "second", sentAt: MINUTE, sentBy: CHARLES.userId },
      { clientKey: "third", sentAt: 2 * MINUTE, sentBy: CHARLES.userId },
    ];

    expect(chatSendingPlaces(inboxRunMark(said(0, CHARLES)), sending)).toEqual(
      new Map([
        ["second", { opens: false, closes: false }],
        ["third", { opens: false, closes: true }],
      ]),
    );

    expect(chatSendingPlaces(inboxRunMark(said(0, ADA)), sending).get("second")?.opens).toBe(true);
  });
});
