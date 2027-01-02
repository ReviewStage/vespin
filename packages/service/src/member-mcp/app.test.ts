import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { createTask, openTaskAgent, openWorkspace } from "@repo/database/testing";
import { RETIRED_TOOL } from "@repo/features/agent-tools";
import { INTEGRATION_PROVIDER } from "@repo/features/integration-wire";
import { TASK_STATUS } from "@repo/features/task-wire";
import { Viewer } from "@repo/wire";
import { Cause, Effect, ErrorReporter, Latch, Redacted, Schema } from "effect";
import { vi } from "vitest";
import { DESKTOP_OAUTH_CLIENT } from "../auth/oauth-clients.js";
import { HOSTED_HTTP_STATUS } from "../http/http.js";
import {
  beginIntegrationSignIn,
  completeIntegrationSignIn,
} from "../integrations/integration-store.js";
import type { PageSandbox } from "../pages/page-links.js";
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
import {
  decodeAnswer,
  PAGE_SANDBOX,
  type ToolArguments,
  WEEKLY,
} from "../testing/member-mcp-calls.js";
import { AdmittedMember, type AdmittedMemberValues } from "./admission.js";
import { MEMBER_MCP_PATH, MEMBER_MCP_SCOPE } from "./resource.js";
import { MEMBER_MCP_TOOL, MEMBER_MCP_TOOLS } from "./tools.js";

const decodeIntegrations = Schema.decodeUnknownSync(
  Schema.Struct({ accounts: Schema.Array(Schema.Struct({ label: Schema.String })) }),
);

const ORIGIN = MEMBER_MCP_TEST.ORIGIN;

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
