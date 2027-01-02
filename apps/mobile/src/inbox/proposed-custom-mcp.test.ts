import {
  INBOX_ASK,
  INBOX_ASK_STATUS,
  INBOX_MESSAGE_AUTHOR,
  INBOX_STATUS,
  INBOX_WIRE_VERSION,
  type InboxItem,
  SETUP_CARD,
} from "@repo/features/inbox-wire";
import type { TaskSummary } from "@repo/features/task-wire";
import { SETTINGS_PAGE } from "@repo/settings";
import { expect, it } from "vitest";
import { proposedCustomMcpOf } from "./proposed-custom-mcp.js";

const PROPOSAL = {
  name: "tracker",
  url: `https://tracker.example.test/${"path/".repeat(60)}mcp`,
};

// SAFETY: the read takes only the holder's workspace.
const holder = { task: { workspaceId: "workspace-of-ask" } as TaskSummary };

function asking(proposal: { readonly name: string; readonly url: string }): InboxItem {
  return {
    id: "item",
    agentId: "agent",
    key: "add-tracker",
    revision: 1,
    version: INBOX_WIRE_VERSION,
    title: "Add tracker",
    needsReply: true,
    status: INBOX_STATUS.OPEN,
    thread: [
      {
        id: "ask",
        author: INBOX_MESSAGE_AUTHOR.AGENT,
        text: "Set up tracker.",
        ask: {
          type: INBOX_ASK.SETUP,
          card: SETUP_CARD.HAND_OFF,
          key: SETTINGS_PAGE.CONNECTED_ACCOUNTS,
          title: "Add tracker",
          subject: proposal.name,
          facts: [{ label: "Server", words: "https://tracker.example.test/path/…" }],
          proposal,
          status: INBOX_ASK_STATUS.OPEN,
        },
        createdAt: 1,
      },
    ],
    postedAt: 1,
    updatedAt: 1,
  };
}

it("fills the form from the whole proposed address, in the ask's own workspace", () => {
  expect(proposedCustomMcpOf({ holder, item: asking(PROPOSAL) })).toEqual({
    workspaceId: "workspace-of-ask",
    proposal: PROPOSAL,
  });
});

it("fills nothing from an address the form would refuse", () => {
  const item = asking({ ...PROPOSAL, url: "http://tracker.example.test/mcp" });

  expect(proposedCustomMcpOf({ holder, item })).toBeUndefined();
});
