import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import type { Agent } from "@repo/database/models/agent-store";
import { readCreatingCall } from "@repo/database/models/creating-calls";
import { writeManagerChatMessage } from "@repo/database/models/manager-chat-messages";
import {
  linkSlackInstallation,
  recordSlackChatMessage,
} from "@repo/database/models/slack-installation-store";
import { storeWriter } from "@repo/database/models/writer";
import { messages } from "@repo/database/schemas/storage";
import {
  getTestDB,
  joinWorkspace,
  openManagerAgent,
  openPrivateManager,
  openRunningTurn,
  openWorkspace,
} from "@repo/database/testing";
import { AGENT_TOOL } from "@repo/features/agent-tools";
import { INBOX_ASK } from "@repo/features/inbox-wire";
import { MANAGER_CHAT_AUTHOR, MANAGER_CHAT_INTENT } from "@repo/features/manager-chat-live";
import { MESSAGE_ROLE, type WireBoundaryInput, type WireRecord } from "@repo/wire";
import { Effect, Option } from "effect";
import { TestClock } from "effect/testing";
import { ACTION_RESULT_STATUS, unparsedWire } from "../../core.js";
import { agentInboxItems } from "../../inbox/inbox-store.js";
import { SlackBot, slackBotOver } from "../../slack/slack-bot.js";
import { fakeAgentSessions } from "../../testing/agents-app-support.js";
import { openGithubUser } from "../../testing/github-app-fake.js";
import { AGENT_CALLER, type AgentCall } from "../agent-tools.js";
import { type InboxWriteResult, postToInbox } from "./inbox.js";
import type { InboxSandboxDoor } from "./inbox-image.js";
import { runEditChat } from "./manager-chat-tools.js";
import { posterOf, runSendToUser } from "./send-to-user-tool.js";
import { CODER_TOOL_SET } from "./tool-set.js";

const NO_SLACK = slackBotOver(() => Effect.die("Slack was called"));

const noSandbox: InboxSandboxDoor = () => Promise.reject(new Error("the sandbox was opened"));

const callOf = (caller: Agent): AgentCall => {
  const agentSessions = fakeAgentSessions().agentSessions("deployment");

  return {
    caller: { kind: AGENT_CALLER.AGENT, agent: caller },
    agentSessions,
    agentSessionsAs: () => agentSessions,
    writer: storeWriter({ tools: CODER_TOOL_SET }),
    clientKey: randomUUID(),
  };
};

const toolPart = (
  tool: string,
  input: WireBoundaryInput,
  output: WireRecord | InboxWriteResult,
) => ({
  type: `tool-${tool}`,
  toolCallId: randomUUID(),
  state: "output-available",
  input,
  output,
});

const journaled = (agent: Agent, turnId: string, parts: readonly ReturnType<typeof toolPart>[]) =>
  Database.use((db) =>
    db.insert(messages).values({
      userId: agent.userId,
      conversationId: agent.conversationId,
      seq: 1_000_000,
      turnId,
      clientId: turnId,
      role: MESSAGE_ROLE.ASSISTANT,
      // SAFETY: the parts are the stored vocabulary's, spelled as the relay writes a tool's call.
      parts: parts as never,
      placedAt: new Date(),
    }),
  );

const sent = (manager: Agent, input: WireBoundaryInput) =>
  runSendToUser(callOf(manager), unparsedWire(input), noSandbox).pipe(
    Effect.provideService(SlackBot, NO_SLACK),
  );

const calledFor = (userId: string, agentId: string, messageId: string, rowId?: string) =>
  Effect.map(
    Effect.flatMap(memberDb(userId), (db) =>
      readCreatingCall(db, { agentId, messageId, rowId: rowId ?? null }),
    ),
    Option.getOrUndefined,
  );

it.layer(getTestDB())("the tool call that created an agent's message", (it) => {
  it.effect(
    "is the call whose answer names the message, by its chat id or its Inbox row, never a later edit of it",
    () =>
      Effect.gen(function* () {
        yield* TestClock.setTime(new Date("2026-12-10T12:00:00Z").getTime());
        const userId = yield* openGithubUser();
        const manager = yield* openManagerAgent(userId);
        const turnId = yield* openRunningTurn(manager, []);

        const said = { text: "Shipped.", thread: "new", intent: MANAGER_CHAT_INTENT.QUIET };
        const plain = yield* sent(manager, said);
        const plainId = String(plain.message_id);

        const asking = {
          text: "Ship the icon?",
          thread: "new",
          intent: MANAGER_CHAT_INTENT.ASK,
          to: `[@Ada](https://vespin.dev/acme/person/${userId})`,
          title: "Ship the icon?",
          ask: { type: INBOX_ASK.DECIDE, options: [{ label: "Ship" }, { label: "Hold" }] },
          fromMessage: "none",
        };

        const asked = yield* sent(manager, asking);
        assert.equal(asked.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(asked));

        const rename = { message_id: plainId, text: "Shipped today." };

        const edited = yield* runEditChat(callOf(manager), unparsedWire(rename), noSandbox).pipe(
          Effect.provideService(SlackBot, NO_SLACK),
        );

        const poster = posterOf(manager);
        const first = { key: "icon", title: "Icon", body: "The icon is drawn." };
        const second = { key: "icon", body: "The icon is in the app." };

        const firstPosted = yield* postToInbox(
          poster,
          unparsedWire(first),
          noSandbox,
          randomUUID(),
        );

        yield* TestClock.adjust("1 second");

        const secondPosted = yield* postToInbox(
          poster,
          unparsedWire(second),
          noSandbox,
          randomUUID(),
        );

        yield* journaled(manager, turnId, [
          toolPart(AGENT_TOOL.EDIT_CHAT, rename, edited),
          toolPart(AGENT_TOOL.SEND_TO_USER, said, plain),
          toolPart(AGENT_TOOL.SEND_TO_USER, asking, asked),
          toolPart(AGENT_TOOL.POST_THREAD, first, firstPosted),
          toolPart(AGENT_TOOL.POST_THREAD, second, secondPosted),
        ]);

        const items = yield* agentInboxItems(poster);

        const rowOf = (key: string, at: number) =>
          items.find((item) => item.key === key)?.thread?.[at]?.id ?? assert.fail(key);

        const askId = String(asked.message_id);
        const byRow = (id: string) => calledFor(userId, manager.id, id, id);

        assert.deepEqual(
          {
            plain: yield* calledFor(userId, manager.id, plainId),
            asked: yield* calledFor(userId, manager.id, askId),
            askedInInbox: yield* byRow(rowOf(askId, 0)),
            first: yield* byRow(rowOf("icon", 0)),
            second: yield* byRow(rowOf("icon", 1)),
          },
          {
            plain: { tool: AGENT_TOOL.SEND_TO_USER, input: said },
            asked: { tool: AGENT_TOOL.SEND_TO_USER, input: asking },
            askedInInbox: { tool: AGENT_TOOL.SEND_TO_USER, input: asking },
            first: { tool: AGENT_TOOL.POST_THREAD, input: first },
            second: { tool: AGENT_TOOL.POST_THREAD, input: second },
          },
        );
      }),
  );

  it.effect(
    "is the Slack send that posted it, read by its place in Slack, and none where no call made it",
    () =>
      Effect.gen(function* () {
        const userId = yield* openGithubUser();
        const manager = yield* openManagerAgent(userId);
        const turnId = yield* openRunningTurn(manager, []);
        const place = { channelId: "C0001", ts: "1700000000.000100" };
        const { organizationId } = manager;
        yield* linkSlackInstallation({
          organizationId,
          teamId: "T0001",
          teamName: "Team",
          teamUrl: "https://team.slack.com/",
          userId,
        });

        for (const id of ["a1b2c3d4", "b2c3d4e5"]) {
          yield* writeManagerChatMessage(yield* memberDb(userId), {
            agentId: manager.id,
            id,
            clientKey: randomUUID(),
            authorKind: MANAGER_CHAT_AUTHOR.AGENT,
            authorUserId: null,
            authorName: "Release manager",
            text: "Pricing ships Friday.",
            attachments: [],
            inReplyTo: null,
            broadcast: false,
            turnId,
            lineId: null,
            now: new Date(),
          });
        }

        yield* recordSlackChatMessage({
          agentId: manager.id,
          chatId: "a1b2c3d4",
          organizationId,
          ...place,
          direct: true,
        });
        const input = { text: "Pricing ships Friday.", channel: "C0001", thread: "new" };
        yield* journaled(manager, turnId, [
          toolPart(AGENT_TOOL.SEND_SLACK_MESSAGE, input, { status: "accepted", ...place }),
        ]);

        assert.deepEqual(
          [
            yield* calledFor(userId, manager.id, "a1b2c3d4"),
            yield* calledFor(userId, manager.id, "b2c3d4e5"),
          ],
          [{ tool: AGENT_TOOL.SEND_SLACK_MESSAGE, input }, undefined],
        );
      }),
  );

  it.effect(
    "is read by whoever can open the Manager, and by neither another workspace's account nor a teammate a private Manager leaves out",
    () =>
      Effect.gen(function* () {
        const owner = yield* openGithubUser();
        const teammate = yield* openGithubUser();
        const stranger = yield* openGithubUser();
        const workspaceId = yield* openWorkspace(owner);
        yield* joinWorkspace(workspaceId, teammate);
        yield* openWorkspace(stranger);

        const readers = (manager: Agent) =>
          Effect.gen(function* () {
            const turnId = yield* openRunningTurn(manager, []);
            const input = { text: "Done.", thread: "new", intent: MANAGER_CHAT_INTENT.QUIET };
            const output = yield* sent(manager, input);
            yield* journaled(manager, turnId, [toolPart(AGENT_TOOL.SEND_TO_USER, input, output)]);

            const reads = (userId: string) =>
              Effect.map(
                calledFor(userId, manager.id, String(output.message_id)),
                (call) => call !== undefined,
              );

            return {
              owner: yield* reads(owner),
              teammate: yield* reads(teammate),
              stranger: yield* reads(stranger),
            };
          });

        assert.deepEqual(yield* readers(yield* openManagerAgent(owner, workspaceId)), {
          owner: true,
          teammate: true,
          stranger: false,
        });
        assert.deepEqual(yield* readers(yield* openPrivateManager(owner, workspaceId)), {
          owner: true,
          teammate: false,
          stranger: false,
        });
      }),
  );
});
