import githubDarkDefault from "@shikijs/themes/github-dark-default";
import githubLightDefault from "@shikijs/themes/github-light-default";
import { createHighlighterCoreSync, type HighlighterCore, type LanguageInput } from "shiki/core";
import { createJavaScriptRegexEngine } from "shiki/engine/javascript";

interface Grammar {
  readonly names: readonly string[];
  readonly load: LanguageInput;
}

const GRAMMARS: readonly Grammar[] = [
  {
    names: ["bash", "sh", "shell", "shellscript", "zsh"],
    load: () => import("@shikijs/langs/bash"),
  },
  { names: ["c"], load: () => import("@shikijs/langs/c") },
  { names: ["cpp", "c++"], load: () => import("@shikijs/langs/cpp") },
  { names: ["cpp-macro"], load: () => import("@shikijs/langs/cpp-macro") },
  { names: ["css"], load: () => import("@shikijs/langs/css") },
  { names: ["glsl"], load: () => import("@shikijs/langs/glsl") },
  { names: ["go"], load: () => import("@shikijs/langs/go") },
  { names: ["graphql", "gql"], load: () => import("@shikijs/langs/graphql") },
  { names: ["haml"], load: () => import("@shikijs/langs/haml") },
  { names: ["html"], load: () => import("@shikijs/langs/html") },
  { names: ["java"], load: () => import("@shikijs/langs/java") },
  { names: ["javascript", "js", "cjs", "mjs"], load: () => import("@shikijs/langs/javascript") },
  { names: ["json"], load: () => import("@shikijs/langs/json") },
  { names: ["jsx"], load: () => import("@shikijs/langs/jsx") },
  { names: ["kotlin", "kt", "kts"], load: () => import("@shikijs/langs/kotlin") },
  { names: ["lua"], load: () => import("@shikijs/langs/lua") },
  { names: ["markdown", "md"], load: () => import("@shikijs/langs/markdown") },
  { names: ["python", "py"], load: () => import("@shikijs/langs/python") },
  { names: ["regexp", "regex"], load: () => import("@shikijs/langs/regexp") },
  { names: ["ruby", "rb"], load: () => import("@shikijs/langs/ruby") },
  { names: ["rust", "rs"], load: () => import("@shikijs/langs/rust") },
  { names: ["sql"], load: () => import("@shikijs/langs/sql") },
  { names: ["swift"], load: () => import("@shikijs/langs/swift") },
  { names: ["toml"], load: () => import("@shikijs/langs/toml") },
  { names: ["tsx"], load: () => import("@shikijs/langs/tsx") },
  { names: ["typescript", "ts", "cts", "mts"], load: () => import("@shikijs/langs/typescript") },
  { names: ["xml"], load: () => import("@shikijs/langs/xml") },
  { names: ["yaml", "yml"], load: () => import("@shikijs/langs/yaml") },
];

const GRAMMAR_NAMED: ReadonlyMap<string, LanguageInput> = new Map(
  GRAMMARS.flatMap(({ names, load }) => names.map((name) => [name, load] as const)),
);

export interface TaskCodeHighlighter {
  readonly core: HighlighterCore;
  readonly languageNamed: (name: string) => Promise<string | undefined>;
}

export function createTaskCodeHighlighter(): TaskCodeHighlighter {
  const core = createHighlighterCoreSync({
    themes: [githubDarkDefault, githubLightDefault],
    langs: [],
    engine: createJavaScriptRegexEngine(),
  });

  const languageNamed = async (name: string): Promise<string | undefined> => {
    const grammar = GRAMMAR_NAMED.get(name);

    if (grammar === undefined) return undefined;

    if (!core.getLoadedLanguages().includes(name)) await core.loadLanguage(grammar);

    return name;
  };

  return { core, languageNamed };
}
