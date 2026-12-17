import { AGENT_STATUS, PULL_REQUEST_STATE } from "@repo/features/agent-wire";
import { INBOX_MESSAGE_AUTHOR } from "@repo/features/inbox-wire";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  playChat,
  playedAgentInboxes,
  playedAgentPullRequests,
  playedAgents,
  playedChatLines,
  playedItem,
  playInboxAnswer,
} from "./lived-in-player.js";
import {
  LIVED_IN_OFF_SCRIPT_CHAT_REPLIES,
  MERGEABLE_ASK_TITLE,
  SCRIPTED_AGENT,
  SHIP_ASK_TITLE,
} from "./lived-in-script.js";
import { LIVED_IN_MANAGER_KEY } from "./lived-in-stories.js";
import {
  LIVED_IN_AGENTS,
  LIVED_IN_TASKS,
  livedInAgentInboxes,
  livedInChatAgentId,
  livedInManagerChats,
  livedInTaskInboxes,
} from "./lived-in-world.js";

const CHIEF = livedInChatAgentId(SCRIPTED_AGENT.CHIEF_OF_STAFF) ?? "";

function lastWords(agentId: string): string | undefined {
  return playedChatLines().get(agentId)?.at(-1)?.text;
}

function productStatus() {
  const product = livedInChatAgentId(LIVED_IN_MANAGER_KEY.PRODUCT);

  return playedAgents(LIVED_IN_AGENTS).find((agent) => agent.id === product)?.status;
}

function chiefStatus() {
  return playedAgents(LIVED_IN_AGENTS).find((agent) => agent.id === CHIEF)?.status;
}

describe("the lived-in demo's scripted replies", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("answers the merge question loosely worded, working first, and puts its ask in the Inbox", async () => {
    playChat(CHIEF, "hey, can we merge anything yet?", "sent-merge");
    await vi.advanceTimersByTimeAsync(1000);

    expect(chiefStatus()).toBe(AGENT_STATUS.RUNNING);

    const asked = lastWords(CHIEF);

    while (lastWords(CHIEF) === asked) await vi.advanceTimersByTimeAsync(100);

    expect(lastWords(CHIEF)).toMatch(
      /^18 of your open PRs could merge now.*touched any PRs yet\.$/u,
    );

    await vi.advanceTimersByTimeAsync(30_000);

    expect(chiefStatus()).toBe(AGENT_STATUS.COMPLETED);
    expect(playedAgentInboxes(livedInAgentInboxes())[CHIEF]?.map((item) => item.title)).toContain(
      MERGEABLE_ASK_TITLE,
    );
  });

  it("gives an off-script message a plausible reply in that message's thread", async () => {
    playChat(CHIEF, "What should we name the new office plant?", "sent-plant");
    await vi.advanceTimersByTimeAsync(30_000);

    const lines = playedChatLines().get(CHIEF) ?? [];

    expect(LIVED_IN_OFF_SCRIPT_CHAT_REPLIES).toContain(lastWords(CHIEF));
    expect(lines.at(-1)?.replyTo).toBe(lines.find((line) => line.clientKey === "sent-plant"));
  });

  it("reads a beat's gist from what was written, not from a chip's name", async () => {
    playChat(
      CHIEF,
      "[@Find the merge queue flakes](https://vespin.dev/stage/task/4d1e7a02) Investigate",
      "sent-chip",
    );
    await vi.advanceTimersByTimeAsync(30_000);

    expect(LIVED_IN_OFF_SCRIPT_CHAT_REPLIES).toContain(lastWords(CHIEF));
  });

  it("needs a beat's whole phrase, so a stray word of it gets an off-script reply", async () => {
    playChat(CHIEF, "Why did the merge queue kick out my PR?", "sent-queue");
    await vi.advanceTimersByTimeAsync(30_000);

    expect(LIVED_IN_OFF_SCRIPT_CHAT_REPLIES).toContain(lastWords(CHIEF));
  });

  it("lets a second message wait for the first reply rather than cut it short", async () => {
    playChat(CHIEF, "Anything we can merge right now?", "sent-first");
    await vi.advanceTimersByTimeAsync(1500);
    playChat(CHIEF, "And who is on call tonight?", "sent-second");
    await vi.advanceTimersByTimeAsync(4500);

    expect(chiefStatus()).toBe(AGENT_STATUS.RUNNING);

    await vi.advanceTimersByTimeAsync(30_000);
    const said = (playedChatLines().get(CHIEF) ?? []).slice(-4).map((line) => line.text);

    expect(said[0]).toBe("Anything we can merge right now?");
    expect(said[1]).toBe("And who is on call tonight?");
    expect(said[2]).toMatch(/^18 of your open PRs could merge now.*touched any PRs yet\.$/u);
    expect(LIVED_IN_OFF_SCRIPT_CHAT_REPLIES).toContain(said[3]);
  });

  it("merges nothing when an approval is declined", async () => {
    const item = [...livedInTaskInboxes().values()]
      .flat()
      .find((each) => each.title === "Merge #15189 and free 1.2 TB of snapshots?");

    expect(item).toBeDefined();

    if (item === undefined) return;
    playInboxAnswer(item, ["Hold it"]);
    await vi.advanceTimersByTimeAsync(30_000);

    expect(playedItem(item).thread?.at(-1)?.author).toBe(INBOX_MESSAGE_AUTHOR.AGENT);
    expect(
      playedAgentPullRequests().find((each) => each.agentId === item.agentId)?.pullRequest.state,
    ).toBe(PULL_REQUEST_STATE.OPEN);
  });

  it("has the release agent reply Merged once its approval is answered, and merges its PR", async () => {
    const item = [...livedInTaskInboxes().values()]
      .flat()
      .find((each) => each.title === "Ship v0.64.0 tonight?");

    expect(item).toBeDefined();

    if (item === undefined) return;
    playInboxAnswer(item, ["Ship tonight"]);
    await vi.advanceTimersByTimeAsync(30_000);

    expect(playedItem(item).thread?.at(-1)?.text).toMatch(/^Merged #15196/u);
    expect(
      playedAgentPullRequests().find((each) => each.agentId === item.agentId)?.pullRequest.state,
    ).toBe(PULL_REQUEST_STATE.MERGED);
  });

  it("builds workspace reordering however re-order is spelled: Product starts two agents, nothing merges on its own, and both PRs come back with a recording for Approve", async () => {
    playChat(
      CHIEF,
      "Implement drag to re-order workspaces in the workspace picker on the left",
      "sent-reorder",
    );
    await vi.advanceTimersByTimeAsync(6000);

    const root = playedChatLines()
      .get(CHIEF)
      ?.find((line) => line.clientKey === "sent-reorder");

    const started = playedAgents(LIVED_IN_AGENTS).filter((agent) =>
      ["Keep each account's workspace order", "Drag to reorder workspaces in the rail"].includes(
        agent.title ?? "",
      ),
    );

    expect(started.map((agent) => agent.status)).toEqual([
      AGENT_STATUS.RUNNING,
      AGENT_STATUS.RUNNING,
    ]);
    expect(productStatus()).toBe(AGENT_STATUS.RUNNING);
    expect(lastWords(CHIEF)).toMatch(
      /^On it\. I handed this to \[@Product\]\(https:\/\/vespin\.dev\/stage\/agent\//u,
    );
    expect(playedChatLines().get(CHIEF)?.at(-1)?.replyTo).toBe(root);

    const stateOf = (number: number) =>
      playedAgentPullRequests().find((each) => each.pullRequest.number === number)?.pullRequest
        .state;

    await vi.advanceTimersByTimeAsync(15_000);

    expect([stateOf(15241), stateOf(15242)]).toEqual([undefined, undefined]);

    await vi.advanceTimersByTimeAsync(15_000);

    const lines = playedChatLines().get(CHIEF) ?? [];
    const posted = lines.at(-1);
    const request = lines.find((line) => line.clientKey === "sent-reorder");

    const item = playedAgentInboxes(livedInAgentInboxes())[CHIEF]?.find(
      (each) => each.title === SHIP_ASK_TITLE,
    );

    expect([stateOf(15241), stateOf(15242)]).toEqual([
      PULL_REQUEST_STATE.OPEN,
      PULL_REQUEST_STATE.OPEN,
    ]);
    expect(productStatus()).toBe(AGENT_STATUS.COMPLETED);
    expect(posted?.replyTo?.clientKey).toBe("sent-reorder");
    expect(posted?.text).toContain(
      "[@#15241 Keep each account's workspace order](https://github.com/ReviewStage/vespin/pull/15241)",
    );
    expect(posted?.attachments?.map((file) => file.mediaType)).toEqual(["video/webm"]);
    expect((posted?.at ?? 0) - (request?.at ?? 0)).toBeGreaterThanOrEqual(23 * 60_000);
    expect(Math.max(...lines.map((line) => line.at ?? 0))).toBeLessThanOrEqual(Date.now());
    expect(item?.key).toMatch(/^[0-9a-f]{8}$/u);

    if (item === undefined) return;
    playInboxAnswer(item, ["Approve to merge"]);
    await vi.advanceTimersByTimeAsync(8000);

    expect(stateOf(15242)).toBe(PULL_REQUEST_STATE.OPEN);

    await vi.advanceTimersByTimeAsync(30_000);

    expect([stateOf(15241), stateOf(15242)]).toEqual([
      PULL_REQUEST_STATE.MERGED,
      PULL_REQUEST_STATE.MERGED,
    ]);
    const merged = playedChatLines().get(CHIEF)?.at(-1);

    expect(merged?.replyTo?.clientKey).toBe("sent-reorder");
    expect(merged?.text).toMatch(/^Merged \[@#15241 /u);
    expect(merged?.at ?? Number.POSITIVE_INFINITY).toBeLessThanOrEqual(Date.now());
  });
});

describe("the lived-in demo's seeded times", () => {
  it("fall within the last two hours and keep the Chief of Staff's threads in order", () => {
    const chief = livedInManagerChats(new Map())[CHIEF]?.messages ?? [];

    const times = [
      ...chief.map((message) => message.createdAt),
      ...LIVED_IN_TASKS.flatMap((task) => [task.createdAt, task.updatedAt]),
      ...LIVED_IN_AGENTS.map((agent) => agent.createdAt),
    ];

    const roots = chief
      .toReversed()
      .filter((message) => message.threadRoot === null)
      .map((message) => message.createdAt);

    expect(Math.min(...times)).toBeGreaterThanOrEqual(Date.now() - 2 * 60 * 60_000);
    expect(Math.max(...times)).toBeLessThanOrEqual(Date.now());
    expect(roots).toEqual(roots.toSorted((a, b) => a - b));
  });
});
