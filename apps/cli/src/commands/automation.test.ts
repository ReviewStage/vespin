import { NodeServices } from "@effect/platform-node";
import { expect, it } from "@effect/vitest";
import { AUTOMATION_ACTION, AUTOMATION_TRIGGER } from "@repo/features/automation-wire";
import { CLI_EXIT } from "@repo/features/cli-exit";
import { temporaryDirectoryScoped } from "@repo/runtime/testing";
import { fakeHttpClientLayer } from "@repo/wire/testing";
import { Effect, Layer } from "effect";
import { CliConfig, Command } from "effect/cli";
import { afterEach, vi } from "vitest";
import { GLOBAL_FLAGS } from "../flags.js";
import { COMMANDS } from "./index.js";

const AUTOMATION = {
  id: "5b7f1c2e-3a4d-4e6f-8a9b-0c1d2e3f4a5b",
  taskId: null,
  taskName: null,
  name: "Triage",
  enabled: true,
  trigger: { kind: AUTOMATION_TRIGGER.WEBHOOK },
  nextRunAt: null,
  lastRun: null,
  createdAt: 1,
};

const CHOICE = { model: "anthropic/claude-opus-5.6", effort: "high" };

const updateModel = (contextWindow: string) =>
  Effect.gen(function* () {
    vi.stubEnv("XDG_CONFIG_HOME", yield* temporaryDirectoryScoped("vespin-cli-"));
    vi.stubEnv("VESPIN_URL", "https://vespin.example.test");
    vi.stubEnv("VESPIN_TOKEN", "token");
    const sent: string[] = [];

    const action = {
      kind: AUTOMATION_ACTION.AGENT,
      prompt: "Triage new issues.",
      choice: { ...CHOICE, contextWindow },
    };

    const service = fakeHttpClientLayer((_url, init) => {
      sent.push(init.method ?? "GET");

      return Promise.resolve(Response.json({ automation: { ...AUTOMATION, action } }));
    });

    const vespin = Command.make("vespin").pipe(
      Command.withSubcommands(COMMANDS),
      Command.withGlobalFlags(GLOBAL_FLAGS),
    );

    const exit = yield* Command.runWith(vespin, { version: "0.0.0" })([
      "automation",
      "update",
      AUTOMATION.id,
      "--model",
      "openai/gpt-5.5",
      "--effort",
      "medium",
    ]).pipe(
      Effect.as(CLI_EXIT.OK),
      Effect.catchTag("CommandFailed", (failed) => Effect.succeed(failed.exit)),
      Effect.provide(Layer.mergeAll(service, CliConfig.layer({}))),
    );

    return { exit, sent };
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer));

afterEach(() => {
  vi.unstubAllEnvs();
});

it.effect(
  "automation update changes a model, but sends nothing over an action it cannot read",
  () =>
    Effect.gen(function* () {
      expect(yield* updateModel("long")).toEqual({ exit: CLI_EXIT.OK, sent: ["GET", "PATCH"] });
      expect(yield* updateModel("endless")).toEqual({ exit: CLI_EXIT.REFUSED, sent: ["GET"] });
    }),
);
