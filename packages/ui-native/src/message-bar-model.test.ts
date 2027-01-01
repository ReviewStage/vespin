import { CHAT_THREAD_WORDS } from "@repo/features/manager-chat-view";
import { expect, test, vi } from "vitest";
import { GLYPH } from "./glyph.js";
import { COPY_MESSAGE, messageBarActs } from "./message-bar-model.js";
import { type LongPressGroup, ROW_ACTION_TONE, type RowAction } from "./row-menu-model.js";

function act(label: string, onPress = () => undefined): RowAction {
  return { label, symbol: GLYPH.COPY, tone: ROW_ACTION_TONE.NEUTRAL, onPress };
}

const LATER = { label: "Later", symbol: GLYPH.COPY, choices: [], actions: [act(COPY_MESSAGE)] };

function labels(groups: readonly LongPressGroup[]) {
  return groups.map((group) => group.map((item) => item.label));
}

test("the bar holds Reply in thread and Copy, and More holds every other act in its order", () => {
  const reply = vi.fn();

  const { quick, more } = messageBarActs([
    [
      act(COPY_MESSAGE),
      act("Copy link"),
      act(CHAT_THREAD_WORDS.REPLY, reply),
      act("Mark as unread"),
      act("Select text"),
      act("Share"),
    ],
    [LATER],
  ]);

  expect(labels([quick])).toEqual([[CHAT_THREAD_WORDS.REPLY, COPY_MESSAGE]]);
  expect(labels(more)).toEqual([
    ["Copy link", "Mark as unread", "Select text", "Share"],
    ["Later"],
  ]);

  quick[0]?.onPress();
  expect(reply).toHaveBeenCalledOnce();
});

test("a message with nothing to copy or reply to keeps its acts in More, with no empty group", () => {
  const { quick, more } = messageBarActs([[act("Try again")], [], [act("Delete")]]);

  expect(quick).toEqual([]);
  expect(labels(more)).toEqual([["Try again"], ["Delete"]]);
});

test("a group left empty by the bar's own acts is dropped", () => {
  expect(messageBarActs([[act(COPY_MESSAGE)], [LATER]]).more).toEqual([[LATER]]);
});
