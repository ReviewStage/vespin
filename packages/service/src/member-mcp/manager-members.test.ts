import { expect, it } from "@effect/vitest";
import type { Client } from "@modelcontextprotocol/client";
import { listManagerMembers } from "@repo/database/models/manager-member-store";
import { parseKeyRing } from "@repo/database/models/provider-key-seal";
import { MANAGER_MEMBER_ROLE } from "@repo/database/storage-vocabulary";
import {
  joinWorkspace,
  openManagerAgent,
  openPrivateManager,
  openWorkspace,
} from "@repo/database/testing";
import { MODEL_PROVIDER } from "@repo/features/models-wire";
import { WORKSPACE_ROLE } from "@repo/features/workspace-wire";
import { ACTION_RESULT_STATUS } from "@repo/wire";
import { Effect, Result, Schema } from "effect";
import { saveAgentVariables } from "../agents/agent-environment.js";
import { AGENT_KEY_RING, connectAgentApiKeys } from "../testing/agent-credentials.js";
import {
  connected,
  MCP_CLIENT,
  memberMcpStanding,
  mintedToken,
  RESOURCE,
  REVISION,
  signUp,
} from "../testing/member-mcp-auth.js";
import { MEMBER_MCP_SCOPE } from "./resource.js";
import { MEMBER_MCP_TOOL } from "./tools.js";

type ToolArguments = NonNullable<Parameters<Client["callTool"]>[0]["arguments"]>;

const decodeAnswer = Schema.decodeUnknownSync(
  Schema.Struct({
    isError: Schema.optionalKey(Schema.Boolean),
    content: Schema.Tuple([Schema.Struct({ type: Schema.Literal("text"), text: Schema.String })]),
  }),
);

const decodeMade = Schema.decodeUnknownSync(
  Schema.Struct({ agent: Schema.Struct({ id: Schema.String }) }),
);

const MODEL = "anthropic/claude-opus-5.6";

const standing = memberMcpStanding({
  keyRing: AGENT_KEY_RING,
  catalog: [
    {
      id: MODEL,
      name: "Claude Opus 5.6",
      provider: MODEL_PROVIDER.ANTHROPIC,
      efforts: ["medium"],
    },
  ],
});

const openTeam = Effect.gen(function* () {
  const { auth, fetch, services } = yield* standing;

  const signedUp = Effect.gen(function* () {
    const { userId, cookie } = yield* Effect.promise(() => signUp(auth));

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

        return {
          refused: answer.isError === true,
          text: answer.content[0].text,
          read: JSON.parse(answer.content[0].text),
        };
      });

    return { userId, call };
  });

  const owner = yield* signedUp;
  const admin = yield* signedUp;
  const teammate = yield* signedUp;
  const outsider = yield* signedUp;

  const workspaceId = yield* Effect.gen(function* () {
    const id = yield* openWorkspace(owner.userId);
    yield* joinWorkspace(id, admin.userId, WORKSPACE_ROLE.ADMIN);
    yield* joinWorkspace(id, teammate.userId);

    return id;
  }).pipe(Effect.provide(services));

  return { owner, admin, teammate, outsider, workspaceId, services };
});

it.effect(
  "create_manager with privateTo makes a Manager only its creator and those named belong to, and names the one outside the workspace as why it makes none",
  () =>
    Effect.gen(function* () {
      const { owner, admin, teammate, outsider, workspaceId, services } = yield* openTeam;
      yield* connectAgentApiKeys(owner.userId).pipe(Effect.provide(services));

      const made = (privateTo?: readonly string[]) =>
        owner.call(MEMBER_MCP_TOOL.CREATE_MANAGER, {
          workspace: `workspace-${workspaceId}`,
          name: "Fundraise",
          model: MODEL,
          effort: "medium",
          ...(privateTo === undefined ? undefined : { privateTo }),
        });

      const refused = yield* made([outsider.userId]);
      const shared = yield* made([teammate.userId]);
      const alone = yield* made([]);
      const open = yield* made();

      const membersOf = (answer: { readonly read: unknown }) =>
        Effect.map(
          listManagerMembers(decodeMade(answer.read).agent.id).pipe(Effect.provide(services)),
          (members) => new Map(members.map(({ userId, role }) => [userId, role])),
        );

      expect(refused).toMatchObject({
        refused: true,
        read: { reason: expect.stringContaining("privateTo") },
      });
      expect(yield* membersOf(shared)).toEqual(
        new Map([
          [owner.userId, MANAGER_MEMBER_ROLE.OWNER],
          [teammate.userId, MANAGER_MEMBER_ROLE.MEMBER],
        ]),
      );
      expect(yield* membersOf(alone)).toEqual(new Map([[owner.userId, MANAGER_MEMBER_ROLE.OWNER]]));
      expect(yield* membersOf(open)).toEqual(new Map());

      const { id: agentId } = decodeMade(shared.read).agent;
      const hidden = yield* admin.call(MEMBER_MCP_TOOL.READ_AGENT, { agentId });
      expect(hidden.refused).toBe(true);
    }),
);

it.effect(
  "a private Manager's members, connections, and variables are its members' alone, a workspace admin refused each and changing nothing; its owner alone chooses its connections, and no value is answered",
  () =>
    Effect.gen(function* () {
      const { owner, admin, teammate, outsider, workspaceId, services } = yield* openTeam;
      const ring = Result.getOrThrow(parseKeyRing(AGENT_KEY_RING));

      const { id: agentId } = yield* Effect.gen(function* () {
        const manager = yield* openPrivateManager(owner.userId, workspaceId);

        for (const [secret, name] of [
          [true, "API_TOKEN"],
          [false, "REGION"],
        ] as const) {
          yield* saveAgentVariables(ring, owner.userId, manager.id, {
            secret,
            variables: [{ name, value: "held-back" }],
          });
        }

        return manager;
      }).pipe(Effect.provide(services));

      const asked = [
        [MEMBER_MCP_TOOL.LIST_MANAGER_MEMBERS, { agentId }],
        [MEMBER_MCP_TOOL.ADD_MANAGER_MEMBER, { agentId, userId: admin.userId }],
        [MEMBER_MCP_TOOL.REMOVE_MANAGER_MEMBER, { agentId, userId: owner.userId }],
        [MEMBER_MCP_TOOL.MAKE_MANAGER_PRIVATE, { agentId }],
        [MEMBER_MCP_TOOL.LIST_MANAGER_SERVERS, { agentId }],
        [MEMBER_MCP_TOOL.SET_MANAGER_SERVERS, { agentId, allowedServers: ["linear"] }],
        [MEMBER_MCP_TOOL.LIST_MANAGER_ENVIRONMENT_VARIABLES, { agentId }],
      ] as const;

      for (const person of [admin, outsider]) {
        for (const [name, args] of asked) {
          expect(yield* person.call(name, args), name).toMatchObject({
            refused: true,
            read: { status: ACTION_RESULT_STATUS.REJECTED },
          });
        }
      }

      const added = yield* owner.call(MEMBER_MCP_TOOL.ADD_MANAGER_MEMBER, {
        agentId,
        userId: teammate.userId,
      });

      const stranger = yield* owner.call(MEMBER_MCP_TOOL.ADD_MANAGER_MEMBER, {
        agentId,
        userId: outsider.userId,
      });

      const members = yield* teammate.call(MEMBER_MCP_TOOL.LIST_MANAGER_MEMBERS, { agentId });

      const allowed = yield* owner.call(MEMBER_MCP_TOOL.SET_MANAGER_SERVERS, {
        agentId,
        allowedServers: ["notion"],
      });

      const notOwners = yield* teammate.call(MEMBER_MCP_TOOL.SET_MANAGER_SERVERS, {
        agentId,
        allowedServers: [],
      });

      const servers = yield* teammate.call(MEMBER_MCP_TOOL.LIST_MANAGER_SERVERS, { agentId });

      const variables = yield* teammate.call(MEMBER_MCP_TOOL.LIST_MANAGER_ENVIRONMENT_VARIABLES, {
        agentId,
      });

      const ousted = yield* teammate.call(MEMBER_MCP_TOOL.REMOVE_MANAGER_MEMBER, {
        agentId,
        userId: owner.userId,
      });

      const left = yield* teammate.call(MEMBER_MCP_TOOL.REMOVE_MANAGER_MEMBER, {
        agentId,
        userId: teammate.userId,
      });

      const after = yield* owner.call(MEMBER_MCP_TOOL.LIST_MANAGER_MEMBERS, { agentId });

      expect(added.refused).toBe(false);
      expect(stranger.refused).toBe(true);
      expect(members.read.members).toHaveLength(2);
      expect(members.read.members).toEqual(
        expect.arrayContaining([
          { userId: owner.userId, owner: true },
          { userId: teammate.userId, owner: false },
        ]),
      );
      expect(allowed.read.allowedServers).toEqual(["notion"]);
      expect(notOwners.read.reason).toContain("only the Manager's owner");
      expect(servers.read.allowedServers).toEqual(["notion"]);
      expect(variables.read.variables.map(({ name }: { name: string }) => name).sort()).toEqual([
        "API_TOKEN",
        "REGION",
      ]);
      expect(variables.text).not.toContain("held-back");
      expect(ousted.read.reason).toContain("nobody removes a Manager's owner");
      expect(left.refused).toBe(false);
      expect(after.read.members).toEqual([{ userId: owner.userId, owner: true }]);
    }),
);

it.effect("make_manager_private is a workspace admin's alone, and closes it to the others", () =>
  Effect.gen(function* () {
    const { owner, admin, teammate, workspaceId, services } = yield* openTeam;

    const { id: agentId } = yield* openManagerAgent(teammate.userId, workspaceId).pipe(
      Effect.provide(services),
    );

    const refused = yield* teammate.call(MEMBER_MCP_TOOL.MAKE_MANAGER_PRIVATE, { agentId });
    const made = yield* admin.call(MEMBER_MCP_TOOL.MAKE_MANAGER_PRIVATE, { agentId });
    const hidden = yield* owner.call(MEMBER_MCP_TOOL.LIST_MANAGER_MEMBERS, { agentId });

    expect(refused.read.reason).toContain("only the workspace's owner or an admin");
    expect(made.read.members).toHaveLength(2);
    expect(made.read.members).toEqual(
      expect.arrayContaining([
        { userId: teammate.userId, owner: true },
        { userId: admin.userId, owner: false },
      ]),
    );
    expect(hidden.refused).toBe(true);
  }),
);
