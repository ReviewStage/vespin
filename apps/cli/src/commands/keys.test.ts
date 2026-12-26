import assert from "node:assert/strict";
import { NodeServices } from "@effect/platform-node";
import { it } from "@effect/vitest";
import { CLI_EXIT } from "@repo/features/cli-exit";
import { Effect, Layer } from "effect";
import { CliConfig, Command } from "effect/cli";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import { GLOBAL_FLAGS } from "../flags.js";
import { CommandFailed } from "../output.js";
import { keysCommand } from "./keys.js";

const vespin = Command.make("vespin").pipe(
  Command.withSubcommands([keysCommand]),
  Command.withGlobalFlags(GLOBAL_FLAGS),
);

const CLI = Layer.mergeAll(NodeServices.layer, FetchHttpClient.layer, CliConfig.layer());

it.effect("takes Grok Build as a provider and says it has no plan to make default", () =>
  Effect.gen(function* () {
    const refused = yield* Command.runWith(vespin, { version: "0.0.0" })([
      "keys",
      "for-agents",
      "cursor",
      "on",
    ]).pipe(Effect.flip);

    assert.deepEqual(
      refused,
      new CommandFailed({
        exit: CLI_EXIT.USAGE,
        message: "Grok Build has no plan to connect, only its API key.",
      }),
    );
  }).pipe(Effect.provide(CLI)),
);
