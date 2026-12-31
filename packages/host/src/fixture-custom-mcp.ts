import type { CustomMcpAddView, CustomMcpUpdateView } from "@repo/features/custom-mcp-view";
import {
  CUSTOM_MCP_ADD_FAILURE,
  CUSTOM_MCP_AUTH,
  CUSTOM_MCP_STATUS,
  type CustomMcpAddRequest,
  type CustomMcpServersAnswer,
  type CustomMcpUpdateRequest,
} from "@repo/features/custom-mcp-wire";
import { ACT_KIND } from "./acts.js";
import type { PortActKind, PortActPayload, PortActResult } from "./contract/index.js";

const STAGED_SERVER_ADDED = Date.parse("2026-12-03T17:00:00Z");

export const FIXTURE_MCP_DRAFT = {
  name: "release-notes",
  url: "https://notes.example.dev/mcp",
} as const;

let customMcpServers: CustomMcpServersAnswer["servers"] = [
  {
    name: "docs-search",
    url: "https://mcp.example.com/mcp",
    auth: CUSTOM_MCP_AUTH.HEADER,
    status: CUSTOM_MCP_STATUS.CONNECTED,
    tools: 12,
    createdAt: STAGED_SERVER_ADDED,
    headerName: "x-api-key",
  },
  {
    ...FIXTURE_MCP_DRAFT,
    auth: CUSTOM_MCP_AUTH.NONE,
    status: CUSTOM_MCP_STATUS.DRAFT,
    tools: 0,
    createdAt: STAGED_SERVER_ADDED,
  },
  {
    name: "staging-tools",
    url: "https://tools.example.net/mcp",
    auth: CUSTOM_MCP_AUTH.OAUTH,
    status: CUSTOM_MCP_STATUS.SIGN_IN,
    tools: 0,
    createdAt: STAGED_SERVER_ADDED,
  },
  {
    name: "team-wiki",
    url: "https://mcp.example.org/mcp",
    auth: CUSTOM_MCP_AUTH.OAUTH,
    status: CUSTOM_MCP_STATUS.CONNECTED,
    tools: 8,
    createdAt: STAGED_SERVER_ADDED,
    client: { id: "team-wiki-client", secretSaved: true },
  },
];

const STAGED_SERVER_TOOLS = 12;

function stagedCustomMcpAdd(request: CustomMcpAddRequest): CustomMcpAddView {
  const taken = (server: CustomMcpServersAnswer["servers"][number]) =>
    server.name === request.name && server.status !== CUSTOM_MCP_STATUS.DRAFT;

  if (customMcpServers.some(taken)) {
    return { added: false, reason: CUSTOM_MCP_ADD_FAILURE.NAME_TAKEN };
  }

  if (new URL(request.url).hostname.endsWith(".invalid")) {
    return { added: false, reason: CUSTOM_MCP_ADD_FAILURE.UNREACHABLE };
  }

  const oauth = request.auth === CUSTOM_MCP_AUTH.OAUTH;

  customMcpServers = [
    ...customMcpServers.filter((server) => server.name !== request.name),
    {
      name: request.name,
      url: request.url,
      auth: request.auth,
      status: oauth ? CUSTOM_MCP_STATUS.SIGN_IN : CUSTOM_MCP_STATUS.CONNECTED,
      tools: oauth ? 0 : STAGED_SERVER_TOOLS,
      createdAt: STAGED_SERVER_ADDED,
    },
  ].toSorted((one, other) => one.name.localeCompare(other.name, "en"));

  return { added: true, servers: customMcpServers };
}

function stagedCustomMcpUpdate(request: CustomMcpUpdateRequest): CustomMcpUpdateView {
  const { server, name } = request;
  const connection = "auth" in request ? { url: request.url, auth: request.auth } : undefined;

  if (name !== server && customMcpServers.some((each) => each.name === name)) {
    return { updated: false, reason: CUSTOM_MCP_ADD_FAILURE.NAME_TAKEN };
  }

  customMcpServers = customMcpServers
    .map((each) => (each.name === server ? { ...each, name, ...connection } : each))
    .toSorted((one, other) => one.name.localeCompare(other.name, "en"));

  return { updated: true, servers: customMcpServers };
}

type StagedAnswer<Kind extends PortActKind> = (
  payload: PortActPayload<Kind>,
) => PortActResult<Kind>;

type StagedAnswers = { readonly [Kind in PortActKind]?: StagedAnswer<Kind> };

const CUSTOM_MCP_ANSWERS: StagedAnswers = {
  [ACT_KIND.CUSTOM_MCP_SERVERS_READ]: () => ({ servers: customMcpServers }),
  [ACT_KIND.CUSTOM_MCP_SERVERS_ADD]: stagedCustomMcpAdd,
  [ACT_KIND.CUSTOM_MCP_SERVERS_UPDATE]: stagedCustomMcpUpdate,
  [ACT_KIND.CUSTOM_MCP_SERVERS_SIGN_IN]: ({ name }) => {
    customMcpServers = customMcpServers.map((server) =>
      server.name === name
        ? { ...server, status: CUSTOM_MCP_STATUS.CONNECTED, tools: STAGED_SERVER_TOOLS }
        : server,
    );

    return { started: true };
  },
  [ACT_KIND.CUSTOM_MCP_SERVERS_REMOVE]: ({ name }) => {
    customMcpServers = customMcpServers.filter((server) => server.name !== name);

    return { servers: customMcpServers };
  },
};

export function customMcpActAnswer(
  kind: PortActKind,
  payload: PortActPayload<PortActKind>,
): { readonly answer: PortActResult<PortActKind> } | undefined {
  // SAFETY: the table is keyed by kind, each answer taking that kind's payload and answering its result.
  const answer = CUSTOM_MCP_ANSWERS[kind] as StagedAnswer<PortActKind> | undefined;

  return answer === undefined ? undefined : { answer: answer(payload) };
}
