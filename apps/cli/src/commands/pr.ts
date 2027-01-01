import { Command } from "effect/cli";
import { viewCommand } from "./pr-view.js";
import { viewedCommand } from "./pr-viewed.js";

export const prCommand = Command.make("pr").pipe(
  Command.withDescription("Read pull requests and mark their files viewed"),
  Command.withSubcommands([viewCommand, viewedCommand]),
  Command.withExamples([
    { command: "vespin pr view acme/relay#42", description: "Its overview and description" },
    { command: "vespin pr view acme/relay#42 --diff", description: "Every file's patch" },
  ]),
);
