import { describe, expect, it } from "vitest";
import {
  CHAT_WINDOW_WHOLE,
  chatWindowCovering,
  chatWindowFloor,
  chatWindowOf,
  MANAGER_CHAT_WINDOW,
} from "./manager-chat-window.js";

interface HeldChat {
  readonly messages: readonly { readonly id: string; readonly seq: number }[];
  readonly before?: number;
}

function heldChat(count: number): HeldChat {
  return {
    messages: Array.from({ length: count }, (_, at) => ({
      id: `message-${count - at}`,
      seq: count - at,
    })),
  };
}

describe("chatWindowOf", () => {
  it("opens a long held chat on its newest page, and reveals the held pages above it one at a time", () => {
    const chat = heldChat(240);
    const opened = chatWindowOf(chat, chatWindowFloor(chat.messages, undefined));

    expect(opened.more).toBe(true);
    expect(opened.chat.messages).toHaveLength(MANAGER_CHAT_WINDOW);
    expect(opened.chat.messages[0]?.id).toBe("message-240");
    expect(opened.chat.before).toBe(191);

    const next = chatWindowOf(chat, chatWindowFloor(chat.messages, opened.chat.before));

    expect(next.chat.messages).toHaveLength(2 * MANAGER_CHAT_WINDOW);
    expect(next.chat.messages.at(-1)?.id).toBe("message-141");
  });

  it("shows the whole held chat once less than a page is left above, keeping what the service said", () => {
    const chat = { ...heldChat(70), before: 1 };
    const whole = chatWindowOf(chat, chatWindowFloor(chat.messages, 21));

    expect(whole).toEqual({ chat, more: false });
  });

  it("drops a gap below the window and keeps one inside it", () => {
    const chat = {
      ...heldChat(120),
      gaps: [
        { above: 100, below: 90 },
        { above: 30, below: 20 },
      ],
    };

    const opened = chatWindowOf(chat, chatWindowFloor(chat.messages, undefined));

    expect(opened.chat.gaps).toEqual([{ above: 100, below: 90 }]);
  });

  it("widens the window to a held message a link lands on", () => {
    const chat = heldChat(240);
    const opened = chatWindowFloor(chat.messages, undefined);
    const floor = chatWindowCovering(chat.messages, opened, [undefined, "message-12"]);

    expect(chatWindowOf(chat, floor).chat.messages.at(-1)?.id).toBe("message-12");
    expect(chatWindowCovering(chat.messages, floor, ["elsewhere"])).toBe(floor);
    expect(chatWindowFloor(heldChat(30).messages, undefined)).toBe(CHAT_WINDOW_WHOLE);
  });
});
