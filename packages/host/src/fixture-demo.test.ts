import { AGENT_STATUS } from "@repo/features/agent-wire";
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
import { demoPersona, demoPersonaBack } from "./fixture-demo-persona.js";
import {
  demoWorkerReplyLands,
  demoWorkerSent,
  demoWorkerStopped,
  demoWorkerTranscript,
} from "./fixture-demo-workers.js";
import {
  FIXTURE_PULL_REQUEST,
  fixtureChanges,
  WITHDRAW_RULE,
  type WithdrawRule,
} from "./fixture-pull-requests.js";

const STORY: DemoStory = {
  landed: Date.parse("2026-12-17T18:00:00Z"),
  person: { userId: "user-ada", name: "Ada Lovelace" },
  chief: { id: "agent-chief", name: "Chief of Staff" },
  links: {
    invitesTask: "[@Teammate invitations](task)",
    invitesAgent: "[@Ship teammate invitations](agent)",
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

    const [sent] = demoChiefChat(STORY, SENT_AT).messages;

    expect(sent).toMatchObject({
      clientKey: "visitor-1",
      authorKind: MANAGER_CHAT_AUTHOR.PERSON,
      text: "What needs my review?",
      createdAt: SENT_AT,
    });

    demoReplyLands("visitor-1");

    const [reply, mine] = demoChiefChat(STORY, SENT_AT).messages;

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

    const [reply] = demoChiefChat(STORY, SENT_AT).messages;

    expect(reply?.threadRoot).toBe("demo-started");
    expect(reply?.text).toBe(
      "This is just a demo, so I can't respond here. [Continue in web](https://vespin.dev/app) / [Download for Mac](https://vespin.dev/download)",
    );
  });

  test("lands only the reply whose wait ran out, in a thread on its message, so a quick second message still waits for its own", () => {
    demoChatSent(
      { agentId: "agent-chief", clientKey: "visitor-3", text: "How's the release going?" },
      SENT_AT,
    );
    demoChatSent(
      { agentId: "agent-chief", clientKey: "visitor-4", text: "And the inbox?" },
      SENT_AT + 500,
    );
    demoReplyLands("visitor-3");

    const { messages } = demoChiefChat(STORY, SENT_AT);
    const ids = messages.map((each) => each.id);

    expect(ids).toContain("visitor-3-reply");
    expect(ids).toContain("visitor-4");
    expect(ids).not.toContain("visitor-4-reply");
    expect(messages.find((each) => each.id === "visitor-3-reply")?.threadRoot).toBe("visitor-3");
    expect(messages.find((each) => each.id === "visitor-3")?.thread?.count).toBe(1);
  });

  test("keeps a message to another Manager in that Manager's own chat, answered in its name", () => {
    const releaseManager = { id: "agent-release", name: "Release manager" };

    demoChatSent({ agentId: releaseManager.id, clientKey: "visitor-5", text: "Ship it?" }, SENT_AT);
    demoReplyLands("visitor-5");

    const [reply, mine] = demoManagerChat(STORY, releaseManager, { messages: [] }).messages;

    expect(mine?.text).toBe("Ship it?");
    expect(reply?.authorName).toBe("Release manager");
    expect(demoChiefChat(STORY, SENT_AT).messages.map((each) => each.clientKey)).not.toContain(
      "visitor-5",
    );
  });

  test("keeps a picture the visitor sent to a Manager on their message", () => {
    const docsManager = { id: "agent-docs", name: "Docs manager" };

    demoChatSent(
      {
        agentId: docsManager.id,
        clientKey: "visitor-7",
        text: "Here is the screenshot",
        attachments: [{ name: "invite-flow.png", mediaType: "image/png", data: "iVBORw0KGgo=" }],
      },
      SENT_AT,
    );

    const [mine] = demoManagerChat(STORY, docsManager, { messages: [] }).messages;

    expect(mine?.attachments).toEqual([
      {
        name: "invite-flow.png",
        mediaType: "image/png",
        url: "data:image/png;base64,iVBORw0KGgo=",
      },
    ]);
  });

  test("keeps a reaction, a pin, and an edit on the demo's own messages", () => {
    demoChatSent({ agentId: "agent-chief", clientKey: "visitor-6", text: "Merge it" }, SENT_AT);
    demoReacted("agent-chief", { messageId: "demo-welcome", kind: "thumbsup", reacted: true });
    demoPinned("agent-chief", {
      messageId: "visitor-6",
      pinned: true,
      pinnedAt: SENT_AT,
      pinnedByName: "Ada Lovelace",
    });
    demoEdited("agent-chief", { messageId: "visitor-6", text: "Merge it now", editedAt: SENT_AT });

    const messages = demoChiefChat(STORY, SENT_AT).messages;
    const byId = (id: string) => messages.find((each) => each.id === id);

    expect(byId("demo-welcome")?.reactions).toEqual([
      expect.objectContaining({ kind: "thumbsup", reacted: true }),
    ]);
    expect(byId("visitor-6")?.pinnedByName).toBe("Ada Lovelace");
    expect(byId("visitor-6")?.text).toBe("Merge it now");
  });
});

describe("fixtureChanges", () => {
  const withdrawn = (rule: WithdrawRule | undefined): string | null | undefined => {
    const changes = fixtureChanges(FIXTURE_PULL_REQUEST.READY, { ready: true, rule, at: SENT_AT });

    if (!("pullRequest" in changes)) return undefined;

    return changes.pullRequest?.files.find((file) => file.path === "src/invites/withdraw.ts")
      ?.patch;
  };

  test("the pull request's withdraw rule follows the answer chosen in the Inbox", () => {
    expect(withdrawn(undefined)).toBeUndefined();
    expect(withdrawn(WITHDRAW_RULE.SENDER)).toContain("return invite.invitedBy === member.id;");
    expect(withdrawn(WITHDRAW_RULE.ADMIN)).toContain("return isAdmin(member);");
    expect(withdrawn(WITHDRAW_RULE.BOTH)).toContain(
      "return invite.invitedBy === member.id || isAdmin(member);",
    );
  });
});

describe("demoPersona", () => {
  test("shows Daniel Brooks wherever the fixture names its member, and answers acts in the fixture's own names", () => {
    const shown = demoPersona({
      person: { userId: "user-ada", name: "Ada Lovelace", email: "ada@example.com" },
      greeting: "Morning, Ada.",
      github: { login: "ada" },
      pullRequest: { author: "ada", url: "https://github.com/ada/relay/pull/128" },
      repositories: ["ada/relay", "ada/ledger"],
      issue: "https://linear.app/ada/issue/REL-42",
    });

    expect(shown).toEqual({
      person: { userId: "user-ada", name: "Daniel Brooks", email: "daniel@example.com" },
      greeting: "Morning, Daniel.",
      github: { login: "daniel" },
      pullRequest: { author: "daniel", url: "https://github.com/daniel/relay/pull/128" },
      repositories: ["daniel/relay", "daniel/ledger"],
      issue: "https://linear.app/daniel/issue/REL-42",
    });
    expect(
      demoPersonaBack({ repository: "daniel/relay", owner: "daniel", text: "Thanks Daniel" }),
    ).toEqual({
      repository: "ada/relay",
      owner: "ada",
      text: "Thanks Daniel",
    });
  });
});

describe("demoWorkerTranscript", () => {
  test("answers a follow-up sent right after a stop, in the same millisecond", () => {
    demoWorkerStopped("agent-worker", SENT_AT);
    demoWorkerSent({ agentId: "agent-worker", clientKey: "after-stop", text: "Go on." }, SENT_AT);
    demoWorkerReplyLands("after-stop");

    const rows = demoWorkerTranscript(
      "agent-worker",
      {
        messages: [],
        cursor: "0:0",
        pages: 1,
        word: { status: AGENT_STATUS.RUNNING, title: "Worker", caughtUp: true },
      },
      STORY.person,
    );

    expect(rows.messages.map((line) => line.id)).toEqual(["after-stop", "after-stop-reply"]);
    expect(rows.word?.status).toBe(AGENT_STATUS.COMPLETED);
  });
});
