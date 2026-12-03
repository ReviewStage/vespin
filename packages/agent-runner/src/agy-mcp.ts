/**
 * agy-mcp.ts -- the MCP servers a Gemini agent reaches, handed to agy through its own config file and a stdio relay, never through ACP.
 *
 * agy forces every MCP server an ACP `session/new` names to load all of its
 * tools eagerly, and drops whichever do not fit its eager token budget
 * (google-antigravity/antigravity-cli#1530, open through our pin), which left a
 * Gemini Manager with three of its tools and no way to answer its member. A
 * server named in agy's `mcp_config.json` loads its tools lazily, as Google's
 * docs set out (https://antigravity.google/docs/mcp/): each tool's schema is
 * cached on disk and called through agy's `call_mcp_tool`, and only the tools
 * the entry marks `eager` are declared to the model upfront. So the runner
 * writes our servers there, marking eager the tools the service marks to
 * load always (`anthropic/alwaysLoad`, read off the server's own
 * `tools/list`), which fit the budget.
 *
 * agy expands no variable in an entry's headers, so a header would put the
 * runner's bearer in a file the agent's shell reads. Each entry instead runs
 * this runner as a stdio relay (`AGY_MCP_RELAY_ARG`), the MCP SDK's stdio and
 * HTTP transports bridged, which reaches the server under the bearer it reads
 * from agy's own environment,
 * which the agent's shell is never handed (`AGY_RELAY_BEARER`, unset through
 * agy's `BASH_ENV`).
 *
 * agy skips, one by one, every tool whose `mcp_<server>_<tool>` name breaks
 * its rule (`AGY_TOOL_NAME`), which hid every dotted tool an integration such
 * as ycombinator lists. So the relay names each tool to agy within that rule
 * and calls the server by the tool's own name, one mapping both ways; a tool
 * whose name another already holds is logged and dropped alone.
 */

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Readable, Writable } from "node:stream";
import {
  Client,
  type FetchLike,
  isJSONRPCRequest,
  isJSONRPCResultResponse,
  isSpecType,
  type JSONRPCMessage,
  type ListToolsResult,
  type RequestId,
  SdkHttpError,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import { Duration, Effect, Option, Redacted, Schema } from "effect";
import { MCP_TOOL_TIMEOUT_SECONDS, type McpServer } from "./mcp-servers.js";
import { MCP_SERVER } from "./protocol.js";

/** The argument that runs the runner's bundle as an agy MCP relay, before the server's URL. */
export const AGY_MCP_RELAY_ARG = "mcp-relay";

/** The variable agy's own environment carries the bearer in for its relays, unset in every shell agy runs. */
export const AGY_RELAY_BEARER = "VESPIN_AGY_MCP_BEARER";

/** agy's global MCP config, under the home agy runs in, as Google's docs name it. */
const AGY_MCP_CONFIG = join(".gemini", "config", "mcp_config.json");

/** How long the eager tools' listing may take before agy starts with every tool lazy. */
const EAGER_LIST_TIMEOUT = Duration.seconds(10);

/** The `_meta` key the service marks a tool to load always with. */
const ALWAYS_LOAD_META = "anthropic/alwaysLoad";

const JSON_RPC_INTERNAL_ERROR = -32603;

/** The rule agy holds every tool's full name to (`mcp_<server>_<tool>`), past which it skips the tool. */
const AGY_TOOL_NAME_LENGTH = 64;

/** Every character agy's rule refuses in a tool's name. */
const NOT_IN_AGY_NAME = /[^a-zA-Z0-9_-]/gu;

const TOOLS_LIST = "tools/list";

const UNREACHABLE = "The service could not be reached";

const UNANSWERED = "The service refused this request";

/** Who the eager listing says it is to our server. */
const CLIENT_INFO = { name: "vespin-agent-runner", version: "1" } as const;

const decodeConfig = Schema.decodeUnknownOption(
  Schema.fromJsonString(
    Schema.Struct({
      mcpServers: Schema.optionalKey(Schema.Record(Schema.String, Schema.Unknown)),
    }),
  ),
);

/** How agy runs one relay: the program, its arguments, and the server it relays to. */
export interface RelayCommand {
  readonly command: string;
  readonly script: string;
}

/** How long the relay, once agy's side closes, waits on calls under way: agy's own bound on one call. */
const SHUTDOWN_WAIT_MS = MCP_TOOL_TIMEOUT_SECONDS * 1000;

/** The calls under way settled, or the wait past which agy would have given up on them anyway. */
function settledWithin(inFlight: ReadonlySet<Promise<void>>): Promise<void> {
  const bound = new Promise<void>((done) => setTimeout(done, SHUTDOWN_WAIT_MS).unref());

  return Promise.race([Promise.allSettled([...inFlight]).then(() => undefined), bound]);
}

/** The service's MCP endpoint through the MCP SDK's own HTTP transport, under the bearer. */
function remoteOf(url: string, bearer: Redacted.Redacted, fetch: FetchLike) {
  return new StreamableHTTPClientTransport(new URL(url), {
    requestInit: { headers: { Authorization: `Bearer ${Redacted.value(bearer)}` } },
    fetch,
  });
}

/**
 * The names of the server's tools it marks to load always, read off its own
 * `tools/list`; none where it lists none or cannot be read, so every tool is
 * lazy and still reachable.
 */
export const eagerToolsOf = Effect.fn("agent-runner/agyMcp/eagerToolsOf")(function* (
  url: string,
  bearer: Redacted.Redacted,
  fetch?: FetchLike,
) {
  // Note that the listing is bounded whole, so a server that stalls holds agy's launch back no longer than this, every tool then lazy.
  const listed = yield* Effect.tryPromise(async (signal) => {
    const client = new Client(CLIENT_INFO);
    // Note that a listing cut off by its bound lets go of its request at once.
    signal.addEventListener("abort", () => void client.close());

    try {
      await client.connect(remoteOf(url, bearer, fetch ?? globalThis.fetch));

      return (await client.listTools()).tools;
    } finally {
      await client.close();
    }
  }).pipe(
    Effect.timeoutOrElse({ duration: EAGER_LIST_TIMEOUT, orElse: () => Effect.succeed(undefined) }),
    Effect.orElseSucceed(() => undefined),
  );

  if (listed === undefined) {
    yield* Effect.logWarning("agent-runner: agy's eager tools could not be listed");

    return [];
  }

  return listed.filter((tool) => tool._meta?.[ALWAYS_LOAD_META] === true).map((tool) => tool.name);
});

/** The name agy is shown for a server's tool: its own, each refused character an underscore, cut to the room agy's rule leaves. */
function agyToolNameOf(server: string, tool: string): string {
  const room = AGY_TOOL_NAME_LENGTH - `mcp_${server}_`.length;

  return tool.replace(NOT_IN_AGY_NAME, "_").slice(0, Math.max(room, 0));
}

/**
 * The names agy is shown for one server's tools, each kept against the
 * server's own name in `names`; a tool whose agy name is empty or already held
 * by another is left out and reported. A name already within agy's rule
 * claims its place before a rewritten one.
 */
function namedForAgy(
  server: string,
  tools: readonly { readonly name: string }[],
  names: Map<string, string>,
) {
  const ordered = [...tools].sort(
    (one, other) =>
      Number(agyToolNameOf(server, other.name) === other.name) -
      Number(agyToolNameOf(server, one.name) === one.name),
  );

  const shown = new Set<string>();
  const dropped: string[] = [];

  for (const { name } of ordered) {
    const agyName = agyToolNameOf(server, name);
    const holder = names.get(agyName);

    if (agyName.length === 0 || (holder !== undefined && holder !== name)) {
      dropped.push(name);
      continue;
    }

    names.set(agyName, name);
    shown.add(name);
  }

  return { shown, dropped };
}

/** One server's entry in agy's `mcp_config.json`: the relay agy runs, its timeout, and the tools it loads eagerly. */
function entryOf(server: McpServer, relay: RelayCommand, eager: readonly string[]) {
  return {
    command: relay.command,
    args: [relay.script, AGY_MCP_RELAY_ARG, server.url, server.name],
    timeoutSeconds: server.toolTimeoutSeconds,
    tools: Object.fromEntries(eager.map((name) => [name, { eager: true }])),
  };
}

/**
 * agy's `mcp_config.json` under the home given, our servers written over
 * whatever stood under their names and every other entry kept, eager tools
 * marked on ours (`MCP_SERVER`) alone. Holds no credential.
 */
export function writeAgyMcpConfig(
  home: string,
  servers: readonly McpServer[],
  relay: RelayCommand,
  eager: readonly string[],
): void {
  const path = join(home, AGY_MCP_CONFIG);
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });

  const standing = (() => {
    try {
      return Option.getOrUndefined(decodeConfig(readFileSync(path, "utf8")))?.mcpServers;
    } catch {
      return undefined;
    }
  })();

  const ours = Object.fromEntries(
    servers.map((server) => [
      server.name,
      entryOf(server, relay, server.name === MCP_SERVER ? eager : []),
    ]),
  );

  writeFileSync(path, `${JSON.stringify({ mcpServers: { ...standing, ...ours } }, null, 2)}\n`, {
    mode: 0o600,
  });
}

/** A listing's tools, renamed for agy through `names`, a tool it cannot name left out and reported. */
function listedForAgy(
  server: string,
  result: ListToolsResult,
  names: Map<string, string>,
  report: (words: string) => void,
) {
  const { shown, dropped } = namedForAgy(server, result.tools, names);

  for (const name of dropped) {
    report(`agy-mcp relay: ${server} tool ${name} dropped: agy's name for it is held by another`);
  }

  const tools = result.tools.flatMap((tool) =>
    shown.has(tool.name) ? [{ ...tool, name: agyToolNameOf(server, tool.name) }] : [],
  );

  return { ...result, tools } satisfies ListToolsResult;
}

/** A message from agy as the server takes it: a call names the tool by the server's own name. */
function toServer(message: JSONRPCMessage, names: ReadonlyMap<string, string>): JSONRPCMessage {
  if (!isJSONRPCRequest(message) || !isSpecType.CallToolRequest(message)) return message;

  const own = names.get(message.params.name);

  return own === undefined ? message : { ...message, params: { ...message.params, name: own } };
}

/**
 * The relay agy runs for one server: the MCP SDK's stdio transport on agy's
 * side and its HTTP transport on ours, each message passed across as it
 * comes, so the SDK carries the protocol and a long call holds no other
 * back. Each tool is named to agy within its rule and called by its own name
 * (`namedForAgy`). A request the server could not take is answered with an
 * error; the relay ends once agy closes its stdin.
 */
export function runAgyMcpRelay(
  url: string,
  server: string,
  bearer: Redacted.Redacted,
  io: { readonly stdin: Readable; readonly stdout: Writable; readonly stderr?: Writable },
  fetch?: FetchLike,
): Effect.Effect<void> {
  return Effect.callback<void>((resume) => {
    const local = new StdioServerTransport(io.stdin, io.stdout);
    const remote = remoteOf(url, bearer, fetch ?? globalThis.fetch);
    const inFlight = new Set<Promise<void>>();
    // Note that agy's name of each tool is kept against the server's, and each listing agy asks for by its id.
    const names = new Map<string, string>();
    const listings = new Set<RequestId>();
    const report = (words: string) => void io.stderr?.write(`${words}\n`);
    const answer = (message: JSONRPCMessage) => local.send(message).catch(() => undefined);

    local.onmessage = (message) => {
      if (isJSONRPCRequest(message) && message.method === TOOLS_LIST) listings.add(message.id);

      const sent = remote.send(toServer(message, names)).catch((cause: unknown) => {
        if (!isJSONRPCRequest(message)) return;

        const words =
          cause instanceof SdkHttpError ? `${UNANSWERED} (${cause.status})` : UNREACHABLE;

        return answer({
          jsonrpc: "2.0",
          id: message.id,
          error: { code: JSON_RPC_INTERNAL_ERROR, message: words },
        });
      });

      const settled = sent.then(() => undefined);
      inFlight.add(settled);
      void settled.finally(() => inFlight.delete(settled));
    };

    remote.onmessage = (message) => {
      const listing = isJSONRPCResultResponse(message) && listings.delete(message.id);

      if (!listing || !isSpecType.ListToolsResult(message.result)) return void answer(message);

      void answer({ ...message, result: listedForAgy(server, message.result, names, report) });
    };

    // Note that the relay ends however agy's side closes, once every call under way has its answer written.
    local.onclose = () => {
      void settledWithin(inFlight)
        .then(() => remote.close())
        .finally(() => resume(Effect.void));
    };

    io.stdin.once("end", () => {
      void settledWithin(inFlight).then(() => local.close());
    });

    void remote.start().then(() => local.start());

    return Effect.promise(() => Promise.allSettled([local.close(), remote.close()]));
  });
}

/** The bearer the relay reads from agy's environment; none where agy was given none. */
export function relayBearerOf(
  env: Readonly<Record<string, string | undefined>>,
): Redacted.Redacted | undefined {
  const value = env[AGY_RELAY_BEARER];

  return value === undefined || value.length === 0 ? undefined : Redacted.make(value);
}
