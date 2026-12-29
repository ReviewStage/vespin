import { randomUUID } from "node:crypto";
import { OpenAPILink } from "@orpc/openapi/fetch";
import { Database, type DatabaseServices } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { addAllowedCommand } from "@repo/database/models/account-allowed-commands";
import { recordApprovalAsked } from "@repo/database/models/agent-approvals";
import { beginChatGptDeviceLogin } from "@repo/database/models/chatgpt-device-login-store";
import { addCustomMcpServer } from "@repo/database/models/custom-mcp-server-store";
import { registerDevice } from "@repo/database/models/device-store";
import { beginGeminiPlanLogin } from "@repo/database/models/gemini-plan-login-store";
import { openHostPairing } from "@repo/database/models/host-pairing-store";
import {
  claimMachineCommand,
  queueMachineCommand,
} from "@repo/database/models/machine-command-store";
import { parseKeyRing } from "@repo/database/models/provider-key-seal";
import { registerPushDevice } from "@repo/database/models/push-device-store";
import {
  claimSandboxRequest,
  queueSandboxRequest,
} from "@repo/database/models/sandbox-request-store";
import { agentSandboxTable, agentSandboxTerminalTable } from "@repo/database/schemas/agent-sandbox";
import { attachment } from "@repo/database/schemas/attachment";
import { user } from "@repo/database/schemas/auth";
import { device } from "@repo/database/schemas/device";
import { deviceAgentLine, deviceAgentRequest } from "@repo/database/schemas/device-agent";
import { messages, turns } from "@repo/database/schemas/storage";
import {
  DEVICE_LAYOUT,
  deviceDb,
  joinManager,
  openChiefOfStaff,
  openPrivateManager,
  openTwoTenants,
  type TestTenant,
} from "@repo/database/testing";
import { AGENT_TOOL } from "@repo/features/agent-tools";
import { hostedContract } from "@repo/features/contract";
import { CUSTOM_MCP_AUTH, CUSTOM_MCP_STATUS } from "@repo/features/custom-mcp-wire";
import {
  DEVICE_AGENT_LINE_KIND,
  DEVICE_AGENT_REQUEST_KIND,
  DEVICE_ARCH,
  DEVICE_PLATFORM,
} from "@repo/features/device-agent-wire";
import { HOST_WIRE } from "@repo/features/host-wire";
import { COMPUTER_ACTION, MACHINE_COMMAND_KIND } from "@repo/features/machine-command-wire";
import { PAGE_SANDBOX_ORIGIN } from "@repo/features/page-frame";
import { PUSH_ENVIRONMENT } from "@repo/features/push-device-wire";
import { SANDBOX_REQUEST_KIND } from "@repo/features/sandbox-request-wire";
import { memorySandbox, memorySandboxSessions, memoryVercelSnapshots } from "@repo/sandbox/testing";
import {
  ACTION_RESULT_STATUS,
  MESSAGE_AUTHOR,
  MESSAGE_ROLE,
  type UnparsedWireValue,
} from "@repo/wire";
import { and, eq } from "drizzle-orm";
import {
  Array as Arr,
  Clock,
  Context,
  DateTime,
  Duration,
  Effect,
  Layer,
  Option,
  Redacted,
  Result,
} from "effect";
import { SqlClient } from "effect/sql";
import { accountProcedureSeams } from "../accounts/account-seams.js";
import { InvitationMail } from "../accounts/invitation-mail.js";
import { supportAccessCalls } from "../accounts/support-access-calls.js";
import { USER_ROLE } from "../admin/admin-access.js";
import { hostedAdminSeams } from "../admin/admin-route.js";
import { agentBrowserServices } from "../agents/browser/agent-browser.js";
import { AgentImage } from "../agents/coder-host/agent-image.js";
import { HostSandbox } from "../agents/machine/host-sandbox.js";
import { sessionSandboxesLayer } from "../agents/session-sandboxes.js";
import { agentSandboxLayer } from "../agents/terminal/agent-sandbox.js";
import { HOST_VERSION, hostSecretHash } from "../auth/device-secret.js";
import { BillingEnvironment } from "../billing/billing-environment.js";
import { RUN_STATUS } from "../core.js";
import { DiscordServer, discordServerOver } from "../discord/discord-server.js";
import { HostedEnvironment } from "../environment.js";
import { recordingProductAnalytics } from "../events/server-events.js";
import { githubUnlink } from "../github/github-unlink.js";
import { pullRequestLinksLayer } from "../github/pull-request-links.js";
import {
  INTEGRATION_CONNECT_FAILURE,
  IntegrationConnectFailure,
} from "../integrations/integration-connect.js";
import { integrationsAppSeams } from "../integrations/integration-seams.js";
import { INTEGRATION_READS } from "../integrations/integrations-procedures.js";
import { HOP_FAILURE } from "../link-previews/link-preview-read.js";
import type { HostedFetch } from "../orpc/handler.js";
import { hostedRouter } from "../orpc/router.js";
import { PageLinks } from "../pages/page-links.js";
import { modelCatalogLayer } from "../providers/model-catalog.js";
import type { WebServices } from "../runtime.js";
import { SlackApp, slackAppService } from "../slack/slack-app.js";
import { SlackBot, slackBotOver } from "../slack/slack-bot.js";
import { LinearApp, linearAppService } from "../triggers/linear/linear-app-config.js";
import { SentryApp, sentryAppService } from "../triggers/sentry/sentry-app-config.js";
import { AGENT_KEY_RING, connectAgentApiKeys } from "./agent-credentials.js";
import { fixtureAgentImage } from "./agent-image-fake.js";
import { fakeAgentSessions } from "./agents-app-support.js";
import { recordingApnsSender } from "./apns-fake.js";
import { memoryBlobStore, memoryPublicBlobStore } from "./blob-store-fake.js";
import {
  connectWorkspaceGitHub,
  githubReaching,
  onRepositoryToken,
  type SentToGitHub,
} from "./github-app-fake.js";
import { hostSandboxOver } from "./host-sandbox-fake.js";
import { hostedFetchAsClient } from "./hosted-client.js";
import { noHostedEnvironment } from "./hosted-environment.js";
import { CONNECTOR_ASKED_NOTHING, integrationConnectOf } from "./integration-connect.js";
import { harnessFor, scriptedHarnessLayer } from "./native-harness-fake.js";
import { openWorkspacePlugin, type WorkspacePlugin } from "./workspace-plugin.js";

const ORIGIN = "https://app.test";

const LINKABLE_SKILL = "---\nname: words\ndescription: Writes words.\n---\n# Words\n";

function linkableSkill(sent: SentToGitHub): Response | undefined {
  if (!onRepositoryToken(sent)) return undefined;
  const { pathname } = new URL(sent.url);

  if (/\/git\/ref\/heads(?:\/|%2F)[^/]+$/u.test(pathname)) {
    return Response.json({ object: { type: "commit", sha: "a".repeat(40) } });
  }

  if (decodeURIComponent(pathname).endsWith("/contents/.agents/skills/words/SKILL.md")) {
    return Response.json({
      type: "file",
      size: LINKABLE_SKILL.length,
      encoding: "base64",
      content: btoa(LINKABLE_SKILL),
    });
  }

  return undefined;
}

const PAIRING_CODE = "BCDFGHJK";

const SHORTEST_HOLD = Duration.seconds(20);

export interface StoredRow {
  readonly table: string;
  readonly text: string;
}

const UNOWNED_TABLES: ReadonlySet<string> = new Set(["__drizzle_migrations", "sync_log"]);

export const storedRows = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  const tables = yield* sql<{ readonly name: string }>`
    select tablename as "name" from pg_tables where schemaname = 'public'
  `;

  const read = tables
    .filter(({ name }) => !UNOWNED_TABLES.has(name))
    .map(({ name }) => `select '${name}' as "table", to_jsonb(r)::text as "text" from "${name}" r`)
    .join(" union all ");

  return yield* sql.unsafe<StoredRow>(read);
});

export const restoreRows = (standing: readonly StoredRow[]) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const kept = Arr.groupBy(standing, ({ table }) => table);
    const now = Arr.groupBy(yield* storedRows, ({ table }) => table);

    const listed = (rows: readonly StoredRow[] = []) =>
      rows
        .map(({ text }) => text)
        .toSorted()
        .join();

    const moved = [...new Set([...Object.keys(kept), ...Object.keys(now)])].filter(
      (table) => listed(kept[table]) !== listed(now[table]),
    );

    if (moved.length === 0) return;
    yield* Effect.gen(function* () {
      yield* sql`set session_replication_role = replica`;

      for (const table of moved) {
        const columns = yield* sql<{ readonly name: string }>`
          select column_name as "name" from information_schema.columns
          where table_schema = 'public' and table_name = ${table} and is_generated = 'NEVER'
        `;

        const names = sql.literal(columns.map(({ name }) => `"${name}"`).join(", "));
        const rows = `[${(kept[table] ?? []).map(({ text }) => text).join()}]`;
        yield* sql`delete from ${sql(table)}`;
        yield* sql`
          insert into ${sql(table)} (${names}) overriding system value
          select ${names} from jsonb_populate_recordset(null::${sql(table)}, ${rows}::jsonb)
        `;
      }
    }).pipe(Effect.ensuring(Effect.orDie(sql`set session_replication_role = origin`)));
  });

const deviceSecretOf = (tenant: TestTenant) => `${HOST_WIRE.DEVICE_SECRET_PREFIX}${tenant.mark}`;

const pollSecretOf = (tenant: TestTenant) => `${HOST_WIRE.POLL_SECRET_PREFIX}${tenant.mark}`;

const seedMachine = ({ mark, userId, agentId, deviceId, now }: TestTenant) =>
  Effect.gen(function* () {
    const db = yield* Database;
    const row = { userId, agentId, deviceId };

    for (const claimedAt of [null, now]) {
      yield* db.insert(deviceAgentLine).values({
        ...row,
        kind: DEVICE_AGENT_LINE_KIND.LAUNCH,
        payload: { said: mark },
        claimedAt,
      });
      yield* db.insert(deviceAgentRequest).values({
        ...row,
        id: randomUUID(),
        kind: DEVICE_AGENT_REQUEST_KIND.READ_FILE,
        args: { path: mark },
        claimedAt,
      });
    }

    const ring = Result.getOrThrow(parseKeyRing(AGENT_KEY_RING));
    const claimedId = randomUUID();

    for (const id of [randomUUID(), claimedId]) {
      yield* queueSandboxRequest(ring, userId, {
        id,
        deviceId,
        sandboxName: `${mark}-box`,
        request: { kind: SANDBOX_REQUEST_KIND.GET, args: {} },
      });
    }

    yield* claimSandboxRequest(ring, yield* deviceDb(userId, deviceId), claimedId);
    const computerId = randomUUID();
    yield* queueMachineCommand(
      userId,
      {
        id: computerId,
        kind: MACHINE_COMMAND_KIND.COMPUTER,
        conversationId: randomUUID(),
        action: { op: COMPUTER_ACTION.LIST_APPS },
        timeoutSeconds: 60,
      },
      deviceId,
    );
    yield* claimMachineCommand(
      yield* memberDb(userId),
      computerId,
      now,
      [MACHINE_COMMAND_KIND.COMPUTER],
      deviceId,
    );
    const sandboxName = `${mark}-sandbox`;
    yield* db.insert(agentSandboxTable).values({ sandboxName, agentId, usedAt: now });
    yield* db
      .insert(agentSandboxTerminalTable)
      .values({ sandboxName, terminalId: randomUUID(), openedAt: now });
  });

const seedLogins = ({ mark, userId, workspaceId, now }: TestTenant) =>
  Effect.gen(function* () {
    const expiresAt = DateTime.toDateUtc(DateTime.add(DateTime.fromDateUnsafe(now), { hours: 1 }));
    yield* beginChatGptDeviceLogin(
      { userId, loginId: `${mark}-chatgpt` },
      workspaceId,
      mark,
      expiresAt,
      now,
    );
    yield* beginGeminiPlanLogin(
      { userId, loginId: `${mark}-gemini` },
      workspaceId,
      `${mark}-login`,
      {},
      expiresAt,
      now,
    );
  });

const PICTURE_BYTES = Uint8Array.from([0x89, 0x50, 0x4e, 0x47]);

const shownPictureKey = (mark: string) => `attachments/${mark}-shown`;

const seedReached = ({ mark, userId, teammateId, workspaceId, deviceId, now }: TestTenant) =>
  Effect.gen(function* () {
    const db = yield* Database;
    yield* registerDevice(userId, { id: deviceId, name: `${mark} box`, ...DEVICE_LAYOUT });
    yield* addAllowedCommand(yield* memberDb(userId), {
      prefix: ["echo", mark],
      agentId: null,
      at: now,
    });
    yield* addCustomMcpServer(
      { organizationId: workspaceId, userId },
      {
        id: randomUUID(),
        name: `${mark}-server`,
        url: `https://${mark}.test/mcp`,
        auth: CUSTOM_MCP_AUTH.NONE,
        status: CUSTOM_MCP_STATUS.CONNECTED,
        sealed: undefined,
        tools: [],
        at: now,
      },
    );
    const manager = yield* openPrivateManager(userId, workspaceId);
    yield* joinManager(manager.id, teammateId);
    yield* openChiefOfStaff(userId, workspaceId);
    yield* registerPushDevice(yield* memberDb(userId), {
      token: Buffer.from(mark.padEnd(32)).toString("hex"),
      environment: PUSH_ENVIRONMENT.SANDBOX,
      bundleId: "dev.app.test",
    });

    const [turn] = yield* db
      .select({ turnId: turns.id, conversationId: turns.conversationId })
      .from(turns)
      .where(and(eq(turns.userId, userId), eq(turns.status, RUN_STATUS.RUNNING)));

    if (turn === undefined) return yield* Effect.die("the tenant runs no turn");
    yield* recordApprovalAsked({
      ...turn,
      requestId: `${mark}-request`,
      toolUseId: `${mark}-tool`,
      subagentId: null,
      toolName: "Bash",
      title: mark,
      description: null,
      input: {},
      commandPrefix: null,
      at: now,
    });

    const [picture] = yield* db
      .insert(attachment)
      .values({
        conversationId: turn.conversationId,
        contentType: "image/png",
        sha256: mark,
        width: 1,
        height: 1,
        byteCount: PICTURE_BYTES.length,
        blobKey: shownPictureKey(mark),
        createdAt: now,
      })
      .returning({ id: attachment.id });

    if (picture === undefined) return yield* Effect.die("the shown picture was not written");
    yield* db.insert(messages).values({
      ...turn,
      userId,
      seq: 1_000_000,
      clientId: turn.turnId,
      role: MESSAGE_ROLE.ASSISTANT,
      parts: [
        {
          type: `tool-${AGENT_TOOL.SHOW_MEDIA}`,
          toolCallId: `${mark}-shown`,
          state: "output-available",
          input: { images: [{ path: "shot.png", caption: mark }] },
          output: { status: ACTION_RESULT_STATUS.ACCEPTED, pictures: [{ id: picture.id }] },
        },
      ],
      metadata: { author: MESSAGE_AUTHOR.MODEL },
      placedAt: now,
    });
  });

const openTenants = (plugin: WorkspacePlugin) =>
  Effect.gen(function* () {
    const seeded = yield* openTwoTenants;
    const db = yield* Database;

    const installations = [seeded.one, seeded.two].map((tenant, index) => ({
      id: 9_301 + index,
      login: tenant.mark,
      repositories: [{ owner: tenant.mark, name: "app" }],
    }));

    const bearers = new Map<string, string>();
    const soon = DateTime.toDateUtc(DateTime.add(yield* DateTime.now, { hours: 1 }));
    yield* db.update(turns).set({ leaseUntil: soon }).where(eq(turns.status, RUN_STATUS.RUNNING));

    for (const [index, tenant] of [seeded.one, seeded.two].entries()) {
      const installation = installations[index];

      if (installation !== undefined)
        yield* connectWorkspaceGitHub(tenant.workspaceId, installation);
      yield* connectAgentApiKeys(tenant.userId);
      yield* db
        .update(device)
        .set({ secretHash: hostSecretHash(deviceSecretOf(tenant)), version: HOST_VERSION.FLOOR })
        .where(eq(device.id, tenant.deviceId));
      yield* seedReached(tenant);
      yield* seedMachine(tenant);
      yield* openHostPairing({
        pollSecretHash: hostSecretHash(pollSecretOf(tenant)),
        userCode: tenant.mark,
        name: `${tenant.mark} box`,
        platform: DEVICE_PLATFORM.LINUX,
        arch: DEVICE_ARCH.X64,
        version: HOST_VERSION.FLOOR,
        ip: null,
      });
      yield* seedLogins(tenant);
      bearers.set(tenant.userId, yield* plugin.sessionBearerOf(tenant.userId));
      bearers.set(tenant.teammateId, yield* plugin.sessionBearerOf(tenant.teammateId));
    }

    yield* openHostPairing({
      pollSecretHash: "pairing",
      userCode: PAIRING_CODE,
      name: "box",
      platform: DEVICE_PLATFORM.LINUX,
      arch: DEVICE_ARCH.X64,
      version: HOST_VERSION.FLOOR,
      ip: null,
    });
    yield* db.update(user).set({ role: USER_ROLE.ADMIN }).where(eq(user.id, seeded.two.userId));

    return { ...seeded, installations, bearers, plugin };
  });

export class IsolationTenants extends Context.Service<
  IsolationTenants,
  Effect.Success<ReturnType<typeof openTenants>>
>()("IsolationTenants") {}

export const isolationTenants = Layer.unwrap(
  Effect.map(openWorkspacePlugin, (plugin) =>
    Layer.effect(IsolationTenants, openTenants(plugin)).pipe(Layer.provideMerge(plugin.database)),
  ),
);

export const isolationServicesOf = (held: { readonly now: boolean }) =>
  Effect.gen(function* () {
    const { installations, one, two } = yield* IsolationTenants;
    const clock = yield* Clock.Clock;
    const sandbox = memorySandbox();
    const blobs = memoryBlobStore();

    for (const { mark } of [one, two])
      blobs.objects.set(shownPictureKey(mark), {
        bytes: PICTURE_BYTES,
        contentType: "image/png",
        etag: mark,
      });

    const sessions = fakeAgentSessions();

    return Layer.mergeAll(
      Layer.succeed(SqlClient.SqlClient, yield* SqlClient.SqlClient),
      Layer.succeed(Database, yield* Database),
      Layer.succeed(Clock.Clock, {
        currentTimeMillis: clock.currentTimeMillis,
        currentTimeMillisUnsafe: () => clock.currentTimeMillisUnsafe(),
        currentTimeNanos: clock.currentTimeNanos,
        currentTimeNanosUnsafe: () => clock.currentTimeNanosUnsafe(),
        monotonicTimeNanos: clock.monotonicTimeNanos,
        monotonicTimeNanosUnsafe: () => clock.monotonicTimeNanosUnsafe(),
        sleep: (duration) =>
          held.now && Duration.isGreaterThanOrEqualTo(duration, SHORTEST_HOLD)
            ? Effect.void
            : clock.sleep(duration),
      }),
      Layer.succeed(HostedEnvironment, {
        ...noHostedEnvironment,
        providerKeyEncryptionKeys: AGENT_KEY_RING,
      }),
      Layer.succeed(BillingEnvironment, {
        live: false,
        stripeSecretKey: undefined,
        stripeWebhookSecret: undefined,
        exemptWorkspaceId: undefined,
      }),
      sandbox.layer,
      Layer.succeed(HostSandbox, hostSandboxOver(sandbox.service)),
      memorySandboxSessions().layer,
      memoryVercelSnapshots().layer,
      githubReaching(installations, undefined, {}, linkableSkill).layer,
      blobs.layer,
      memoryPublicBlobStore().layer,
      scriptedHarnessLayer((account) => sessions.agentSessions(harnessFor(account))),
      integrationConnectOf(() => ({
        ...CONNECTOR_ASKED_NOTHING,
        authorize: () => Effect.succeed({ url: `${ORIGIN}/authorize` }),
        token: () =>
          Effect.fail(
            new IntegrationConnectFailure({ reason: INTEGRATION_CONNECT_FAILURE.NOT_AUTHORIZED }),
          ),
        revoke: () => Effect.void,
      })),
      Layer.succeed(LinearApp, linearAppService(undefined, [])),
      Layer.succeed(SentryApp, sentryAppService(undefined, [])),
      Layer.succeed(SlackBot, slackBotOver(undefined)),
      Layer.succeed(SlackApp, slackAppService(undefined, [])),
      Layer.succeed(DiscordServer, discordServerOver(undefined)),
      Layer.succeed(PageLinks, {
        sandbox: {
          origin: PAGE_SANDBOX_ORIGIN,
          key: Redacted.make("isolation-pages-secret-with-enough-length"),
          appOrigins: [ORIGIN],
        },
      }),
      Layer.succeed(InvitationMail, { send: () => Effect.void }),
      pullRequestLinksLayer,
      modelCatalogLayer,
      recordingApnsSender().layer,
      recordingProductAnalytics().layer,
    );
  });

function routerOver({ plugin, bearers }: IsolationTenants["Service"]) {
  const members = new Map([...bearers].map(([userId, bearer]) => [`Bearer ${bearer}`, userId]));

  const resolveUserId = (request: { readonly headers: Headers }) =>
    Effect.succeed(Option.fromNullishOr(members.get(request.headers.get("authorization") ?? "")));

  const image = Layer.succeed(AgentImage, fixtureAgentImage());

  return hostedRouter({
    ...accountProcedureSeams(),
    ...hostedAdminSeams(plugin.api),
    ...integrationsAppSeams(),
    integrationReads: INTEGRATION_READS,
    resolveUserId,
    resolveSessionUserId: resolveUserId,
    linkReach: () => Effect.succeed(HOP_FAILURE.UNREAD),
    unlinkGitHub: githubUnlink(plugin.api),
    supportAccess: supportAccessCalls(plugin.api),
    memberMcpServerUrl: `${ORIGIN}/mcp`,
    workspaces: plugin.seams,
    sandbox: agentSandboxLayer.pipe(Layer.provide(image)),
    agentBrowser: agentBrowserServices.pipe(Layer.provide(image)),
    sessionSandboxes: sessionSandboxesLayer,
    keepAwake: (work) => work,
  });
}

export interface Answered {
  readonly status: number;
  readonly text: string;
}

const DEVICE_RESOURCE = "deviceAgents";

const SIGNED_IN_PROCEDURE = "enrollOwn";

const POLLING_PROCEDURE = "pollPairing";

export type OpenCaller = Effect.Effect<
  (
    tenant: TestTenant,
    path: readonly [string, string],
    input: UnparsedWireValue,
  ) => Effect.Effect<Answered>,
  never,
  IsolationTenants | DatabaseServices
>;

export const openCaller: OpenCaller = Effect.gen(function* () {
  const tenants = yield* IsolationTenants;
  const held = { now: false };
  const services = yield* isolationServicesOf(held);
  const answer: HostedFetch = hostedFetchAsClient(routerOver(tenants));

  return (tenant: TestTenant, path: readonly [string, string], input: UnparsedWireValue) =>
    Effect.gen(function* () {
      // SAFETY: a procedure that yields a service this rig leaves out answers 500, which fails its test.
      const context = (yield* Effect.context<never>().pipe(
        Effect.provide(services),
      )) as Context.Context<WebServices>;

      const bearerOf = ([resource, procedure]: readonly [string, string]) => {
        if (resource !== DEVICE_RESOURCE || procedure === SIGNED_IN_PROCEDURE)
          return tenants.bearers.get(tenant.userId);

        return procedure === POLLING_PROCEDURE ? pollSecretOf(tenant) : deviceSecretOf(tenant);
      };

      const headers = {
        authorization: `Bearer ${bearerOf(path)}`,
        [HOST_WIRE.VERSION_HEADER]: HOST_VERSION.FLOOR,
      };

      let answered: Answered | undefined;

      const link = new OpenAPILink<Record<never, never>>(hostedContract, {
        origin: ORIGIN,
        headers,
        fetch: async (url, init) => {
          held.now = init.method === "GET";
          const response = await answer(new Request(url, init), context);
          answered = { status: response.status, text: await response.clone().text() };

          return response;
        },
      });

      const settled = yield* Effect.exit(
        Effect.tryPromise(() => link.call([...path], input, { context: {} })),
      );

      return answered ?? (yield* Effect.die(settled));
    });
});
