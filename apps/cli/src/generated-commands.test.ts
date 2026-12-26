import { NodeServices } from "@effect/platform-node";
import { expect, it } from "@effect/vitest";
import { CLI_EXIT } from "@repo/features/cli-exit";
import { temporaryDirectoryScoped } from "@repo/runtime/testing";
import { fakeHttpClientLayer } from "@repo/wire/testing";
import { Effect, Layer, Stdio, Stream } from "effect";
import { CliConfig, Command } from "effect/cli";
import { TestConsole } from "effect/testing";
import { afterEach, vi } from "vitest";
import { GLOBAL_FLAGS } from "./flags.js";
import { GENERATED_COMMANDS } from "./generated-commands.js";

const WORKSPACE = {
  id: "8d0b6a52-5f1e-4c8e-9a39-0e3f8b2a7c11",
  name: "Acme",
  slug: "acme",
  role: "owner",
  github: null,
};

const THREAD_ID = "5b7f1c2e-3a4d-4e6f-8a9b-0c1d2e3f4a5b";

const VARIABLES = { variables: [{ name: "DATABASE_URL", updatedAt: 1 }] };

afterEach(() => {
  vi.unstubAllEnvs();
});

const runGenerated = (path: string, args: readonly string[], stdin = "") =>
  Effect.gen(function* () {
    const config = yield* temporaryDirectoryScoped("vespin-cli-");
    vi.stubEnv("XDG_CONFIG_HOME", config);
    vi.stubEnv("VESPIN_URL", "https://vespin.example.test");
    vi.stubEnv("VESPIN_TOKEN", "token");
    vi.stubEnv("VESPIN_WORKSPACE", "");
    const sent: { method: string; path: string; body: unknown }[] = [];

    const service = fakeHttpClientLayer(async (url, init) => {
      const { pathname, search } = new URL(url);

      if (pathname === "/api/workspaces") return Response.json({ workspaces: [WORKSPACE] });
      const text = init.body === undefined ? "" : await new Response(init.body).text();
      sent.push({
        method: init.method ?? "GET",
        path: `${pathname}${search}`,
        body: text === "" ? undefined : JSON.parse(text),
      });

      return pathname === "/api/workspaces/environment"
        ? Response.json(VARIABLES)
        : Response.json({ error: "not-found" }, { status: 404 });
    });

    const made = GENERATED_COMMANDS.find(({ definition }) => definition.command.join(" ") === path);

    if (made === undefined) throw new Error(`no command is generated for ${path}`);

    const program = Command.make("vespin").pipe(
      Command.withSubcommands([made.command]),
      Command.withGlobalFlags(GLOBAL_FLAGS),
    );

    const exit = yield* Command.runWith(program, { version: "0.0.0" })([
      made.command.name,
      ...args,
    ]).pipe(
      Effect.as<number>(CLI_EXIT.OK),
      Effect.catchTag("CommandFailed", (failed) => Effect.succeed<number>(failed.exit)),
      Effect.provide(
        Layer.mergeAll(
          service,
          CliConfig.layer({}),
          Stdio.layerTest({
            stdin: Stream.make(new TextEncoder().encode(stdin)),
            stdoutIsTerminal: Effect.succeed(true),
          }),
        ),
      ),
    );

    return { sent, exit, printed: (yield* TestConsole.logLines).join("\n") };
  }).pipe(Effect.scoped, Effect.provide(Layer.mergeAll(NodeServices.layer, TestConsole.layer)));

it.effect("a generated command asks in the workspace and prints its answer's rows", () =>
  Effect.gen(function* () {
    const { sent, printed } = yield* runGenerated("env list", ["-w", "acme"]);

    expect(sent).toEqual([
      {
        method: "GET",
        path: `/api/workspaces/environment?workspaceId=${WORKSPACE.id}`,
        body: undefined,
      },
    ]);
    expect(printed).toContain("DATABASE_URL");
  }),
);

it.effect(
  "a generated command reads its words from stdin, mints its key, and fails as refused",
  () =>
    Effect.gen(function* () {
      const { sent, exit } = yield* runGenerated(
        "inbox reply",
        [THREAD_ID, "--input", "-"],
        "Ship it",
      );

      expect(sent).toEqual([
        {
          method: "POST",
          path: `/api/inbox/${THREAD_ID}/messages`,
          body: { text: "Ship it", clientKey: expect.any(String) },
        },
      ]);
      expect(exit).toBe(CLI_EXIT.REFUSED);
    }),
);

it.effect("a generated command sends nothing its operation cannot read", () =>
  Effect.gen(function* () {
    const { sent, exit } = yield* runGenerated("repo pin", ["--repository", "acme/app"]);

    expect(sent).toEqual([]);
    expect(exit).toBe(CLI_EXIT.USAGE);
  }),
);

it.effect("a generated command names its workspace only where the hand-written one does", () =>
  Effect.gen(function* () {
    const TASK_ID = "1e2d3c4b-5a69-4788-9a0b-1c2d3e4f5a6b";
    const list = yield* runGenerated("automation list", ["-w", "acme"]);
    const ofTask = yield* runGenerated("automation list", ["--task", TASK_ID, "-w", "acme"]);
    const models = yield* runGenerated("models", ["-w", "acme"]);
    const update = yield* runGenerated("task update", [TASK_ID, "--status", "done", "-w", "acme"]);

    expect(list.sent.map(({ path }) => path)).toEqual([
      `/api/automations?workspaceId=${WORKSPACE.id}`,
    ]);
    expect(ofTask.sent.map(({ path }) => path)).toEqual([`/api/automations?taskId=${TASK_ID}`]);
    expect(models.sent.map(({ path }) => path)).toEqual(["/api/models"]);
    expect(update.sent.map(({ body }) => body)).toEqual([{ status: "done" }]);
  }),
);
