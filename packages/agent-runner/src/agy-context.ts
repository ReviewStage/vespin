import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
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

const RULES_FOLDER = join(AGY_FOLDER.CONFIG, "rules");

const HOOKS_FILE = join(AGY_FOLDER.CONFIG, "hooks.json");

const RULE_PREFIX = "vespin-";

const OVERFLOW_RULE = /^vespin-(?:AGENTS|GEMINI)\.md-\d+\.md$/u;

const HOOK_NAME = { CONTEXT: "vespin-agents-md", SCHEDULE: "vespin-schedule" } as const;

const OUR_HOOKS: ReadonlySet<string> = new Set(Object.values(HOOK_NAME));

const STATE_FOLDER = join(AGY_FOLDER.IN_HOME, "vespin-agents-md");

const FOLDERS_FILE = "folders";

const CLAIM = { LOADED: "loaded", PENDING: "pending" } as const;

const TOUCHING_TOOLS = "^(read_file|edit_file|write_file)$";

const SCHEDULE_TOOL = "^schedule$";

const SCHEDULE_DENIED = {
  decision: "deny",
  reason:
    "The schedule tool is off here: its timers hold the turn open and end with it. Use the save_automation MCP tool for recurring work, or the schedule_wakeup MCP tool to wake once later, then end your turn.",
} as const;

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

function checkoutFileOf(cwd: string, file: string): string | undefined {
  try {
    const checkout = realpathSync(cwd);
    const path = realpathSync(join(cwd, file));
    const inside = relative(checkout, path);

    if (inside === "" || inside.startsWith(`..${sep}`) || isAbsolute(inside)) return undefined;

    return statSync(path).isFile() ? path : undefined;
  } catch {
    return undefined;
  }
}

function textOf(cwd: string, file: string): string | undefined {
  const path = checkoutFileOf(cwd, file);

  return path === undefined ? undefined : readFileSync(path, "utf8");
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
    const path = join(folder, name);

    if (OVERFLOW_RULE.test(name) && lstatSync(path).isFile()) rmSync(path, { force: true });
  }

  for (const name of CONTEXT_FILES) {
    overflowRulesOf(name, textOf(cwd, name) ?? "").forEach((rule, index) => {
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
  const run = [relay.command, relay.script, AGY_CONTEXT_HOOK_ARG, cwd, home].map(quoted).join(" ");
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

const SCHEDULE_HOOKS = {
  PreToolUse: [
    {
      matcher: SCHEDULE_TOOL,
      hooks: [
        { type: "command", command: `printf '%s' ${quoted(JSON.stringify(SCHEDULE_DENIED))}` },
      ],
    },
  ],
} as const;

function writeHooks(home: string, cwd: string, relay: RelayCommand): void {
  const path = join(home, HOOKS_FILE);
  const nested = nestedFoldersOf(cwd);
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });

  const standing = existsSync(path)
    ? (Option.getOrUndefined(decodeHooks(readFileSync(path, "utf8"))) ?? {})
    : {};

  const kept = Object.fromEntries(
    Object.entries(standing).filter(([name]) => !OUR_HOOKS.has(name)),
  );

  const ours = {
    [HOOK_NAME.SCHEDULE]: SCHEDULE_HOOKS,
    ...(nested.length === 0 ? undefined : { [HOOK_NAME.CONTEXT]: hooksOf(home, cwd, relay) }),
  };

  const state = join(home, STATE_FOLDER);
  mkdirSync(state, { recursive: true, mode: 0o700 });
  writeFileSync(join(state, FOLDERS_FILE), nested.map((folder) => `${folder}/\n`).join(""), {
    mode: 0o600,
  });
  writeFileSync(path, `${JSON.stringify({ ...kept, ...ours }, null, 2)}\n`, { mode: 0o600 });
}

function markerOf(folder: string, file: string): string {
  return join(folder, createHash("sha256").update(file).digest("hex"));
}

function claimed(folder: string, file: string): boolean {
  mkdirSync(folder, { recursive: true, mode: 0o700 });

  try {
    writeFileSync(markerOf(folder, file), file, { flag: "wx", mode: 0o600 });

    return true;
  } catch (cause) {
    if (cause instanceof Error && "code" in cause && cause.code === "EEXIST") return false;
    throw cause;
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
        !existsSync(markerOf(join(conversation, CLAIM.LOADED), file)) &&
        checkoutFileOf(cwd, file) !== undefined &&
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
    .map((entry) => readFileSync(join(folder, entry), "utf8"))
    .sort(
      (one, other) => one.split(sep).length - other.split(sep).length || one.localeCompare(other),
    );

  for (const entry of entries) rmSync(join(folder, entry), { force: true });

  const sections = files.flatMap((file) => {
    const text = textOf(cwd, file);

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
