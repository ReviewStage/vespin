import { it } from "@effect/vitest";
import { TOOL_GATEWAY } from "@repo/features/agent-tools";
import { isRecord, isWireArray, isWireString, type WireRecord } from "@repo/wire";
import { Effect, Result } from "effect";
import { describe, expect } from "vitest";
import type { McpToolSchema } from "./mcp-tools.js";
import {
  answerCallTool,
  answerSearchTools,
  GATEWAY_TOOL_LIST,
  type GatewayServer,
  searchGatewayTools,
  type ToolGatewayDoor,
} from "./tool-gateway.js";

const CREATE_DEPLOYMENT: McpToolSchema = {
  name: "create_deployment",
  description: "Create a new deployment of a project from a Git reference.",
  inputSchema: {
    type: "object",
    properties: {
      project: { type: "string", description: "The project id or name" },
      ref: { type: "string", description: "Git branch or commit to build" },
    },
    required: ["project"],
  },
};

const SERVERS: readonly GatewayServer[] = [
  {
    name: "github",
    tools: [
      {
        name: "create_pull_request",
        description: "Open a pull request in a repository.",
        inputSchema: { type: "object", properties: { title: { type: "string" } } },
      },
      { name: "list_issues", description: "List the issues of a repository." },
      {
        name: "get_file_contents",
        description: "Read a file of a repository.",
        inputSchema: {
          type: "object",
          properties: { path: { type: "string", description: "Path inside the checkout" } },
        },
      },
    ],
  },
  {
    name: "vercel",
    tools: [
      CREATE_DEPLOYMENT,
      { name: "list_deployments", description: "List a project's deployments." },
      { name: "get_runtime_logs", description: "Read a deployment's runtime logs." },
      { name: "list_projects", description: "List the team's projects." },
      { name: "get_project", description: "Read one project." },
      { name: "list_teams", description: "List the teams of the account." },
    ],
  },
];

function names(matches: ReturnType<typeof searchGatewayTools>) {
  return matches.map((match) => `${match.server}/${match.name}`);
}

describe("searchGatewayTools", () => {
  it("ranks the tool a natural-language ask means first, with its full input schema", () => {
    const [first] = searchGatewayTools(SERVERS, { query: "create a vercel deployment" });

    expect(first).toEqual({
      server: "vercel",
      name: "create_deployment",
      description: CREATE_DEPLOYMENT.description,
      inputSchema: CREATE_DEPLOYMENT.inputSchema,
    });
  });

  it("finds a tool by its arguments' descriptions", () => {
    expect(names(searchGatewayTools(SERVERS, { query: "checkout path" }))[0]).toBe(
      "github/get_file_contents",
    );
  });

  it("puts a tool named exactly first, by name or by server/name", () => {
    expect(names(searchGatewayTools(SERVERS, { query: "list_projects" }))[0]).toBe(
      "vercel/list_projects",
    );
    expect(names(searchGatewayTools(SERVERS, { query: "github/list_issues" }))[0]).toBe(
      "github/list_issues",
    );
  });

  it("keeps to one server when asked, and answers five matches unless told otherwise", () => {
    const listed = searchGatewayTools(SERVERS, { query: "repository deployment project team" });

    expect(listed).toHaveLength(5);
    expect(
      names(searchGatewayTools(SERVERS, { query: "list", server: "github" })).every((name) =>
        name.startsWith("github/"),
      ),
    ).toBe(true);
    expect(searchGatewayTools(SERVERS, { query: "list", limit: 2 })).toHaveLength(2);
  });

  it("answers no match for words no tool holds", () => {
    expect(searchGatewayTools(SERVERS, { query: "zebra" })).toEqual([]);
  });
});

interface Called {
  readonly server: string;
  readonly tool: string;
  readonly input: WireRecord;
  readonly toolUseId: string | undefined;
}

function doorOver(servers: readonly GatewayServer[], heard: Called[]): ToolGatewayDoor {
  return {
    servers: Effect.succeed(servers.map((server) => server.name)),
    tools: (name) => Effect.succeed(servers.find((server) => server.name === name)?.tools ?? []),
    call: (server, tool, input, toolUseId) => {
      heard.push({ server, tool, input, toolUseId });

      return Effect.succeed(
        tool === "refused_tool"
          ? Result.fail({ status: "rejected" as const, error: "the member declined" })
          : Result.succeed({ content: [{ type: "text", text: `ran ${server}/${tool}` }] }),
      );
    },
  };
}

function answeredJson(answer: WireRecord) {
  const [first] = isWireArray(answer.content) ? answer.content : [];
  const text = isRecord(first) ? first.text : undefined;

  if (!isWireString(text)) throw new Error("no text content");

  return JSON.parse(text);
}

describe("the gateway's tools", () => {
  it.effect("search_tools answers the matches as JSON with their schemas", () =>
    Effect.gen(function* () {
      const answer = yield* answerSearchTools(doorOver(SERVERS, []), {
        query: "create deployment",
        server: "vercel",
      });

      expect(answer.isError).toBeUndefined();
      expect(answeredJson(answer).tools[0]).toMatchObject({
        server: "vercel",
        name: "create_deployment",
        inputSchema: CREATE_DEPLOYMENT.inputSchema,
      });
    }),
  );

  it.effect("search_tools names the connections when nothing matched", () =>
    Effect.gen(function* () {
      const answer = yield* answerSearchTools(doorOver(SERVERS, []), { query: "zebra" });

      expect(answeredJson(answer)).toMatchObject({ tools: [], servers: ["github", "vercel"] });
    }),
  );

  it.effect("search_tools refuses a server the agent was not handed", () =>
    Effect.gen(function* () {
      const answer = yield* answerSearchTools(doorOver(SERVERS, []), {
        query: "deploy",
        server: "neon",
      });

      expect(answer.isError).toBe(true);
      expect(answeredJson(answer).error).toContain('"neon"');
    }),
  );

  it.effect("call_tool runs the named tool through the door and answers its result", () =>
    Effect.gen(function* () {
      const heard: Called[] = [];

      const answer = yield* answerCallTool(
        doorOver(SERVERS, heard),
        { server: "vercel", tool: "create_deployment", arguments: { project: "web" } },
        "toolu_1",
      );

      expect(answer).toEqual({ content: [{ type: "text", text: "ran vercel/create_deployment" }] });
      expect(heard).toEqual([
        {
          server: "vercel",
          tool: "create_deployment",
          input: { project: "web" },
          toolUseId: "toolu_1",
        },
      ]);
    }),
  );

  it.effect("call_tool answers the door's refusal as an error result", () =>
    Effect.gen(function* () {
      const answer = yield* answerCallTool(
        doorOver(SERVERS, []),
        { server: "github", tool: "refused_tool" },
        undefined,
      );

      expect(answer.isError).toBe(true);
      expect(answeredJson(answer)).toEqual({ status: "rejected", error: "the member declined" });
    }),
  );

  it.effect("call_tool refuses a connection the agent was not handed, running nothing", () =>
    Effect.gen(function* () {
      const heard: Called[] = [];

      const answer = yield* answerCallTool(
        doorOver(SERVERS, heard),
        { server: "neon", tool: "run_sql", arguments: {} },
        undefined,
      );

      expect(answer.isError).toBe(true);
      expect(heard).toEqual([]);
    }),
  );

  it("lists search_tools as read-only and call_tool beside it", () => {
    expect(
      GATEWAY_TOOL_LIST.map((tool) => [tool.name, tool.annotations?.readOnlyHint ?? false]),
    ).toEqual([
      [TOOL_GATEWAY.SEARCH, true],
      [TOOL_GATEWAY.CALL, false],
    ]);
  });

  it.effect("call_tool refuses arguments that are not an object, running nothing", () =>
    Effect.gen(function* () {
      const heard: Called[] = [];

      const answer = yield* answerCallTool(
        doorOver(SERVERS, heard),
        { server: "vercel", tool: "create_deployment", arguments: ["web"] },
        undefined,
      );

      expect(answer.isError).toBe(true);
      expect(answeredJson(answer).error).toContain("`arguments` is missing or invalid");
      expect(heard).toEqual([]);
    }),
  );

  it.effect("call_tool names the field it refuses and the shape it takes", () =>
    Effect.gen(function* () {
      const refused = [
        { input: { tool: "x" }, named: "`server`" },
        { input: { server: "vercel" }, named: "`tool`" },
        { input: { server: "vercel", tool: "" }, named: "`tool`" },
        { input: "x", named: "input" },
      ];

      for (const { input, named } of refused) {
        const answer = yield* answerCallTool(doorOver(SERVERS, []), input, undefined);

        expect(answer.isError).toBe(true);
        expect(answeredJson(answer).error).toContain(`call_tool's ${named} is missing or invalid`);
        expect(answeredJson(answer).error).toContain("{ server, tool, arguments }");
      }
    }),
  );
});
