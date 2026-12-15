import os from "node:os";
import path from "node:path";
import { CLI_EXIT } from "@repo/features/cli-exit";
import {
  AGENT_PLUGIN_NAME,
  agentPluginText,
  CURSOR_CONFIG_PATH,
  cursorConfigSnippet,
  cursorConfigWithServer,
  MCP_ADD_COMMAND,
  MCP_COMMAND_AGENT,
  MCP_SERVER_NAME,
  type McpCommand,
  type McpCommandAgent,
  mcpServerUrl,
  PLUGIN_COMMAND_AGENT,
  PLUGIN_INSTALL_COMMANDS,
  type PluginCommandAgent,
  shellLine,
} from "@repo/features/mcp-connect";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { Effect, FileSystem, type Schema } from "effect";
import { Argument, Command, Flag } from "effect/cli";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import { configFile } from "../config-files.js";
import { AGENT_PLUGIN_FILES } from "../generated/agent-plugin-files.js";
import { answer, CommandFailed, columns, confirmOrYes, note } from "../output.js";
import { askService, serviceOrigin, session } from "../session.js";

const MCP_CLIENT = {
  CLAUDE_CODE: "claude-code",
  CODEX: "codex",
  COPILOT: "copilot",
  CURSOR: "cursor",
  VS_CODE: "vscode",
} as const;

type McpClientName = (typeof MCP_CLIENT)[keyof typeof MCP_CLIENT];

const COMMAND_AGENT_OF = {
  [MCP_CLIENT.CLAUDE_CODE]: MCP_COMMAND_AGENT.CLAUDE_CODE,
  [MCP_CLIENT.CODEX]: MCP_COMMAND_AGENT.CODEX,
  [MCP_CLIENT.COPILOT]: MCP_COMMAND_AGENT.COPILOT,
  [MCP_CLIENT.VS_CODE]: MCP_COMMAND_AGENT.VS_CODE,
} as const satisfies Record<Exclude<McpClientName, typeof MCP_CLIENT.CURSOR>, McpCommandAgent>;

const SIGN_IN_NEXT = {
  [MCP_CLIENT.CLAUDE_CODE]: `Then type /mcp in Claude Code, choose ${MCP_SERVER_NAME}, and sign in.`,
  [MCP_CLIENT.CODEX]: `If your browser did not open to sign in, run codex mcp login ${MCP_SERVER_NAME}.`,
  [MCP_CLIENT.COPILOT]: `Then start copilot and sign in to ${MCP_SERVER_NAME} when it asks.`,
  [MCP_CLIENT.CURSOR]: `Then sign in to ${MCP_SERVER_NAME} from Cursor's MCP settings.`,
  [MCP_CLIENT.VS_CODE]: `Then start ${MCP_SERVER_NAME} from VS Code's MCP servers and sign in.`,
} as const satisfies Record<McpClientName, string>;

const PLUGIN_CLIENT_OF = {
  [MCP_CLIENT.CLAUDE_CODE]: PLUGIN_COMMAND_AGENT.CLAUDE_CODE,
  [MCP_CLIENT.CODEX]: PLUGIN_COMMAND_AGENT.CODEX,
  [MCP_CLIENT.COPILOT]: PLUGIN_COMMAND_AGENT.COPILOT,
} as const satisfies Partial<Record<McpClientName, PluginCommandAgent>>;

type PluginClientName = keyof typeof PLUGIN_CLIENT_OF;

const PLUGIN_SIGN_IN_NEXT = {
  [MCP_CLIENT.CLAUDE_CODE]: `Then type /mcp in Claude Code, choose plugin:${AGENT_PLUGIN_NAME}:${MCP_SERVER_NAME}, and sign in.`,
  [MCP_CLIENT.CODEX]: `Then run codex mcp login ${MCP_SERVER_NAME} to sign in.`,
  [MCP_CLIENT.COPILOT]: SIGN_IN_NEXT[MCP_CLIENT.COPILOT],
} as const satisfies Record<PluginClientName, string>;

const PLUGIN_FOLDER = "plugin";

const CONNECTED = {
  RAN: "ran",
  WROTE: "wrote",
  PLUGIN: "plugin",
} as const;

function isPluginClient(client: McpClientName): client is PluginClientName {
  return Object.hasOwn(PLUGIN_CLIENT_OF, client);
}

function connectByHand(why: string, byHand: string): Effect.Effect<never, CommandFailed> {
  return Effect.andThen(
    note(`${why} Run or paste this yourself:\n\n${byHand}\n`),
    Effect.fail(new CommandFailed({ exit: CLI_EXIT.REFUSED, message: "Nothing was connected." })),
  );
}

const ran = Effect.fnUntraced(function* (command: McpCommand) {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const [program, ...args] = command;

  return yield* spawner
    .exitCode(
      ChildProcess.make(program, args, { stdin: "ignore", stdout: "ignore", stderr: "inherit" }),
    )
    .pipe(
      Effect.map(Number),
      Effect.orElseSucceed(() => undefined),
    );
});

const installByCommand = Effect.fnUntraced(function* (
  client: keyof typeof COMMAND_AGENT_OF,
  serverUrl: string,
) {
  const command = MCP_ADD_COMMAND[COMMAND_AGENT_OF[client]](serverUrl);
  const exit = yield* ran(command);

  if (exit === undefined)
    return yield* connectByHand(`${command[0]} is not on your PATH.`, shellLine(command));

  if (exit !== 0) {
    return yield* new CommandFailed({
      exit: CLI_EXIT.REFUSED,
      message: `${shellLine(command)} ended with ${exit}.`,
    });
  }

  return { connected: CONNECTED.RAN, command: shellLine(command) };
});

const installInCursor = Effect.fnUntraced(function* (serverUrl: string) {
  const fileSystem = yield* FileSystem.FileSystem;
  const file = path.join(os.homedir(), ...CURSOR_CONFIG_PATH);

  const byHand = connectByHand(
    `${file} could not be read as Cursor's config.`,
    cursorConfigSnippet(serverUrl),
  );

  const exists = yield* Effect.orElseSucceed(fileSystem.exists(file), () => false);

  const text = exists
    ? yield* Effect.orElseSucceed(fileSystem.readFileString(file), () => undefined)
    : "";

  if (text === undefined) return yield* byHand;
  let config: Schema.Json | undefined;

  try {
    config = text.trim() === "" ? undefined : JSON.parse(text);
  } catch {
    return yield* byHand;
  }

  const merged = cursorConfigWithServer(config, serverUrl);

  if (merged === undefined) return yield* byHand;

  const wrote = Effect.gen(function* () {
    yield* fileSystem.makeDirectory(path.dirname(file), { recursive: true });
    yield* fileSystem.writeFileString(file, `${JSON.stringify(merged, null, 2)}\n`);
  });

  yield* Effect.catch(wrote, () => byHand);

  return { connected: CONNECTED.WROTE, file };
});

const writePlugin = Effect.fnUntraced(function* (origin: string) {
  const fileSystem = yield* FileSystem.FileSystem;
  const folder = configFile(process.env, PLUGIN_FOLDER);

  const wrote = Effect.gen(function* () {
    yield* fileSystem.makeDirectory(path.dirname(folder), { recursive: true });
    const staging = yield* fileSystem.makeTempDirectory({ directory: path.dirname(folder) });

    for (const [name, text] of AGENT_PLUGIN_FILES) {
      const file = path.join(staging, name);
      yield* fileSystem.makeDirectory(path.dirname(file), { recursive: true });
      yield* fileSystem.writeFileString(file, agentPluginText(text, origin));
    }

    yield* fileSystem.remove(folder, { recursive: true, force: true });
    yield* fileSystem.rename(staging, folder);
  });

  yield* Effect.mapError(
    wrote,
    () =>
      new CommandFailed({
        exit: CLI_EXIT.REFUSED,
        message: `${PRODUCT_NAME}'s plugin could not be written to ${folder}.`,
      }),
  );

  return folder;
});

const installPlugin = Effect.fnUntraced(function* (client: PluginClientName, origin: string) {
  const folder = yield* writePlugin(origin);
  const { addMarketplace, install } = PLUGIN_INSTALL_COMMANDS[PLUGIN_CLIENT_OF[client]](folder);
  const commands = addMarketplace === undefined ? [install] : [addMarketplace, install];
  const byHand = commands.map(shellLine).join("\n");

  for (const command of commands) {
    const exit = yield* ran(command);

    if (exit === undefined)
      return yield* connectByHand(`${command[0]} is not on your PATH.`, byHand);

    if (exit !== 0 && command === install) {
      return yield* new CommandFailed({
        exit: CLI_EXIT.REFUSED,
        message:
          `${shellLine(command)} ended with ${exit}. To add only the MCP server, run ` +
          `vespin mcp install ${client} --mcp-only.`,
      });
    }
  }

  return { connected: CONNECTED.PLUGIN, folder, commands: commands.map(shellLine) };
});

const installCommand = Command.make(
  "install",
  {
    client: Argument.Literals("client", Object.values(MCP_CLIENT)).pipe(
      Argument.withDescription(
        "The coding agent to connect: claude-code, codex, copilot, cursor, or vscode",
      ),
    ),
    mcpOnly: Flag.Boolean("mcp-only").pipe(
      Flag.withDefault(false),
      Flag.withDescription(
        `Add only the MCP server to claude-code, codex, or copilot, without ${PRODUCT_NAME}'s plugin and its skill`,
      ),
    ),
  },
  ({ client, mcpOnly }) =>
    Effect.gen(function* () {
      const origin = yield* serviceOrigin;
      const serverUrl = mcpServerUrl(origin);

      if (isPluginClient(client) && !mcpOnly) {
        const done = yield* installPlugin(client, origin);

        yield* note(PLUGIN_SIGN_IN_NEXT[client]);
        yield* answer({
          json: { client, serverUrl, ...done },
          lines: [
            `Installed ${PRODUCT_NAME}'s plugin in ${client}: its MCP server at ${serverUrl}, ` +
              `and the ${AGENT_PLUGIN_NAME} skill that teaches its tools.`,
          ],
          ids: [serverUrl],
        });

        return;
      }

      const done =
        client === MCP_CLIENT.CURSOR
          ? yield* installInCursor(serverUrl)
          : yield* installByCommand(client, serverUrl);

      yield* note(SIGN_IN_NEXT[client]);
      yield* answer({
        json: { client, serverUrl, ...done },
        lines: [`Connected ${client} to ${PRODUCT_NAME}'s MCP server at ${serverUrl}.`],
        ids: [serverUrl],
      });
    }),
).pipe(
  Command.withDescription(
    `Connect a coding agent to ${PRODUCT_NAME}'s MCP server; claude-code, codex, and copilot also get the skill that teaches its tools, as ${PRODUCT_NAME}'s plugin`,
  ),
  Command.withExamples([
    {
      command: "vespin mcp install claude-code",
      description: "Install the plugin: the server and its skill",
    },
    { command: "vespin mcp install codex --mcp-only", description: "Add only the server" },
    { command: "vespin mcp install cursor", description: "Add the server to ~/.cursor/mcp.json" },
  ]),
);

const clientsCommand = Command.make("clients", {}, () =>
  Effect.gen(function* () {
    const { hosted } = yield* session;
    const { serverUrl, clients } = yield* askService(hosted.mcpClients.list, undefined);
    yield* answer({
      json: { serverUrl, clients },
      lines:
        clients.length === 0
          ? [`No coding agent is connected to ${serverUrl}.`]
          : columns(
              clients.map((client) => [
                client.clientId,
                client.name ?? "(unnamed)",
                client.allowedAt === null
                  ? "allowed"
                  : `allowed ${new Date(client.allowedAt).toISOString()}`,
              ]),
            ),
      ids: clients.map(({ clientId }) => clientId),
    });
  }),
).pipe(
  Command.withDescription(
    `List the coding agents you allowed on ${PRODUCT_NAME}'s MCP server; mcp revoke revokes one`,
  ),
  Command.withExamples([{ command: "vespin mcp clients", description: "Your connected clients" }]),
);

const revokeCommand = Command.make(
  "revoke",
  {
    client: Argument.String("client").pipe(
      Argument.withDescription("The client, by its id as mcp clients prints it"),
    ),
    yes: Flag.Boolean("yes").pipe(
      Flag.withAlias("y"),
      Flag.withDefault(false),
      Flag.withDescription("Revoke without asking; required when stdin is not a terminal"),
    ),
  },
  ({ client, yes }) =>
    Effect.gen(function* () {
      yield* confirmOrYes(
        `Revoke ${client}? It cannot renew its access to ${PRODUCT_NAME}, and its next sign-in asks you again.`,
        yes,
      );
      const { hosted } = yield* session;

      const { serverUrl, clients } = yield* askService(hosted.mcpClients.revoke, {
        query: { clientId: client },
      });

      yield* answer({
        json: { serverUrl, clients },
        lines: [`Revoked ${client}.`],
        ids: [client],
      });
    }),
).pipe(
  Command.withDescription(
    `Revoke a coding agent you allowed on ${PRODUCT_NAME}'s MCP server: your consent and its tokens`,
  ),
  Command.withExamples([
    { command: "vespin mcp revoke <client>", description: "After you confirm" },
    { command: "vespin mcp revoke <client> --yes", description: "From a script" },
  ]),
);

export const mcpCommand = Command.make("mcp").pipe(
  Command.withDescription(
    `Connect coding agents to ${PRODUCT_NAME}'s MCP server, and list or revoke those connected`,
  ),
  Command.withSubcommands([installCommand, clientsCommand, revokeCommand]),
  Command.withExamples([
    { command: "vespin mcp install codex", description: "Add the server to Codex" },
  ]),
);
