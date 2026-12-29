import { MANAGER_CHAT_AUTHOR } from "@repo/features/manager-chat-live";
import { MANAGER_CHAT_WINDOW } from "@repo/features/manager-chat-window";
import type { AppManagerChat } from "@repo/host/app-state";
import { act, createElement } from "react";
import { create, type ReactTestRenderer } from "react-test-renderer";
import { expect, it, vi } from "vitest";
import { useChatWindow } from "./use-chat-window.js";

const HELD = MANAGER_CHAT_WINDOW + 10;

function heldChat(): AppManagerChat {
  return {
    messages: Array.from({ length: HELD }, (_, at) => {
      const seq = HELD - at;

      return {
        id: `message-${seq}`,
        agentId: "manager",
        seq,
        clientKey: `message-${seq}`,
        authorKind: MANAGER_CHAT_AUTHOR.AGENT,
        authorUserId: null,
        authorName: "Release manager",
        text: "Done.",
        attachments: [],
        threadRoot: null,
        broadcast: false,
        turnId: null,
        lineId: null,
        createdAt: seq,
        editedAt: null,
      };
    }),
  };
}

it("opens a held chat on its newest page in one render", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const chat = heldChat();
  let renders = 0;
  let shown: AppManagerChat | undefined;
  let mounted: ReactTestRenderer | undefined;

  function Reader() {
    renders += 1;
    shown = useChatWindow("manager", chat, undefined, []).chat;

    return null;
  }

  try {
    await act(async () => {
      mounted = create(createElement(Reader));
    });
    expect(shown?.messages).toHaveLength(MANAGER_CHAT_WINDOW);
    expect(renders).toBe(1);
  } finally {
    await act(async () => mounted?.unmount());
    vi.unstubAllGlobals();
  }
});
