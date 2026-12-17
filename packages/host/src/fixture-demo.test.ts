import { MANAGER_CHAT_AUTHOR } from "@repo/features/manager-chat-live";
import { describe, expect, test } from "vitest";
import {
  type DemoStory,
  demoChatSent,
  demoChiefChat,
  demoEdited,
  demoManagerChat,
  demoPinned,
  demoReacted,
  demoReplyLands,
} from "./fixture-demo.js";

const STORY: DemoStory = {
  landed: Date.parse("2026-12-17T18:00:00Z"),
  person: { userId: "user-ada", name: "Ada Lovelace" },
  chief: { id: "agent-chief", name: "Chief of Staff" },
  links: {
    invitesTask: "[@Teammate invitations](task)",
    pullRequest: "[@#128 Invite a teammate by email](pull-request)",
    inbox: "[@Inbox](inbox)",
    roundingAgent: "[@Fix ledger rounding](agent)",
    releaseManager: "[@Release manager](manager)",
  },
};

const SENT_AT = STORY.landed + 60_000;

describe("demoChiefChat", () => {
  test("draws what the visitor sent at once, and the Chief of Staff's canned answer once replies land", () => {
    demoChatSent(
      { agentId: "agent-chief", clientKey: "visitor-1", text: "What needs my review?" },
      SENT_AT,
    );

    const [sent] = demoChiefChat(STORY).messages;

    expect(sent).toMatchObject({
      clientKey: "visitor-1",
      authorKind: MANAGER_CHAT_AUTHOR.PERSON,
      text: "What needs my review?",
      createdAt: SENT_AT,
    });

    demoReplyLands("visitor-1");

    const [reply, mine] = demoChiefChat(STORY).messages;

    expect(mine?.clientKey).toBe("visitor-1");
    expect(reply?.authorKind).toBe(MANAGER_CHAT_AUTHOR.AGENT);
    expect(reply?.text).toContain(STORY.links.pullRequest);
  });

  test("answers a thread reply in that thread, and a question it has no cue for with what Vespin would do", () => {
    demoChatSent(
      {
        agentId: "agent-chief",
        clientKey: "visitor-2",
        text: "Write me a haiku",
        threadRoot: "demo-started",
      },
      SENT_AT,
    );
    demoReplyLands("visitor-2");

    const [reply] = demoChiefChat(STORY).messages;

    expect(reply?.threadRoot).toBe("demo-started");
    expect(reply?.text).toContain("This is a demo, so nothing actually runs.");
  });

  test("lands only the reply whose wait ran out, so a quick second message still waits for its own", () => {
    demoChatSent(
      { agentId: "agent-chief", clientKey: "visitor-3", text: "How's the release going?" },
      SENT_AT,
    );
    demoChatSent(
      { agentId: "agent-chief", clientKey: "visitor-4", text: "And the inbox?" },
      SENT_AT + 500,
    );
    demoReplyLands("visitor-3");

    const [newest, reply] = demoChiefChat(STORY).messages;

    expect(newest?.clientKey).toBe("visitor-4");
    expect(reply?.authorKind).toBe(MANAGER_CHAT_AUTHOR.AGENT);
  });

  test("keeps a message to another Manager in that Manager's own chat, answered in its name", () => {
    const releaseManager = { id: "agent-release", name: "Release manager" };

    demoChatSent({ agentId: releaseManager.id, clientKey: "visitor-5", text: "Ship it?" }, SENT_AT);
    demoReplyLands("visitor-5");

    const [reply, mine] = demoManagerChat(STORY, releaseManager, { messages: [] }).messages;

    expect(mine?.text).toBe("Ship it?");
    expect(reply?.authorName).toBe("Release manager");
    expect(demoChiefChat(STORY).messages.map((each) => each.clientKey)).not.toContain("visitor-5");
  });

  test("keeps a reaction, a pin, and an edit on the demo's own messages", () => {
    demoChatSent({ agentId: "agent-chief", clientKey: "visitor-6", text: "Merge it" }, SENT_AT);
    demoReacted("agent-chief", { messageId: "demo-waiting", kind: "thumbsup", reacted: true });
    demoPinned("agent-chief", {
      messageId: "demo-rounding",
      pinned: true,
      pinnedAt: SENT_AT,
      pinnedByName: "Ada Lovelace",
    });
    demoEdited("agent-chief", { messageId: "visitor-6", text: "Merge it now", editedAt: SENT_AT });

    const messages = demoChiefChat(STORY).messages;
    const byId = (id: string) => messages.find((each) => each.id === id);

    expect(byId("demo-waiting")?.reactions).toEqual([
      expect.objectContaining({ kind: "thumbsup", reacted: true }),
    ]);
    expect(byId("demo-rounding")?.pinnedByName).toBe("Ada Lovelace");
    expect(byId("visitor-6")?.text).toBe("Merge it now");
  });
});
