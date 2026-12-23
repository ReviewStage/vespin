import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import type { Client } from "@modelcontextprotocol/client";
import { Database } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { writeAccountTimeZone } from "@repo/database/models/account-time-zone";
import { pauseAgentQueue } from "@repo/database/models/agent-queue-store";
import { createAgent, readAgent } from "@repo/database/models/agent-store";
import {
  createAutomation,
  listAutomationRuns,
  readAutomation,
} from "@repo/database/models/automation-store";
import { DESCRIPTION_COMMENT_OUTCOME } from "@repo/database/models/comment-thread-writes";
import { keepConversationPicture } from "@repo/database/models/conversation-pictures";
import {
  readDescriptionCommentThreads,
  startDescriptionCommentThread,
} from "@repo/database/models/description-comments";
import { recordRevision } from "@repo/database/models/description-revisions";
import { completeLaterItem } from "@repo/database/models/later-items";
import { listMemories, rememberMemory } from "@repo/database/models/memory-store";
import { parseKeyRing } from "@repo/database/models/provider-key-seal";
import { writePage } from "@repo/database/models/task-pages";
import { listTaskSections, writeTaskSections } from "@repo/database/models/task-section-store";
import { readTask, saveDescriptionText } from "@repo/database/models/task-store";
import { openWorkspaceEnvironmentNamingSecrets } from "@repo/database/models/workspace-environment-store";
import {
  readRunActions,
  setRunActions,
} from "@repo/database/models/workspace-sandbox-script-store";
import { ensurePersonalWorkspace } from "@repo/database/models/workspace-store";
import { agentTable } from "@repo/database/schemas/agent";
import { organization } from "@repo/database/schemas/auth";
import { inboxMessage } from "@repo/database/schemas/inbox-message";
import { messages } from "@repo/database/schemas/storage";
import { CONVERSATION_RUNTIME } from "@repo/database/storage-vocabulary";
import {
  createTask,
  fakeWorkspaceSeams,
  joinWorkspace,
  openInboxItem,
  openRunningTurn,
  openTaskAgent,
  openWorkspace,
  workspaceDb,
} from "@repo/database/testing";
import { QUEUE_DELIVERY, QUEUE_PAUSE } from "@repo/features/agent-queue-wire";
import { AGENT_TOOL, RETIRED_TOOL } from "@repo/features/agent-tools";
import { AGENT_MACHINE, QUEUE_CHANGE } from "@repo/features/agent-wire";
import {
  AUTOMATION_ACTION,
  AUTOMATION_DEFAULT_GUARDS,
  AUTOMATION_TRIGGER,
} from "@repo/features/automation-wire";
import {
  DESCRIPTION_COMMENT_ACTOR,
  DESCRIPTION_COMMENT_SCOPE,
  DESCRIPTION_COMMENT_STATUS,
} from "@repo/features/description-comment-wire";
import { NOTE_KIND } from "@repo/features/description-notes";
import {
  INBOX_ASK,
  INBOX_IMAGE_TYPE,
  INBOX_MESSAGE_AUTHOR,
  INBOX_REPLY,
  INBOX_STATUS,
} from "@repo/features/inbox-wire";
import { INTEGRATION_PROVIDER } from "@repo/features/integration-wire";
import { LATER_FILTER } from "@repo/features/later-model";
import { PAGE_SANDBOX_ORIGIN } from "@repo/features/page-frame";
import { PAGE_OWNER, PAGE_SHOWER } from "@repo/features/page-wire";
import { PULL_REQUEST_ACTION } from "@repo/features/pull-request-write-wire";
import { TASK_SECTION_WRITE } from "@repo/features/task-section-wire";
import { DESCRIPTION_ACTOR, TASK_STATUS } from "@repo/features/task-wire";
import { RUN_STATUS } from "@repo/features/turn-run";
import { WORKSPACE_ROLE } from "@repo/features/workspace-wire";
import {
  ACTION_RESULT_STATUS,
  MESSAGE_AUTHOR,
  MESSAGE_ROLE,
  SANDBOX_PROVIDER,
  Viewer,
} from "@repo/wire";
import { and, eq } from "drizzle-orm";
import {
  Cause,
  Clock,
  DateTime,
  Effect,
  ErrorReporter,
  Fiber,
  Latch,
  Option,
  Predicate,
  Redacted,
  Result,
  Schema,
} from "effect";
import { TestClock } from "effect/testing";
import { vi } from "vitest";
import { recordMemberDescriptionNotes } from "../agents/coder-host/description-edit.js";
import { NEW_MEMORY } from "../agents/memory-tools.js";
import { assigneeIdOf } from "../agents/task-assignee.js";
import { DESKTOP_OAUTH_CLIENT } from "../auth/oauth-clients.js";
import { HOSTED_HTTP_STATUS } from "../http/http.js";
import { readInboxItem } from "../inbox/inbox-store.js";
import {
  beginIntegrationSignIn,
  completeIntegrationSignIn,
} from "../integrations/integration-store.js";
import { taskHistoryServed } from "../live/reads/task-history.js";
import type { PageSandbox } from "../pages/page-links.js";
import { AGENT_KEY_RING } from "../testing/agent-credentials.js";
import { endedAt } from "../testing/agent-turns.js";
import { openAskOf } from "../testing/agents-app-support.js";
import { memoryBlobStore } from "../testing/blob-store-fake.js";
import {
  connectWorkspaceGitHub,
  githubReaching,
  handedRepositoryMint,
  type InstallationFixture,
} from "../testing/github-app-fake.js";
import {
  CONNECTOR_ASKED_NOTHING,
  firstIntegrationAccount,
  integrationConnectOf,
  openIntegrationOwner,
} from "../testing/integration-connect.js";
import {
  connected,
  MCP_CLIENT,
  MEMBER_MCP_TEST,
  memberMcpStanding,
  mintedToken,
  OTHER_RESOURCE,
  post,
  RESOURCE,
  REVISION,
  signUp,
} from "../testing/member-mcp-auth.js";
import { AdmittedMember, type AdmittedMemberValues } from "./admission.js";
import { MEMBER_MCP_PATH, MEMBER_MCP_SCOPE } from "./resource.js";
import { SHOWN_PICTURE_BOUNDS } from "./shown-results.js";
import { MEMBER_MCP_TOOL, MEMBER_MCP_TOOLS } from "./tools.js";
import { AGENT_WAIT_OUTCOME } from "./wait.js";

type ToolArguments = NonNullable<Parameters<Client["callTool"]>[0]["arguments"]>;

const IdsSchema = Schema.Array(Schema.Struct({ id: Schema.String }));
const decodeTasks = Schema.decodeUnknownSync(Schema.Struct({ tasks: IdsSchema }));

const ThreadHeaderSchema = Schema.Struct({
  id: Schema.String,
  status: Schema.String,
  agentTitle: Schema.NullOr(Schema.String),
  waitsOnMember: Schema.Boolean,
  ask: Schema.optionalKey(Schema.String),
});

const decodeInbox = Schema.decodeUnknownSync(
  Schema.Struct({
    threads: Schema.Array(Schema.Record(Schema.String, Schema.Unknown)),
    nextOffset: Schema.optionalKey(Schema.Number),
  }),
);

const decodeHeader = Schema.decodeUnknownSync(ThreadHeaderSchema);

const decodeThreadRead = Schema.decodeUnknownSync(
  Schema.Struct({
    thread: Schema.Struct({
      ...ThreadHeaderSchema.fields,
      askId: Schema.optionalKey(Schema.String),
      openAsk: Schema.optionalKey(Schema.Struct({ id: Schema.String })),
      messages: Schema.Array(
        Schema.Struct({
          id: Schema.String,
          from: Schema.String,
          fromUserId: Schema.optionalKey(Schema.String),
          text: Schema.String,
        }),
      ),
      older: Schema.optionalKey(Schema.String),
    }),
  }),
);

const decodeAgents = Schema.decodeUnknownSync(Schema.Struct({ agents: IdsSchema }));

const decodeAgentGroups = Schema.decodeUnknownSync(
  Schema.Struct({
    workspaces: Schema.Array(
      Schema.Struct({ workspace: Schema.Struct({ id: Schema.String }), agents: IdsSchema }),
    ),
  }),
);

const decodeTaskGroups = Schema.decodeUnknownSync(
  Schema.Struct({
    workspaces: Schema.Array(
      Schema.Struct({ workspace: Schema.Struct({ id: Schema.String }), tasks: IdsSchema }),
    ),
  }),
);

const decodeInboxGroups = Schema.decodeUnknownSync(
  Schema.Struct({
    workspaces: Schema.Array(
      Schema.Struct({
        workspace: Schema.Struct({ id: Schema.String }),
        threads: Schema.Array(Schema.Struct({ id: Schema.String })),
      }),
    ),
  }),
);

const decodeWorkspaces = Schema.decodeUnknownSync(
  Schema.Struct({
    member: Schema.Struct({
      userId: Schema.String,
      mention: Schema.String,
      timeZone: Schema.optionalKey(Schema.String),
    }),
    workspaces: IdsSchema,
  }),
);

const decodeWait = Schema.decodeUnknownSync(
  Schema.Struct({
    outcome: Schema.String,
    asks: Schema.Array(Schema.Struct({ threadId: Schema.String, askId: Schema.String })),
  }),
);

const decodeIntegrations = Schema.decodeUnknownSync(
  Schema.Struct({ accounts: Schema.Array(Schema.Struct({ label: Schema.String })) }),
);

const WEEKLY = {
  kind: AUTOMATION_TRIGGER.SCHEDULE,
  cron: "0 9 * * 1",
  timezone: "Europe/London",
} as const;

const DESCRIPTION_NOTE = { kind: NOTE_KIND.ADD, section: "Problem", text: "Seats drift." } as const;

const decodeAnswer = Schema.decodeUnknownSync(
  Schema.Struct({
    isError: Schema.optionalKey(Schema.Boolean),
    content: Schema.Tuple([Schema.Struct({ type: Schema.Literal("text"), text: Schema.String })]),
  }),
);

const ORIGIN = MEMBER_MCP_TEST.ORIGIN;

const PAGE_SANDBOX: PageSandbox = {
  origin: PAGE_SANDBOX_ORIGIN,
  key: Redacted.make("synthetic-page-link-key-for-tests-only-0000"),
  appOrigins: [ORIGIN],
};

const standing = memberMcpStanding({ pageSandbox: PAGE_SANDBOX });

const METADATA_URL = `${ORIGIN}/.well-known/oauth-protected-resource${MEMBER_MCP_PATH}`;

it.effect(
  "no token, the desktop's opaque token, and a token for another resource are each refused with the challenge naming the metadata; a token without the scope is refused for its scope; a browser's origin is refused",
  () =>
    Effect.gen(function* () {
      const { auth, fetch } = yield* standing;
      const { cookie } = yield* Effect.promise(() => signUp(auth));

      const desktop = yield* Effect.promise(() =>
        mintedToken(auth, cookie, {
          clientId: DESKTOP_OAUTH_CLIENT.id,
          scope: DESKTOP_OAUTH_CLIENT.scopes,
        }),
      );

      const elsewhere = yield* Effect.promise(() =>
        mintedToken(auth, cookie, {
          clientId: MCP_CLIENT.id,
          scope: [MEMBER_MCP_SCOPE.MCP],
          resource: OTHER_RESOURCE,
        }),
      );

      const unscoped = yield* Effect.promise(() =>
        mintedToken(auth, cookie, {
          clientId: MCP_CLIENT.id,
          scope: [MEMBER_MCP_SCOPE.OFFLINE_ACCESS],
          resource: RESOURCE,
        }),
      );

      const metadata = `resource_metadata="${METADATA_URL}"`;

      for (const [bearer, challenge] of [
        [undefined, `Bearer ${metadata}`],
        [
          desktop,
          `Bearer error="invalid_token", error_description="no token payload", ${metadata}`,
        ],
        [
          elsewhere,
          `Bearer error="invalid_token", error_description="invalid access token", ${metadata}`,
        ],
      ] as const) {
        const refused = yield* post(fetch, bearer);
        assert.equal(refused.status, HOSTED_HTTP_STATUS.UNAUTHORIZED);
        assert.equal(refused.challenge, challenge);
      }

      const forbidden = yield* post(fetch, unscoped);
      assert.equal(forbidden.status, HOSTED_HTTP_STATUS.FORBIDDEN);
      assert.match(
        forbidden.challenge ?? "",
        /^Bearer error="insufficient_scope", scope="vespin:mcp"/u,
      );
      const page = yield* post(fetch, undefined, "https://page.test");
      assert.equal(page.status, HOSTED_HTTP_STATUS.FORBIDDEN);
    }),
);

it.effect(
  "a listen for tool list changes is acknowledged with nothing honored and ends at once, never holding the function open",
  () =>
    Effect.gen(function* () {
      const { auth, fetch } = yield* standing;
      const { cookie } = yield* Effect.promise(() => signUp(auth));

      const token = yield* Effect.promise(() =>
        mintedToken(auth, cookie, {
          clientId: MCP_CLIENT.id,
          scope: [MEMBER_MCP_SCOPE.MCP],
          resource: RESOURCE,
        }),
      );

      const { client } = yield* connected(fetch, token, REVISION.MODERN);

      const ended = yield* Effect.promise(async () => {
        const subscription = await client.listen({ toolsListChanged: true });

        return { honored: subscription.honoredFilter, closed: await subscription.closed };
      });

      assert.deepEqual(ended, { honored: {}, closed: "graceful" });
    }),
);

function bothReach(): Effect.Effect<void> {
  const latch = Latch.makeUnsafe();
  let reached = 0;

  return Effect.suspend(() => {
    reached += 1;

    return reached === 2 ? Effect.asVoid(latch.open) : latch.await;
  });
}

it.effect(
  "two members' calls held open together through one app are each answered, and each as its own member, on either protocol revision",
  () =>
    Effect.forEach([REVISION.MODERN, REVISION.LEGACY], (revision) =>
      Effect.gen(function* () {
        const bothAdmitted = bothReach();
        const bothInTool = bothReach();

        const { auth, fetch, services } = yield* memberMcpStanding({
          integrations: integrationConnectOf(() => ({
            ...CONNECTOR_ASKED_NOTHING,
            token: (subject) =>
              Effect.as(bothInTool, {
                token: Redacted.make("synthetic-token"),
                expiresAt: Infinity,
                accountName: subject,
              }),
          })),
        });

        const heldAfterAdmission: typeof globalThis.fetch = (input, init) => {
          const body = String(init?.body ?? "");

          if (!body.includes('"tools/call"')) return fetch(input, init);

          const heldBody = new ReadableStream<Uint8Array>(
            {
              pull: async (controller) => {
                await Effect.runPromise(bothAdmitted);
                controller.enqueue(new TextEncoder().encode(body));
                controller.close();
              },
            },
            { highWaterMark: 0 },
          );

          const held = { ...init, body: heldBody, duplex: "half" };

          return fetch(input, held);
        };

        const signedIn = Effect.gen(function* () {
          const { userId, cookie } = yield* Effect.promise(() => signUp(auth));

          const token = yield* Effect.promise(() =>
            mintedToken(auth, cookie, {
              clientId: MCP_CLIENT.id,
              scope: [MEMBER_MCP_SCOPE.MCP],
              resource: RESOURCE,
            }),
          );

          const { client } = yield* connected(heldAfterAdmission, token, revision);

          const account = firstIntegrationAccount(userId, INTEGRATION_PROVIDER.NOTION);
          const owner = yield* openIntegrationOwner(userId).pipe(Effect.provide(services));
          yield* beginIntegrationSignIn(owner, account, userId).pipe(Effect.provide(services));
          yield* completeIntegrationSignIn(owner, account.connectionName, userId, undefined).pipe(
            Effect.provide(services),
          );

          const listed = Effect.promise(async () => {
            const answer = await client.callTool({
              name: MEMBER_MCP_TOOL.LIST_INTEGRATIONS,
              arguments: {},
            });

            return JSON.parse(decodeAnswer(answer).content[0].text);
          });

          return { userId, listed };
        });

        const first = yield* signedIn;
        const second = yield* signedIn;

        const answers = yield* Effect.all([first.listed, second.listed], {
          concurrency: "unbounded",
        });

        expect(
          answers.map((answer) => decodeIntegrations(answer).accounts.map(({ label }) => label)),
        ).toEqual([[first.userId], [second.userId]]);
      }),
    ),
);

it.effect("a member's call carries a Member viewer of that member", () =>
  Effect.gen(function* () {
    const { auth, fetch } = yield* standing;
    const { userId, cookie } = yield* Effect.promise(() => signUp(auth));

    const token = yield* Effect.promise(() =>
      mintedToken(auth, cookie, {
        clientId: MCP_CLIENT.id,
        scope: [MEMBER_MCP_SCOPE.MCP],
        resource: RESOURCE,
      }),
    );

    const tool = MEMBER_MCP_TOOLS.find(({ name }) => name === MEMBER_MCP_TOOL.LIST_WORKSPACES);
    assert.ok(tool);
    const viewers: AdmittedMemberValues["viewer"][] = [];

    yield* Effect.acquireRelease(
      Effect.sync(() =>
        vi.spyOn(tool, "run").mockImplementation(() =>
          Effect.map(AdmittedMember, ({ viewer }) => {
            viewers.push(viewer);

            return {};
          }),
        ),
      ),
      (spy) => Effect.sync(() => spy.mockRestore()),
    );

    const { client } = yield* connected(fetch, token, REVISION.MODERN);
    yield* Effect.promise(() => client.callTool({ name: tool.name, arguments: {} }));

    assert.deepEqual(viewers, [Viewer.cases.Member.make({ userId })]);
  }),
);

it.effect(
  "share_agent_port is listed to a member only where the deployment has preview links",
  () =>
    Effect.gen(function* () {
      const listsShare = (pageSandbox: PageSandbox | undefined) =>
        Effect.gen(function* () {
          const { auth, fetch } = yield* memberMcpStanding(
            pageSandbox === undefined ? {} : { pageSandbox },
          );

          const { cookie } = yield* Effect.promise(() => signUp(auth));

          const token = yield* Effect.promise(() =>
            mintedToken(auth, cookie, {
              clientId: MCP_CLIENT.id,
              scope: [MEMBER_MCP_SCOPE.MCP],
              resource: RESOURCE,
            }),
          );

          const { client } = yield* connected(fetch, token, REVISION.MODERN);
          const { tools } = yield* Effect.promise(() => client.listTools());

          return tools.some((tool) => tool.name === MEMBER_MCP_TOOL.SHARE_AGENT_PORT);
        });

      assert.deepEqual(
        [yield* listsShare(undefined), yield* listsShare(PAGE_SANDBOX)],
        [false, true],
      );
    }),
);

it.effect(
  "save_automation is listed in place of create_automation and update_automation, which an outside app still calls to make and change an automation, and create_task and update_task ignore the repository it still sends",
  () =>
    Effect.gen(function* () {
      const { auth, fetch, services } = yield* standing;
      const member = yield* Effect.promise(() => signUp(auth));

      const rows = yield* Effect.gen(function* () {
        const workspace = yield* openWorkspace(member.userId);
        const task = yield* createTask(member.userId, { organizationId: workspace, name: "Seats" });

        return { workspace, agentId: yield* openTaskAgent(member.userId, workspace, task.id) };
      }).pipe(Effect.provide(services));

      const token = yield* Effect.promise(() =>
        mintedToken(auth, member.cookie, {
          clientId: MCP_CLIENT.id,
          scope: [MEMBER_MCP_SCOPE.MCP],
          resource: RESOURCE,
        }),
      );

      const { client } = yield* connected(fetch, token, REVISION.MODERN);
      const { tools } = yield* Effect.promise(() => client.listTools());

      const call = (name: string, args: ToolArguments) =>
        Effect.promise(async () => {
          const answer = decodeAnswer(await client.callTool({ name, arguments: args }));

          return JSON.parse(answer.content[0].text);
        });

      const made = yield* call(RETIRED_TOOL.CREATE_AUTOMATION, {
        workspace: `workspace-${rows.workspace}`,
        name: "Weekly check",
        prompt: "Check the week.",
        trigger: WEEKLY,
        agentId: rows.agentId,
        repositories: [],
        scope: "personal",
        archiveSuccessful: false,
      });

      const changed = yield* call(RETIRED_TOOL.UPDATE_AUTOMATION, {
        automationId: made.automation?.id,
        prompt: "Check the month.",
      });

      const repository = "acme/relay";

      const task = yield* call(MEMBER_MCP_TOOL.CREATE_TASK, {
        workspace: `workspace-${rows.workspace}`,
        name: "Invites",
        status: TASK_STATUS.TODO,
        repository,
      });

      const renamed = yield* call(MEMBER_MCP_TOOL.UPDATE_TASK, {
        taskId: task.task?.id,
        name: "Team invites",
        repository,
      });

      yield* Effect.promise(() => client.close());

      assert.deepEqual(
        [task.task?.repository, renamed.task?.name, renamed.task?.repository],
        [null, "Team invites", null],
        JSON.stringify([task, renamed]),
      );

      assert.deepEqual(
        [
          MEMBER_MCP_TOOL.SAVE_AUTOMATION,
          RETIRED_TOOL.CREATE_AUTOMATION,
          RETIRED_TOOL.UPDATE_AUTOMATION,
        ].filter((name) => tools.some((tool) => tool.name === name)),
        [MEMBER_MCP_TOOL.SAVE_AUTOMATION],
      );
      assert.deepEqual(
        [made.created, changed.created, changed.automation.id],
        [true, false, made.automation.id],
        JSON.stringify([made, changed]),
      );
      assert.deepEqual(
        [changed.automation.name, changed.automation.prompt, changed.automation.trigger],
        ["Weekly check", "Check the month.", WEEKLY],
      );
    }),
);

it.effect(
  "a tool listed without its id bounds or closed keys still refuses an id too long, an empty id, and a key it does not take",
  () =>
    Effect.gen(function* () {
      const { auth, fetch } = yield* standing;
      const { cookie } = yield* Effect.promise(() => signUp(auth));

      const token = yield* Effect.promise(() =>
        mintedToken(auth, cookie, {
          clientId: MCP_CLIENT.id,
          scope: [MEMBER_MCP_SCOPE.MCP],
          resource: RESOURCE,
        }),
      );

      const { client } = yield* connected(fetch, token, REVISION.MODERN);
      const { tools } = yield* Effect.promise(() => client.listTools());
      const listed = tools.find((tool) => tool.name === MEMBER_MCP_TOOL.STOP_AGENT)?.inputSchema;
      const agentId = randomUUID();

      const refusals = yield* Effect.forEach(
        [{ agentId: `${agentId}0` }, { agentId: "" }, { agentId, extra: true }],
        (input) =>
          Effect.map(
            Effect.promise(() =>
              client.callTool({ name: MEMBER_MCP_TOOL.STOP_AGENT, arguments: input }),
            ),
            decodeAnswer,
          ),
      );

      expect(listed).toEqual({
        type: "object",
        properties: { agentId: { type: "string", description: expect.any(String) } },
        required: ["agentId"],
      });

      const refusedFor = `Input validation error: Invalid arguments for tool ${MEMBER_MCP_TOOL.STOP_AGENT}: `;

      expect(refusals).toEqual([
        {
          isError: true,
          content: [
            {
              type: "text",
              text: `${refusedFor}agentId: Expected a value with a length of at most 36`,
            },
          ],
        },
        {
          isError: true,
          content: [
            {
              type: "text",
              text: `${refusedFor}agentId: Expected a value with a length of at least 1`,
            },
          ],
        },
        {
          isError: true,
          content: [{ type: "text", text: `${refusedFor}extra: Expected no excess property` }],
        },
      ]);
    }),
);

it.effect(
  "a member's thread reply, ask answer, and description edit through an outside app record that app's client, and the same writes from the desktop app record none",
  () =>
    Effect.gen(function* () {
      const { auth, fetch, services } = yield* standing;
      const member = yield* Effect.promise(() => signUp(auth));

      const rows = yield* Effect.gen(function* () {
        const workspace = yield* openWorkspace(member.userId);
        const task = yield* createTask(member.userId, { organizationId: workspace, name: "Seats" });
        const agent = yield* openTaskAgent(member.userId, workspace, task.id);

        return {
          workspace,
          taskId: task.id,
          asked: yield* openInboxItem(member.userId, workspace, task.id, agent, true),
          replied: yield* openInboxItem(member.userId, workspace, task.id, agent, false),
        };
      }).pipe(Effect.provide(services));

      const askId = yield* Effect.flatMap(memberDb(member.userId), (db) =>
        readInboxItem(db, rows.asked),
      ).pipe(
        Effect.map((stored) => openAskOf(Option.getOrThrow(stored).item)),
        Effect.provide(services),
      );

      const token = yield* Effect.promise(() =>
        mintedToken(auth, member.cookie, {
          clientId: MCP_CLIENT.id,
          scope: [MEMBER_MCP_SCOPE.MCP],
          resource: RESOURCE,
        }),
      );

      const { client } = yield* connected(fetch, token, REVISION.MODERN);

      const waitingOf = () =>
        Effect.promise(async () => {
          const answer = decodeAnswer(
            await client.callTool({
              name: MEMBER_MCP_TOOL.READ_INBOX,
              arguments: { workspace: `workspace-${rows.workspace}`, settled: true },
            }),
          );

          return decodeInbox(JSON.parse(answer.content[0].text))
            .threads.map((thread) => decodeHeader(thread))
            .filter(({ id }) => id === rows.asked)
            .map(({ status, waitsOnMember }) => ({ status, waitsOnMember }));
        });

      const asking = yield* waitingOf();

      const answers = yield* Effect.forEach(
        [
          [MEMBER_MCP_TOOL.REPLY_TO_THREAD, { threadId: rows.replied, text: "Ship it." }],
          [
            MEMBER_MCP_TOOL.ANSWER_ASK,
            {
              threadId: rows.asked,
              askId,
              answer: { reply: INBOX_REPLY.CHOSE, choices: ["Approve"] },
            },
          ],
          [MEMBER_MCP_TOOL.EDIT_DESCRIPTION, { taskId: rows.taskId, notes: [DESCRIPTION_NOTE] }],
        ] as const,
        ([name, args]) =>
          Effect.promise(async () =>
            decodeAnswer(await client.callTool({ name, arguments: args })),
          ),
      );

      const answered = yield* waitingOf();

      yield* Effect.promise(() => client.close());

      yield* recordMemberDescriptionNotes(
        { userId: member.userId, taskId: rows.taskId },
        { notes: [{ ...DESCRIPTION_NOTE, text: "From the desktop." }] },
      ).pipe(Effect.provide(services));

      const read = yield* Effect.gen(function* () {
        const threads = yield* Effect.forEach([rows.replied, rows.asked], (itemId) =>
          Effect.map(
            Effect.flatMap(memberDb(member.userId), (db) => readInboxItem(db, itemId)),
            (stored) =>
              (Option.getOrThrow(stored).item.thread ?? [])
                .filter(({ author }) => author === INBOX_MESSAGE_AUTHOR.MEMBER)
                .map(({ via }) => via),
          ),
        );

        const { revisions } = yield* taskHistoryServed.read({
          userId: member.userId,
          input: { id: rows.taskId },
        });

        return {
          messages: threads.flat(),
          revisions: revisions
            .filter(({ lastEdit }) => lastEdit.actor === DESCRIPTION_ACTOR.DEVELOPER)
            .map(({ lastEdit }) => lastEdit.via),
        };
      }).pipe(Effect.provide(services));

      const app = { clientId: MCP_CLIENT.id, name: MCP_CLIENT.name };

      expect(answers.filter((answer) => answer.isError === true)).toEqual([]);
      expect(read).toEqual({ messages: [app, app], revisions: [undefined, app] });
      expect({ asking, answered }).toEqual({
        asking: [{ status: INBOX_STATUS.OPEN, waitsOnMember: true }],
        answered: [{ status: INBOX_STATUS.ANSWERED, waitsOnMember: false }],
      });
    }),
);

it.effect(
  "comment_on_description on a task whose description is empty is refused, pointing to edit_description",
  () =>
    Effect.gen(function* () {
      const { auth, fetch, services } = yield* standing;
      const member = yield* Effect.promise(() => signUp(auth));

      const taskId = yield* Effect.gen(function* () {
        const workspace = yield* openWorkspace(member.userId);

        return (yield* createTask(member.userId, { organizationId: workspace, name: "Skis" })).id;
      }).pipe(Effect.provide(services));

      const token = yield* Effect.promise(() =>
        mintedToken(auth, member.cookie, {
          clientId: MCP_CLIENT.id,
          scope: [MEMBER_MCP_SCOPE.MCP],
          resource: RESOURCE,
        }),
      );

      const { client } = yield* connected(fetch, token, REVISION.MODERN);

      const answer = yield* Effect.promise(async () =>
        decodeAnswer(
          await client.callTool({
            name: MEMBER_MCP_TOOL.COMMENT_ON_DESCRIPTION,
            arguments: { taskId, quote: "Skis", words: "Pack avalanche gear." },
          }),
        ),
      );

      yield* Effect.promise(() => client.close());

      const threads = yield* Effect.flatMap(memberDb(member.userId), (db) =>
        readDescriptionCommentThreads(db, taskId),
      ).pipe(Effect.provide(services));

      expect(JSON.parse(answer.content[0].text)).toEqual({
        status: ACTION_RESULT_STATUS.REJECTED,
        reason: expect.stringMatching(
          new RegExp(`description is empty.*${MEMBER_MCP_TOOL.EDIT_DESCRIPTION}`, "u"),
        ),
      });
      expect(Option.getOrThrow(threads)).toEqual([]);
    }),
);

it.effect(
  "read_inbox names a member's answer by its writer, a Slack teammate's by their name with no user id, and an answer whose writer no longer stands as someone",
  () =>
    Effect.gen(function* () {
      const { auth, fetch, services } = yield* standing;
      const member = yield* Effect.promise(() => signUp(auth));

      const rows = yield* Effect.gen(function* () {
        const workspace = yield* openWorkspace(member.userId);
        const task = yield* createTask(member.userId, { organizationId: workspace, name: "Seats" });
        const agent = yield* openTaskAgent(member.userId, workspace, task.id);

        return {
          workspace,
          asked: yield* openInboxItem(member.userId, workspace, task.id, agent, true),
        };
      }).pipe(Effect.provide(services));

      const askId = yield* Effect.flatMap(memberDb(member.userId), (db) =>
        readInboxItem(db, rows.asked),
      ).pipe(
        Effect.map((stored) => openAskOf(Option.getOrThrow(stored).item)),
        Effect.provide(services),
      );

      const token = yield* Effect.promise(() =>
        mintedToken(auth, member.cookie, {
          clientId: MCP_CLIENT.id,
          scope: [MEMBER_MCP_SCOPE.MCP],
          resource: RESOURCE,
        }),
      );

      const { client } = yield* connected(fetch, token, REVISION.MODERN);

      const writersOf = () =>
        Effect.promise(async () => {
          const answer = decodeAnswer(
            await client.callTool({
              name: MEMBER_MCP_TOOL.READ_INBOX,
              arguments: { workspace: `workspace-${rows.workspace}`, threadId: rows.asked },
            }),
          );

          return decodeThreadRead(JSON.parse(answer.content[0].text))
            .thread.messages.map(({ from, fromUserId }) => ({ from, fromUserId }))
            .toSorted((one, other) => one.from.localeCompare(other.from));
        });

      const answerSetTo = (values: Partial<typeof inboxMessage.$inferInsert>) =>
        Effect.flatMap(Database, (db) =>
          db
            .update(inboxMessage)
            .set(values)
            .where(
              and(
                eq(inboxMessage.itemId, rows.asked),
                eq(inboxMessage.author, INBOX_MESSAGE_AUTHOR.MEMBER),
              ),
            ),
        ).pipe(Effect.provide(services));

      yield* Effect.promise(() =>
        client.callTool({
          name: MEMBER_MCP_TOOL.ANSWER_ASK,
          arguments: {
            threadId: rows.asked,
            askId,
            answer: { reply: INBOX_REPLY.CHOSE, choices: ["Approve"] },
          },
        }),
      );

      const named = yield* writersOf();

      yield* answerSetTo({ slackAuthor: { name: "Maya" } });
      const fromSlack = yield* writersOf();

      yield* answerSetTo({ slackAuthor: null, userId: null });
      const unnamed = yield* writersOf();

      yield* Effect.promise(() => client.close());

      expect({ named, fromSlack, unnamed }).toEqual({
        named: [{ from: "agent" }, { from: "you", fromUserId: member.userId }],
        fromSlack: [{ from: "agent" }, { from: "Maya" }],
        unnamed: [{ from: "agent" }, { from: "someone" }],
      });
    }),
);

it.effect(
  "a member with several workspaces lists the one a list names, or every one of theirs where a list of agents or tasks, or the inbox, names none, reads their own tasks, agents, and inbox, and reads, answers, or changes nothing of a workspace they are not in, an agent's pull request among it",
  () =>
    Effect.gen(function* () {
      const { auth, fetch, services } = yield* standing;
      const member = yield* Effect.promise(() => signUp(auth));
      const stranger = yield* Effect.promise(() => signUp(auth));

      const rows = yield* Effect.gen(function* () {
        const own = yield* openWorkspace(member.userId);
        const second = yield* openWorkspace(member.userId);
        const elsewhere = yield* openWorkspace(stranger.userId);

        const ownTask = yield* createTask(member.userId, {
          organizationId: own,
          name: "Seat billing",
        });

        yield* createTask(stranger.userId, {
          organizationId: elsewhere,
          name: "A stranger's task",
        });

        const strangerTask = yield* createTask(stranger.userId, {
          organizationId: elsewhere,
          name: "Another stranger's task",
        });

        const ownAgent = yield* openTaskAgent(member.userId, own, ownTask.id);
        const strangerAgent = yield* openTaskAgent(stranger.userId, elsewhere, strangerTask.id);

        return {
          own,
          second,
          elsewhere,
          ownTask: ownTask.id,
          strangerTask: strangerTask.id,
          ownAgent,
          strangerAgent,
          ownItem: yield* openInboxItem(member.userId, own, ownTask.id, ownAgent, true),
          strangerItem: yield* openInboxItem(
            stranger.userId,
            elsewhere,
            strangerTask.id,
            strangerAgent,
            true,
          ),
        };
      }).pipe(Effect.provide(services));

      const strangerAsk = yield* Effect.flatMap(memberDb(stranger.userId), (db) =>
        readInboxItem(db, rows.strangerItem),
      ).pipe(
        Effect.map((stored) => Option.getOrThrow(stored).item),
        Effect.provide(services),
      );

      const token = yield* Effect.promise(() =>
        mintedToken(auth, member.cookie, {
          clientId: MCP_CLIENT.id,
          scope: [MEMBER_MCP_SCOPE.MCP],
          resource: RESOURCE,
        }),
      );

      const { client } = yield* connected(fetch, token, REVISION.MODERN);

      const call = (name: string, args: ToolArguments) =>
        Effect.promise(async () => {
          const answer = decodeAnswer(await client.callTool({ name, arguments: args }));

          return { refused: answer.isError === true, text: answer.content[0].text };
        });

      const slugOf = (workspaceId: string) => `workspace-${workspaceId}`;

      const unzoned = yield* call(MEMBER_MCP_TOOL.LIST_WORKSPACES, {});

      yield* Effect.all([
        Effect.flatMap(memberDb(member.userId), (db) =>
          writeAccountTimeZone(db, "America/Los_Angeles"),
        ),
        Effect.flatMap(memberDb(stranger.userId), (db) => writeAccountTimeZone(db, "Asia/Tokyo")),
      ]).pipe(Effect.provide(services));

      const listed = yield* call(MEMBER_MCP_TOOL.LIST_WORKSPACES, {});
      const unnamed = yield* call(MEMBER_MCP_TOOL.LIST_TASKS, { workspace: "nowhere" });
      const tasks = yield* call(MEMBER_MCP_TOOL.LIST_TASKS, { workspace: slugOf(rows.own) });
      const agents = yield* call(MEMBER_MCP_TOOL.LIST_AGENTS, { workspace: slugOf(rows.own) });
      const everywhere = yield* call(MEMBER_MCP_TOOL.LIST_AGENTS, {});
      const pagedEverywhere = yield* call(MEMBER_MCP_TOOL.LIST_AGENTS, { offset: 20 });
      const idleEverywhere = yield* call(MEMBER_MCP_TOOL.LIST_AGENTS, { status: ["completed"] });
      const busyEverywhere = yield* call(MEMBER_MCP_TOOL.LIST_AGENTS, { status: ["running"] });
      const tasksEverywhere = yield* call(MEMBER_MCP_TOOL.LIST_TASKS, {});
      const tasksPagedEverywhere = yield* call(MEMBER_MCP_TOOL.LIST_TASKS, { offset: 20 });

      const openTasksEverywhere = yield* call(MEMBER_MCP_TOOL.LIST_TASKS, {
        status: [TASK_STATUS.BACKLOG, TASK_STATUS.TODO, TASK_STATUS.IN_PROGRESS],
        nameContains: "billing",
      });

      const partWordEverywhere = yield* call(MEMBER_MCP_TOOL.LIST_TASKS, { nameContains: "bill" });
      const inbox = yield* call(MEMBER_MCP_TOOL.READ_INBOX, { workspace: slugOf(rows.own) });
      const inboxEverywhere = yield* call(MEMBER_MCP_TOOL.READ_INBOX, {});
      const pagedInboxEverywhere = yield* call(MEMBER_MCP_TOOL.READ_INBOX, { offset: 20 });
      const ownThreadAnywhere = yield* call(MEMBER_MCP_TOOL.READ_INBOX, { threadId: rows.ownItem });

      const strangers = yield* Effect.forEach(
        [
          [MEMBER_MCP_TOOL.LIST_TASKS, { workspace: slugOf(rows.elsewhere) }],
          [MEMBER_MCP_TOOL.LIST_AGENTS, { workspace: slugOf(rows.elsewhere) }],
          [MEMBER_MCP_TOOL.READ_TASK, { taskId: rows.strangerTask }],
          [MEMBER_MCP_TOOL.READ_AGENT, { agentId: rows.strangerAgent }],
          [MEMBER_MCP_TOOL.READ_AGENT_CHANGES, { agentId: rows.strangerAgent }],
          [MEMBER_MCP_TOOL.READ_AGENT_TRANSCRIPT, { agentId: rows.strangerAgent }],
          [MEMBER_MCP_TOOL.WAIT_FOR_AGENT, { agentId: rows.strangerAgent }],
          [MEMBER_MCP_TOOL.READ_INBOX, { workspace: slugOf(rows.elsewhere) }],
          [
            MEMBER_MCP_TOOL.READ_INBOX,
            { workspace: slugOf(rows.elsewhere), threadId: rows.strangerItem },
          ],
          [
            MEMBER_MCP_TOOL.READ_INBOX,
            { workspace: slugOf(rows.own), threadId: rows.strangerItem },
          ],
          [MEMBER_MCP_TOOL.READ_INBOX, { threadId: rows.strangerItem }],
          [
            MEMBER_MCP_TOOL.ANSWER_ASK,
            {
              threadId: rows.strangerItem,
              askId: openAskOf(strangerAsk),
              answer: { reply: INBOX_REPLY.CHOSE, choices: ["Approve"] },
            },
          ],
          [MEMBER_MCP_TOOL.REPLY_TO_THREAD, { threadId: rows.strangerItem, text: "Approve it." }],
          [
            MEMBER_MCP_TOOL.ACKNOWLEDGE_THREAD,
            { threadId: rows.strangerItem, revision: strangerAsk.revision },
          ],
          [
            MEMBER_MCP_TOOL.CLOSE_THREAD,
            { threadId: rows.strangerItem, revision: strangerAsk.revision },
          ],
          [MEMBER_MCP_TOOL.MARK_THREAD_READ, { threadId: rows.strangerItem, read: false }],
          [MEMBER_MCP_TOOL.MARK_INBOX_READ, { workspace: slugOf(rows.elsewhere) }],
          [
            MEMBER_MCP_TOOL.REMIND_THREAD,
            { threadId: rows.strangerItem, at: "2030-01-07T09:00-08:00" },
          ],
          [
            MEMBER_MCP_TOOL.REMIND_MESSAGE,
            {
              threadId: rows.strangerItem,
              messageId: openAskOf(strangerAsk),
              at: "2030-01-07T09:00-08:00",
            },
          ],
          [
            MEMBER_MCP_TOOL.SAVE_MESSAGE,
            { threadId: rows.strangerItem, messageId: openAskOf(strangerAsk), saved: true },
          ],
          [MEMBER_MCP_TOOL.START_THREAD, { agentId: rows.strangerAgent, text: "Approve it." }],
          [
            MEMBER_MCP_TOOL.AGENT_PULL_REQUEST_ACTION,
            {
              agentId: rows.strangerAgent,
              change: { action: PULL_REQUEST_ACTION.READY_FOR_REVIEW },
            },
          ],
        ] as const,
        ([name, args]) => call(name, args),
      );

      const owns = yield* Effect.forEach(
        [
          [MEMBER_MCP_TOOL.READ_TASK, { taskId: rows.ownTask }],
          [MEMBER_MCP_TOOL.READ_AGENT, { agentId: rows.ownAgent }],
          [MEMBER_MCP_TOOL.READ_AGENT_CHANGES, { agentId: rows.ownAgent }],
          [MEMBER_MCP_TOOL.READ_AGENT_TRANSCRIPT, { agentId: rows.ownAgent }],
        ] as const,
        ([name, args]) => call(name, args),
      );

      const ownAsk = yield* Effect.flatMap(memberDb(member.userId), (db) =>
        readInboxItem(db, rows.ownItem),
      ).pipe(
        Effect.map((stored) => openAskOf(Option.getOrThrow(stored).item)),
        Effect.provide(services),
      );

      const waited = yield* call(MEMBER_MCP_TOOL.WAIT_FOR_AGENT, { agentId: rows.ownAgent });

      const waitedAgain = yield* call(MEMBER_MCP_TOOL.WAIT_FOR_AGENT, {
        agentId: rows.ownAgent,
        cursor: "unseen.unseen",
      });

      const ownMessage = { threadId: rows.ownItem, messageId: ownAsk };
      const at = "2030-01-07T09:00-08:00";

      const later = (asked: ToolArguments = {}) =>
        Effect.map(call(MEMBER_MCP_TOOL.LIST_LATER, asked), ({ text }) => JSON.parse(text));

      yield* call(MEMBER_MCP_TOOL.REMIND_MESSAGE, { ...ownMessage, at });
      yield* call(MEMBER_MCP_TOOL.SAVE_MESSAGE, { ...ownMessage, saved: true });
      const reminded = yield* later();
      yield* memberDb(member.userId).pipe(
        Effect.flatMap((db) => completeLaterItem(db, reminded.items[0].id)),
        Effect.provide(services),
      );
      yield* call(MEMBER_MCP_TOOL.REMIND_MESSAGE, { ...ownMessage, at: null });
      const ended = yield* later({ filter: LATER_FILTER.COMPLETED });
      yield* call(MEMBER_MCP_TOOL.SAVE_MESSAGE, { ...ownMessage, saved: false });
      const unsaved = yield* later();
      const idle = yield* call(MEMBER_MCP_TOOL.READ_AGENT_CHANGES, { agentId: rows.ownAgent });

      yield* Effect.gen(function* () {
        const { conversationId } = Option.getOrThrow(
          yield* readAgent(member.userId, rows.ownAgent),
        );

        yield* openRunningTurn({ userId: member.userId, conversationId }, []);
      }).pipe(Effect.provide(services));

      const midTurn = yield* call(MEMBER_MCP_TOOL.READ_AGENT_CHANGES, { agentId: rows.ownAgent });

      yield* Effect.promise(() => client.close());

      assert.deepEqual(
        reminded.items.map((item: { remindAt: string; subject: { messageId: string } }) => [
          item.remindAt,
          item.subject.messageId,
        ]),
        [[new Date(at).toISOString(), ownAsk]],
        "saving a reminded message keeps its reminder",
      );
      assert.deepEqual(reminded.items[0].subject.threadId, rows.ownItem);
      assert.equal(
        reminded.items[0].subject.agentId,
        undefined,
        "a thread message names its thread alone",
      );
      assert.deepEqual(
        ended.items.map((item: { remindAt: string | null; standing: string }) => [
          item.remindAt,
          item.standing,
        ]),
        [[null, LATER_FILTER.COMPLETED]],
        "ending a completed item's reminder keeps it completed",
      );
      assert.deepEqual(unsaved.items, []);

      const { member: named, workspaces } = decodeWorkspaces(JSON.parse(listed.text));

      assert.deepEqual(
        [named.userId, assigneeIdOf(named.mention)],
        [member.userId, member.userId],
        "list_workspaces names the member by an id and a mention link a filter reads as them",
      );
      expect(
        [unzoned, listed].map(({ text }) => decodeWorkspaces(JSON.parse(text)).member.timeZone),
        "list_workspaces gives the zone Vespin keeps for the member, and none where it keeps none",
      ).toEqual([undefined, "America/Los_Angeles"]);
      assert.deepEqual(
        workspaces.map(({ id }) => id).toSorted(),
        [rows.own, rows.second].toSorted(),
      );

      for (const read of [tasks, agents, ...owns]) {
        assert.ok(
          !read.text.includes('"isYourTask"') && !read.text.includes('"onYourTask"'),
          `a member, who works on no task, is never told whether one is theirs: ${read.text}`,
        );
      }

      assert.equal(unnamed.refused, true);
      assert.ok(
        unnamed.text.includes(slugOf(rows.own)) && unnamed.text.includes(slugOf(rows.second)),
      );
      assert.ok(!unnamed.text.includes(slugOf(rows.elsewhere)));
      assert.deepEqual(
        decodeTasks(JSON.parse(tasks.text)).tasks.map(({ id }) => id),
        [rows.ownTask],
      );
      assert.deepEqual(
        decodeAgents(JSON.parse(agents.text)).agents.map(({ id }) => id),
        [rows.ownAgent],
      );
      assert.deepEqual(
        decodeInbox(JSON.parse(inbox.text)).threads.map(({ id }) => id),
        [rows.ownItem],
      );
      assert.deepEqual(
        decodeAgentGroups(JSON.parse(everywhere.text))
          .workspaces.map(({ workspace, agents }) => [workspace.id, agents.map(({ id }) => id)])
          .toSorted(),
        [
          [rows.own, [rows.ownAgent]],
          [rows.second, []],
        ].toSorted(),
        "a list naming no workspace answers each of the member's workspaces, and only theirs",
      );
      assert.ok(
        !everywhere.text.includes(rows.elsewhere) && !everywhere.text.includes(rows.strangerAgent),
      );
      assert.equal(pagedEverywhere.refused, true, pagedEverywhere.text);
      expect(
        decodeTaskGroups(JSON.parse(tasksEverywhere.text))
          .workspaces.map(({ workspace, tasks }) => [workspace.id, tasks.map(({ id }) => id)])
          .toSorted(),
      ).toEqual(
        [
          [rows.own, [rows.ownTask]],
          [rows.second, []],
        ].toSorted(),
      );
      expect(tasksEverywhere.text).not.toContain(rows.elsewhere);
      expect(tasksEverywhere.text).not.toContain(rows.strangerTask);
      expect(tasksPagedEverywhere.refused).toBe(true);
      expect(
        [openTasksEverywhere, partWordEverywhere].map((answer) =>
          decodeTaskGroups(JSON.parse(answer.text))
            .workspaces.map(({ workspace, tasks }) => [workspace.id, tasks.map(({ id }) => id)])
            .toSorted(),
        ),
      ).toEqual([
        [
          [rows.own, [rows.ownTask]],
          [rows.second, []],
        ].toSorted(),
        [
          [rows.own, []],
          [rows.second, []],
        ].toSorted(),
      ]);
      expect(
        decodeInboxGroups(JSON.parse(inboxEverywhere.text))
          .workspaces.map(({ workspace, threads }) => [workspace.id, threads.map(({ id }) => id)])
          .toSorted(),
        "an inbox read naming no workspace answers each of the member's workspaces, and only theirs",
      ).toEqual(
        [
          [rows.own, [rows.ownItem]],
          [rows.second, []],
        ].toSorted(),
      );
      expect(inboxEverywhere.text).not.toContain(rows.elsewhere);
      expect(inboxEverywhere.text).not.toContain(rows.strangerItem);
      expect(pagedInboxEverywhere.refused, pagedInboxEverywhere.text).toBe(true);
      expect(
        decodeThreadRead(JSON.parse(ownThreadAnywhere.text)).thread.id,
        "a thread read naming no workspace finds the thread in the member's own workspace",
      ).toBe(rows.ownItem);

      const groupIds = (answer: typeof idleEverywhere) =>
        decodeAgentGroups(JSON.parse(answer.text))
          .workspaces.map(({ workspace, agents }) => [workspace.id, agents.map(({ id }) => id)])
          .toSorted();

      assert.deepEqual(
        groupIds(idleEverywhere),
        [
          [rows.own, [rows.ownAgent]],
          [rows.second, []],
        ].toSorted(),
        "a status list naming no workspace narrows each workspace's own list",
      );
      assert.deepEqual(
        groupIds(busyEverywhere),
        [
          [rows.own, []],
          [rows.second, []],
        ].toSorted(),
      );

      for (const refused of strangers) {
        assert.equal(refused.refused, true, refused.text);
        assert.ok(
          !refused.text.includes(rows.strangerTask) && !refused.text.includes(rows.elsewhere),
        );
      }

      for (const read of owns) assert.equal(read.refused, false, read.text);

      for (const wait of [waited, waitedAgain]) {
        assert.deepEqual(
          decodeWait(JSON.parse(wait.text)).asks.map(({ threadId, askId }) => [threadId, askId]),
          [[rows.ownItem, ownAsk]],
          "a wait on an agent holding an open ask the cursor has not seen answers at once with it",
        );
        assert.equal(decodeWait(JSON.parse(wait.text)).outcome, AGENT_WAIT_OUTCOME.ASKED);
      }

      const after = yield* Effect.flatMap(memberDb(stranger.userId), (db) =>
        readInboxItem(db, rows.strangerItem),
      ).pipe(
        Effect.map((stored) => Option.getOrThrow(stored).item),
        Effect.provide(services),
      );

      assert.deepEqual(after, strangerAsk);

      expect(Object.keys(JSON.parse(idle.text))).not.toContain("notPushedYet");
      expect(JSON.parse(midTurn.text)).toMatchObject({
        branch: null,
        pullRequest: null,
        notPushedYet: expect.stringContaining("mid-turn"),
      });
    }),
);

const decodeKeyPrefixes = Schema.decodeUnknownSync(
  Schema.Struct({ workspaces: Schema.Array(Schema.Struct({ keyPrefix: Schema.String })) }),
);

const decodeReadTask = Schema.decodeUnknownSync(
  Schema.Struct({ task: Schema.Struct({ id: Schema.String }) }),
);

it.effect(
  "list_workspaces names each workspace's key prefix, and a task key without a workspace reads and lists in whichever of the member's workspaces its prefix names, and never in a stranger's of that prefix",
  () =>
    Effect.gen(function* () {
      const { auth, fetch, services } = yield* standing;
      const member = yield* Effect.promise(() => signUp(auth));
      const stranger = yield* Effect.promise(() => signUp(auth));

      const rows = yield* Effect.gen(function* () {
        const named = (ownerId: string, name: string) =>
          Effect.tap(openWorkspace(ownerId), (id) =>
            Database.use((db) =>
              db.update(organization).set({ name }).where(eq(organization.id, id)),
            ),
          );

        const acme = yield* named(member.userId, "Acme Labs");
        const zephyr = yield* named(member.userId, "Zephyr");
        const elsewhere = yield* named(stranger.userId, "Zephyr");
        yield* createTask(member.userId, { organizationId: acme, name: "Seat billing" });
        const task = yield* createTask(member.userId, { organizationId: zephyr, name: "Ledger" });

        yield* createTask(stranger.userId, {
          organizationId: elsewhere,
          name: "A stranger's task",
        });

        const strangerTask = yield* createTask(stranger.userId, {
          organizationId: elsewhere,
          name: "Another stranger's task",
        });

        return {
          task: task.id,
          number: task.number,
          agent: yield* openTaskAgent(member.userId, zephyr, task.id),
          strangerNumber: strangerTask.number,
        };
      }).pipe(Effect.provide(services));

      const token = yield* Effect.promise(() =>
        mintedToken(auth, member.cookie, {
          clientId: MCP_CLIENT.id,
          scope: [MEMBER_MCP_SCOPE.MCP],
          resource: RESOURCE,
        }),
      );

      const { client } = yield* connected(fetch, token, REVISION.MODERN);

      const call = (name: string, args: ToolArguments) =>
        Effect.promise(async () => {
          const answer = decodeAnswer(await client.callTool({ name, arguments: args }));

          return { refused: answer.isError === true, text: answer.content[0].text };
        });

      const listed = yield* call(MEMBER_MCP_TOOL.LIST_WORKSPACES, {});
      const read = yield* call(MEMBER_MCP_TOOL.READ_TASK, { taskId: `zeph-${rows.number}` });
      const agents = yield* call(MEMBER_MCP_TOOL.LIST_AGENTS, { taskId: `ZEPH-${rows.number}` });
      const unprefixed = yield* call(MEMBER_MCP_TOOL.READ_TASK, { taskId: `${rows.number}` });
      const unknown = yield* call(MEMBER_MCP_TOOL.READ_TASK, { taskId: "NOPE-1" });

      const unheld = yield* call(MEMBER_MCP_TOOL.LIST_AGENTS, {
        taskId: `ZEPH-${rows.strangerNumber}`,
      });

      yield* Effect.promise(() => client.close());

      expect(
        decodeKeyPrefixes(JSON.parse(listed.text))
          .workspaces.map(({ keyPrefix }) => keyPrefix)
          .toSorted(),
      ).toEqual(["AL", "ZEPH"]);
      expect(read.refused, read.text).toBe(false);
      expect(decodeReadTask(JSON.parse(read.text)).task.id).toBe(rows.task);
      expect(agents.refused, agents.text).toBe(false);
      expect(decodeAgents(JSON.parse(agents.text)).agents.map(({ id }) => id)).toEqual([
        rows.agent,
      ]);
      expect(unprefixed.refused).toBe(true);
      expect(unknown.refused).toBe(true);
      expect(unknown.text).toContain(MEMBER_MCP_TOOL.LIST_WORKSPACES);
      expect(unknown.text).toContain("ZEPH-");
      expect(rows.strangerNumber).not.toBe(rows.number);
      expect(unheld.refused).toBe(true);
    }),
);

const decodePersonalMarks = Schema.decodeUnknownSync(
  Schema.Struct({
    workspaces: Schema.Array(
      Schema.Struct({ id: Schema.String, personal: Schema.optionalKey(Schema.Boolean) }),
    ),
  }),
);

it.effect(
  "list_workspaces marks the member's own personal workspace as personal, and neither a team workspace nor another member's personal workspace they belong to",
  () =>
    Effect.gen(function* () {
      const { auth, fetch, services } = yield* standing;
      const member = yield* Effect.promise(() => signUp(auth));
      const stranger = yield* Effect.promise(() => signUp(auth));

      const rows = yield* Effect.gen(function* () {
        const seams = yield* fakeWorkspaceSeams;
        const mine = Option.getOrThrow(yield* ensurePersonalWorkspace(member.userId, seams));
        const theirs = Option.getOrThrow(yield* ensurePersonalWorkspace(stranger.userId, seams));
        const team = yield* openWorkspace(member.userId);
        yield* joinWorkspace(theirs, member.userId);

        return { mine, theirs, team };
      }).pipe(Effect.provide(services));

      const token = yield* Effect.promise(() =>
        mintedToken(auth, member.cookie, {
          clientId: MCP_CLIENT.id,
          scope: [MEMBER_MCP_SCOPE.MCP],
          resource: RESOURCE,
        }),
      );

      const { client } = yield* connected(fetch, token, REVISION.MODERN);

      const answer = decodeAnswer(
        yield* Effect.promise(() =>
          client.callTool({ name: MEMBER_MCP_TOOL.LIST_WORKSPACES, arguments: {} }),
        ),
      );

      yield* Effect.promise(() => client.close());

      expect(
        decodePersonalMarks(JSON.parse(answer.content[0].text))
          .workspaces.map(({ id, personal }) => [id, personal])
          .toSorted(),
      ).toEqual(
        [
          [rows.mine, true],
          [rows.theirs, undefined],
          [rows.team, undefined],
        ].toSorted(),
      );
    }),
);

const RELAY_INSTALLATION: InstallationFixture = {
  id: 7101,
  login: "acme",
  repositories: [
    { owner: "acme", name: "relay" },
    { owner: "acme", name: "shared" },
  ],
};

const OTHER_ACME_INSTALLATION: InstallationFixture = {
  id: 7102,
  login: "acme",
  repositories: [
    { owner: "acme", name: "other" },
    { owner: "acme", name: "shared" },
  ],
};

const ZEPH_INSTALLATION: InstallationFixture = {
  id: 7103,
  login: "zeph",
  repositories: [{ owner: "zeph", name: "ledger" }],
};

const STRANGER_ZEPH_INSTALLATION: InstallationFixture = {
  id: 7104,
  login: "zeph",
  repositories: [{ owner: "zeph", name: "ledger" }],
};

it.effect(
  "a pull request named by its repository without a workspace reads in whichever of the member's workspaces reaches that repository, never a stranger's, and is refused naming the member's workspaces where several or none hold it",
  () =>
    Effect.gen(function* () {
      const github = githubReaching([
        RELAY_INSTALLATION,
        OTHER_ACME_INSTALLATION,
        ZEPH_INSTALLATION,
        STRANGER_ZEPH_INSTALLATION,
      ]);

      const { auth, fetch, services } = yield* memberMcpStanding({ github: github.layer });
      const member = yield* Effect.promise(() => signUp(auth));
      const stranger = yield* Effect.promise(() => signUp(auth));

      const rows = yield* Effect.gen(function* () {
        const installed = (ownerId: string, installation: InstallationFixture) =>
          Effect.tap(openWorkspace(ownerId), (id) => connectWorkspaceGitHub(id, installation));

        return {
          relay: yield* installed(member.userId, RELAY_INSTALLATION),
          other: yield* installed(member.userId, OTHER_ACME_INSTALLATION),
          zeph: yield* installed(member.userId, ZEPH_INSTALLATION),
          elsewhere: yield* installed(stranger.userId, STRANGER_ZEPH_INSTALLATION),
        };
      }).pipe(Effect.provide(services));

      const token = yield* Effect.promise(() =>
        mintedToken(auth, member.cookie, {
          clientId: MCP_CLIENT.id,
          scope: [MEMBER_MCP_SCOPE.MCP],
          resource: RESOURCE,
        }),
      );

      const { client } = yield* connected(fetch, token, REVISION.MODERN);

      const call = (name: string, args: ToolArguments) =>
        Effect.promise(async () => {
          const before = github.sent.length;
          const answer = decodeAnswer(await client.callTool({ name, arguments: args }));

          const mintedOn = github.sent
            .slice(before)
            .filter(handedRepositoryMint)
            .map(({ url }) => url);

          return { refused: answer.isError === true, text: answer.content[0].text, mintedOn };
        });

      const relay = yield* call(MEMBER_MCP_TOOL.READ_PULL_REQUEST, {
        repository: "acme/relay",
        number: 7,
      });

      const other = yield* call(MEMBER_MCP_TOOL.READ_PULL_REQUEST, {
        repository: "acme/other",
        number: 7,
      });

      const ledger = yield* call(MEMBER_MCP_TOOL.READ_GITHUB_ISSUE, {
        repository: "zeph/ledger",
        number: 7,
      });

      const shared = yield* call(MEMBER_MCP_TOOL.READ_PULL_REQUEST, {
        repository: "acme/shared",
        number: 7,
      });

      const unheld = yield* call(MEMBER_MCP_TOOL.READ_PULL_REQUEST, {
        repository: "nobody/anything",
        number: 7,
      });

      yield* Effect.promise(() => client.close());

      const installationPath = (installation: InstallationFixture) =>
        `/app/installations/${installation.id}/access_tokens`;

      expect(relay.text).not.toContain(MEMBER_MCP_TOOL.LIST_WORKSPACES);
      expect(relay.mintedOn).not.toHaveLength(0);
      expect(
        relay.mintedOn.every((url) => url.endsWith(installationPath(RELAY_INSTALLATION))),
      ).toBe(true);
      expect(other.mintedOn).not.toHaveLength(0);
      expect(
        other.mintedOn.every((url) => url.endsWith(installationPath(OTHER_ACME_INSTALLATION))),
      ).toBe(true);
      expect(ledger.refused, ledger.text).toBe(false);
      expect(
        ledger.mintedOn.every((url) => url.endsWith(installationPath(ZEPH_INSTALLATION))),
      ).toBe(true);
      expect(ledger.text).not.toContain(rows.elsewhere);
      expect(shared.refused).toBe(true);
      expect(shared.mintedOn).toHaveLength(0);
      expect(shared.text).toContain(`workspace-${rows.relay}`);
      expect(shared.text).toContain(`workspace-${rows.other}`);
      expect(shared.text).not.toContain(`workspace-${rows.zeph}`);
      expect(unheld.refused).toBe(true);
      expect(unheld.text).toContain(MEMBER_MCP_TOOL.LIST_WORKSPACES);
      expect(unheld.text).toContain(`workspace-${rows.zeph}`);
      expect(unheld.text).not.toContain(rows.elsewhere);
    }),
);

it.effect(
  "read_inbox lists open threads one line each, the asks waiting on the member alone or the settled too when asked, a page at a time, and reads one thread whole, its messages paged to a bound",
  () =>
    Effect.gen(function* () {
      const { auth, fetch, services } = yield* standing;
      const member = yield* Effect.promise(() => signUp(auth));
      const words = "w".repeat(7_000);

      const rows = yield* Effect.gen(function* () {
        const db = yield* Database;
        const workspace = yield* openWorkspace(member.userId);
        const second = yield* openWorkspace(member.userId);
        const task = yield* createTask(member.userId, { organizationId: workspace, name: "Seats" });
        const agent = yield* openTaskAgent(member.userId, workspace, task.id);
        yield* db.update(agentTable).set({ title: "Seat agent" }).where(eq(agentTable.id, agent));
        const notice = () => openInboxItem(member.userId, workspace, task.id, agent, false);
        const settling = yield* notice();
        const notices = yield* Effect.forEach(Array.from({ length: 50 }), notice);
        const asked = yield* openInboxItem(member.userId, workspace, task.id, agent, true);
        const postedAt = (yield* Clock.currentTimeMillis) + 1_000;

        const later = yield* db
          .insert(inboxMessage)
          .values(
            Array.from({ length: 12 }, (_, at) => ({
              itemId: asked,
              author: INBOX_MESSAGE_AUTHOR.AGENT,
              text: `${at} ${words}`,
              createdAt: new Date(postedAt + at * 1_000),
            })),
          )
          .returning({ id: inboxMessage.id });

        return { workspace, second, settling, notices, asked, later: later.map(({ id }) => id) };
      }).pipe(Effect.provide(services));

      const token = yield* Effect.promise(() =>
        mintedToken(auth, member.cookie, {
          clientId: MCP_CLIENT.id,
          scope: [MEMBER_MCP_SCOPE.MCP],
          resource: RESOURCE,
        }),
      );

      const { client } = yield* connected(fetch, token, REVISION.MODERN);

      const call = (args: ToolArguments) =>
        Effect.promise(async () => {
          const answer = decodeAnswer(
            await client.callTool({ name: MEMBER_MCP_TOOL.READ_INBOX, arguments: args }),
          );

          return { refused: answer.isError === true, text: answer.content[0].text };
        });

      const slug = `workspace-${rows.workspace}`;

      const listed = (args: ToolArguments) =>
        Effect.map(call({ workspace: slug, ...args }), ({ text }) => decodeInbox(JSON.parse(text)));

      yield* Effect.promise(() =>
        client.callTool({
          name: MEMBER_MCP_TOOL.CLOSE_THREAD,
          arguments: { threadId: rows.settling, revision: 1 },
        }),
      );

      const first = yield* listed({});
      const next = yield* listed({ offset: first.nextOffset ?? 0 });
      const waiting = yield* listed({ waitingOnMe: true });
      const withSettled = yield* listed({ settled: true, offset: 50 });
      const read = yield* call({ workspace: slug, threadId: rows.asked });
      const page = decodeThreadRead(JSON.parse(read.text)).thread;
      const before = page.older ?? "";

      const older = decodeThreadRead(
        JSON.parse((yield* call({ workspace: slug, threadId: rows.asked, before })).text),
      ).thread;

      const elsewhere = yield* call({
        workspace: `workspace-${rows.second}`,
        threadId: rows.asked,
      });

      const unthreaded = yield* call({ workspace: slug, before });

      yield* Effect.promise(() => client.close());

      const headers = first.threads.map((thread) => decodeHeader(thread));

      expect(headers.length).toBe(50);
      expect(first.nextOffset).toBe(50);
      expect(headers[0]).toEqual({
        id: rows.asked,
        status: INBOX_STATUS.OPEN,
        agentTitle: "Seat agent",
        waitsOnMember: true,
        ask: INBOX_ASK.DECIDE,
      });
      expect(first.threads.some((thread) => "thread" in thread || "messages" in thread)).toBe(
        false,
      );
      expect(headers.slice(1).every(({ waitsOnMember }) => !waitsOnMember)).toBe(true);
      expect(next.nextOffset).toBeUndefined();
      expect(new Set([...first.threads, ...next.threads].map(({ id }) => id))).toEqual(
        new Set([rows.asked, ...rows.notices]),
      );
      expect(waiting.threads.map(({ id }) => id)).toEqual([rows.asked]);
      expect(withSettled.threads.map((thread) => decodeHeader(thread))).toEqual([
        expect.objectContaining({ id: expect.any(String), status: INBOX_STATUS.OPEN }),
        expect.objectContaining({
          id: rows.settling,
          status: INBOX_STATUS.CLOSED,
          waitsOnMember: false,
        }),
      ]);

      expect(read.text.length).toBeLessThan(70_000);
      expect(page.askId).toBe(page.openAsk?.id);
      expect(page.older).toBe(page.messages[0]?.id);
      expect(page.messages.at(-1)?.id).toBe(rows.later.at(-1));
      expect(older.openAsk).toBeUndefined();
      expect(older.older).toBeUndefined();
      expect([...older.messages, ...page.messages].map(({ id }) => id)).toEqual([
        page.askId,
        ...rows.later,
      ]);
      expect([elsewhere.refused, unthreaded.refused]).toEqual([true, true]);
    }),
);

it.effect(
  "a member makes, starts, messages, stops, changes, wakes, shares a port of, drives a browser of, plans, comments, remembers, runs, and reads or disconnects the Sentry of nothing in a workspace they are not in",
  () =>
    Effect.gen(function* () {
      const { auth, fetch, services } = yield* standing;
      const member = yield* Effect.promise(() => signUp(auth));
      const stranger = yield* Effect.promise(() => signUp(auth));

      const rows = yield* Effect.gen(function* () {
        const own = yield* openWorkspace(member.userId);
        const elsewhere = yield* openWorkspace(stranger.userId);

        const task = yield* createTask(stranger.userId, {
          organizationId: elsewhere,
          name: "A stranger's task",
        });

        const sectionId = randomUUID();
        yield* writeTaskSections(yield* memberDb(stranger.userId), {
          kind: TASK_SECTION_WRITE.CREATE,
          id: sectionId,
          workspaceId: elsewhere,
          title: "A stranger's section",
        });

        const automation = yield* createAutomation(yield* memberDb(stranger.userId), {
          organizationId: elsewhere,
          name: "A stranger's automation",
          trigger: WEEKLY,
          action: { kind: AUTOMATION_ACTION.AGENT, prompt: "Sweep." },
          guards: AUTOMATION_DEFAULT_GUARDS,
          nextRunAt: null,
          webhookSecretHash: null,
        });

        yield* recordMemberDescriptionNotes(
          { userId: stranger.userId, taskId: task.id },
          { notes: [DESCRIPTION_NOTE] },
        );
        yield* TestClock.adjust("11 minutes");
        yield* recordMemberDescriptionNotes(
          { userId: stranger.userId, taskId: task.id },
          { notes: [{ ...DESCRIPTION_NOTE, text: "Invoices lag." }] },
        );

        const { text } = Option.getOrThrow(
          yield* readTask(yield* memberDb(stranger.userId), task.id),
        );

        const from = text.indexOf(DESCRIPTION_NOTE.text);

        const started = yield* startDescriptionCommentThread(
          { actor: DESCRIPTION_COMMENT_ACTOR.MEMBER, userId: stranger.userId },
          task.id,
          {
            clientKey: randomUUID(),
            scope: DESCRIPTION_COMMENT_SCOPE.WORDS,
            quote: DESCRIPTION_NOTE.text,
            anchor: { from, to: from + DESCRIPTION_NOTE.text.length },
            text,
            words: "A stranger's comment.",
          },
        );

        assert.ok(
          started.status === DESCRIPTION_COMMENT_OUTCOME.DONE && "thread" in started.answer,
        );

        const kept = yield* rememberMemory(
          yield* memberDb(stranger.userId),
          elsewhere,
          "A stranger's convention.",
          undefined,
        );

        assert.ok("memory" in kept);
        yield* setRunActions(
          yield* workspaceDb(stranger.userId, elsewhere, WORKSPACE_ROLE.OWNER),
          "acme/relay",
          [{ label: "A stranger's action", command: "pnpm dev" }],
          yield* DateTime.nowAsDate,
        );
        const [runAction] = yield* readRunActions(elsewhere, "acme/relay");
        assert.ok(runAction !== undefined);

        return {
          own,
          elsewhere,
          runActionId: runAction.id,
          text,
          taskId: task.id,
          sectionId,
          threadId: started.answer.thread.id,
          memoryId: kept.memory.id,
          automationId: Option.getOrThrow(automation).id,
          agentId: yield* openTaskAgent(stranger.userId, elsewhere, task.id),
          revisions: yield* taskHistoryServed.read({
            userId: stranger.userId,
            input: { id: task.id },
          }),
        };
      }).pipe(Effect.provide(services));

      const token = yield* Effect.promise(() =>
        mintedToken(auth, member.cookie, {
          clientId: MCP_CLIENT.id,
          scope: [MEMBER_MCP_SCOPE.MCP],
          resource: RESOURCE,
        }),
      );

      const { client } = yield* connected(fetch, token, REVISION.MODERN);
      const workspace = `workspace-${rows.elsewhere}`;
      const { taskId, agentId, threadId, memoryId, automationId } = rows;

      const answers = yield* Effect.forEach(
        [
          [
            MEMBER_MCP_TOOL.CREATE_TASK,
            { workspace, name: "Planted", repository: null, status: TASK_STATUS.TODO },
          ],
          [MEMBER_MCP_TOOL.UPDATE_TASK, { taskId, name: "Renamed" }],
          [MEMBER_MCP_TOOL.DELETE_TASK, { taskId }],
          [
            MEMBER_MCP_TOOL.EDIT_DESCRIPTION,
            { taskId, notes: [{ kind: NOTE_KIND.ADD, section: "Problem", text: "Planted." }] },
          ],
          [MEMBER_MCP_TOOL.LIST_DESCRIPTION_REVISIONS, { taskId }],
          [MEMBER_MCP_TOOL.READ_DESCRIPTION_REVISION, { taskId, seq: 1 }],
          [MEMBER_MCP_TOOL.RESTORE_DESCRIPTION_REVISION, { taskId, seq: 1 }],
          [MEMBER_MCP_TOOL.CREATE_SECTION, { workspace, title: "Planted" }],
          [MEMBER_MCP_TOOL.DELETE_SECTION, { sectionId: rows.sectionId }],
          [MEMBER_MCP_TOOL.START_AGENT, { taskId }],
          [MEMBER_MCP_TOOL.START_AGENT, { taskId, from: { agentId, mode: "continue" } }],
          [MEMBER_MCP_TOOL.MESSAGE_AGENT, { agentId, text: "Hello.", queue: false }],
          [MEMBER_MCP_TOOL.MESSAGE_AGENT, { agentId, text: "Hello.", queue: true }],
          [
            MEMBER_MCP_TOOL.CHANGE_AGENT_QUEUE,
            { agentId, change: { change: QUEUE_CHANGE.RESUME } },
          ],
          [MEMBER_MCP_TOOL.STOP_AGENT, { agentId }],
          [MEMBER_MCP_TOOL.UPDATE_AGENT, { agentId, archived: true, reason: "Planted." }],
          [MEMBER_MCP_TOOL.UPDATE_AGENT, { agentId, archived: false }],
          [AGENT_TOOL.ARCHIVE_AGENT, { agentId, reason: "Planted." }],
          [AGENT_TOOL.UNARCHIVE_AGENT, { agentId }],
          [MEMBER_MCP_TOOL.WAKE_AGENT, { agentId }],
          [MEMBER_MCP_TOOL.LIST_AGENT_PORTS, { agentId }],
          [MEMBER_MCP_TOOL.SHARE_AGENT_PORT, { agentId, port: 3000 }],
          [MEMBER_MCP_TOOL.LIST_AGENT_BROWSER_TABS, { agentId }],
          [MEMBER_MCP_TOOL.OPEN_AGENT_BROWSER_TAB, { agentId, address: "https://example.com/" }],
          [MEMBER_MCP_TOOL.TAKE_OVER_AGENT_BROWSER_TAB, { agentId, tabId: randomUUID() }],
          [MEMBER_MCP_TOOL.HAND_BACK_AGENT_BROWSER_TAB, { agentId, tabId: randomUUID() }],
          [MEMBER_MCP_TOOL.READ_COMMENTS, { taskId, status: DESCRIPTION_COMMENT_STATUS.OPEN }],
          [
            MEMBER_MCP_TOOL.COMMENT_ON_DESCRIPTION,
            { taskId, quote: DESCRIPTION_NOTE.text, words: "Planted." },
          ],
          [MEMBER_MCP_TOOL.REPLY_TO_COMMENT, { taskId, thread: threadId, words: "Planted." }],
          [MEMBER_MCP_TOOL.UPDATE_COMMENT, { taskId, thread: threadId, resolved: true }],
          [MEMBER_MCP_TOOL.SEARCH_MEMORY, { workspace, query: "planted" }],
          [MEMBER_MCP_TOOL.SAVE_MEMORY, { workspace, text: "Planted.", replaces: NEW_MEMORY.NEW }],
          [
            MEMBER_MCP_TOOL.SAVE_MEMORY,
            { workspace: `workspace-${rows.own}`, text: "Planted.", replaces: memoryId },
          ],
          [MEMBER_MCP_TOOL.LIST_MEMORIES, { workspace }],
          [MEMBER_MCP_TOOL.FORGET_MEMORY, { workspace, memoryId }],
          [MEMBER_MCP_TOOL.LIST_AUTOMATIONS, { workspace }],
          [MEMBER_MCP_TOOL.LIST_AUTOMATIONS, { automationId }],
          [
            MEMBER_MCP_TOOL.SAVE_AUTOMATION,
            {
              workspace,
              name: "Planted",
              prompt: "Go.",
              trigger: WEEKLY,
              repositories: [],
              model: "anthropic/claude-opus-5.5",
              effort: "high",
              scope: "personal",
              archiveSuccessful: false,
              runsOn: { machine: "vercel" },
            },
          ],
          [MEMBER_MCP_TOOL.SAVE_AUTOMATION, { automationId, name: "Renamed" }],
          [MEMBER_MCP_TOOL.RUN_AUTOMATION, { automationId }],
          [MEMBER_MCP_TOOL.DELETE_AUTOMATION, { automationId }],
          [MEMBER_MCP_TOOL.READ_SANDBOX_SETUP, { workspace }],
          [
            MEMBER_MCP_TOOL.EDIT_SANDBOX_SETUP,
            { workspace, target: { kind: "workspace" }, script: "Planted." },
          ],
          [
            MEMBER_MCP_TOOL.EDIT_RUN_ACTION,
            {
              workspace,
              repository: "acme/relay",
              edit: { operation: "remove", actionId: rows.runActionId },
            },
          ],
          [
            MEMBER_MCP_TOOL.EDIT_RUN_ACTION,
            {
              workspace,
              repository: "acme/relay",
              edit: { operation: "add", label: "Planted", command: "pnpm planted" },
            },
          ],
          [
            MEMBER_MCP_TOOL.EDIT_RUN_ACTION,
            {
              workspace: `workspace-${rows.own}`,
              repository: "acme/relay",
              edit: { operation: "change", actionId: rows.runActionId, label: "Planted" },
            },
          ],
          [MEMBER_MCP_TOOL.RUN_ACTION, { agentId, actionId: rows.runActionId }],
          [MEMBER_MCP_TOOL.STOP_RUN_ACTION, { agentId, actionId: rows.runActionId }],
          [MEMBER_MCP_TOOL.LIST_SENTRY_INSTALLATIONS, { workspace }],
          [MEMBER_MCP_TOOL.DISCONNECT_SENTRY, { workspace, installationId: randomUUID() }],
        ] as const,
        ([name, args]) =>
          Effect.promise(async () => {
            const answer = decodeAnswer(await client.callTool({ name, arguments: args }));

            return { name, refused: answer.isError === true, text: answer.content[0].text };
          }),
      );

      yield* Effect.promise(() =>
        client.callTool({
          name: MEMBER_MCP_TOOL.FORGET_MEMORY,
          arguments: { workspace: `workspace-${rows.own}`, memoryId },
        }),
      );
      yield* Effect.promise(() => client.close());

      const after = yield* Effect.gen(function* () {
        return {
          task: yield* readTask(yield* memberDb(stranger.userId), taskId),
          revisions: yield* taskHistoryServed.read({
            userId: stranger.userId,
            input: { id: taskId },
          }),
          sections: yield* listTaskSections(yield* memberDb(stranger.userId)),
          agent: yield* readAgent(stranger.userId, agentId),
          threads: yield* readDescriptionCommentThreads(yield* memberDb(stranger.userId), taskId),
          memories: yield* listMemories(yield* memberDb(stranger.userId), rows.elsewhere),
          ownMemories: yield* listMemories(yield* memberDb(member.userId), rows.own),
          automation: yield* readAutomation(yield* memberDb(stranger.userId), automationId),
          runs: yield* listAutomationRuns(yield* memberDb(stranger.userId), automationId),
          runActions: yield* readRunActions(rows.elsewhere, "acme/relay"),
        };
      }).pipe(Effect.provide(services));

      for (const answer of answers) {
        const deletes = answer.name === MEMBER_MCP_TOOL.DELETE_SECTION;
        assert.equal(answer.refused, !deletes, `${answer.name}: ${answer.text}`);
        assert.ok(
          !answer.text.includes(taskId) &&
            !answer.text.includes(rows.elsewhere) &&
            !answer.text.includes("A stranger's") &&
            !answer.text.includes("Invoices lag."),
        );
      }

      const task = Option.getOrThrow(after.task);
      assert.equal(task.task.name, "A stranger's task");
      assert.deepEqual(
        rows.revisions.revisions.map(({ seq }) => seq),
        [2, 1],
      );
      assert.equal(task.text, rows.text);
      assert.deepEqual(after.revisions, rows.revisions);
      assert.deepEqual(
        Option.getOrThrow(after.threads).map((thread) => ({
          status: thread.status,
          comments: thread.entries.map(({ words }) => words),
        })),
        [{ status: DESCRIPTION_COMMENT_STATUS.OPEN, comments: ["A stranger's comment."] }],
      );
      assert.deepEqual(
        after.memories.map(({ text }) => text),
        ["A stranger's convention."],
      );
      assert.deepEqual(after.ownMemories, []);
      assert.deepEqual(
        after.sections.sections.map(({ id }) => id),
        [rows.sectionId],
      );
      assert.equal(Option.getOrThrow(after.agent).archivedAt, null);
      assert.equal(Option.getOrThrow(after.automation).name, "A stranger's automation");
      assert.deepEqual(after.runs, []);
      assert.deepEqual(
        after.runActions.map(({ id, label }) => [id, label]),
        [[rows.runActionId, "A stranger's action"]],
      );
    }),
);

it.effect("a member's tool that dies is answered as failed and its defect reported once", () =>
  Effect.gen(function* () {
    const defect = new TypeError("the connector broke");
    const reported: unknown[] = [];

    const { auth, fetch, services } = yield* memberMcpStanding({
      integrations: integrationConnectOf(() => ({
        ...CONNECTOR_ASKED_NOTHING,
        token: () => Effect.die(defect),
      })),
      reporting: ErrorReporter.layer([
        ErrorReporter.make(({ cause }) => reported.push(Cause.squash(cause))),
      ]),
    });

    const member = yield* Effect.promise(() => signUp(auth));
    const account = firstIntegrationAccount(member.userId, INTEGRATION_PROVIDER.NOTION);

    yield* Effect.gen(function* () {
      const owner = yield* openIntegrationOwner(member.userId);
      yield* beginIntegrationSignIn(owner, account, member.userId);
      yield* completeIntegrationSignIn(owner, account.connectionName, member.userId, undefined);
    }).pipe(Effect.provide(services));

    const token = yield* Effect.promise(() =>
      mintedToken(auth, member.cookie, {
        clientId: MCP_CLIENT.id,
        scope: [MEMBER_MCP_SCOPE.MCP],
        resource: RESOURCE,
      }),
    );

    const { client } = yield* connected(fetch, token, REVISION.MODERN);

    const failed = yield* Effect.promise(() =>
      client.callTool({
        name: MEMBER_MCP_TOOL.LIST_INTEGRATION_TOOLS,
        arguments: { connection: account.connectionName },
      }),
    );

    yield* Effect.promise(() => client.close());

    expect(failed.isError).toBe(true);
    expect(reported).toEqual([defect]);
  }),
);

it.effect(
  "an admin acting through the server reads the workspace's members and sets its photo but is refused its slug, which the owner changes",
  () =>
    Effect.gen(function* () {
      const { auth, fetch, services } = yield* standing;
      const owner = yield* Effect.promise(() => signUp(auth));
      const admin = yield* Effect.promise(() => signUp(auth));

      const workspaceId = yield* Effect.gen(function* () {
        const workspaceId = yield* openWorkspace(owner.userId);
        yield* joinWorkspace(workspaceId, admin.userId, WORKSPACE_ROLE.ADMIN);

        return workspaceId;
      }).pipe(Effect.provide(services));

      const callAs = (cookie: string, name: string, args: ToolArguments) =>
        Effect.gen(function* () {
          const token = yield* Effect.promise(() =>
            mintedToken(auth, cookie, {
              clientId: MCP_CLIENT.id,
              scope: [MEMBER_MCP_SCOPE.MCP],
              resource: RESOURCE,
            }),
          );

          const { client } = yield* connected(fetch, token, REVISION.MODERN);

          const answer = decodeAnswer(
            yield* Effect.promise(() => client.callTool({ name, arguments: args })),
          );

          yield* Effect.promise(() => client.close());

          return answer;
        });

      const members = yield* callAs(admin.cookie, MEMBER_MCP_TOOL.LIST_WORKSPACE_MEMBERS, {
        workspace: workspaceId,
      });

      const refused = yield* callAs(admin.cookie, MEMBER_MCP_TOOL.SET_WORKSPACE_SLUG, {
        workspace: workspaceId,
        slug: "seats",
      });

      const changed = yield* callAs(owner.cookie, MEMBER_MCP_TOOL.SET_WORKSPACE_SLUG, {
        workspace: workspaceId,
        slug: "seats",
      });

      const photo = yield* callAs(admin.cookie, MEMBER_MCP_TOOL.SET_WORKSPACE_PHOTO, {
        workspace: "seats",
        photo: "data:image/png;base64,iVBORw0KGgo=",
      });

      assert.notEqual(members.isError, true, members.content[0].text);
      assert.deepEqual(
        JSON.parse(members.content[0].text).members.map(
          ({ userId, role }: { userId: string; role: string }) => [userId, role],
        ),
        [
          [owner.userId, WORKSPACE_ROLE.OWNER],
          [admin.userId, WORKSPACE_ROLE.ADMIN],
        ],
      );
      assert.equal(refused.isError, true);
      assert.notEqual(changed.isError, true, changed.content[0].text);
      assert.deepEqual(JSON.parse(changed.content[0].text).workspace, {
        id: workspaceId,
        slug: "seats",
        name: "Test Workspace",
      });
      assert.notEqual(photo.isError, true, photo.content[0].text);
      assert.ok(Predicate.isString(JSON.parse(photo.content[0].text).workspace.photoVersion));
    }),
);

it.effect(
  "an admin acting through the server invites on the deployment's own origin and cancels, but gives no role, which the owner gives before removing them",
  () =>
    Effect.gen(function* () {
      const { auth, fetch, services } = yield* standing;
      const owner = yield* Effect.promise(() => signUp(auth));
      const admin = yield* Effect.promise(() => signUp(auth));

      const workspace = yield* Effect.gen(function* () {
        const workspaceId = yield* openWorkspace(owner.userId);
        yield* joinWorkspace(workspaceId, admin.userId, WORKSPACE_ROLE.ADMIN);

        return workspaceId;
      }).pipe(Effect.provide(services));

      const callAs = (cookie: string, name: string, args: ToolArguments) =>
        Effect.gen(function* () {
          const token = yield* Effect.promise(() =>
            mintedToken(auth, cookie, {
              clientId: MCP_CLIENT.id,
              scope: [MEMBER_MCP_SCOPE.MCP],
              resource: RESOURCE,
            }),
          );

          const { client } = yield* connected(fetch, token, REVISION.MODERN);

          const answer = decodeAnswer(
            yield* Effect.promise(() => client.callTool({ name, arguments: args })),
          );

          yield* Effect.promise(() => client.close());

          return answer;
        });

      const rolesOf = (text: string) =>
        JSON.parse(text).members.map(({ userId, role }: { userId: string; role: string }) => [
          userId,
          role,
        ]);

      const invited = yield* callAs(admin.cookie, MEMBER_MCP_TOOL.INVITE_TO_WORKSPACE, {
        workspace,
        email: "Newcomer@Example.com",
        role: WORKSPACE_ROLE.MEMBER,
      });

      const invitation = JSON.parse(invited.content[0].text).invitation;

      const listed = yield* callAs(admin.cookie, MEMBER_MCP_TOOL.LIST_WORKSPACE_INVITATIONS, {
        workspace,
      });

      const canceled = yield* callAs(admin.cookie, MEMBER_MCP_TOOL.CANCEL_WORKSPACE_INVITATION, {
        workspace,
        invitationId: invitation.id,
      });

      const unranked = yield* callAs(admin.cookie, MEMBER_MCP_TOOL.CHANGE_WORKSPACE_MEMBER_ROLE, {
        workspace,
        userId: owner.userId,
        role: WORKSPACE_ROLE.MEMBER,
      });

      const demoted = yield* callAs(owner.cookie, MEMBER_MCP_TOOL.CHANGE_WORKSPACE_MEMBER_ROLE, {
        workspace,
        userId: admin.userId,
        role: WORKSPACE_ROLE.MEMBER,
      });

      const removed = yield* callAs(owner.cookie, MEMBER_MCP_TOOL.REMOVE_WORKSPACE_MEMBER, {
        workspace,
        userId: admin.userId,
      });

      assert.notEqual(invited.isError, true, invited.content[0].text);
      assert.equal(invitation.email, "newcomer@example.com");
      assert.ok(invitation.acceptUrl.startsWith(`${MEMBER_MCP_TEST.ORIGIN}/`));
      assert.deepEqual(
        JSON.parse(listed.content[0].text).invitations.map(({ id }: { id: string }) => id),
        [invitation.id],
      );
      assert.deepEqual(JSON.parse(canceled.content[0].text).invitations, []);
      assert.equal(unranked.isError, true);
      assert.deepEqual(rolesOf(demoted.content[0].text), [
        [owner.userId, WORKSPACE_ROLE.OWNER],
        [admin.userId, WORKSPACE_ROLE.MEMBER],
      ]);
      assert.deepEqual(rolesOf(removed.content[0].text), [[owner.userId, WORKSPACE_ROLE.OWNER]]);
    }),
);

const decodeVariableNames = Schema.decodeUnknownSync(
  Schema.Struct({ variables: Schema.Array(Schema.Struct({ name: Schema.String })) }),
);

const keyedStanding = memberMcpStanding({ keyRing: AGENT_KEY_RING });

it.effect(
  "an owner sets and deletes a workspace environment variable its agents are handed, no answer carrying its value; a plain member reads its name and is refused a set",
  () =>
    Effect.gen(function* () {
      const { auth, fetch, services } = yield* keyedStanding;
      const owner = yield* Effect.promise(() => signUp(auth));
      const plain = yield* Effect.promise(() => signUp(auth));

      const workspaceId = yield* Effect.gen(function* () {
        const id = yield* openWorkspace(owner.userId);
        yield* joinWorkspace(id, plain.userId);

        return id;
      }).pipe(Effect.provide(services));

      const workspace = `workspace-${workspaceId}`;
      const value = "postgres://owner:s3cret@db.test/app";

      const callerAs = (cookie: string) =>
        Effect.gen(function* () {
          const token = yield* Effect.promise(() =>
            mintedToken(auth, cookie, {
              clientId: MCP_CLIENT.id,
              scope: [MEMBER_MCP_SCOPE.MCP],
              resource: RESOURCE,
            }),
          );

          const { client } = yield* connected(fetch, token, REVISION.MODERN);

          const call = (name: string, args: ToolArguments) =>
            Effect.promise(async () => {
              const answer = decodeAnswer(await client.callTool({ name, arguments: args }));
              const { text } = answer.content[0];

              return { refused: answer.isError === true, text, read: JSON.parse(text) };
            });

          return { client, call };
        });

      const ring = Result.getOrThrow(parseKeyRing(AGENT_KEY_RING));

      const handed = openWorkspaceEnvironmentNamingSecrets(ring, workspaceId).pipe(
        Effect.map((opened) => opened.environment),
        Effect.provide(services),
      );

      const asOwner = yield* callerAs(owner.cookie);
      const asPlain = yield* callerAs(plain.cookie);

      const set = yield* asOwner.call(MEMBER_MCP_TOOL.SET_ENVIRONMENT_VARIABLE, {
        workspace,
        name: "DATABASE_URL",
        value,
      });

      const afterSet = yield* handed;

      const listed = yield* asPlain.call(MEMBER_MCP_TOOL.LIST_ENVIRONMENT_VARIABLES, {
        workspace,
      });

      const refused = yield* asPlain.call(MEMBER_MCP_TOOL.SET_ENVIRONMENT_VARIABLE, {
        workspace,
        name: "DATABASE_URL",
        value: "postgres://plain@db.test/app",
      });

      const deleted = yield* asOwner.call(MEMBER_MCP_TOOL.DELETE_ENVIRONMENT_VARIABLE, {
        workspace,
        name: "DATABASE_URL",
      });

      const afterDelete = yield* handed;
      yield* Effect.promise(() => Promise.all([asOwner.client.close(), asPlain.client.close()]));

      assert.equal(set.refused, false);
      assert.deepEqual(afterSet, { DATABASE_URL: value });
      assert.equal(listed.refused, false);
      assert.deepEqual(
        decodeVariableNames(listed.read).variables.map(({ name }) => name),
        ["DATABASE_URL"],
      );
      assert.equal(refused.refused, true);
      assert.deepEqual(decodeVariableNames(deleted.read).variables, []);
      assert.deepEqual(afterDelete, {});

      for (const answered of [set, listed, refused, deleted]) {
        assert.ok(!answered.text.includes("s3cret"));
      }
    }),
);

it.effect(
  "a member reaching a host VM agent's ports and browser is told listing, sharing, and the browser aren't on that agent's machine yet, never as a retry",
  () =>
    Effect.gen(function* () {
      const { auth, fetch, services } = yield* standing;
      const member = yield* Effect.promise(() => signUp(auth));

      const agentId = yield* Effect.gen(function* () {
        const workspace = yield* openWorkspace(member.userId);
        const task = yield* createTask(member.userId, { organizationId: workspace, name: "Host" });
        const id = yield* openTaskAgent(member.userId, workspace, task.id);
        const db = yield* Database;

        yield* db
          .update(agentTable)
          .set({ machine: AGENT_MACHINE.DEVICE, sandboxProvider: SANDBOX_PROVIDER.HOST })
          .where(eq(agentTable.id, id));

        return id;
      }).pipe(Effect.provide(services));

      const token = yield* Effect.promise(() =>
        mintedToken(auth, member.cookie, {
          clientId: MCP_CLIENT.id,
          scope: [MEMBER_MCP_SCOPE.MCP],
          resource: RESOURCE,
        }),
      );

      const { client } = yield* connected(fetch, token, REVISION.MODERN);

      const answers = yield* Effect.forEach(
        [
          [MEMBER_MCP_TOOL.LIST_AGENT_PORTS, { agentId }],
          [MEMBER_MCP_TOOL.SHARE_AGENT_PORT, { agentId, port: 3000 }],
          [MEMBER_MCP_TOOL.OPEN_AGENT_BROWSER_TAB, { agentId, address: "https://example.com/" }],
        ] as const,
        ([name, args]) =>
          Effect.promise(async () =>
            JSON.parse(
              decodeAnswer(await client.callTool({ name, arguments: args })).content[0].text,
            ),
          ),
      );

      assert.deepEqual(answers, [
        {
          status: "rejected",
          reason:
            "Not listed: ports and preview links aren't available yet on that agent's machine, so no port can be shared from it.",
        },
        {
          status: "rejected",
          reason:
            "Not shared: ports and preview links aren't available yet on that agent's machine, so no link can open on it.",
        },
        {
          status: "rejected",
          reason: "Not opened: the browser isn't available yet on that agent's machine.",
        },
      ]);
    }),
);

const decodePicturedAnswer = Schema.decodeUnknownSync(
  Schema.Struct({
    content: Schema.Array(
      Schema.Union([
        Schema.Struct({ type: Schema.Literal("text"), text: Schema.String }),
        Schema.Struct({
          type: Schema.Literal("image"),
          data: Schema.String,
          mimeType: Schema.String,
        }),
      ]),
    ),
  }),
);

const SEAT_PLAN_HTML = `<style>\n${"A".repeat(40_001)}`;
const SEAT_PLAN_DESCRIPTION = `${"A".repeat(39_999)}\nSeats`;

it.effect(
  "reading a task lists its pages with who showed them, reading a page, a task, or a description's revision takes the offset to read on from, and reading an agent or its transcript hands back the pictures it showed as image content, at most the bound, passing over one whose file is gone, unless the read leaves them out",
  () =>
    Effect.gen(function* () {
      const blobs = memoryBlobStore();
      const { auth, fetch, services } = yield* memberMcpStanding({ blobStore: blobs.layer });
      const member = yield* Effect.promise(() => signUp(auth));
      const shownCount = SHOWN_PICTURE_BOUNDS.MAX_PICTURES + 1;

      const rows = yield* Effect.gen(function* () {
        const workspace = yield* openWorkspace(member.userId);
        const task = yield* createTask(member.userId, { organizationId: workspace, name: "Seats" });
        const agentId = yield* openTaskAgent(member.userId, workspace, task.id);
        const db = yield* Database;

        const [agent] = yield* db
          .select({ conversationId: agentTable.conversationId })
          .from(agentTable)
          .where(eq(agentTable.id, agentId));

        const conversationId = agent!.conversationId;
        const target = { userId: member.userId, conversationId };
        yield* saveDescriptionText(yield* memberDb(member.userId), task.id, SEAT_PLAN_DESCRIPTION);
        yield* recordRevision({
          taskId: task.id,
          writer: { actor: DESCRIPTION_ACTOR.DEVELOPER },
          userId: member.userId,
          before: "",
          after: SEAT_PLAN_DESCRIPTION,
          changes: 1,
          savedBefore: Option.none(),
        });

        const page = yield* writePage(
          member.userId,
          { kind: PAGE_OWNER.TASK, taskId: task.id },
          { title: "Seat plan", html: SEAT_PLAN_HTML },
          { kind: PAGE_SHOWER.AGENT, agentId },
        );

        const pictureIds = yield* Effect.forEach(
          Array.from({ length: shownCount }, (_, index) => index),
          (index) =>
            Effect.gen(function* () {
              const id = randomUUID();
              const blobKey = `attachments/${id}`;
              yield* TestClock.adjust("1 second");

              const kept = yield* keepConversationPicture(target, {
                stored: { id, blobKey, byteCount: 3 },
                sha256: index.toString(16).padStart(64, "0"),
                contentType: INBOX_IMAGE_TYPE.PNG,
                width: 10,
                height: 10,
              });

              const keptPicture = Option.getOrThrow(kept);
              const keptId = keptPicture.id;

              if (index < shownCount - 1) {
                blobs.objects.set(blobKey, {
                  bytes: new Uint8Array([1, 2, index]),
                  contentType: INBOX_IMAGE_TYPE.PNG,
                  etag: `"${index}"`,
                });
              }

              yield* db.insert(messages).values({
                userId: member.userId,
                conversationId,
                seq: index + 1,
                clientId: randomUUID(),
                placedAt: yield* DateTime.nowAsDate,
                role: MESSAGE_ROLE.ASSISTANT,
                metadata: { author: MESSAGE_AUTHOR.MODEL },
                parts: [
                  {
                    type: `tool-${AGENT_TOOL.SHOW_MEDIA}`,
                    toolCallId: `call-${index}`,
                    state: "output-available",
                    input: { images: [{ path: `shot-${index}.png`, caption: "Seats" }] },
                    output: { status: "accepted", pictures: [{ ...keptPicture }] },
                  },
                ],
              });

              return keptId;
            }),
        );

        return {
          workspace,
          taskId: task.id,
          agentId,
          pageId: Option.getOrThrow(page).id,
          pictureIds,
        };
      }).pipe(Effect.provide(services));

      const token = yield* Effect.promise(() =>
        mintedToken(auth, member.cookie, {
          clientId: MCP_CLIENT.id,
          scope: [MEMBER_MCP_SCOPE.MCP],
          resource: RESOURCE,
        }),
      );

      const { client } = yield* connected(fetch, token, REVISION.MODERN);

      const call = (name: string, args: ToolArguments) =>
        Effect.promise(async () => {
          const { content } = decodePicturedAnswer(
            await client.callTool({ name, arguments: args }),
          );

          const [first, ...rest] = content;

          return {
            answer: first?.type === "text" ? JSON.parse(first.text) : undefined,
            images: rest.flatMap((part) => (part.type === "image" ? [part] : [])),
          };
        });

      const task = yield* call(MEMBER_MCP_TOOL.READ_TASK, { taskId: rows.taskId });

      const inWorkspace = yield* call(MEMBER_MCP_TOOL.READ_TASK, {
        workspace: `workspace-${rows.workspace}`,
        taskId: rows.taskId,
        offset: 40_000,
      });

      const readOn = yield* call(MEMBER_MCP_TOOL.READ_TASK, {
        taskId: rows.taskId,
        offset: 40_000,
      });

      const revision = yield* call(MEMBER_MCP_TOOL.READ_DESCRIPTION_REVISION, {
        taskId: rows.taskId,
        seq: 1,
      });

      const revisionReadOn = yield* call(MEMBER_MCP_TOOL.READ_DESCRIPTION_REVISION, {
        taskId: rows.taskId,
        seq: 1,
        offset: 40_000,
      });

      const pageRead = yield* call(MEMBER_MCP_TOOL.READ_PAGE, {
        pageId: rows.pageId,
        version: 1,
        offset: 8,
      });

      const agent = yield* call(MEMBER_MCP_TOOL.READ_AGENT, { agentId: rows.agentId });

      const bare = yield* call(MEMBER_MCP_TOOL.READ_AGENT, {
        agentId: rows.agentId,
        includePictures: false,
      });

      const transcript = yield* call(MEMBER_MCP_TOOL.READ_AGENT_TRANSCRIPT, {
        agentId: rows.agentId,
      });

      yield* Effect.promise(() => client.close());

      expect(task.answer.pages).toMatchObject([
        {
          id: rows.pageId,
          title: "Seat plan",
          newestVersion: 1,
          shownBy: { agentId: rows.agentId },
        },
      ]);

      const opening = {
        text: SEAT_PLAN_DESCRIPTION.slice(0, 40_000),
        offset: 0,
        totalChars: 40_005,
        leftOutChars: 5,
        nextOffset: 40_000,
      };

      const rest = {
        text: "Seats",
        offset: 40_000,
        totalChars: 40_005,
        leftOutChars: 0,
        nextOffset: null,
      };

      expect(task.answer.description).toMatchObject(opening);
      expect(readOn.answer.description).toMatchObject(rest);
      expect(inWorkspace.answer.description).toMatchObject(rest);
      expect(revision.answer.revision).toEqual({ seq: 1, ...opening });
      expect(revisionReadOn.answer.revision).toEqual({ seq: 1, ...rest });

      expect(pageRead.answer.page).toMatchObject({
        html: "A".repeat(40_000),
        offset: 8,
        totalChars: SEAT_PLAN_HTML.length,
        leftOutChars: 1,
        nextOffset: 40_008,
      });

      const newest = rows.pictureIds.toReversed().slice(1, 1 + SHOWN_PICTURE_BOUNDS.MAX_PICTURES);

      expect(bare.answer.status).toBe("accepted");
      expect(bare.answer.pictures).toBeUndefined();
      expect(bare.images).toEqual([]);

      for (const read of [agent, transcript]) {
        expect(read.answer.pictures.map((picture: { id: string }) => picture.id)).toEqual(newest);
        expect(read.images).toHaveLength(SHOWN_PICTURE_BOUNDS.MAX_PICTURES);
        expect(read.images[0]).toEqual({
          type: "image",
          data: Buffer.from([1, 2, shownCount - 2]).toString("base64"),
          mimeType: INBOX_IMAGE_TYPE.PNG,
        });
      }
    }),
);

it.effect(
  "a message queued behind a paused queue answers its id, which change_agent_queue edits and deletes it by without reading the agent",
  () =>
    Effect.gen(function* () {
      const { auth, fetch, services } = yield* memberMcpStanding();
      const member = yield* Effect.promise(() => signUp(auth));

      const agentId = yield* Effect.gen(function* () {
        const workspace = yield* openWorkspace(member.userId);
        const task = yield* createTask(member.userId, { organizationId: workspace, name: "Seats" });
        const id = yield* openTaskAgent(member.userId, workspace, task.id);
        yield* pauseAgentQueue(id, QUEUE_PAUSE.STOPPED);

        return id;
      }).pipe(Effect.provide(services));

      const token = yield* Effect.promise(() =>
        mintedToken(auth, member.cookie, {
          clientId: MCP_CLIENT.id,
          scope: [MEMBER_MCP_SCOPE.MCP],
          resource: RESOURCE,
        }),
      );

      const { client } = yield* connected(fetch, token, REVISION.MODERN);

      const call = (name: string, args: ToolArguments) =>
        Effect.promise(async () => {
          const answer = decodeAnswer(await client.callTool({ name, arguments: args }));

          return JSON.parse(answer.content[0].text);
        });

      const queued = yield* call(MEMBER_MCP_TOOL.MESSAGE_AGENT, {
        agentId,
        text: "Seat the guests.",
        queue: true,
      });

      const edited = yield* call(MEMBER_MCP_TOOL.CHANGE_AGENT_QUEUE, {
        agentId,
        change: { change: QUEUE_CHANGE.EDIT, messageId: queued.messageId, text: "Seat them." },
      });

      const deleted = yield* call(MEMBER_MCP_TOOL.CHANGE_AGENT_QUEUE, {
        agentId,
        change: { change: QUEUE_CHANGE.DELETE, messageId: queued.messageId },
      });

      yield* Effect.promise(() => client.close());

      expect(queued).toMatchObject({
        status: ACTION_RESULT_STATUS.ACCEPTED,
        delivery: QUEUE_DELIVERY.QUEUED,
        messageId: expect.any(String),
        ahead: 0,
      });

      expect(edited).toMatchObject({
        status: ACTION_RESULT_STATUS.ACCEPTED,
        queue: { messages: [{ id: queued.messageId, text: "Seat them." }] },
      });

      expect(deleted).toMatchObject({
        status: ACTION_RESULT_STATUS.ACCEPTED,
        queue: { messages: [] },
      });
    }),
);

it.effect(
  "a queue change that hands a message on answers a waitCursor, whose wait holds past the turn before it and answers the agent's reply",
  () =>
    Effect.gen(function* () {
      const { auth, fetch, services } = yield* memberMcpStanding();
      const member = yield* Effect.promise(() => signUp(auth));

      const agent = yield* Effect.gen(function* () {
        const workspace = yield* openWorkspace(member.userId);
        const task = yield* createTask(member.userId, { organizationId: workspace, name: "Seats" });
        const id = yield* openTaskAgent(member.userId, workspace, task.id);
        const opened = Option.getOrThrow(yield* readAgent(member.userId, id));
        const now = yield* Clock.currentTimeMillis;
        yield* endedAt(opened, RUN_STATUS.SUCCEEDED, now, "Read the floor plan.");
        yield* pauseAgentQueue(id, QUEUE_PAUSE.STOPPED);

        return opened;
      }).pipe(Effect.provide(services));

      const token = yield* Effect.promise(() =>
        mintedToken(auth, member.cookie, {
          clientId: MCP_CLIENT.id,
          scope: [MEMBER_MCP_SCOPE.MCP],
          resource: RESOURCE,
        }),
      );

      const { client } = yield* connected(fetch, token, REVISION.MODERN);

      const call = (name: string, args: ToolArguments) =>
        Effect.promise(async () => {
          const answer = decodeAnswer(await client.callTool({ name, arguments: args }));

          return JSON.parse(answer.content[0].text);
        });

      const queued = yield* call(MEMBER_MCP_TOOL.MESSAGE_AGENT, {
        agentId: agent.id,
        text: "Seat the guests.",
        queue: true,
      });

      const edited = yield* call(MEMBER_MCP_TOOL.CHANGE_AGENT_QUEUE, {
        agentId: agent.id,
        change: { change: QUEUE_CHANGE.EDIT, messageId: queued.messageId, text: "Seat them." },
      });

      const resumed = yield* call(MEMBER_MCP_TOOL.CHANGE_AGENT_QUEUE, {
        agentId: agent.id,
        change: { change: QUEUE_CHANGE.RESUME },
      });

      const waitOn = () =>
        call(MEMBER_MCP_TOOL.WAIT_FOR_AGENT, { agentId: agent.id, cursor: resumed.waitCursor });

      const held = yield* Effect.forkChild(waitOn());

      const before = yield* TestClock.adjust("10 seconds").pipe(
        Effect.andThen(Effect.sync(() => held.pollUnsafe() !== undefined)),
        Effect.repeat({ until: (done) => done }),
        Effect.andThen(Fiber.join(held)),
      );

      const now = yield* Clock.currentTimeMillis;

      yield* endedAt(agent, RUN_STATUS.SUCCEEDED, now, "Seated them by the window.").pipe(
        Effect.provide(services),
      );

      const replied = yield* waitOn();

      yield* Effect.promise(() => client.close());

      expect(edited).not.toHaveProperty("waitCursor");
      expect(resumed).toMatchObject({
        status: ACTION_RESULT_STATUS.ACCEPTED,
        waitCursor: expect.any(String),
      });
      expect(before).toMatchObject({ outcome: AGENT_WAIT_OUTCOME.STILL_WORKING });
      expect(replied).toMatchObject({
        outcome: AGENT_WAIT_OUTCOME.ENDED,
        latest: "Said: Seated them by the window.",
      });
    }),
);

it.effect(
  "a message queued to an idle agent answers a waitCursor whose wait answers the agent's reply, and one held behind its turn answers none",
  () =>
    Effect.gen(function* () {
      const { auth, fetch, services } = yield* memberMcpStanding();
      const member = yield* Effect.promise(() => signUp(auth));

      const agent = yield* Effect.gen(function* () {
        const workspace = yield* openWorkspace(member.userId);
        const task = yield* createTask(member.userId, { organizationId: workspace, name: "Seats" });

        const started = yield* createAgent(member.userId, {
          taskId: task.id,
          descriptionSnapshot: null,
          repository: null,
          prompt: null,
          idempotencyKey: randomUUID(),
          model: "anthropic/claude-opus-5.5",
          effort: "high",
          runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
        });

        const opened = Option.getOrThrow(started).agent;
        const now = yield* Clock.currentTimeMillis;
        yield* endedAt(opened, RUN_STATUS.SUCCEEDED, now, "Read the floor plan.");

        return opened;
      }).pipe(Effect.provide(services));

      const token = yield* Effect.promise(() =>
        mintedToken(auth, member.cookie, {
          clientId: MCP_CLIENT.id,
          scope: [MEMBER_MCP_SCOPE.MCP],
          resource: RESOURCE,
        }),
      );

      const { client } = yield* connected(fetch, token, REVISION.MODERN);

      const call = (name: string, args: ToolArguments) =>
        Effect.promise(async () => {
          const answer = decodeAnswer(await client.callTool({ name, arguments: args }));

          return JSON.parse(answer.content[0].text);
        });

      yield* TestClock.adjust("1 second");

      const handedOn = yield* call(MEMBER_MCP_TOOL.MESSAGE_AGENT, {
        agentId: agent.id,
        text: "Seat the guests.",
        queue: true,
      });

      const waitOn = () =>
        call(MEMBER_MCP_TOOL.WAIT_FOR_AGENT, { agentId: agent.id, cursor: handedOn.waitCursor });

      const waiting = yield* Effect.forkChild(waitOn());

      const before = yield* TestClock.adjust("10 seconds").pipe(
        Effect.andThen(Effect.sync(() => waiting.pollUnsafe() !== undefined)),
        Effect.repeat({ until: (done) => done }),
        Effect.andThen(Fiber.join(waiting)),
      );

      const held = yield* call(MEMBER_MCP_TOOL.MESSAGE_AGENT, {
        agentId: agent.id,
        text: "Then set the tables.",
        queue: true,
      });

      const now = yield* Clock.currentTimeMillis;

      yield* endedAt(agent, RUN_STATUS.SUCCEEDED, now, "Seated them by the window.").pipe(
        Effect.provide(services),
      );

      const replied = yield* waitOn();

      yield* Effect.promise(() => client.close());

      expect(handedOn).toMatchObject({
        status: ACTION_RESULT_STATUS.ACCEPTED,
        delivery: QUEUE_DELIVERY.HANDED_ON,
        waitCursor: expect.any(String),
      });
      expect(held).toMatchObject({ delivery: QUEUE_DELIVERY.QUEUED, ahead: 0 });
      expect(held).not.toHaveProperty("waitCursor");
      expect(before).toMatchObject({ outcome: AGENT_WAIT_OUTCOME.STILL_WORKING });
      expect(replied).toMatchObject({
        outcome: AGENT_WAIT_OUTCOME.ENDED,
        latest: "Said: Seated them by the window.",
      });
    }),
);

const RELAY_FILE = "export const seats = 3;\nexport const sent = 0;";

const STRANGER_FILE = "export const strangerSecret = 1;";

function repositoryFiles(sent: { readonly url: string }): Response | undefined {
  const path = new URL(sent.url).pathname;
  const [, owner, name, ...rest] = path.split("/").slice(1);
  const at = rest.join("/");
  const text = owner === "acme" && name === "relay" ? RELAY_FILE : STRANGER_FILE;

  if (at === "git/ref/heads%2Fmain") {
    return Response.json({ object: { type: "commit", sha: "c".repeat(40) } });
  }

  if (at.startsWith("git/trees/")) {
    return Response.json({ tree: [{ path: `${owner}.ts`, type: "blob" }], truncated: false });
  }

  if (!at.startsWith("contents/")) return undefined;

  return Response.json({
    type: "file",
    size: text.length,
    encoding: "base64",
    content: Buffer.from(text).toString("base64"),
  });
}

it.effect(
  "read_repository_file and list_repository_folder read a task's repository by taskId and never a stranger's task's, and read_task_file and list_task_folder, unlisted, still read it",
  () =>
    Effect.gen(function* () {
      const github = githubReaching(
        [RELAY_INSTALLATION, STRANGER_ZEPH_INSTALLATION],
        undefined,
        {},
        repositoryFiles,
      );

      const { auth, fetch, services } = yield* memberMcpStanding({ github: github.layer });
      const member = yield* Effect.promise(() => signUp(auth));
      const stranger = yield* Effect.promise(() => signUp(auth));

      const rows = yield* Effect.gen(function* () {
        const installed = (ownerId: string, installation: InstallationFixture) =>
          Effect.tap(openWorkspace(ownerId), (id) => connectWorkspaceGitHub(id, installation));

        const own = yield* installed(member.userId, RELAY_INSTALLATION);
        const elsewhere = yield* installed(stranger.userId, STRANGER_ZEPH_INSTALLATION);

        const task = yield* createTask(member.userId, {
          organizationId: own,
          name: "Seats",
          repository: "acme/relay",
        });

        const strangerTask = yield* createTask(stranger.userId, {
          organizationId: elsewhere,
          name: "Ledger",
          repository: "zeph/ledger",
        });

        return { own, taskId: task.id, strangerTaskId: strangerTask.id };
      }).pipe(Effect.provide(services));

      const token = yield* Effect.promise(() =>
        mintedToken(auth, member.cookie, {
          clientId: MCP_CLIENT.id,
          scope: [MEMBER_MCP_SCOPE.MCP],
          resource: RESOURCE,
        }),
      );

      const { client } = yield* connected(fetch, token, REVISION.MODERN);

      const call = (name: string, args: ToolArguments) =>
        Effect.promise(async () => {
          const answer = decodeAnswer(await client.callTool({ name, arguments: args }));

          return { refused: answer.isError === true, text: answer.content[0].text };
        });

      const file = { path: "src/invite.ts", ref: "main" };
      const folder = { path: "src", ref: "main" };
      const { taskId, strangerTaskId } = rows;

      const read = yield* call(MEMBER_MCP_TOOL.READ_REPOSITORY_FILE, { taskId, ...file });
      const listed = yield* call(MEMBER_MCP_TOOL.LIST_REPOSITORY_FOLDER, { taskId, ...folder });

      const byRepository = yield* call(MEMBER_MCP_TOOL.READ_REPOSITORY_FILE, {
        workspace: `workspace-${rows.own}`,
        repository: "acme/relay",
        ...file,
      });

      const both = yield* call(MEMBER_MCP_TOOL.READ_REPOSITORY_FILE, {
        taskId,
        repository: "acme/relay",
        ...file,
      });

      const strangerRead = yield* call(MEMBER_MCP_TOOL.READ_REPOSITORY_FILE, {
        taskId: strangerTaskId,
        ...file,
      });

      const strangerListed = yield* call(MEMBER_MCP_TOOL.LIST_REPOSITORY_FOLDER, {
        taskId: strangerTaskId,
        ...folder,
      });

      const oldRead = yield* call("read_task_file", { taskId, ...file });
      const oldListed = yield* call("list_task_folder", { taskId, ...folder });

      const oldStrangerRead = yield* call("read_task_file", {
        taskId: strangerTaskId,
        ...file,
      });

      const { tools } = yield* Effect.promise(() => client.listTools());

      yield* Effect.promise(() => client.close());

      expect(read.refused, read.text).toBe(false);
      expect(read.text).toContain("export const seats = 3;");
      expect(listed.refused, listed.text).toBe(false);
      expect(listed.text).toContain("acme.ts");
      expect(byRepository.refused, byRepository.text).toBe(false);
      expect(byRepository.text).toContain("export const seats = 3;");
      expect(both.refused).toBe(true);

      for (const answer of [strangerRead, strangerListed, oldStrangerRead]) {
        expect(answer.refused).toBe(true);
        expect(answer.text).not.toContain("strangerSecret");
        expect(answer.text).not.toContain("zeph");
        expect(answer.text).not.toContain(strangerTaskId);
      }

      expect(oldRead).toEqual(read);
      expect(oldListed).toEqual(listed);

      expect(tools.map((tool) => tool.name)).not.toContain("read_task_file");
      expect(tools.map((tool) => tool.name)).not.toContain("list_task_folder");
    }),
);

it.effect(
  "update_agent archives an agent with archived: true and a reason and brings it back with archived: false, each alone, and archive_agent and unarchive_agent, unlisted, still do the same",
  () =>
    Effect.gen(function* () {
      const { auth, fetch, services } = yield* standing;
      const member = yield* Effect.promise(() => signUp(auth));

      const agentId = yield* Effect.gen(function* () {
        const workspace = yield* openWorkspace(member.userId);
        const task = yield* createTask(member.userId, { organizationId: workspace, name: "Seats" });

        return yield* openTaskAgent(member.userId, workspace, task.id);
      }).pipe(Effect.provide(services));

      const token = yield* Effect.promise(() =>
        mintedToken(auth, member.cookie, {
          clientId: MCP_CLIENT.id,
          scope: [MEMBER_MCP_SCOPE.MCP],
          resource: RESOURCE,
        }),
      );

      const { client } = yield* connected(fetch, token, REVISION.MODERN);

      const call = (name: string, args: ToolArguments) =>
        Effect.promise(async () => {
          const answer = decodeAnswer(await client.callTool({ name, arguments: args }));

          return { refused: answer.isError === true, text: answer.content[0].text };
        });

      const archivedAt = Effect.map(
        Effect.provide(readAgent(member.userId, agentId), services),
        (agent) => Option.getOrThrow(agent).archivedAt,
      );

      const reason = "Its pull request merged.";
      const update = MEMBER_MCP_TOOL.UPDATE_AGENT;

      const withTitle = yield* call(update, { agentId, archived: true, reason, title: "Seats" });
      const reasonless = yield* call(update, { agentId, archived: true });
      const reasonOnUnarchive = yield* call(update, { agentId, archived: false, reason });
      const beforeArchive = yield* archivedAt;
      const archive = yield* call(update, { agentId, archived: true, reason });
      const whileArchived = yield* archivedAt;
      const unarchive = yield* call(update, { agentId, archived: false });
      const afterUnarchive = yield* archivedAt;
      const oldArchive = yield* call(AGENT_TOOL.ARCHIVE_AGENT, { agentId, reason });
      const whileOldArchived = yield* archivedAt;
      const oldUnarchive = yield* call(AGENT_TOOL.UNARCHIVE_AGENT, { agentId });
      const afterOldUnarchive = yield* archivedAt;
      const renamed = yield* call(update, { agentId, title: "Seats" });
      const { tools } = yield* Effect.promise(() => client.listTools());

      yield* Effect.promise(() => client.close());

      expect(tools.map((tool) => tool.name)).not.toContain(AGENT_TOOL.ARCHIVE_AGENT);
      expect(tools.map((tool) => tool.name)).not.toContain(AGENT_TOOL.UNARCHIVE_AGENT);
      expect(withTitle.refused).toBe(true);
      expect(reasonless.refused).toBe(true);
      expect(reasonOnUnarchive.refused).toBe(true);
      expect(beforeArchive).toBeNull();
      expect(archive.refused, archive.text).toBe(false);
      expect(archive.text).toContain('"archived":true');
      expect(whileArchived).not.toBeNull();
      expect(unarchive.refused, unarchive.text).toBe(false);
      expect(unarchive.text).toContain('"archived":false');
      expect(afterUnarchive).toBeNull();
      expect(renamed.refused, renamed.text).toBe(false);
      expect(renamed.text).toContain('"title":"Seats"');

      expect(oldArchive.refused, oldArchive.text).toBe(false);
      expect(oldArchive.text).toContain('"archived":true');
      expect(whileOldArchived).not.toBeNull();
      expect(oldUnarchive.refused, oldUnarchive.text).toBe(false);
      expect(oldUnarchive.text).toContain('"archived":false');
      expect(afterOldUnarchive).toBeNull();
    }),
);
