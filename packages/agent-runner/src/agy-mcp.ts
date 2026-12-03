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
 * the entry marks `eager` are declared to the model upfront. agy spends one
 * budget on every lazy tool name it lists and each tool it declares upfront,
 * and deletes upfront tools past it whole, so the runner writes our servers
 * there as one plan (`agyToolPlanOf`): only our answering tools upfront
 * (`AGY_EAGER_TOOL`), and the integrations' names cut to one allowance through
 * the entries' documented `enabledTools`.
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

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Readable, Writable } from "node:stream";
import {
  Client,
  type FetchLike,
  isJSONRPCRequest,
  isJSONRPCResponse,
  isJSONRPCResultResponse,
  isSpecType,
  type JSONRPCMessage,
  type ListToolsResult,
  type RequestId,
  SdkHttpError,
  StreamableHTTPClientTransport,
  type Tool,
} from "@modelcontextprotocol/client";
import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import { Duration, Effect, Option, Redacted, Schema } from "effect";
import type { McpServer } from "./mcp-servers.js";
import { AGY_EAGER_TOOL, AGY_INTEGRATION_NAME_CHARS, MCP_SERVER } from "./protocol.js";

/** The argument that runs the runner's bundle as an agy MCP relay, before the server's URL. */
export const AGY_MCP_RELAY_ARG = "mcp-relay";

/** The variable agy's own environment carries the bearer in for its relays, unset in every shell agy runs. */
export const AGY_RELAY_BEARER = "VESPIN_AGY_MCP_BEARER";

/** The variable naming the folder each relay marks itself in, once agy has listed its server's tools. */
export const AGY_RELAY_LISTED_DIR = "VESPIN_AGY_MCP_LISTED_DIR";

/** How long a launch waits, before its first prompt, for agy to have listed our server's tools. */
const LISTED_WAIT = Duration.seconds(20);

/** How much longer, once ours is listed, the launch waits on the integrations, so one that is slow or broken costs a launch little. */
const INTEGRATIONS_LISTED_WAIT = Duration.seconds(5);

/** How often the launch looks for the relays' marks. */
const LISTED_POLL = Duration.millis(250);

/** agy's global MCP config, under the home agy runs in, as Google's docs name it. */
const AGY_MCP_CONFIG = join(".gemini", "config", "mcp_config.json");

/** How long each server's listing may take as agy's launch starts. */
const LIST_TIMEOUT = Duration.seconds(10);

const JSON_RPC_INTERNAL_ERROR = -32603;

/** The rule agy holds every tool's full name to (`mcp_<server>_<tool>`), past which it skips the tool. */
const AGY_TOOL_NAME_LENGTH = 64;

/** Every character agy's rule refuses in a tool's name. */
const NOT_IN_AGY_NAME = /[^a-zA-Z0-9_-]/gu;

const TOOLS_LIST = "tools/list";

const UNREACHABLE = "The service could not be reached";

const UNANSWERED = "The service refused this request";

/** Who the launch's listings say they are to our servers. */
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

/**
 * The calls under way settled, or the wait past which agy would have given
 * up on them anyway: agy's own bound on one call, the server's tool timeout.
 */
function settledWithin(
  inFlight: ReadonlySet<Promise<void>>,
  toolTimeoutSeconds: number,
): Promise<void> {
  const bound = new Promise<void>((done) =>
    setTimeout(done, Duration.toMillis(Duration.seconds(toolTimeoutSeconds))).unref(),
  );

  return Promise.race([Promise.allSettled([...inFlight]).then(() => undefined), bound]);
}

/** The service's MCP endpoint through the MCP SDK's own HTTP transport, under the bearer. */
function remoteOf(url: string, bearer: Redacted.Redacted, fetch: FetchLike) {
  return new StreamableHTTPClientTransport(new URL(url), {
    requestInit: { headers: { Authorization: `Bearer ${Redacted.value(bearer)}` } },
    fetch,
  });
}

/** A server's tools as its own `tools/list` reads them; none where it cannot be read within the bound. */
const toolsOf = Effect.fn("agent-runner/agyMcp/toolsOf")(function* (
  url: string,
  bearer: Redacted.Redacted,
  fetch?: FetchLike,
) {
  // Note that each listing is bounded whole, so a server that stalls holds agy's launch back no longer than this.
  return yield* Effect.tryPromise(async (signal) => {
    const client = new Client(CLIENT_INFO);
    // Note that a listing cut off by its bound lets go of its request at once.
    signal.addEventListener("abort", () => void client.close());

    try {
      await client.connect(remoteOf(url, bearer, fetch ?? globalThis.fetch));

      // Note that the catalog is read whole, every page, so the cut is made over all of it.
      const tools: Tool[] = [];
      let cursor: string | undefined;

      do {
        const page = await client.listTools(cursor === undefined ? undefined : { cursor });
        tools.push(...page.tools);
        cursor = page.nextCursor;
      } while (cursor !== undefined);

      return tools;
    } finally {
      await client.close();
    }
  }).pipe(
    Effect.timeoutOrElse({ duration: LIST_TIMEOUT, orElse: () => Effect.succeed(undefined) }),
    Effect.orElseSucceed(() => undefined),
  );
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

/** What agy is handed of one server: the tools it declares upfront, and the only tools it lists where the server's are cut. */
interface AgyServerPlan {
  readonly server: McpServer;
  readonly eager: readonly string[];
  readonly enabled: readonly string[] | undefined;
}

/** What agy is handed of our servers, and what of the integrations it is not, for the agent's instructions and the log. */
export interface AgyToolPlan {
  readonly servers: readonly AgyServerPlan[];
  /** The integrations agy is handed none of, left out of its config whatever stood there. */
  readonly omitted: readonly string[];
  readonly trimmed: readonly {
    readonly server: string;
    readonly kept: number;
    readonly of: number;
  }[];
  readonly unlisted: readonly string[];
}

/** The characters a listed name spends of agy's budget: itself and its line's end. */
function nameCharsOf(name: string): number {
  return name.length + 1;
}

/** A server's tools by agy's names, those that only read first, each group in the server's own order. */
function agyNamesInKeepOrder(server: string, tools: readonly Tool[]): readonly string[] {
  const { shown } = namedForAgy(server, tools, new Map());
  const reads = (tool: Tool) => tool.annotations?.readOnlyHint === true;
  const ordered = [...tools.filter(reads), ...tools.filter((tool) => !reads(tool))];

  return ordered.flatMap((tool) =>
    shown.has(tool.name) ? [agyToolNameOf(server, tool.name)] : [],
  );
}

/** The longest run of names, in order, whose characters fit the share. */
function keptWithin(names: readonly string[], share: number): readonly string[] {
  const kept: string[] = [];
  let spent = 0;

  for (const name of names) {
    spent += nameCharsOf(name);

    if (spent > share) break;
    kept.push(name);
  }

  return kept;
}

/**
 * What agy is handed of each server listed, read off each server's own
 * `tools/list`: ours whole, with the answering tools it holds declared upfront
 * (`AGY_EAGER_TOOL`), and the integrations' tool names within one allowance
 * (`AGY_INTEGRATION_NAME_CHARS`), shared fairly: the smallest keep every tool,
 * and each larger keeps an equal part of what is left, its read-only tools
 * first, through agy's documented `enabledTools`. An integration that could
 * not be listed is left out. None where our server could not be listed or
 * holds none of the answering tools, since the agent then could not answer.
 */
export function agyToolPlanOf(
  listed: readonly (readonly [McpServer, readonly Tool[] | undefined])[],
): AgyToolPlan | undefined {
  const ours = listed.find(([server]) => server.name === MCP_SERVER);
  const answering: readonly string[] = Object.values(AGY_EAGER_TOOL);

  const eager = (ours?.[1] ?? []).flatMap((tool) =>
    answering.includes(tool.name) ? [agyToolNameOf(MCP_SERVER, tool.name)] : [],
  );

  if (ours === undefined || eager.length === 0) return undefined;

  const integrations = listed
    .filter(([server]) => server.name !== MCP_SERVER)
    .flatMap(([server, tools]) =>
      tools === undefined
        ? []
        : [{ server, of: tools.length, names: agyNamesInKeepOrder(server.name, tools) }],
    )
    .sort((one, other) => sumChars(one.names) - sumChars(other.names));

  let left = AGY_INTEGRATION_NAME_CHARS;

  const cut = integrations.map(({ server, of, names }, index) => {
    const kept = keptWithin(names, left / (integrations.length - index));
    left -= sumChars(kept);

    return { server, of, kept, whole: kept.length === of };
  });

  // Note that an integration that keeps none is left out, since agy reads no empty `enabledTools` as a cut.
  const handed = cut.filter(({ kept }) => kept.length > 0);
  const unlisted = listed.flatMap(([server, tools]) => (tools === undefined ? [server.name] : []));

  return {
    servers: [
      { server: ours[0], eager, enabled: undefined },
      ...handed.map(({ server, kept, whole }) => ({
        server,
        eager: [],
        enabled: whole ? undefined : kept,
      })),
    ],
    omitted: [
      ...unlisted,
      ...cut.flatMap(({ server, kept }) => (kept.length === 0 ? [server.name] : [])),
    ],
    trimmed: cut.flatMap(({ server, of, kept, whole }) =>
      whole ? [] : [{ server: server.name, kept: kept.length, of }],
    ),
    unlisted,
  };
}

function sumChars(names: readonly string[]): number {
  return names.reduce((sum, name) => sum + nameCharsOf(name), 0);
}

/** What agy is handed of each of the servers given, each read off its own listing at once, bounded each. */
export const agyToolPlanFor = Effect.fn("agent-runner/agyMcp/agyToolPlanFor")(function* (
  servers: readonly McpServer[],
  bearer: Redacted.Redacted,
  fetch?: FetchLike,
) {
  const listed = yield* Effect.forEach(
    servers,
    (server) => Effect.map(toolsOf(server.url, bearer, fetch), (tools) => [server, tools] as const),
    { concurrency: "unbounded" },
  );

  const plan = agyToolPlanOf(listed);

  for (const { server, kept, of } of plan?.trimmed ?? []) {
    yield* Effect.logWarning(`agent-runner: agy is handed ${kept} of ${server}'s ${of} tools`);
  }

  for (const server of plan?.unlisted ?? []) {
    yield* Effect.logWarning(
      `agent-runner: ${server}'s tools could not be listed, so agy is not handed them`,
    );
  }

  return plan;
});

/** What the agent is told of the integrations agy holds only part of, or none of; nothing where it holds them all. */
export function agyTrimNoteOf(plan: AgyToolPlan): string | undefined {
  const lines = [
    ...plan.trimmed.map(({ server, kept, of }) => `- ${server}: ${kept} of its ${of} tools`),
    ...plan.unlisted.map(
      (server) => `- ${server}: none of its tools, since it could not be reached as you started`,
    ),
  ];

  if (lines.length === 0) return undefined;

  return [
    "On Gemini, your harness holds only part of these integrations' tools, to keep within its tool budget:",
    ...lines,
    "Their other tools are not available to you here. Where the work needs one, say so: the member can switch you to a Claude or GPT model, which holds them all.",
  ].join("\n");
}

/** One server's entry in agy's `mcp_config.json`: the relay agy runs, handed the server and its timeout, its timeout, the tools it declares upfront, and the only tools it lists where they are cut. */
function entryOf({ server, eager, enabled }: AgyServerPlan, relay: RelayCommand) {
  const entry = {
    command: relay.command,
    args: [
      relay.script,
      AGY_MCP_RELAY_ARG,
      server.url,
      server.name,
      String(server.toolTimeoutSeconds),
    ],
    timeoutSeconds: server.toolTimeoutSeconds,
    tools: Object.fromEntries(eager.map((name) => [name, { eager: true }])),
  };

  if (enabled === undefined) return entry;

  return { ...entry, enabledTools: enabled };
}

/**
 * agy's `mcp_config.json` under the home given, our servers written as the
 * plan hands them over whatever stood under their names, the integrations it
 * hands none of taken out, and every other entry kept. Holds no credential.
 */
export function writeAgyMcpConfig(home: string, plan: AgyToolPlan, relay: RelayCommand): void {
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
    plan.servers.map((each) => [each.server.name, entryOf(each, relay)]),
  );

  const kept = Object.entries(standing ?? {}).filter(([name]) => !plan.omitted.includes(name));

  writeFileSync(
    path,
    `${JSON.stringify({ mcpServers: { ...Object.fromEntries(kept), ...ours } }, null, 2)}\n`,
    {
      mode: 0o600,
    },
  );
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
  toolTimeoutSeconds: number,
  bearer: Redacted.Redacted,
  io: {
    readonly stdin: Readable;
    readonly stdout: Writable;
    readonly stderr?: Writable;
    /** Told each time agy has a listing of this server's tools, its first marking the server listed. */
    readonly onListed?: (() => void) | undefined;
  },
  fetch?: FetchLike,
): Effect.Effect<void> {
  return Effect.callback<void>((resume) => {
    const local = new StdioServerTransport(io.stdin, io.stdout);
    const remote = remoteOf(url, bearer, fetch ?? globalThis.fetch);
    const inFlight = new Set<Promise<void>>();
    // Note that agy's name of each tool is kept against the server's, and each listing agy asks for by its id, as whether it opens the catalog.
    const names = new Map<string, string>();
    const listings = new Map<RequestId, boolean>();
    const report = (words: string) => void io.stderr?.write(`${words}\n`);
    const answer = (message: JSONRPCMessage) => local.send(message).catch(() => undefined);

    local.onmessage = (message) => {
      if (isJSONRPCRequest(message) && message.method === TOOLS_LIST) {
        listings.set(message.id, message.params?.["cursor"] === undefined);
      }

      const sent = remote.send(toServer(message, names)).catch((cause: unknown) => {
        if (!isJSONRPCRequest(message)) return;

        listings.delete(message.id);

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
      if (!isJSONRPCResponse(message) || message.id === undefined) return void answer(message);

      const opens = listings.get(message.id);
      listings.delete(message.id);

      if (opens === undefined || !isJSONRPCResultResponse(message)) return void answer(message);

      if (!isSpecType.ListToolsResult(message.result)) return void answer(message);

      // Note that a listing from its first page names the catalog as it stands now, so no name a tool since gone held stands.
      if (opens) names.clear();

      const result = listedForAgy(server, message.result, names, report);
      // Note that the server is marked listed only once agy holds its whole catalog: the last page, written.
      const whole = message.result.nextCursor === undefined;

      void local.send({ ...message, result }).then(
        () => (whole ? io.onListed?.() : undefined),
        () => undefined,
      );
    };

    // Note that the relay ends however agy's side closes, once every call under way has its answer written.
    local.onclose = () => {
      void settledWithin(inFlight, toolTimeoutSeconds)
        .then(() => remote.close())
        .finally(() => resume(Effect.void));
    };

    io.stdin.once("end", () => {
      void settledWithin(inFlight, toolTimeoutSeconds).then(() => local.close());
    });

    void remote.start().then(() => local.start());

    return Effect.promise(() => Promise.allSettled([local.close(), remote.close()]));
  });
}

/** The file a relay marks its server listed with, in the folder given, its name encoded so it stays one file in it. */
function listedMarkOf(folder: string, server: string): string {
  return join(folder, encodeURIComponent(server));
}

/**
 * The servers given that agy has not listed through their relays, each relay
 * marking itself listed in the folder given (`AGY_RELAY_LISTED_DIR`). agy
 * declares to the model only the tools of a server it has already listed, and
 * starts listing them only as it starts, so a prompt sent before then reaches
 * the model with none of them. The wait is for ours (`LISTED_WAIT`), then
 * briefly for the integrations (`INTEGRATIONS_LISTED_WAIT`), and stops at once
 * where the launch has `ended`, such as agy exiting, which tells its own story.
 */
export const agyServersUnlisted = Effect.fn("agent-runner/agyMcp/agyServersUnlisted")(function* (
  folder: string,
  servers: readonly string[],
  ended: () => boolean,
) {
  const unlisted = () => servers.filter((server) => !existsSync(listedMarkOf(folder, server)));

  const until = (done: () => boolean, bound: Duration.Duration) =>
    Effect.gen(function* () {
      while (!done() && !ended()) yield* Effect.sleep(LISTED_POLL);
    }).pipe(Effect.timeoutOrElse({ duration: bound, orElse: () => Effect.void }));

  yield* until(() => !unlisted().includes(MCP_SERVER), LISTED_WAIT);

  if (!unlisted().includes(MCP_SERVER)) {
    yield* until(() => unlisted().length === 0, INTEGRATIONS_LISTED_WAIT);
  }

  return unlisted();
});

/** How the relay for the server given marks itself listed, in the folder agy's environment names; nothing where it names none. */
export function relayListedMarkOf(
  env: Readonly<Record<string, string | undefined>>,
  server: string,
): (() => void) | undefined {
  const folder = env[AGY_RELAY_LISTED_DIR];

  if (folder === undefined || folder.length === 0) return undefined;

  return () => {
    try {
      writeFileSync(listedMarkOf(folder, server), "");
    } catch {
      // Note that a mark that cannot be written only leaves the launch waiting out its bound.
    }
  };
}

/** The bearer the relay reads from agy's environment; none where agy was given none. */
export function relayBearerOf(
  env: Readonly<Record<string, string | undefined>>,
): Redacted.Redacted | undefined {
  const value = env[AGY_RELAY_BEARER];

  return value === undefined || value.length === 0 ? undefined : Redacted.make(value);
}
