const NAME = /^[a-z][a-z0-9._:-]{0,31}$/;

const VERB = /^[a-z][a-z:-]{0,23}$/;

const INTERPRETERS: ReadonlySet<string> = new Set(["node", "nodejs", "deno", "tsx", "ts-node"]);

const PYTHON = /^python[0-9.]*$/;

const PACKAGE_MANAGERS: ReadonlySet<string> = new Set(["npm", "pnpm", "yarn", "bun"]);

const RUNNERS: ReadonlySet<string> = new Set(["npx", "pnpx", "bunx", "env"]);

const PASSES_ON: ReadonlySet<string> = new Set(["exec", "dlx", "x"]);

const RUNS_SCRIPT: ReadonlySet<string> = new Set(["run", "run-script"]);

const VALUED_FLAGS: ReadonlySet<string> = new Set([
  "--filter",
  "-F",
  "-C",
  "--dir",
  "--cwd",
  "--prefix",
  "--workspace",
  "workspace",
]);

const NPM_WORKSPACE_FLAG = "-w";

const PRELOAD_FLAGS: ReadonlySet<string> = new Set([
  "-r",
  "--require",
  "--import",
  "--loader",
  "--experimental-loader",
]);

function baseName(path: string): string {
  return path.split("/").filter(Boolean).at(-1) ?? "";
}

function named(word: string | undefined): string | undefined {
  return word !== undefined && NAME.test(word) ? word : undefined;
}

function scriptName(path: string): string | undefined {
  const segments = path.split("/").filter(Boolean);
  const modules = segments.lastIndexOf("node_modules");

  if (modules === -1) return named(baseName(path).replace(/\.[^.]+$/, ""));
  const first = segments[modules + 1];
  const second = segments[modules + 2];

  return named(first === ".bin" || first?.startsWith("@") === true ? second : first);
}

function withSubcommand(name: string | undefined, rest: readonly string[]): string | undefined {
  if (name === undefined) return undefined;
  const subcommand = rest[0] !== undefined && VERB.test(rest[0]) ? rest[0] : undefined;

  return subcommand === undefined ? name : `${name} ${subcommand}`;
}

function interpreted(program: string, rest: readonly string[]): string | undefined {
  const module = rest.indexOf("-m");

  if (PYTHON.test(program) && module !== -1) {
    return withSubcommand(named(rest[module + 1]), rest.slice(module + 2));
  }

  const at = rest.findIndex(
    (word, index) =>
      !word.startsWith("-") && word !== "run" && !PRELOAD_FLAGS.has(rest[index - 1] ?? ""),
  );

  if (at === -1) return program;

  return withSubcommand(scriptName(rest[at] ?? ""), rest.slice(at + 1));
}

function managed(manager: string, rest: readonly string[]): string | undefined {
  for (let at = 0; at < rest.length; at++) {
    const word = rest[at] ?? "";

    if (VALUED_FLAGS.has(word) || (manager === "npm" && word === NPM_WORKSPACE_FLAG)) at++;
    else if (PASSES_ON.has(word)) return labelOf(rest.slice(at + 1));
    else if (!word.startsWith("-") && !RUNS_SCRIPT.has(word)) {
      if (manager === "bun" && word.includes(".")) return interpreted(manager, rest.slice(at));

      return VERB.test(word) ? `${manager} ${word}` : manager;
    }
  }

  return manager;
}

function isCommand(word: string): boolean {
  return !word.startsWith("-") && !word.includes("=");
}

export function labelOf(argv: readonly string[]): string | undefined {
  const words = argv.length === 1 ? (argv[0] ?? "").trim().split(/\s+/) : argv;
  const [first, ...rest] = words;

  if (first === undefined || first === "") return undefined;
  const program = baseName(first);

  if (RUNNERS.has(program)) {
    const command = rest.findIndex(isCommand);

    return command === -1 ? undefined : labelOf(rest.slice(command));
  }

  if (PACKAGE_MANAGERS.has(program)) return managed(program, rest);

  if (INTERPRETERS.has(program) || PYTHON.test(program)) return interpreted(program, rest);

  return withSubcommand(named(program), rest);
}
