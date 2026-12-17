import { MANAGER_CHAT_AUTHOR } from "@repo/features/manager-chat-live";
import { describe, expect, test } from "vitest";
import { type DemoStory, demoChatSent, demoChiefChat, demoRepliesLand } from "./fixture-demo.js";

const STORY: DemoStory = {
  landed: Date.parse("2026-12-17T18:00:00Z"),
  person: { userId: "user-ada", name: "Ada Lovelace" },
  chief: "Chief of Staff",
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
    demoChatSent({ clientKey: "visitor-1", text: "What needs my review?" }, SENT_AT);

    const [sent] = demoChiefChat(STORY).messages;

    expect(sent).toMatchObject({
      clientKey: "visitor-1",
      authorKind: MANAGER_CHAT_AUTHOR.PERSON,
      text: "What needs my review?",
      createdAt: SENT_AT,
    });

    demoRepliesLand();

    const [reply, mine] = demoChiefChat(STORY).messages;

    expect(mine?.clientKey).toBe("visitor-1");
    expect(reply?.authorKind).toBe(MANAGER_CHAT_AUTHOR.AGENT);
    expect(reply?.text).toContain(STORY.links.pullRequest);
  });

  test("answers a thread reply in that thread, and a question it has no cue for with what Vespin would do", () => {
    demoChatSent(
      { clientKey: "visitor-2", text: "Write me a haiku", threadRoot: "demo-started" },
      SENT_AT,
    );
    demoRepliesLand();

    const [reply] = demoChiefChat(STORY).messages;

    expect(reply?.threadRoot).toBe("demo-started");
    expect(reply?.text).toContain("This is a demo, so nothing actually runs.");
  });
});
