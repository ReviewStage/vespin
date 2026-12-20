import { CLI_EXIT, type CliExit } from "@repo/features/cli-exit";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { valueKind } from "@repo/wire";
import { Console, Data, Effect, FileSystem, Option, Queue, Stdio, Stream, Terminal } from "effect";
import { JSON_FLAG, QUIET_FLAG } from "./flags.js";

const STDIN_SOURCE = "-";

const JSON_INDENT = 2;

export class CommandFailed extends Data.TaggedError("CommandFailed")<{
  readonly exit: CliExit;
  readonly message: string;
}> {}

export function unexpectedFailureLine(cause: unknown): string {
  const kind = cause instanceof Error ? cause.name : valueKind(cause);
  const message = cause instanceof Error ? cause.message.trim() : "";

  return message.length > 0
    ? `${PRODUCT_NAME} CLI failed unexpectedly (${kind}): ${message}`
    : `${PRODUCT_NAME} CLI failed unexpectedly (${kind}).`;
}

export interface Answer {
  readonly json: unknown;
  readonly lines: readonly string[];
  readonly ids?: readonly string[];
}

const printsJson = Effect.gen(function* () {
  const asked = yield* JSON_FLAG;

  if (asked) return true;
  const stdio = yield* Stdio.Stdio;

  return !(yield* stdio.stdoutIsTerminal);
});

export const answer = Effect.fnUntraced(function* (found: Answer) {
  if (yield* QUIET_FLAG) {
    for (const id of found.ids ?? []) yield* Console.log(id);

    return;
  }

  if (yield* printsJson) {
    yield* Console.log(JSON.stringify(found.json, null, JSON_INDENT));

    return;
  }

  for (const line of found.lines) yield* Console.log(line);
});

export const streamLines = Effect.fnUntraced(function* (lines: readonly string[]) {
  if ((yield* QUIET_FLAG) || (yield* printsJson)) return;

  for (const line of lines) yield* Console.log(line);
});

export function note(line: string): Effect.Effect<void> {
  return Console.error(line);
}

const canPrompt = Effect.flatMap(Stdio.Stdio, (stdio) => stdio.stdinIsTerminal);

const stdinText = Effect.flatMap(Stdio.Stdio, (stdio) =>
  Stream.mkString(Stream.decodeText(stdio.stdin)),
);

export const readLine = Effect.fnUntraced(function* (prompt: string) {
  if (yield* canPrompt) {
    yield* note(prompt);
    const terminal = yield* Terminal.Terminal;

    return yield* Effect.option(terminal.readLine).pipe(Effect.map(Option.getOrUndefined));
  }

  const piped = yield* Effect.orElseSucceed(stdinText, () => "");

  return piped.split("\n")[0];
});

const CONFIRM_WORDS: ReadonlySet<string> = new Set(["y", "yes"]);

export const confirmOrYes = Effect.fnUntraced(function* (
  question: string,
  yes: boolean,
  declined = "Nothing was deleted.",
) {
  if (yes) return;

  if (!(yield* canPrompt)) {
    return yield* new CommandFailed({
      exit: CLI_EXIT.USAGE,
      message: `${question} Pass --yes to go ahead without a terminal to confirm at.`,
    });
  }

  const answered = yield* readLine(`${question} [y/N]`);

  if (answered !== undefined && CONFIRM_WORDS.has(answered.trim().toLowerCase())) return;

  return yield* new CommandFailed({ exit: CLI_EXIT.REFUSED, message: declined });
});

const TRAILING_NEWLINE = /\r?\n$/u;

const LINE_END_KEYS: ReadonlySet<string> = new Set(["return", "enter"]);

const hiddenLine = (prompt: string) =>
  Effect.scoped(
    Effect.gen(function* () {
      const terminal = yield* Terminal.Terminal;
      const keys = yield* terminal.readInput;
      yield* note(prompt);
      const typed: string[] = [];

      for (;;) {
        const pressed = yield* Effect.option(Queue.take(keys));

        if (Option.isNone(pressed)) return undefined;
        const { input, key } = pressed.value;

        if (LINE_END_KEYS.has(key.name)) return typed.join("");

        if (key.name === "backspace") typed.pop();
        else if (Option.isSome(input) && !key.ctrl && !key.meta) typed.push(input.value);
      }
    }),
  );

export const readSecret = Effect.fnUntraced(function* (prompt: string) {
  const read = (yield* canPrompt)
    ? yield* hiddenLine(prompt)
    : yield* Effect.orElseSucceed(stdinText, () => undefined).pipe(
        Effect.map((piped) => piped?.replace(TRAILING_NEWLINE, "")),
      );

  if (read === undefined || read === "") {
    return yield* new CommandFailed({ exit: CLI_EXIT.USAGE, message: "No value was read." });
  }

  return read;
});

export const readInput = Effect.fnUntraced(function* (source: string) {
  if (source === STDIN_SOURCE) {
    return yield* Effect.mapError(
      stdinText,
      () => new CommandFailed({ exit: CLI_EXIT.USAGE, message: "Could not read stdin." }),
    );
  }

  const fileSystem = yield* FileSystem.FileSystem;

  return yield* Effect.mapError(
    fileSystem.readFileString(source),
    () => new CommandFailed({ exit: CLI_EXIT.USAGE, message: `Could not read ${source}.` }),
  );
});

const COLUMN_GAP = "  ";

const CONTROL_CHARACTER = /\p{Cc}/gu;

const HEX = 16;

const ESCAPE_DIGITS = 4;

function inert(cell: string): string {
  return cell.replace(
    CONTROL_CHARACTER,
    (character) =>
      `\\u${(character.codePointAt(0) ?? 0).toString(HEX).padStart(ESCAPE_DIGITS, "0")}`,
  );
}

export function columns(shown: readonly (readonly string[])[]): string[] {
  const rows = shown.map((row) => row.map(inert));
  const widths: number[] = [];

  for (const row of rows) {
    row.forEach((cell, index) => {
      widths[index] = Math.max(widths[index] ?? 0, cell.length);
    });
  }

  return rows.map((row) =>
    row
      .map((cell, index) => (index === row.length - 1 ? cell : cell.padEnd(widths[index] ?? 0)))
      .join(COLUMN_GAP)
      .trimEnd(),
  );
}
