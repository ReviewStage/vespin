/**
 * gemini-permissions.ts -- how a Gemini launch answers each tool call `agy` asks it about (ACP's `session/request_permission`), in one place: allowed at once, asked of the member, or refused.
 *
 * `agy acp` takes no permission rules of its own (its settings' allow and
 * deny rules are ignored over ACP, as STAG-7965 found), and the runner
 * never hands it `--dangerously-skip-permissions`, so every shell command,
 * every write or edit, every MCP call, and every read outside the checkout
 * reaches the runner as a request, with the whole command line or the
 * absolute paths. Every mode is the runner answering them here:
 *
 * - Full access allows every call.
 * - Ask for approval allows what only reads (a read, a search, a fetch,
 *   a thought), every call to an MCP server the launch handed `agy`, ours
 *   and each integration's, as Claude Code's Ask runs them unasked
 *   (`CLAUDE_CODE_UNASKED_TOOLS`), a command whose words begin with one the
 *   member always allows (`allowedCommands`), and a call the member
 *   allowed for the agent earlier in the launch; it asks the member the rest.
 * - Auto allows what Ask allows and, beside it, a write, edit, delete, or
 *   move that touches the checkout alone; it asks the member the rest.
 *
 * Every mode, Full access among them, refuses a shell command whose words
 * name `agy`'s folder (`~/.gemini`, `$HOME/.gemini`, its absolute path) or
 * its login's file, since `agy`'s shell runs as the user that can read that
 * login. `agy`'s own file tools already refuse the folder. Note that this is
 * matching words, which a command can dodge (`cd ~ && cat .gem?ni/…`): a best
 * effort beside the file's 0600 mode and the instructions' line, not a wall.
 *
 * Note that `agy` offers only an answer for this call (`allow_once`,
 * `reject_once`), so an Always allow is kept by the launch itself, and that
 * a refusal ends `agy`'s whole turn, the model never reading why.
 * `permissionAnswer` is the one place a rule is added, a refusal among them.
 */

import { lstatSync, realpathSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";
import { Predicate, Schema } from "effect";
import { PERMISSION_MODE, type PermissionMode } from "./protocol.js";

/** What the launch does with one call `agy` asked about. */
export const PERMISSION_ANSWER = {
  /** Allowed at once, the member never asked. */
  ALLOW: "allow",
  /** Held for the member's answer (`approvals.ts`). */
  ASK: "ask",
  /** Refused at once, the member never asked, which ends `agy`'s turn. */
  REFUSE: "refuse",
} as const;

export type PermissionAnswer = (typeof PERMISSION_ANSWER)[keyof typeof PERMISSION_ANSWER];

/** ACP's kinds of tool call, as `agy` names a call's `kind`. */
const TOOL_KIND = {
  READ: "read",
  EDIT: "edit",
  DELETE: "delete",
  MOVE: "move",
  SEARCH: "search",
  EXECUTE: "execute",
  THINK: "think",
  FETCH: "fetch",
  OTHER: "other",
} as const;

/** The kinds that only read, which a mode that asks runs unasked. */
const READING_KINDS: ReadonlySet<string> = new Set([
  TOOL_KIND.READ,
  TOOL_KIND.SEARCH,
  TOOL_KIND.THINK,
  TOOL_KIND.FETCH,
]);

/** The kinds that change files, which Auto runs unasked where they touch the checkout alone. */
const FILE_KINDS: ReadonlySet<string> = new Set([TOOL_KIND.EDIT, TOOL_KIND.DELETE, TOOL_KIND.MOVE]);

/** What leads the name `agy` gives an MCP server's tool, before `<server>_<tool>`. */
const MCP_TOOL_PREFIX = "mcp_";

/** What leads the title of a call `agy` names by its tool alone (`Run mcp_team_post_thread`). */
const RUN_TITLE_PREFIX = "Run ";

/** Characters that make a command line more than one command, or more than its words, so no prefix rule allows it. */
const SHELL_SYNTAX = /[;&|<>`$(){}\\\n\r]/u;

/** The folder `agy` keeps its login in, under its home, and the login's file within it. */
export const AGY_LOGIN = { FOLDER: ".gemini", FILE: "antigravity-oauth-token" } as const;

/** The ways a command line names the home, which lead `agy`'s folder in a command that reads it; `{HOME}` is the tail of `${HOME}`. */
const HOME_SPELLINGS = ["~", "$HOME", "{HOME}"] as const;

/** The call `agy` asks about, as its request names it: what a rule reads. */
export const AgyToolCallSchema = Schema.Struct({
  toolCallId: Schema.String,
  name: Schema.optionalKey(Schema.String),
  kind: Schema.optionalKey(Schema.String),
  title: Schema.optionalKey(Schema.String),
  locations: Schema.optionalKey(Schema.Array(Schema.Struct({ path: Schema.String }))),
  rawInput: Schema.optionalKey(Schema.Record(Schema.String, Schema.Json)),
});

export type AgyToolCall = typeof AgyToolCallSchema.Type;

/**
 * What the launch's rules read beside the call: its mode, its checkout, the
 * home `agy` runs in, the
 * MCP servers it handed `agy` by name, the commands the member always
 * allows by their first words, and the calls the member allowed for the
 * agent in this launch, by kind then by what each names (`subjectOf`).
 */
export interface PermissionRules {
  readonly mode: PermissionMode;
  readonly cwd: string;
  readonly home: string;
  readonly servers: readonly string[];
  readonly allowedCommands: readonly (readonly string[])[];
  readonly allowedForAgent: ReadonlyMap<string, ReadonlySet<string>>;
}

/** The command line a shell call runs, where it names one. */
function commandLineOf(call: AgyToolCall): string | undefined {
  const line = call.rawInput?.CommandLine;

  return Predicate.isString(line) ? line : undefined;
}

/** The call's kind, `other` where `agy` named none: the kind a rule and an Always allow read it by. */
export function kindOf(call: AgyToolCall): string {
  return call.kind ?? TOOL_KIND.OTHER;
}

/** What a call names, which an Always allow keeps it by: its command line, or else its title, or else its tool's name. */
export function subjectOf(call: AgyToolCall): string {
  return commandLineOf(call) ?? call.title ?? call.name ?? call.toolCallId;
}

/** The tool's name, as `agy` names it on the call or in its title. */
function toolNameOf(call: AgyToolCall): string | undefined {
  if (call.name !== undefined) return call.name;

  return call.title?.startsWith(RUN_TITLE_PREFIX)
    ? call.title.slice(RUN_TITLE_PREFIX.length)
    : undefined;
}

/** Whether the call is one of a server the launch handed `agy`, by the name `agy` gives its tools (`mcp_<server>_<tool>`), a hyphen in a server's name read either way. */
function callsOurServer(call: AgyToolCall, servers: readonly string[]): boolean {
  const tool = toolNameOf(call);

  if (tool === undefined || !tool.startsWith(MCP_TOOL_PREFIX)) return false;

  return servers.some((server) =>
    [server, server.replaceAll("-", "_")].some((name) =>
      tool.startsWith(`${MCP_TOOL_PREFIX}${name}_`),
    ),
  );
}

/** Whether a command line is one command whose words begin with a prefix the member always allows. */
function commandAllowed(line: string, allowed: readonly (readonly string[])[]): boolean {
  if (SHELL_SYNTAX.test(line)) return false;
  const words = line.trim().split(/\s+/u);

  return allowed.some(
    (prefix) => prefix.length > 0 && prefix.every((word, index) => words[index] === word),
  );
}

/**
 * A path as the filesystem would follow it: its nearest part that exists,
 * every link in it followed, and the parts past it as named; none where
 * that part is a link that leads nowhere, whose write would land wherever
 * it points.
 */
function followed(path: string): string | undefined {
  const rest: string[] = [];
  let existing = resolve(path);

  // Note that a path the filesystem refuses to read, as one through a file, reads as outside, so its call is asked about rather than failed.
  try {
    while (lstatSync(existing, { throwIfNoEntry: false }) === undefined) {
      const parent = dirname(existing);

      if (parent === existing) break;
      rest.unshift(basename(existing));
      existing = parent;
    }

    return join(realpathSync(existing), ...rest);
  } catch {
    return undefined;
  }
}

/** Whether a path is the checkout or inside it, as the filesystem would follow each, so a link out of the checkout is not inside it. */
function insideCheckout(path: string, cwd: string): boolean {
  const checkout = followed(cwd);
  const target = followed(resolve(cwd, path));

  if (checkout === undefined || target === undefined) return false;
  const within = relative(checkout, target);

  return within === "" || (!within.startsWith("..") && !isAbsolute(within));
}

/** Whether the call names files, every one of them in the checkout. */
function touchesCheckoutAlone(call: AgyToolCall, cwd: string): boolean {
  const paths = (call.locations ?? []).map((location) => location.path);

  return paths.length > 0 && paths.every((path) => insideCheckout(path, cwd));
}

/** Whether a command line names `agy`'s folder, however it spells the home, or its login's file. */
function namesAgyLogin(line: string, home: string): boolean {
  const folders = [...HOME_SPELLINGS, resolve(home)].map((root) => `${root}/${AGY_LOGIN.FOLDER}`);

  return [...folders, AGY_LOGIN.FILE].some((name) => line.includes(name));
}

/** Whether a mode that asks runs the call unasked. */
function unasked(call: AgyToolCall, rules: PermissionRules): boolean {
  const kind = kindOf(call);

  if (READING_KINDS.has(kind)) return true;

  if (callsOurServer(call, rules.servers)) return true;

  if (rules.allowedForAgent.get(kind)?.has(subjectOf(call)) === true) return true;
  const line = commandLineOf(call);

  if (kind === TOOL_KIND.EXECUTE && line !== undefined) {
    return commandAllowed(line, rules.allowedCommands);
  }

  return rules.mode === PERMISSION_MODE.AUTO && FILE_KINDS.has(kind)
    ? touchesCheckoutAlone(call, rules.cwd)
    : false;
}

/** What the launch does with a call `agy` asked about, as its mode and rules say. */
export function permissionAnswer(call: AgyToolCall, rules: PermissionRules): PermissionAnswer {
  const line = commandLineOf(call);

  if (line !== undefined && namesAgyLogin(line, rules.home)) return PERMISSION_ANSWER.REFUSE;

  if (rules.mode === PERMISSION_MODE.FULL_ACCESS) return PERMISSION_ANSWER.ALLOW;

  return unasked(call, rules) ? PERMISSION_ANSWER.ALLOW : PERMISSION_ANSWER.ASK;
}
