import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { readAgent } from "@repo/database/models/agent-store";
import { writeManagerChatMessage } from "@repo/database/models/manager-chat-messages";
import {
  fakeWorkspaceSeams,
  getTestDB,
  openAgentOnOwnTask,
  openManagerAgent,
  openWorkspace,
} from "@repo/database/testing";
import { CLIENT_PLATFORM } from "@repo/features/client-identity";
import {
  readShareChat,
  readShareDestinations,
  readShareThread,
  type ShareReader,
} from "@repo/features/ios-share-live";
import { SHARE_DESTINATION_KIND } from "@repo/features/ios-share-wire";
import { MANAGER_CHAT_AUTHOR } from "@repo/features/manager-chat-live";
import { MESSAGE_ROLE } from "@repo/wire";
import { fakeHttpClientLayer, noNetwork } from "@repo/wire/testing";
import { Effect, Layer, Option } from "effect";
import { SqlClient } from "effect/sql";
import { expect } from "vitest";
import { agentsProcedures } from "../agents/agents-procedures.js";
import { messagesProcedures } from "../agents/messages-procedures.js";
import { SessionSandboxes } from "../agents/session-sandboxes.js";
import { AgentSandbox } from "../agents/terminal/agent-sandbox.js";
import { HostedEnvironment } from "../environment.js";
import { modelCatalogLayer } from "../providers/model-catalog.js";
import { text, transcriptRow } from "../testing/agents-app-support.js";
import { sessionOfBearer } from "../testing/bearer-session.js";
import { openGithubUser } from "../testing/github-app-fake.js";
import { noHostedEnvironment } from "../testing/hosted-environment.js";
import { hostedAnswer } from "../testing/hosted-route.js";
import { keepAwakeDetached } from "../testing/session-sandboxes-fake.js";
import { liveProcedures } from "./live-procedures.js";

const ORIGIN = "https://app.test";

const ROOT = "a1b2c3d4";

const seeded = Effect.gen(function* () {
  const member = yield* openGithubUser();
  const workspaceId = yield* openWorkspace(member);
  const manager = yield* openManagerAgent(member, workspaceId);
  const agentId = yield* openAgentOnOwnTask(member, workspaceId);
  const agent = Option.getOrThrow(yield* readAgent(member, agentId));

  const db = yield* memberDb(member);

  yield* writeManagerChatMessage(db, {
    agentId: manager.id,
    id: ROOT,
    clientKey: randomUUID(),
    authorKind: MANAGER_CHAT_AUTHOR.PERSON,
    authorUserId: member,
    authorName: "Dana",
    text: "Ship the table?",
    attachments: [],
    inReplyTo: null,
    broadcast: false,
    turnId: null,
    lineId: null,
    now: new Date("2026-11-24T12:00:00Z"),
  });
  yield* writeManagerChatMessage(db, {
    agentId: manager.id,
    id: "b2c3d4e5",
    clientKey: randomUUID(),
    authorKind: MANAGER_CHAT_AUTHOR.PERSON,
    authorUserId: member,
    authorName: "Dana",
    text: "Only the small one.",
    attachments: [],
    inReplyTo: ROOT,
    broadcast: false,
    turnId: null,
    lineId: null,
    now: new Date("2026-11-24T12:01:00Z"),
  });
  yield* transcriptRow(
    { userId: member, conversationId: agent.conversationId },
    1,
    MESSAGE_ROLE.ASSISTANT,
    [text("The table is ready.")],
  );

  return { member, workspaceId, managerId: manager.id, agentId };
});

const service = Effect.gen(function* () {
  const services = Layer.mergeAll(
    Layer.succeed(SqlClient.SqlClient, yield* SqlClient.SqlClient),
    Layer.succeed(Database, yield* Database),
    noNetwork,
    modelCatalogLayer,
    Layer.succeed(HostedEnvironment, noHostedEnvironment),
  );

  const router = {
    agents: agentsProcedures({
      resolveUserId: sessionOfBearer,
      sandbox: Layer.effect(AgentSandbox, Effect.die("a share reads no sandbox")),
      sessionSandboxes: Layer.effect(SessionSandboxes, Effect.die("a share deletes no sandbox")),
      keepAwake: keepAwakeDetached,
    }),
    live: liveProcedures({ resolveUserId: sessionOfBearer, workspaces: yield* fakeWorkspaceSeams }),
    messages: messagesProcedures({ resolveUserId: sessionOfBearer }),
  };

  return fakeHttpClientLayer((url, init) =>
    Effect.runPromise(hostedAnswer(router, services, new Request(url, init))),
  );
});

function readerFor(userId: string): ShareReader {
  return {
    accountId: userId,
    token: Effect.succeed(userId),
    service: {
      origin: ORIGIN,
      client: { platform: CLIENT_PLATFORM.IOS, version: "0.1.13" },
    },
  };
}

it.layer(getTestDB())("the share sheet's live reads against the service", (it) => {
  it.effect("a member reads their destinations, a Manager's chat and an agent's transcript", () =>
    Effect.gen(function* () {
      const { member, workspaceId, managerId, agentId } = yield* seeded;
      const reader = readerFor(member);

      const [places, managerChat, agentChat, thread] = yield* Effect.all([
        readShareDestinations(workspaceId, reader),
        readShareChat({ id: managerId, kind: SHARE_DESTINATION_KIND.MANAGER }, reader),
        readShareChat({ id: agentId, kind: SHARE_DESTINATION_KIND.AGENT }, reader),
        readShareThread({ to: managerId, root: ROOT }, reader),
      ]).pipe(Effect.provide(yield* service));

      expect(places?.managers.map(({ id }) => id)).toContain(managerId);
      expect(places?.agents.map(({ id }) => id)).toEqual([agentId]);
      expect(places?.tasks.map(({ name }) => name)).toEqual(["Flaky tests"]);
      expect(managerChat?.messages).toMatchObject([
        { text: "Ship the table?", authorUserId: member, thread: { count: 1 } },
      ]);
      expect(thread).toMatchObject({
        messages: [{ text: "Only the small one.", threadRoot: ROOT }],
        root: { id: ROOT, text: "Ship the table?" },
      });
      expect(agentChat?.messages).toMatchObject([
        { parts: [{ type: "text", text: "The table is ready." }] },
      ]);
    }),
  );

  it.effect("a member of another workspace reads none of them", () =>
    Effect.gen(function* () {
      const { workspaceId, managerId, agentId } = yield* seeded;
      const reader = readerFor(yield* openGithubUser());

      const read = yield* Effect.all([
        readShareDestinations(workspaceId, reader),
        readShareChat({ id: managerId, kind: SHARE_DESTINATION_KIND.MANAGER }, reader),
        readShareChat({ id: agentId, kind: SHARE_DESTINATION_KIND.AGENT }, reader),
        readShareThread({ to: managerId, root: ROOT }, reader),
      ]).pipe(Effect.provide(yield* service));

      expect(read).toEqual([undefined, undefined, undefined, undefined]);
    }),
  );
});
