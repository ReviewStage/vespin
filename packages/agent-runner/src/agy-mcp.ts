import { randomUUID } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  watch,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import type { Readable, Writable } from "node:stream";
import {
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
} from "@modelcontextprotocol/client";
import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import { Duration, Effect, Option, Redacted, Schema } from "effect";
import type { McpServer } from "./mcp-servers.js";
import {
  AGY_EAGER_TOOL,
  AGY_INTEGRATION_NAME_CHARS,
  type AgyToolListing,
  MCP_SERVER,
} from "./protocol.js";

export const AGY_MCP_RELAY_ARG = "mcp-relay";

export const AGY_RELAY_BEARER = "VESPIN_AGY_MCP_BEARER";

export const AGY_RELAY_LISTED_DIR = "VESPIN_AGY_MCP_LISTED_DIR";

const LISTED_WAIT = Duration.seconds(20);

const INTEGRATIONS_LISTED_WAIT = Duration.seconds(5);

const AGY_MCP_CONFIG = join(".gemini", "config", "mcp_config.json");

const JSON_RPC_INTERNAL_ERROR = -32603;

const AGY_TOOL_NAME_LENGTH = 64;

const NOT_IN_AGY_NAME = /[^a-zA-Z0-9_-]/gu;

const TOOLS_LIST = "tools/list";

const UNREACHABLE = "The service could not be reached";

const UNANSWERED = "The service refused this request";

const decodeConfig = Schema.decodeUnknownOption(
  Schema.fromJsonString(
    Schema.Struct({
      mcpServers: Schema.optionalKey(Schema.Record(Schema.String, Schema.Json)),
    }),
  ),
);

const decodeFields = Schema.decodeUnknownOption(Schema.Record(Schema.String, Schema.Json));

const RELAY_ACCESS_KEYS: readonly string[] = [AGY_RELAY_BEARER, AGY_RELAY_LISTED_DIR];

export interface RelayCommand {
  readonly command: string;
  readonly script: string;
}

export interface RelayAccess {
  readonly bearer: Redacted.Redacted;
  readonly listed: string;
}

function settledWithin(
  inFlight: ReadonlySet<Promise<void>>,
  toolTimeoutSeconds: number,
): Promise<void> {
  const bound = new Promise<void>((done) =>
    setTimeout(done, Duration.toMillis(Duration.seconds(toolTimeoutSeconds))).unref(),
  );

  return Promise.race([Promise.allSettled([...inFlight]).then(() => undefined), bound]);
}

function remoteOf(url: string, bearer: Redacted.Redacted, fetch: FetchLike) {
  return new StreamableHTTPClientTransport(new URL(url), {
    requestInit: { headers: { Authorization: `Bearer ${Redacted.value(bearer)}` } },
    fetch,
  });
}

function agyToolNameOf(server: string, tool: string): string {
  const room = AGY_TOOL_NAME_LENGTH - `mcp_${server}_`.length;

  return tool.replace(NOT_IN_AGY_NAME, "_").slice(0, Math.max(room, 0));
}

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

interface AgyServerPlan {
  readonly server: McpServer;
  readonly eager: readonly string[];
  readonly enabled: readonly string[] | undefined;
}

export interface AgyToolPlan {
  readonly servers: readonly AgyServerPlan[];
  readonly omitted: readonly string[];
  readonly trimmed: readonly {
    readonly server: string;
    readonly kept: number;
    readonly of: number;
  }[];
  readonly unlisted: readonly string[];
}

function nameCharsOf(name: string): number {
  return name.length + 1;
}

function agyNamesInKeepOrder(server: string, listing: AgyToolListing): readonly string[] {
  const { names } = listing;

  const { shown } = namedForAgy(
    server,
    names.map((name) => ({ name })),
    new Map(),
  );

  const reads = new Set(listing.readOnly);

  const ordered = [
    ...names.filter((name) => reads.has(name)),
    ...names.filter((name) => !reads.has(name)),
  ];

  return ordered.flatMap((name) => (shown.has(name) ? [agyToolNameOf(server, name)] : []));
}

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

export function agyToolPlanOf(
  listed: readonly (readonly [McpServer, AgyToolListing | undefined])[],
): AgyToolPlan | undefined {
  const ours = listed.find(([server]) => server.name === MCP_SERVER);
  const answering: readonly string[] = Object.values(AGY_EAGER_TOOL);

  const eager = (ours?.[1]?.names ?? []).flatMap((name) =>
    answering.includes(name) ? [agyToolNameOf(MCP_SERVER, name)] : [],
  );

  if (ours === undefined || eager.length === 0) return undefined;

  const integrations = listed
    .filter(([server]) => server.name !== MCP_SERVER)
    .flatMap(([server, listing]) =>
      listing === undefined
        ? []
        : [
            {
              server,
              of: listing.names.length,
              names: agyNamesInKeepOrder(server.name, listing),
            },
          ],
    )
    .sort((one, other) => sumChars(one.names) - sumChars(other.names));

  let left = AGY_INTEGRATION_NAME_CHARS;

  const cut = integrations.map(({ server, of, names }, index) => {
    const kept = keptWithin(names, left / (integrations.length - index));
    left -= sumChars(kept);

    return { server, of, kept, whole: kept.length === of };
  });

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

export const agyToolPlanFor = Effect.fn("agent-runner/agyMcp/agyToolPlanFor")(function* (
  servers: readonly McpServer[],
  lists: Readonly<Record<string, AgyToolListing>>,
) {
  const listed = servers.map(
    (server) =>
      [server, Object.hasOwn(lists, server.name) ? lists[server.name] : undefined] as const,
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

function entryOf(
  { server, eager, enabled }: AgyServerPlan,
  relay: RelayCommand,
  access: RelayAccess,
) {
  const entry = {
    command: relay.command,
    args: [
      relay.script,
      AGY_MCP_RELAY_ARG,
      server.url,
      server.name,
      String(server.toolTimeoutSeconds),
    ],
    env: {
      [AGY_RELAY_BEARER]: Redacted.value(access.bearer),
      [AGY_RELAY_LISTED_DIR]: access.listed,
    },
    timeoutSeconds: server.toolTimeoutSeconds,
    tools: Object.fromEntries(eager.map((name) => [name, { eager: true }])),
  };

  if (enabled === undefined) return entry;

  return { ...entry, enabledTools: enabled };
}

function standingServers(path: string): Readonly<Record<string, Schema.Json>> | undefined {
  try {
    return Option.getOrUndefined(decodeConfig(readFileSync(path, "utf8")))?.mcpServers;
  } catch {
    return undefined;
  }
}

function withoutRelayAccess(entry: Schema.Json): Schema.Json {
  const fields = Option.getOrUndefined(decodeFields(entry));
  const env = Option.getOrUndefined(decodeFields(fields?.env));

  if (fields === undefined || env === undefined || !RELAY_ACCESS_KEYS.some((key) => key in env)) {
    return entry;
  }

  const kept = Object.entries(env).filter(([key]) => !RELAY_ACCESS_KEYS.includes(key));
  const rest = Object.fromEntries(Object.entries(fields).filter(([key]) => key !== "env"));

  return kept.length === 0 ? rest : { ...rest, env: Object.fromEntries(kept) };
}

function replaceConfig(path: string, servers: Readonly<Record<string, Schema.Json>>): void {
  const written = `${path}.${randomUUID()}`;

  try {
    writeFileSync(written, `${JSON.stringify({ mcpServers: servers }, null, 2)}\n`, {
      mode: 0o600,
      flag: "wx",
    });
    renameSync(written, path);
  } finally {
    rmSync(written, { force: true });
  }
}

export function writeAgyMcpConfig(
  home: string,
  plan: AgyToolPlan,
  relay: RelayCommand,
  access: RelayAccess,
): void {
  const path = join(home, AGY_MCP_CONFIG);
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });

  const ours = Object.fromEntries(
    plan.servers.map((each) => [each.server.name, entryOf(each, relay, access)]),
  );

  const kept = Object.entries(standingServers(path) ?? {})
    .filter(([name]) => !plan.omitted.includes(name))
    .map(([name, entry]) => [name, withoutRelayAccess(entry)]);

  replaceConfig(path, { ...Object.fromEntries(kept), ...ours });
}

function listedFolderOf(entry: Schema.Json): Schema.Json | undefined {
  const fields = Option.getOrUndefined(decodeFields(entry));

  return Option.getOrUndefined(decodeFields(fields?.env))?.[AGY_RELAY_LISTED_DIR];
}

export function clearAgyRelayAccess(home: string, access: Pick<RelayAccess, "listed">): void {
  const path = join(home, AGY_MCP_CONFIG);
  const standing = Object.entries(standingServers(path) ?? {});

  if (!standing.some(([, entry]) => listedFolderOf(entry) === access.listed)) return;
  replaceConfig(
    path,
    Object.fromEntries(
      standing.map(([name, entry]) => [
        name,
        listedFolderOf(entry) === access.listed ? withoutRelayAccess(entry) : entry,
      ]),
    ),
  );
}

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

  const tools = result.tools
    .flatMap((tool) =>
      shown.has(tool.name) ? [{ ...tool, name: agyToolNameOf(server, tool.name) }] : [],
    )
    .sort((one, other) => (one.name < other.name ? -1 : one.name > other.name ? 1 : 0));

  return { ...result, tools } satisfies ListToolsResult;
}

function toServer(message: JSONRPCMessage, names: ReadonlyMap<string, string>): JSONRPCMessage {
  if (!isJSONRPCRequest(message) || !isSpecType.CallToolRequest(message)) return message;

  const own = names.get(message.params.name);

  return own === undefined ? message : { ...message, params: { ...message.params, name: own } };
}

export function runAgyMcpRelay(
  url: string,
  server: string,
  toolTimeoutSeconds: number,
  bearer: Redacted.Redacted,
  io: {
    readonly stdin: Readable;
    readonly stdout: Writable;
    readonly stderr?: Writable;
    readonly onListed?: (() => void) | undefined;
  },
  fetch?: FetchLike,
): Effect.Effect<void> {
  return Effect.callback<void>((resume) => {
    const local = new StdioServerTransport(io.stdin, io.stdout);
    const remote = remoteOf(url, bearer, fetch ?? globalThis.fetch);
    const inFlight = new Set<Promise<void>>();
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

      if (opens) names.clear();

      const result = listedForAgy(server, message.result, names, report);
      const whole = message.result.nextCursor === undefined;

      void local.send({ ...message, result }).then(
        () => (whole ? io.onListed?.() : undefined),
        () => undefined,
      );
    };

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

function listedMarkOf(folder: string, server: string): string {
  return join(folder, encodeURIComponent(server));
}

function listedChange(folder: string, done: () => boolean): Effect.Effect<void> {
  return Effect.callback<void>((resume) => {
    try {
      const watcher = watch(folder, () => settle());

      const settle = () => {
        if (!done()) return;

        watcher.close();
        resume(Effect.void);
      };

      watcher.on("error", () => undefined);
      settle();

      return Effect.sync(() => watcher.close());
    } catch {
      if (done()) resume(Effect.void);

      return undefined;
    }
  });
}

export const agyServersUnlisted = Effect.fn("agent-runner/agyMcp/agyServersUnlisted")(function* (
  folder: string,
  servers: readonly string[],
  ended: Effect.Effect<void>,
) {
  const unlisted = () => servers.filter((server) => !existsSync(listedMarkOf(folder, server)));

  const until = (done: () => boolean, bound: Duration.Duration) =>
    Effect.raceFirst(listedChange(folder, done), ended).pipe(
      Effect.timeoutOrElse({ duration: bound, orElse: () => Effect.void }),
    );

  yield* until(() => !unlisted().includes(MCP_SERVER), LISTED_WAIT);

  if (!unlisted().includes(MCP_SERVER)) {
    yield* until(() => unlisted().length === 0, INTEGRATIONS_LISTED_WAIT);
  }

  return unlisted();
});

export function relayListedMarkOf(
  env: Readonly<Record<string, string | undefined>>,
  server: string,
): (() => void) | undefined {
  const folder = env[AGY_RELAY_LISTED_DIR];

  if (folder === undefined || folder.length === 0) return undefined;

  return () => {
    try {
      writeFileSync(listedMarkOf(folder, server), "");
    } catch {}
  };
}

export function relayBearerOf(
  env: Readonly<Record<string, string | undefined>>,
): Redacted.Redacted | undefined {
  const value = env[AGY_RELAY_BEARER];

  return value === undefined || value.length === 0 ? undefined : Redacted.make(value);
}
