import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { Option, Schema } from "effect";
import { quoted } from "./agy-install.js";
import type { RelayCommand } from "./agy-mcp.js";
import { AGY_FOLDER } from "./pins.js";

export const AGY_CONTEXT_HOOK_ARG = "agents-md-hook";

const CONTEXT_FILES = ["AGENTS.md", "GEMINI.md"] as const;

const AGY_RULE_BYTES = 24_000;

const AGY_CONFIG = join(".gemini", "config");

const RULES_FOLDER = join(AGY_CONFIG, "rules");

const HOOKS_FILE = join(AGY_CONFIG, "hooks.json");

const RULE_PREFIX = "vespin-";

const HOOK_NAME = "vespin-agents-md";

const STATE_FOLDER = join(AGY_FOLDER.IN_HOME, "vespin-agents-md");

const FOLDERS_FILE = "folders";

const CLAIM = { LOADED: "loaded", PENDING: "pending" } as const;

const TOUCHING_TOOLS = "^(read_file|edit_file|write_file)$";

const HOOK_EVENT = { AFTER_TOOL: "PostToolUse", BEFORE_MODEL: "PreInvocation" } as const;

const NOTHING = "{}";

const CONVERSATION_ID = /^[\w-]+$/u;

const LISTED_BYTES = 64 * 1024 * 1024;

const HookInputSchema = Schema.Struct({
  hookEventName: Schema.String,
  conversationId: Schema.String,
  toolCall: Schema.optionalKey(
    Schema.Struct({
      args: Schema.optionalKey(Schema.Struct({ Path: Schema.optionalKey(Schema.String) })),
    }),
  ),
});

const decodeHookInput = Schema.decodeUnknownOption(Schema.fromJsonString(HookInputSchema));

const decodeHooks = Schema.decodeUnknownOption(
  Schema.fromJsonString(Schema.Record(Schema.String, Schema.Unknown)),
);

function textOf(path: string): string | undefined {
  try {
    return statSync(path).isFile() ? readFileSync(path, "utf8") : undefined;
  } catch {
    return undefined;
  }
}

function linesPastCut(text: string) {
  const lines = text.split(/(?<=\n)/u);
  let bytes = 0;
  let kept = 0;

  while (kept < lines.length && bytes + Buffer.byteLength(lines[kept] ?? "") <= AGY_RULE_BYTES) {
    bytes += Buffer.byteLength(lines[kept] ?? "");
    kept += 1;
  }

  return kept === lines.length ? undefined : { firstLine: kept + 1, lines: lines.slice(kept) };
}

function overflowRule(name: string, firstLine: number, body: string): string {
  return `---\ntrigger: always_on\n---\nThe rest of ${name}, which was cut where it passed ${AGY_RULE_BYTES} bytes, from its line ${firstLine}:\n\n${body}`;
}

function overflowRulesOf(name: string, text: string): readonly string[] {
  const past = linesPastCut(text);

  if (past === undefined) return [];
  const rules: string[] = [];
  let firstLine = past.firstLine;
  let body = "";

  past.lines.forEach((line, index) => {
    if (
      body !== "" &&
      Buffer.byteLength(overflowRule(name, firstLine, body + line)) > AGY_RULE_BYTES
    ) {
      rules.push(overflowRule(name, firstLine, body));
      firstLine = past.firstLine + index;
      body = "";
    }

    body += line;
  });

  return [...rules, overflowRule(name, firstLine, body)];
}

function writeOverflowRules(home: string, cwd: string): void {
  const folder = join(home, RULES_FOLDER);
  mkdirSync(folder, { recursive: true, mode: 0o700 });

  for (const name of readdirSync(folder)) {
    if (name.startsWith(RULE_PREFIX)) rmSync(join(folder, name), { force: true });
  }

  for (const name of CONTEXT_FILES) {
    overflowRulesOf(name, textOf(join(cwd, name)) ?? "").forEach((rule, index) => {
      writeFileSync(join(folder, `${RULE_PREFIX}${name}-${index + 1}.md`), rule, { mode: 0o600 });
    });
  }
}

function nestedFoldersOf(cwd: string): readonly string[] {
  try {
    const listed = execFileSync(
      "git",
      [
        "ls-files",
        "-z",
        "--cached",
        "--others",
        "--exclude-standard",
        "--",
        ...CONTEXT_FILES.map((name) => `:(glob)**/${name}`),
      ],
      { cwd, encoding: "utf8", maxBuffer: LISTED_BYTES, stdio: ["ignore", "pipe", "ignore"] },
    );

    const nested = listed.split("\0").filter((path) => path.includes("/"));

    return [...new Set(nested.map((path) => join(cwd, dirname(path))))];
  } catch {
    return [cwd];
  }
}

function hooksOf(home: string, cwd: string, relay: RelayCommand) {
  const state = join(home, STATE_FOLDER);
  const run = [relay.command, relay.script, AGY_CONTEXT_HOOK_ARG, cwd].map(quoted).join(" ");
  const folders = quoted(join(state, FOLDERS_FILE));

  return {
    PostToolUse: [
      {
        matcher: TOUCHING_TOOLS,
        hooks: [
          {
            type: "command",
            command: `input=$(cat); if printf '%s' "$input" | grep -qF -f ${folders}; then printf '%s' "$input" | ${run}; else echo '${NOTHING}'; fi`,
          },
        ],
      },
    ],
    PreInvocation: [
      {
        type: "command",
        command: `set -- ${quoted(state)}/*/${CLAIM.PENDING}/*; if [ -e "$1" ]; then exec ${run}; else echo '${NOTHING}'; fi`,
      },
    ],
  };
}

function writeHooks(home: string, cwd: string, relay: RelayCommand): void {
  const path = join(home, HOOKS_FILE);
  const nested = nestedFoldersOf(cwd);
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });

  const standing = existsSync(path)
    ? (Option.getOrUndefined(decodeHooks(readFileSync(path, "utf8"))) ?? {})
    : {};

  const kept = Object.fromEntries(Object.entries(standing).filter(([name]) => name !== HOOK_NAME));
  const ours = nested.length === 0 ? {} : { [HOOK_NAME]: hooksOf(home, cwd, relay) };
  const state = join(home, STATE_FOLDER);
  mkdirSync(state, { recursive: true, mode: 0o700 });
  writeFileSync(join(state, FOLDERS_FILE), nested.map((folder) => `${folder}/\n`).join(""), {
    mode: 0o600,
  });
  writeFileSync(path, `${JSON.stringify({ ...kept, ...ours }, null, 2)}\n`, { mode: 0o600 });
}

function claimed(folder: string, file: string): boolean {
  mkdirSync(folder, { recursive: true, mode: 0o700 });

  try {
    writeFileSync(join(folder, encodeURIComponent(file)), "", { flag: "wx", mode: 0o600 });

    return true;
  } catch {
    return false;
  }
}

function claimContextFiles(conversation: string, cwd: string, path: string | undefined): void {
  if (path === undefined) return;
  const folder = relative(cwd, dirname(resolve(cwd, path)));

  if (folder === "" || folder === ".." || folder.startsWith(`..${sep}`) || isAbsolute(folder)) {
    return;
  }

  const parts = folder.split(sep);

  for (const depth of parts.keys()) {
    for (const name of CONTEXT_FILES) {
      const file = join(...parts.slice(0, depth + 1), name);

      if (
        textOf(join(cwd, file)) !== undefined &&
        claimed(join(conversation, CLAIM.LOADED), file)
      ) {
        claimed(join(conversation, CLAIM.PENDING), file);
      }
    }
  }
}

function sectionOf(file: string, text: string): string {
  return `Contents of ${file}, the instructions for work under ${dirname(file)}${sep}:\n\n${text}`;
}

function injectionOf(conversation: string, cwd: string): string {
  const folder = join(conversation, CLAIM.PENDING);
  const entries = existsSync(folder) ? readdirSync(folder) : [];

  const files = entries
    .map((entry) => decodeURIComponent(entry))
    .sort(
      (one, other) => one.split(sep).length - other.split(sep).length || one.localeCompare(other),
    );

  for (const entry of entries) rmSync(join(folder, entry), { force: true });

  const sections = files.flatMap((file) => {
    const text = textOf(join(cwd, file));

    return text === undefined ? [] : [sectionOf(file, text)];
  });

  return sections.length === 0
    ? NOTHING
    : JSON.stringify({
        injectSteps: [{ systemMessage: { systemMessage: sections.join("\n\n") } }],
      });
}

export function writeAgyContext(home: string, cwd: string, relay: RelayCommand): void {
  writeOverflowRules(home, cwd);
  writeHooks(home, cwd, relay);
}

export function answerAgyContextHook(home: string, cwd: string, input: string): string {
  const heard = Option.getOrUndefined(decodeHookInput(input));

  if (home === "" || heard === undefined || !CONVERSATION_ID.test(heard.conversationId)) {
    return NOTHING;
  }

  const conversation = join(home, STATE_FOLDER, heard.conversationId);

  try {
    if (heard.hookEventName === HOOK_EVENT.BEFORE_MODEL) return injectionOf(conversation, cwd);

    if (heard.hookEventName === HOOK_EVENT.AFTER_TOOL) {
      claimContextFiles(conversation, cwd, heard.toolCall?.args?.Path);
    }

    return NOTHING;
  } catch {
    return NOTHING;
  }
}
