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
 * this runner as a stdio relay (`AGY_MCP_RELAY_ARG`) that posts every
 * message to the server under the bearer it reads from agy's own environment,
 * which the agent's shell is never handed (`AGY_RELAY_BEARER`, unset through
 * agy's `BASH_ENV`).
 */

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { Duration, Effect, Option, Redacted, Schema, Stream } from "effect";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import { MCP_SERVER, type McpServer } from "./mcp-servers.js";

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

const ListedToolsSchema = Schema.Struct({
  result: Schema.Struct({
    tools: Schema.Array(
      Schema.Struct({
        name: Schema.String,
        _meta: Schema.optionalKey(Schema.Record(Schema.String, Schema.Unknown)),
      }),
    ),
  }),
});

const decodeListedTools = Schema.decodeUnknownOption(ListedToolsSchema);

const decodeConfig = Schema.decodeUnknownOption(
  Schema.fromJsonString(
    Schema.Struct({
      mcpServers: Schema.optionalKey(Schema.Record(Schema.String, Schema.Unknown)),
    }),
  ),
);

/** What the relay reads of a message agy writes: its id and method, by which a request is told from a notification. */
const MessageHeadSchema = Schema.Struct({
  id: Schema.optionalKey(Schema.Union([Schema.String, Schema.Number])),
  method: Schema.optionalKey(Schema.String),
});

const decodeMessage = Schema.decodeUnknownOption(Schema.fromJsonString(MessageHeadSchema));

/** How agy runs one relay: the program, its arguments, and the server it relays to. */
export interface RelayCommand {
  readonly command: string;
  readonly script: string;
}

/** A message's id where it is a request, which its answer names back. */
function requestIdOf(message: typeof MessageHeadSchema.Type): string | number | undefined {
  return message.method === undefined ? undefined : message.id;
}

/** A failure answered to a request agy made, where the server could not answer it. */
function failureOf(id: string | number, detail: string): string {
  return JSON.stringify({
    jsonrpc: "2.0",
    id,
    error: { code: JSON_RPC_INTERNAL_ERROR, message: detail },
  });
}

/** The service's request carrying one message, under the bearer. */
function postOf(url: string, bearer: Redacted.Redacted, body: string) {
  return HttpClientRequest.post(url).pipe(
    HttpClientRequest.bearerToken(bearer),
    HttpClientRequest.setHeader("accept", "application/json, text/event-stream"),
    HttpClientRequest.bodyText(body, "application/json"),
  );
}

/**
 * The names of the server's tools it marks to load always, read off its own
 * `tools/list`; none where it lists none or cannot be read, so every tool is
 * lazy and still reachable.
 */
export const eagerToolsOf = Effect.fn("agent-runner/agyMcp/eagerToolsOf")(function* (
  url: string,
  bearer: Redacted.Redacted,
) {
  const client = yield* HttpClient.HttpClient;
  const list = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} });

  // Note that the request and its body are bounded together, so a server that stalls holds agy's launch back no longer than this, every tool then lazy.
  const listed = yield* client.execute(postOf(url, bearer, list)).pipe(
    Effect.flatMap((response) => response.json),
    Effect.map(decodeListedTools),
    Effect.timeoutOrElse({
      duration: EAGER_LIST_TIMEOUT,
      orElse: () => Effect.succeed(Option.none()),
    }),
    Effect.orElseSucceed(() => Option.none()),
  );

  if (Option.isNone(listed)) {
    yield* Effect.logWarning("agent-runner: agy's eager tools could not be listed");

    return [];
  }

  return listed.value.result.tools
    .filter((tool) => tool._meta?.[ALWAYS_LOAD_META] === true)
    .map((tool) => tool.name);
});

/** One server's entry in agy's `mcp_config.json`: the relay agy runs, its timeout, and the tools it loads eagerly. */
function entryOf(server: McpServer, relay: RelayCommand, eager: readonly string[]) {
  return {
    command: relay.command,
    args: [relay.script, AGY_MCP_RELAY_ARG, server.url],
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

/** One message agy wrote, posted to the server, its answer the line written back; nothing for a notification. */
const relayed = (url: string, bearer: Redacted.Redacted, line: string) =>
  Effect.gen(function* () {
    const read = decodeMessage(line);

    if (Option.isNone(read)) return undefined;
    const id = requestIdOf(read.value);
    const client = yield* HttpClient.HttpClient;

    const answer = yield* client.execute(postOf(url, bearer, line)).pipe(
      Effect.flatMap((response) =>
        response.status >= 200 && response.status < 300
          ? id === undefined
            ? Effect.succeed(undefined)
            : Effect.map(response.json, (body) => JSON.stringify(body))
          : Effect.succeed(
              id === undefined
                ? undefined
                : failureOf(id, `The service answered ${response.status}`),
            ),
      ),
      Effect.orElseSucceed(() =>
        id === undefined ? undefined : failureOf(id, "The service could not be reached"),
      ),
    );

    return answer;
  });

/**
 * The relay agy runs for one server: every line agy writes on its stdin
 * posted to the server under the bearer, at once and side by side so a long
 * call holds no other back, and each answer written back as a line.
 */
export const runAgyMcpRelay = Effect.fn("agent-runner/agyMcp/runAgyMcpRelay")(function* (
  url: string,
  bearer: Redacted.Redacted,
  lines: Stream.Stream<string>,
  write: (line: string) => Effect.Effect<void>,
) {
  yield* lines.pipe(
    Stream.filter((line) => line.trim().length > 0),
    Stream.mapEffect((line) => relayed(url, bearer, line), { concurrency: "unbounded" }),
    Stream.runForEach((answer) => (answer === undefined ? Effect.void : write(answer))),
  );
});

/** The bearer the relay reads from agy's environment; none where agy was given none. */
export function relayBearerOf(
  env: Readonly<Record<string, string | undefined>>,
): Redacted.Redacted | undefined {
  const value = env[AGY_RELAY_BEARER];

  return value === undefined || value.length === 0 ? undefined : Redacted.make(value);
}
