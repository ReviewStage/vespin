/**
 * feedback.ts -- `vespin feedback`: a note to the people who make the app, signed as the member's and marked as an agent's, through `account.sendFeedback`, as the member MCP server's `send_feedback` sends one.
 *
 * It lands where the desktop's Send feedback lands. A note the service could
 * not deliver is its to refuse, and the refusal is printed as it answers it.
 */

import { CLI_EXIT } from "@repo/features/cli-exit";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { Effect, Option } from "effect";
import { Argument, Command, Flag } from "effect/cli";
import { answer, CommandFailed, readInput } from "../output.js";
import { askService, session } from "../session.js";

export const feedbackCommand = Command.make(
  "feedback",
  {
    words: Argument.String("text").pipe(
      Argument.variadic(),
      Argument.withDescription("What was awkward, confusing, or missing, in plain words"),
    ),
    input: Flag.String("input").pipe(
      Flag.withAlias("F"),
      Flag.optional,
      Flag.withDescription("The note, from a file or - for stdin, in place of words"),
    ),
  },
  ({ words, input }) =>
    Effect.gen(function* () {
      if (Option.isSome(input) && words.length > 0) {
        return yield* new CommandFailed({
          exit: CLI_EXIT.USAGE,
          message: "Give the feedback as words or with -F, not both.",
        });
      }

      const feedback = (
        Option.isSome(input) ? yield* readInput(input.value) : words.join(" ")
      ).trim();

      if (feedback === "") {
        return yield* new CommandFailed({
          exit: CLI_EXIT.USAGE,
          message: "Give the feedback as words or with -F.",
        });
      }

      const { hosted } = yield* session;
      yield* askService(hosted.account.sendFeedback, { feedback });

      yield* answer({ json: { delivered: true }, lines: ["Sent. Thank you."], ids: [] });
    }),
).pipe(
  Command.withDescription(
    `Send feedback on ${PRODUCT_NAME} to the people who make it, as an agent's`,
  ),
  Command.withExamples([
    {
      command: 'vespin feedback "task list cannot filter by assignee."',
      description: "Send a note",
    },
  ]),
);
