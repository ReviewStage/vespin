import type { CodeToken } from "@repo/features/code-lines";
import { catchAllButInterrupt } from "@repo/runtime/effect";
import { type Cause, Clock, Duration, Effect } from "effect";
import type { TaskCodeHighlighter } from "./task-code-highlighter.js";
import { plainCodeLines } from "./task-code-remote.js";

const THEME = { DARK: "github-dark-default", LIGHT: "github-light-default" } as const;

const LOAD_RETRY_AFTER = Duration.minutes(1);

type SharedHighlighter = Effect.Effect<TaskCodeHighlighter | undefined>;

function sharedHighlighterOf(
  load: Effect.Effect<TaskCodeHighlighter, Cause.UnknownError>,
): SharedHighlighter {
  let highlighter: TaskCodeHighlighter | undefined;
  let failedAt: number | undefined;

  return Effect.suspend(() => {
    if (highlighter !== undefined) return Effect.succeed(highlighter);

    return Effect.flatMap(Clock.currentTimeMillis, (now) =>
      failedAt !== undefined && now - failedAt < Duration.toMillis(LOAD_RETRY_AFTER)
        ? Effect.succeed(undefined)
        : catchAllButInterrupt(
            Effect.tap(load, (built) =>
              Effect.sync(() => {
                highlighter = built;
                failedAt = undefined;
              }),
            ),
            (cause) =>
              Effect.as(
                Effect.andThen(
                  Effect.sync(() => {
                    failedAt = now;
                  }),
                  Effect.logWarning(
                    "Code is drawn plain: the highlighter could not be loaded",
                    cause,
                  ),
                ),
                undefined,
              ),
          ),
    );
  });
}

function runColor(color: string | undefined, foreground: string): string | undefined {
  const lower = color?.toLowerCase();

  return lower === foreground ? undefined : lower;
}

function compactLine(
  tokens: readonly { content: string; variants: Record<string, { color?: string | undefined }> }[],
  foreground: { readonly dark: string; readonly light: string },
): CodeToken[] {
  const line: CodeToken[] = [];

  for (const token of tokens) {
    const color = runColor(token.variants[THEME.DARK]?.color, foreground.dark);
    const lightColor = runColor(token.variants[THEME.LIGHT]?.color, foreground.light);
    const last = line.at(-1);
    const merged = last !== undefined && last.color === color && last.lightColor === lightColor;

    if (merged) line.pop();
    let run: CodeToken = { text: merged ? last.text + token.content : token.content };

    if (color !== undefined) run = { ...run, color };

    if (lightColor !== undefined) run = { ...run, lightColor };
    line.push(run);
  }

  return line;
}

function coloredLines(
  { core }: TaskCodeHighlighter,
  language: string,
  code: string,
): CodeToken[][] {
  const foreground = {
    dark: core.getTheme(THEME.DARK).fg.toLowerCase(),
    light: core.getTheme(THEME.LIGHT).fg.toLowerCase(),
  };

  return core
    .codeToTokensWithThemes(code, {
      lang: language,
      themes: { [THEME.DARK]: THEME.DARK, [THEME.LIGHT]: THEME.LIGHT },
    })
    .map((line) => compactLine(line, foreground));
}

const sharedHighlighter = sharedHighlighterOf(
  Effect.map(
    Effect.tryPromise(() => import("./task-code-highlighter.js")),
    (module) => module.createTaskCodeHighlighter(),
  ),
);

function languageNamed(
  highlighter: TaskCodeHighlighter,
  name: string,
): Effect.Effect<string | undefined> {
  return catchAllButInterrupt(
    Effect.tryPromise(() => highlighter.languageNamed(name)),
    (cause) =>
      Effect.as(
        Effect.logWarning("Code is drawn plain: its grammar could not be loaded", cause),
        undefined,
      ),
  );
}

export function highlightSnippet(language: string, code: string): Effect.Effect<CodeToken[][]> {
  return Effect.gen(function* () {
    const highlighter = yield* sharedHighlighter;

    if (highlighter === undefined) return plainCodeLines(code);
    const named = yield* languageNamed(highlighter, language.toLowerCase());

    return named === undefined ? plainCodeLines(code) : coloredLines(highlighter, named, code);
  });
}
