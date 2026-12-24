import { parseMcpToolName } from "@repo/agent-runner/protocol";
import { isRecord, isWireArray, isWireNumber, isWireString, type WireValue } from "@repo/wire";
import { Option, Predicate, Schema } from "effect";
import {
  AGENT_TOOL,
  type AgentTool,
  CLAUDE_CODE_TOOL,
  CODEX_TOOL,
  CONNECTION_TOOL,
  EVE_TOOL,
  RETIRED_TOOL,
} from "./agent-tools.js";
import { AGENT_TODO_STATUS, type AgentTodos, agentTodosInputSchema } from "./agent-wire.js";
import { fileRefText, shortCommit } from "./code-ref-words.js";
import { descriptionAttachmentOf } from "./description-attachment-link.js";
import type { DescriptionAgentEdit } from "./description-notes.js";
import { askHeadWords } from "./inbox-ask-words.js";
import { inboxAttachmentOf } from "./inbox-attachment-link.js";
import {
  INBOX_ASK,
  INBOX_BLOCK,
  INBOX_FIELD,
  INBOX_RESPONSE,
  type InboxAskRead,
  type InboxPost,
  type InboxPostBlock,
  type InboxThreadPostRead,
  inboxPostInputSchema,
  inboxThreadPostReadSchema,
  recommendedLabels,
  SETUP_WORDS,
  setupChangeSchema,
} from "./inbox-wire.js";
import {
  INTEGRATION_NAME,
  type IntegrationProvider,
  type IntegrationRemoteCall,
  integrationConnectionOf,
  integrationOfRemoteTool,
  integrationRemoteCallSchema,
} from "./integration-wire.js";
import { commentPlace, LINK_DESTINATION, type LinkDestination, linkOf } from "./link-grammar.js";
import {
  COMPUTER_PERMISSION,
  type ComputerPermission,
  computerPermissionsNamed,
  MACHINE_REFUSAL,
  MACHINE_UNREACHED,
  type MachineUnreached,
  machineRefusalSchema,
} from "./machine-command-wire.js";
import type { MentionHolder } from "./mention-holder.js";
import type { ModelChoice } from "./models-wire.js";
import { cardTitle, storedTitle } from "./plain-words.js";
import { skillWord } from "./skill-word.js";
import { emojiNameOf } from "./slack-emoji.js";
import { TOOL_BLOCK, type ToolBlock } from "./tool-call-block.js";
import {
  browserCallWords,
  CALL_KIND,
  type CallKind,
  commandDescription,
  computerCallWords,
  computerNotRunWords,
  MACHINE_NOT_RUN_WORDS,
  moreFiles,
  pageName,
} from "./turn-rows.js";
import { countWords, TERM } from "./words.js";

interface CallBase {
  readonly subject: string;
  readonly input: ToolBlock;
  readonly output: ToolBlock | undefined;
}

interface DescribedCallView extends CallBase {
  readonly kind: typeof CALL_KIND.COMMAND | typeof CALL_KIND.SEARCH;
  readonly description: string | undefined;
}

interface MachineCallBase extends CallBase {
  readonly description: string | undefined;
  readonly machine: CallMachine | undefined;
  readonly namedMachine: string | undefined;
  readonly notRun: MachineNotRun | undefined;
}

interface MachineCommandView extends MachineCallBase {
  readonly kind: typeof CALL_KIND.MACHINE_COMMAND;
}

interface ComputerCallView extends MachineCallBase {
  readonly kind: typeof CALL_KIND.COMPUTER;
  readonly appIcon: string | undefined;
}

type SetupCallKind =
  | typeof CALL_KIND.READ_SANDBOX_SETUP
  | typeof CALL_KIND.EDIT_SANDBOX_SETUP
  | typeof CALL_KIND.EDIT_RUN_ACTION;

interface RefusableCallView extends CallBase {
  readonly kind:
    | typeof CALL_KIND.BROWSER
    | typeof CALL_KIND.OPEN_PULL_REQUEST
    | typeof CALL_KIND.PULL_REQUEST_EVIDENCE
    | typeof CALL_KIND.SLACK_MESSAGE
    | SetupCallKind;
  readonly description: string | undefined;
  readonly refused: boolean;
}

interface FileCallView extends CallBase {
  readonly kind: typeof CALL_KIND.READ_FILE | typeof CALL_KIND.WRITE_FILE | typeof CALL_KIND.EDIT;
  readonly files: readonly string[];
}

interface WebPageCallView extends CallBase {
  readonly kind: typeof CALL_KIND.WEB_PAGE;
  readonly page: string;
}

interface IntegrationCallView extends CallBase {
  readonly kind: typeof CALL_KIND.MCP_TOOL | typeof CALL_KIND.SEARCH_TOOLS;
  readonly provider: IntegrationProvider | undefined;
  readonly server: string | undefined;
  readonly account: string | undefined;
  readonly connection: string | undefined;
}

interface ReactionCallView extends CallBase {
  readonly kind:
    | typeof CALL_KIND.SLACK_REACT
    | typeof CALL_KIND.CHAT_REACT
    | typeof CALL_KIND.AGENT_REACT;
  readonly reaction: string | undefined;
}

type KeyedCallView =
  | DescribedCallView
  | MachineCommandView
  | ComputerCallView
  | RefusableCallView
  | FileCallView
  | WebPageCallView
  | IntegrationCallView
  | ReactionCallView;

interface PlainCallView extends CallBase {
  readonly kind: Exclude<CallKind, KeyedCallView["kind"]>;
}

export type ToolCallView = KeyedCallView | PlainCallView;

export function callDescription(view: ToolCallView): string | undefined {
  return "description" in view ? view.description : undefined;
}

export function spelledCallView(kind: CallKind, said: CallBase): ToolCallView {
  switch (kind) {
    case CALL_KIND.COMMAND:
    case CALL_KIND.SEARCH:
      return { ...said, kind, description: undefined };
    case CALL_KIND.MACHINE_COMMAND:
      return {
        ...said,
        kind,
        description: undefined,
        machine: undefined,
        namedMachine: undefined,
        notRun: undefined,
      };
    case CALL_KIND.COMPUTER:
      return {
        ...said,
        kind,
        description: undefined,
        machine: undefined,
        namedMachine: undefined,
        notRun: undefined,
        appIcon: undefined,
      };
    case CALL_KIND.BROWSER:
    case CALL_KIND.OPEN_PULL_REQUEST:
    case CALL_KIND.PULL_REQUEST_EVIDENCE:
    case CALL_KIND.SLACK_MESSAGE:
    case CALL_KIND.READ_SANDBOX_SETUP:
    case CALL_KIND.EDIT_SANDBOX_SETUP:
    case CALL_KIND.EDIT_RUN_ACTION:
      return { ...said, kind, description: undefined, refused: false };
    case CALL_KIND.READ_FILE:
    case CALL_KIND.WRITE_FILE:
    case CALL_KIND.EDIT:
      return { ...said, kind, files: [] };
    case CALL_KIND.WEB_PAGE:
      return { ...said, kind, page: "" };
    case CALL_KIND.MCP_TOOL:
    case CALL_KIND.SEARCH_TOOLS:
      return {
        ...said,
        kind,
        provider: undefined,
        server: undefined,
        account: undefined,
        connection: undefined,
      };
    case CALL_KIND.SLACK_REACT:
    case CALL_KIND.CHAT_REACT:
    case CALL_KIND.AGENT_REACT:
      return { ...said, kind, reaction: undefined };
    default:
      return { ...said, kind };
  }
}

const ESCAPE = String.fromCharCode(27);

const ANSI_SEQUENCE = new RegExp(
  `${ESCAPE}(?:\\[[0-9;?]*[ -/]*[@-~]|\\][^${String.fromCharCode(7)}${ESCAPE}]*(?:${String.fromCharCode(7)}|${ESCAPE}\\\\))`,
  "gu",
);

function stripAnsi(text: string): string {
  return text.replace(ANSI_SEQUENCE, "");
}

const PATCH_FILE_HEADER = /^\*\*\* (?:Add|Update|Delete) File: (.+)$/u;

const PATCH_MOVE_HEADER = /^\*\*\* Move to: (.+)$/u;

interface PatchFile {
  readonly path: string;
  readonly added: number;
  readonly removed: number;
}

function patchFiles(patchText: string): readonly PatchFile[] {
  const files: { path: string; added: number; removed: number }[] = [];

  for (const raw of patchText.split("\n")) {
    const line = raw.trimEnd();
    const moved = PATCH_MOVE_HEADER.exec(line)?.[1];
    const last = files.at(-1);

    if (moved !== undefined && last !== undefined) last.path = moved;
    const named = PATCH_FILE_HEADER.exec(line)?.[1];

    if (named !== undefined) {
      files.push({ path: named, added: 0, removed: 0 });
      continue;
    }

    if (last === undefined || line.startsWith("***")) continue;

    if (line.startsWith("+")) last.added += 1;
    else if (line.startsWith("-")) last.removed += 1;
  }

  return files;
}

function patchPaths(patchText: string): readonly string[] {
  return patchFiles(patchText).map((file) => file.path);
}

function asJson(value: WireValue): string {
  return isWireString(value) ? value : JSON.stringify(value, null, 2);
}

function jsonBlock(value: WireValue): ToolBlock {
  return { kind: TOOL_BLOCK.JSON, text: asJson(value) };
}

function textBlock(text: string): ToolBlock {
  return { kind: TOOL_BLOCK.TEXT, text };
}

function pathsSubject(paths: readonly string[]): string {
  const [first] = paths;
  const more = moreFiles(paths);

  if (first === undefined) return "";

  return more === undefined ? first : `${first} ${more}`;
}

function stringAt(value: WireValue | undefined, key: string): string | undefined {
  return isRecord(value) && isWireString(value[key]) ? value[key] : undefined;
}

export function computerAppName(
  input: WireValue | undefined,
  output: WireValue | undefined,
): string | undefined {
  const named = isRecord(output) ? stringAt(output.app, "name") : undefined;

  return named ?? stringAt(input, "app");
}

const isComputerPermission = Schema.is(Schema.Literals(Object.values(COMPUTER_PERMISSION)));

export function computerCallRefused(output: WireValue | undefined): boolean {
  return stringAt(output, "status") === MACHINE_COMMAND_NOT_RUN;
}

export const NOT_RUN_OUTCOME = {
  DECLINED: MACHINE_REFUSAL.DECLINED,
  UNANSWERED: MACHINE_REFUSAL.UNANSWERED,
  NO_ANSWER: MACHINE_REFUSAL.NO_ANSWER,
  MISSING_PERMISSIONS: "missing-permissions",
  UNREACHED: "unreached",
  OTHER: "other",
} as const;

export type MachineNotRun =
  | {
      readonly outcome:
        | typeof NOT_RUN_OUTCOME.DECLINED
        | typeof NOT_RUN_OUTCOME.UNANSWERED
        | typeof NOT_RUN_OUTCOME.NO_ANSWER
        | typeof NOT_RUN_OUTCOME.OTHER;
      readonly reason: string;
    }
  | {
      readonly outcome: typeof NOT_RUN_OUTCOME.MISSING_PERMISSIONS;
      readonly reason: string;
      readonly permissions: readonly ComputerPermission[];
    }
  | {
      readonly outcome: typeof NOT_RUN_OUTCOME.UNREACHED;
      readonly reason: string;
      readonly why: MachineUnreached;
    };

const isMachineRefusal = Schema.is(machineRefusalSchema);

function machineNotRunOf(output: WireValue | undefined): MachineNotRun | undefined {
  if (stringAt(output, "status") !== MACHINE_COMMAND_NOT_RUN || !isRecord(output)) return undefined;
  const reason = stringAt(output, "reason") ?? "";
  const { why, outcome } = output;

  if (isMachineUnreached(why)) return { outcome: NOT_RUN_OUTCOME.UNREACHED, reason, why };
  const missing = computerPermissionsMissing(output);

  if (missing !== undefined) {
    return {
      outcome: NOT_RUN_OUTCOME.MISSING_PERMISSIONS,
      reason,
      permissions: missing.permissions,
    };
  }

  return { outcome: isMachineRefusal(outcome) ? outcome : NOT_RUN_OUTCOME.OTHER, reason };
}

const UNREACHED_LABEL = {
  [MACHINE_UNREACHED.OFFLINE]: "Offline",
  [MACHINE_UNREACHED.NO_COMMANDS]: "Takes no commands",
  [MACHINE_UNREACHED.NOT_LET]: "Not allowed",
  [MACHINE_UNREACHED.COMMANDS_NEVER]: "Commands off",
  [MACHINE_UNREACHED.APPS_OFF]: "Apps off",
  [MACHINE_UNREACHED.DEFAULT_GONE]: "No default machine",
  [MACHINE_UNREACHED.UNKNOWN_MACHINE]: "Unknown machine",
  [MACHINE_UNREACHED.NO_MACHINE]: "No machine",
  [MACHINE_UNREACHED.NO_MAC]: "No Mac",
  [MACHINE_UNREACHED.OWN_SHELL]: "Use own shell",
} as const satisfies Record<MachineUnreached, string>;

const NOT_RUN_LABEL = {
  [NOT_RUN_OUTCOME.DECLINED]: "Declined",
  [NOT_RUN_OUTCOME.UNANSWERED]: "Not answered",
  [NOT_RUN_OUTCOME.NO_ANSWER]: "No answer back",
  [NOT_RUN_OUTCOME.OTHER]: "Not run",
} as const;

export function machineNotRunLabel(notRun: MachineNotRun): string {
  switch (notRun.outcome) {
    case NOT_RUN_OUTCOME.MISSING_PERMISSIONS:
      return `Needs ${computerPermissionsNamed(notRun.permissions)}`;
    case NOT_RUN_OUTCOME.UNREACHED:
      return UNREACHED_LABEL[notRun.why];
    default:
      return NOT_RUN_LABEL[notRun.outcome];
  }
}

export function computerPermissionsMissing(
  output: WireValue | undefined,
): { readonly reason: string; readonly permissions: readonly ComputerPermission[] } | undefined {
  if (!computerCallRefused(output) || !isRecord(output)) return undefined;
  const listed = output.missingPermissions;

  const permissions = isWireArray(listed) ? listed.filter(isComputerPermission) : [];

  const reason = stringAt(output, "reason");

  return reason === undefined || permissions.length === 0 ? undefined : { reason, permissions };
}

const isMachineUnreached = Schema.is(Schema.Literals(Object.values(MACHINE_UNREACHED)));

export interface MachineRefusal {
  readonly why: MachineUnreached;
  readonly machine: CallMachine | undefined;
  readonly others: readonly CallMachine[];
}

export function machineRefusalOf(output: WireValue | undefined): MachineRefusal | undefined {
  if (stringAt(output, "status") !== MACHINE_COMMAND_NOT_RUN || !isRecord(output)) return undefined;
  const { why, others } = output;

  if (!isMachineUnreached(why)) return undefined;
  const listed = isWireArray(others) ? others : [];

  return {
    why,
    machine: callMachineOf(output),
    others: listed.flatMap((other) => {
      const machine = callMachineOf({ machine: other });

      return machine === undefined ? [] : [machine];
    }),
  };
}

const MAC_CONNECT_TOOLS: ReadonlySet<string> = new Set([
  AGENT_TOOL.RUN_ON_MAC,
  AGENT_TOOL.COMPUTER,
]);

function personOf(value: WireValue | undefined): CallMachine["owner"] | undefined {
  const userId = stringAt(value, "userId");
  const name = stringAt(value, "name");

  return userId === undefined || name === undefined ? undefined : { userId, name };
}

export function macConnectOf(
  tool: string,
  output: WireValue | undefined,
): CallMachine["owner"] | undefined {
  if (!isRecord(output)) return undefined;

  if (tool === AGENT_TOOL.LIST_MACHINES) {
    return isRecord(output.connectMac) ? personOf(output.connectMac.owner) : undefined;
  }

  if (!MAC_CONNECT_TOOLS.has(tool) || output.why !== MACHINE_UNREACHED.NO_MAC) return undefined;

  return stringAt(output, "status") === MACHINE_COMMAND_NOT_RUN
    ? personOf(output.owner)
    : undefined;
}

/** @public */
export const SETUP_RESULT = {
  DONE: "done",
  CANT: "cant",
} as const;

const setupResultSchema = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal(SETUP_RESULT.DONE),
    ...SETUP_WORDS,
    change: setupChangeSchema,
    subject: Schema.optionalKey(Schema.String),
  }),
  Schema.Struct({ kind: Schema.Literal(SETUP_RESULT.CANT), ...SETUP_WORDS, reason: Schema.String }),
]);

/** @public */
export type SetupResult = typeof setupResultSchema.Type;

const isSetupResult = Schema.is(setupResultSchema);

/** @public */
export function setupResultOf(output: WireValue | undefined): SetupResult | undefined {
  return isRecord(output) && isSetupResult(output.setup) ? output.setup : undefined;
}

export function machineCommandMachineId(output: WireValue | undefined): string | undefined {
  return isRecord(output) ? stringAt(output.machine, "id") : undefined;
}

export function computerAppBundleId(output: WireValue | undefined): string | undefined {
  return isRecord(output) ? stringAt(output.app, "bundleId") : undefined;
}

export function computerAppIcon(output: WireValue | undefined): string | undefined {
  if (!isRecord(output) || !isRecord(output.app) || !isRecord(output.app.icon)) return undefined;

  return stringAt(output.app.icon.picture, "id");
}

export function computerCursor(
  output: WireValue | undefined,
): { readonly x: number; readonly y: number; readonly pressed: boolean } | undefined {
  if (!isRecord(output) || !isRecord(output.cursor)) return undefined;
  const { xFraction, yFraction } = output.cursor;

  if (!isWireNumber(xFraction) || !isWireNumber(yFraction)) return undefined;

  return { x: xFraction, y: yFraction, pressed: isWireString(output.done) };
}

function filesAt(input: WireValue | undefined): readonly string[] {
  const path = stringAt(input, "filePath");

  return path === undefined || path === "" ? [] : [path];
}

function shownPaths(input: WireValue | undefined): string {
  const images = isRecord(input) && isWireArray(input.images) ? input.images : [];

  return images
    .flatMap((image) => (isRecord(image) && isWireString(image.path) ? [image.path] : []))
    .join(", ");
}

function commandOutput(output: WireValue): ToolBlock {
  const stdout = stringAt(output, "stdout");
  const stderr = stringAt(output, "stderr");

  if (stdout === undefined || stderr === undefined || !isRecord(output)) return jsonBlock(output);
  const exitCode = isWireNumber(output.exitCode) ? output.exitCode : 0;
  const lines = [stdout.trimEnd(), stderr.trimEnd()].filter((text) => text.length > 0);

  if (exitCode !== 0) lines.push(`exit ${exitCode}`);

  if (output.truncated === true) lines.push(TRUNCATED_NOTE);

  return textBlock(stripAnsi(lines.join("\n")));
}

const TRUNCATED_NOTE = "(output truncated)";

const TIMED_OUT_NOTE = "(killed at its timeout)";

const MACHINE_COMMAND_NOT_RUN = "not-run";

const BROWSER_NOT_RUN = "not-run";

function browserActions(input: WireValue | undefined): readonly string[] {
  const actions = isRecord(input) && isWireArray(input.actions) ? input.actions : [];

  return actions.flatMap((action) => {
    const name = stringAt(action, "action");

    return name === undefined ? [] : [name];
  });
}

function browserTabName(
  input: WireValue | undefined,
  output: WireValue | undefined,
): string | undefined {
  const tabs = isRecord(output) && isWireArray(output.tabs) ? output.tabs : [];
  const last: WireValue | undefined = tabs.at(-1);
  const title = stringAt(last, "title")?.trim();

  if (title !== undefined && title !== "") return title;
  const shown = stringAt(last, "url");

  if (shown !== undefined && shown !== "") return pageName(shown);

  if (output !== undefined) return undefined;
  const actions = isRecord(input) && isWireArray(input.actions) ? input.actions : [];
  const opened = actions.flatMap((action) => stringAt(action, "url") ?? []).at(-1);

  return opened === undefined ? undefined : pageName(opened);
}

function browserOutput(output: WireValue): ToolBlock {
  return stringAt(output, "status") === BROWSER_NOT_RUN
    ? textBlock(stringAt(output, "reason") ?? "")
    : jsonBlock(output);
}

export interface CallMachine {
  readonly id: string;
  readonly name: string;
  readonly owner: { readonly userId: string; readonly name: string };
}

export function callMachineOf(output: WireValue | undefined): CallMachine | undefined {
  const machine = isRecord(output) ? output.machine : undefined;
  const id = stringAt(machine, "id");
  const name = stringAt(machine, "name");
  const owner = isRecord(machine) ? machine.owner : undefined;
  const userId = stringAt(owner, "userId");
  const ownerName = stringAt(owner, "name");

  if (id === undefined || name === undefined || userId === undefined || ownerName === undefined) {
    return undefined;
  }

  return { id, name, owner: { userId, name: ownerName } };
}

function machineCommandOutput(output: WireValue): ToolBlock {
  if (stringAt(output, "status") === MACHINE_COMMAND_NOT_RUN) {
    return textBlock(stringAt(output, "reason") ?? "");
  }

  const shown = commandOutput(output);
  const timedOut = isRecord(output) && output.timedOut === true;

  if (!timedOut) return shown;

  return textBlock(shown.text === "" ? TIMED_OUT_NOTE : `${shown.text}\n${TIMED_OUT_NOTE}`);
}

function computerOutput(output: WireValue): ToolBlock {
  return computerCallRefused(output)
    ? textBlock(stringAt(output, "reason") ?? "")
    : jsonBlock(output);
}

function patchOutput(output: WireValue): ToolBlock {
  const files = isRecord(output) ? output.files : undefined;

  if (!isWireArray(files)) return jsonBlock(output);

  const lines = files.flatMap((file) => {
    const operation = stringAt(file, "operation");
    const path = stringAt(file, "path");

    return operation === undefined || path === undefined ? [] : [`${operation} ${path}`];
  });

  const diagnostics = isRecord(output) ? output.diagnostics : undefined;

  if (isWireArray(diagnostics)) {
    for (const diagnostic of diagnostics) lines.push(asJson(diagnostic));
  }

  return textBlock(lines.join("\n"));
}

function wordsOutput(output: WireValue, key: string): ToolBlock {
  const words = stringAt(output, key);

  if (words === undefined) return jsonBlock(output);
  const truncated = isRecord(output) && output.truncated === true;

  return textBlock(truncated ? `${words.trimEnd()}\n${TRUNCATED_NOTE}` : words);
}

function skillOutput(output: WireValue): ToolBlock {
  return isWireString(output) ? textBlock(output) : jsonBlock(output);
}

export function loadedSkill(input: WireValue | undefined): string | undefined {
  const name = stringAt(input, "skill");

  return name === "" ? undefined : name;
}

const NOTE_VERB = {
  add: "added",
  replace: "corrected",
  remove: "struck",
} as const satisfies Record<DescriptionAgentEdit["notes"][number]["kind"], string>;

function noteKind(note: WireValue): string {
  const kind = stringAt(note, "kind") ?? "";
  const text = stringAt(note, "text");

  return kind === "replace" && text !== undefined && text.trim() === "" ? "remove" : kind;
}

function descriptionEditSummary(input: WireValue | undefined): string {
  const notes = isRecord(input) ? input.notes : undefined;

  if (!isWireArray(notes)) return "";
  const pictured = isRecord(input) ? input.pictures : undefined;
  const pictures = isWireArray(pictured) ? pictured.length : 0;

  return Object.entries(NOTE_VERB)
    .flatMap(([kind, verb]) => {
      const count = notes.filter((note) => noteKind(note) === kind).length;

      return count === 0 ? [] : [`${count} ${verb}`];
    })
    .concat(
      pictures === 0 ? [] : [`${countWords(pictures, { one: "picture", many: "pictures" })} added`],
    )
    .join(", ");
}

const readTodos = Schema.decodeUnknownOption(agentTodosInputSchema);

export function todosView(input: WireValue | undefined): AgentTodos["todos"] | undefined {
  return Option.getOrUndefined(readTodos(input))?.todos;
}

type TodosCountResult = { done: number; total: number };

export function todosCount(todos: AgentTodos["todos"]): TodosCountResult {
  const done = todos.filter((todo) => todo.status === AGENT_TODO_STATUS.DONE).length;

  return { done, total: todos.length };
}

export function todosSummary(todos: AgentTodos["todos"]): string {
  const { done, total } = todosCount(todos);

  return `${done} of ${total} done`;
}

export function todoFocus(todos: AgentTodos["todos"]): string | undefined {
  const current =
    todos.find((todo) => todo.status === AGENT_TODO_STATUS.IN_PROGRESS) ??
    todos.find((todo) => todo.status === AGENT_TODO_STATUS.PENDING);

  return current?.content;
}

function todoLine(todo: AgentTodos["todos"][number]): string {
  switch (todo.status) {
    case AGENT_TODO_STATUS.PENDING:
      return `- [ ] ${todo.content}`;
    case AGENT_TODO_STATUS.IN_PROGRESS:
      return `- [ ] ${todo.content} (in progress)`;
    case AGENT_TODO_STATUS.DONE:
      return `- [x] ${todo.content}`;
  }
}

export function todosListView(todos: AgentTodos["todos"]): ToolCallView {
  return {
    kind: CALL_KIND.TODOS,
    subject: todosSummary(todos),
    input: textBlock(todos.map(todoLine).join("\n")),
    output: undefined,
  };
}

function todosToolView(input: WireValue | undefined): ToolCallView {
  const todos = todosView(input);

  if (todos === undefined) {
    return {
      kind: CALL_KIND.TODOS,
      subject: "",
      input: input === undefined ? textBlock("") : jsonBlock(input),
      output: undefined,
    };
  }

  return todosListView(todos);
}

const readPost = Schema.decodeUnknownOption(inboxPostInputSchema);

function inboxPostView(input: WireValue | undefined): InboxPost | undefined {
  return Option.getOrUndefined(readPost(input));
}

function askLines(response: InboxPost["response"]): readonly string[] {
  switch (response.type) {
    case INBOX_RESPONSE.CHOICE:
      return response.options.map((option) => {
        const recommended = recommendedLabels(response).includes(option.label)
          ? " (recommended)"
          : "";

        const detail = option.detail === undefined ? "" : ` -- ${option.detail}`;

        return `- ${option.label}${recommended}${detail}`;
      });
    case INBOX_RESPONSE.FORM:
      return response.fields.map((field) => {
        const options =
          field.type === INBOX_FIELD.SELECT
            ? `: ${(field.options ?? [])
                .map((option) =>
                  option === field.recommended ? `${option} (recommended)` : option,
                )
                .join(", ")}`
            : "";

        const required = field.required === true ? ", required" : "";

        return `- ${field.label} (${field.type}${required})${options}`;
      });
    default:
      return [];
  }
}

function blockLine(block: InboxPostBlock): string {
  switch (block.type) {
    case INBOX_BLOCK.MARKDOWN:
      return block.text;
    case INBOX_BLOCK.LINK:
      return `${block.label}: ${block.url}`;
    case INBOX_BLOCK.CODE:
      return `${fileRefText(block)} at ${shortCommit(block.sha)}`;
    case INBOX_BLOCK.IMAGE:
      return `Image: ${block.alt} (${block.path})`;
  }
}

function postLines(post: InboxPost): string {
  const blocks = (post.blocks ?? []).map(blockLine);

  return [...blocks, ...askLines(post.response)].filter((line) => line.trim() !== "").join("\n");
}

const readThreadPost = Schema.decodeUnknownOption(inboxThreadPostReadSchema);

function threadPostView(input: WireValue | undefined): InboxThreadPostRead | undefined {
  return Option.getOrUndefined(readThreadPost(input));
}

function threadAskLines(ask: InboxAskRead): readonly string[] {
  switch (ask.type) {
    case INBOX_ASK.DECIDE:
      return ask.options.map((option) => {
        const recommended = recommendedLabels(ask).includes(option.label) ? " (recommended)" : "";
        const detail = option.detail === undefined ? "" : ` -- ${option.detail}`;

        return `- ${option.label}${recommended}${detail}`;
      });
    case INBOX_ASK.DO:
      return ask.steps.map((step) => `- ${step}`);
    case INBOX_ASK.ANSWER:
      return (ask.fields ?? []).map((field) => {
        const options =
          field.type === INBOX_FIELD.SELECT ? `: ${(field.options ?? []).join(", ")}` : "";

        const required = field.required === true ? ", required" : "";

        return `- ${field.label} (${field.type}${required})${options}`;
      });
  }
}

function threadPostLines(post: InboxThreadPostRead): string {
  const first = post.body.split("\n").find((line) => line.trim() !== "") ?? "";

  const ask = post.ask === undefined ? [] : [askHeadWords(post.ask), ...threadAskLines(post.ask)];

  return [first, ...ask].join("\n");
}

function replyLines(input: WireValue | undefined): string {
  const images = isRecord(input) && isWireArray(input.images) ? input.images : [];

  const paths = images.flatMap((image) => {
    const path = stringAt(image, "path");

    return path === undefined ? [] : [`Image: ${path}`];
  });

  return [stringAt(input, "text") ?? "", ...paths].filter((line) => line.trim() !== "").join("\n");
}

function inboxToolView(
  tool: string,
  input: WireValue | undefined,
  output: WireValue | undefined,
): ToolCallView {
  const refused = inboxRefusal(output);

  if (
    tool === AGENT_TOOL.POST_THREAD ||
    tool === RETIRED_TOOL.POST_THREAD ||
    tool === RETIRED_TOOL.POST_TO_INBOX
  ) {
    const message = threadPostView(input);

    if (message !== undefined) {
      return {
        kind: CALL_KIND.INBOX_POST,
        subject: message.title === undefined ? message.key : storedTitle(message.title),
        input: textBlock(threadPostLines(message)),
        output: refused,
      };
    }

    const post = inboxPostView(input);

    return {
      kind: CALL_KIND.INBOX_POST,
      subject: post === undefined ? "" : storedTitle(post.title),
      input:
        post === undefined
          ? input === undefined
            ? textBlock("")
            : jsonBlock(input)
          : textBlock(postLines(post)),
      output: refused,
    };
  }

  if (tool === AGENT_TOOL.WITHDRAW_ASK || tool === RETIRED_TOOL.WITHDRAW_ASK) {
    return {
      kind: CALL_KIND.INBOX_WITHDRAW,
      subject: stringAt(input, "key") ?? "",
      input: textBlock(stringAt(input, "reason") ?? ""),
      output: refused,
    };
  }

  if (tool === RETIRED_TOOL.REPLY_INBOX) {
    return {
      kind: CALL_KIND.INBOX_REPLY,
      subject: stringAt(input, "key") ?? "",
      input: textBlock(replyLines(input)),
      output: refused,
    };
  }

  if (tool === RETIRED_TOOL.CLOSE_INBOX_ITEM) {
    return {
      kind: CALL_KIND.INBOX_CLOSE,
      subject: stringAt(input, "key") ?? "",
      input: textBlock(stringAt(input, "reason") ?? ""),
      output: refused,
    };
  }

  if (tool === AGENT_TOOL.READ_THREAD || tool === RETIRED_TOOL.READ_THREAD) {
    const thread = isRecord(output) ? output.thread : undefined;

    return {
      kind: CALL_KIND.INBOX_THREAD_READ,
      subject: storedTitle(stringAt(thread, "title") ?? ""),
      input: textBlock(""),
      output: refused,
    };
  }

  return { kind: CALL_KIND.INBOX_READ, subject: "", input: textBlock(""), output: refused };
}

const INBOX_CALL_REJECTED = "rejected";

function inboxRefusal(output: WireValue | undefined): ToolBlock | undefined {
  if (stringAt(output, "status") !== INBOX_CALL_REJECTED) return undefined;

  return textBlock(stringAt(output, "reason") ?? "");
}

const SPAN_UNITS = [
  [3_600, "hour"],
  [60, "minute"],
  [1, "second"],
] as const;

function spanText(seconds: number): string {
  const rounded = Math.max(1, Math.round(seconds));

  const parts = SPAN_UNITS.flatMap(([span, word], index) => {
    const count = Math.floor((rounded % (SPAN_UNITS[index - 1]?.[0] ?? Infinity)) / span);

    return count === 0 ? [] : [`${count} ${word}${count === 1 ? "" : "s"}`];
  });

  return parts.slice(0, 2).join(" ");
}

function sleepOutput(output: WireValue): ToolBlock {
  if (isRecord(output) && output.interrupted === true) {
    return textBlock("Stopped early: a message arrived.");
  }

  const waited =
    isRecord(output) && isWireNumber(output.waitedSeconds) ? output.waitedSeconds : undefined;

  return waited === undefined ? jsonBlock(output) : textBlock(`Waited ${spanText(waited)}.`);
}

function subagentCallView(
  input: WireValue | undefined,
  output: WireValue | undefined,
): ToolCallView {
  const task = stringAt(input, "prompt") ?? "";
  const named = stringAt(input, "description")?.trim();

  return {
    kind: CALL_KIND.WORKER,
    subject: named === undefined || named === "" ? cardTitle(task) : named,
    input: textBlock(task),
    output:
      output === undefined
        ? undefined
        : isWireString(output)
          ? textBlock(output)
          : jsonBlock(output),
  };
}

const PULL_REQUEST_REFUSED = "Could not open pull request";

function answerOrReason(
  output: WireValue | undefined,
  reason: string | undefined,
): ToolBlock | undefined {
  if (output === undefined) return undefined;

  return reason === undefined ? jsonBlock(output) : textBlock(reason);
}

function openedPullRequestView(
  input: WireValue | undefined,
  output: WireValue | undefined,
): ToolCallView {
  const title = stringAt(input, "title") ?? "";
  const reason = stringAt(output, "reason");
  const number = isRecord(output) && isWireNumber(output.number) ? output.number : undefined;

  return {
    kind: CALL_KIND.OPEN_PULL_REQUEST,
    subject: number === undefined ? title : `#${number} ${title}`,
    description: reason === undefined ? undefined : PULL_REQUEST_REFUSED,
    refused: reason !== undefined,
    input: input === undefined ? textBlock("") : jsonBlock(input),
    output: answerOrReason(output, reason),
  };
}

const SETUP_CALL_REFUSED = {
  [CALL_KIND.READ_SANDBOX_SETUP]: "Couldn't read the cloud setup",
  [CALL_KIND.EDIT_SANDBOX_SETUP]: "Didn't save the cloud setup script",
  [CALL_KIND.EDIT_RUN_ACTION]: "Didn't change the run actions",
} as const satisfies Record<SetupCallKind, string>;

const SETUP_CALL_REJECTED = "rejected";

function setupCallView(
  kind: SetupCallKind,
  input: WireValue | undefined,
  output: WireValue | undefined,
): ToolCallView {
  const reason =
    stringAt(output, "status") === SETUP_CALL_REJECTED ? stringAt(output, "reason") : undefined;

  return {
    kind,
    subject: "",
    description: reason === undefined ? undefined : SETUP_CALL_REFUSED[kind],
    refused: reason !== undefined,
    input: input === undefined ? textBlock("") : jsonBlock(input),
    output: answerOrReason(output, reason),
  };
}

const EVIDENCE_REFUSED = "Could not write How I checked this on";

function pullRequestEvidenceView(
  input: WireValue | undefined,
  output: WireValue | undefined,
): ToolCallView {
  const number = isRecord(input) && isWireNumber(input.number) ? input.number : undefined;
  const reason = stringAt(output, "reason");

  return {
    kind: CALL_KIND.PULL_REQUEST_EVIDENCE,
    subject: number === undefined ? "" : `#${number}`,
    description: reason === undefined ? undefined : EVIDENCE_REFUSED,
    refused: reason !== undefined,
    input: input === undefined ? textBlock("") : jsonBlock(input),
    output: answerOrReason(output, reason),
  };
}

const SLACK_MESSAGE_REFUSED = "Didn't send on Slack:";

function slackMessageView(
  input: WireValue | undefined,
  output: WireValue | undefined,
): ToolCallView {
  const reason = stringAt(output, "reason");

  return {
    kind: CALL_KIND.SLACK_MESSAGE,
    subject: messageWords(input) ?? "",
    description: reason === undefined ? undefined : SLACK_MESSAGE_REFUSED,
    refused: reason !== undefined,
    input: input === undefined ? textBlock("") : jsonBlock(input),
    output: answerOrReason(output, reason),
  };
}

function namedParts(
  input: WireValue | undefined,
  output: WireValue | undefined,
  field: string | undefined,
): CallBase {
  return {
    subject: field === undefined ? "" : (stringAt(input, field) ?? ""),
    input: input === undefined ? textBlock("") : jsonBlock(input),
    output: output === undefined ? undefined : jsonBlock(output),
  };
}

function namedCall(
  kind: PlainCallView["kind"],
  input: WireValue | undefined,
  output: WireValue | undefined,
  field: string | undefined,
): PlainCallView {
  return { kind, ...namedParts(input, output, field) };
}

const LOOK_WRITTEN = "written";

function lookCall(input: WireValue | undefined, output: WireValue | undefined): ToolCallView {
  if (stringAt(output, "status") === LOOK_WRITTEN) {
    const name = stringAt(output, "path")?.split("/").at(-1);

    return {
      ...namedCall(CALL_KIND.READ_DESCRIPTION_PDF, input, output, undefined),
      subject: name ?? "",
    };
  }

  const kind =
    threadPictureOf(input) === undefined
      ? CALL_KIND.LOOK_AT_PICTURE
      : CALL_KIND.LOOK_AT_THREAD_PICTURE;

  return namedCall(kind, input, output, undefined);
}

function answeredAgentCall(
  kind: PlainCallView["kind"],
  input: WireValue | undefined,
  output: WireValue | undefined,
): ToolCallView {
  const agent = isRecord(output) ? output.agent : undefined;

  return { ...namedCall(kind, input, output, undefined), subject: stringAt(agent, "title") ?? "" };
}

function answeredCall(
  kind: PlainCallView["kind"],
  input: WireValue | undefined,
  output: WireValue | undefined,
  answered: string,
  field: string,
): ToolCallView {
  const named = isRecord(output) ? output[answered] : undefined;

  return { ...namedCall(kind, input, output, undefined), subject: stringAt(named, field) ?? "" };
}

function issueCall(
  kind: PlainCallView["kind"],
  input: WireValue | undefined,
  output: WireValue | undefined,
): ToolCallView {
  const issue = isRecord(output) ? output.issue : undefined;
  const identifier = stringAt(issue, "identifier");
  const title = stringAt(issue, "title");

  const answered =
    identifier === undefined || title === undefined ? undefined : `${identifier} ${title}`;

  const asked = stringAt(input, "issue") ?? stringAt(input, "title") ?? "";

  return { ...namedCall(kind, input, output, undefined), subject: answered ?? asked };
}

function commentUpdateKind(input: WireValue | undefined): PlainCallView["kind"] {
  const resolved = isRecord(input) ? input.resolved : undefined;

  return resolved === false ? CALL_KIND.REOPEN_THREAD : CALL_KIND.RESOLVE_THREAD;
}

function agentUpdateKind(input: WireValue | undefined): PlainCallView["kind"] {
  const archived = isRecord(input) ? input.archived : undefined;

  if (archived === true) return CALL_KIND.ARCHIVE_AGENT;

  return archived === false ? CALL_KIND.UNARCHIVE_AGENT : CALL_KIND.UPDATE_AGENT;
}

function sharePortView(input: WireValue | undefined, output: WireValue | undefined): ToolCallView {
  const port = isRecord(input) && isWireNumber(input.port) ? input.port : undefined;

  return {
    ...namedCall(
      port === undefined ? CALL_KIND.UNSHARE_PORT : CALL_KIND.SHARE_PORT,
      input,
      output,
      undefined,
    ),
    subject: port === undefined ? "" : String(port),
  };
}

function reactionCall(
  kind: ReactionCallView["kind"],
  input: WireValue | undefined,
  output: WireValue | undefined,
  field: string,
): ToolCallView {
  const written = stringAt(input, field);

  return {
    kind,
    ...namedParts(input, output, field),
    reaction: written === undefined ? undefined : emojiNameOf(written),
  };
}

export interface SentWords {
  readonly words: string | undefined;
  readonly note: string | undefined;
}

function messageWords(input: WireValue | undefined): string | undefined {
  return stringAt(input, "text") ?? stringAt(input, "message");
}

export function sentWords(tool: string, input: WireValue | undefined): SentWords | undefined {
  const words =
    tool === AGENT_TOOL.MESSAGE_AGENT || tool === RETIRED_TOOL.MESSAGE_CODING_AGENT
      ? messageWords(input)
      : tool === AGENT_TOOL.START_AGENT || tool === RETIRED_TOOL.START_CODING_AGENT
        ? (stringAt(input, "prompt") ?? stringAt(input, "task"))
        : undefined;

  const isStart = tool === AGENT_TOOL.START_AGENT || tool === RETIRED_TOOL.START_CODING_AGENT;
  const note = isStart ? stringAt(input, "note") : undefined;

  if (words === undefined && note === undefined) return undefined;

  return { words, note };
}

export function sentMessageIdOf(tool: string, output: WireValue | undefined): string | undefined {
  return tool === AGENT_TOOL.MESSAGE_AGENT ? stringAt(output, "messageId") : undefined;
}

export type WorkerJobs = ReadonlyMap<string, string>;

function stoppedTask(input: WireValue | undefined, jobs: WorkerJobs | undefined): string {
  const task = stringAt(input, "taskId");

  return (task === undefined ? undefined : jobs?.get(task)) ?? task ?? "";
}

const readRemoteCall = Schema.decodeUnknownOption(integrationRemoteCallSchema);

export function remoteCallOf(
  tool: string,
  input: WireValue | undefined,
): { readonly provider: IntegrationProvider; readonly call: IntegrationRemoteCall } | undefined {
  const provider = integrationOfRemoteTool(tool);

  if (provider === undefined) return undefined;
  const call = readRemoteCall(input);

  return Option.isSome(call) ? { provider, call: call.value } : undefined;
}

function connectionName(connection: string): string {
  const account = integrationConnectionOf(connection);

  if (account === undefined) return connection;
  const name = INTEGRATION_NAME[account.provider];

  return account.place === 1 ? name : `${name} ${account.place}`;
}

function remoteToolView(
  tool: string,
  input: WireValue | undefined,
  output: WireValue | undefined,
): ToolCallView | undefined {
  const remote = remoteCallOf(tool, input);

  if (remote === undefined) return undefined;

  return {
    kind: CALL_KIND.MCP_TOOL,
    subject: remote.call.remoteTool,
    server:
      remote.call.account === undefined
        ? connectionName(remote.call.connection ?? remote.provider)
        : `${INTEGRATION_NAME[remote.provider]} · ${remote.call.account}`,
    connection: remote.call.connection ?? remote.provider,
    account: remote.call.account,
    provider: remote.provider,
    input: jsonBlock(remote.call.input),
    output: output === undefined ? undefined : jsonBlock(output),
  };
}

const CODEX_MCP = /^([^.]+)\.(.+)$/u;

function nativeMcpCall(
  tool: string,
): { readonly server: string; readonly connection: string; readonly name: string } | undefined {
  const codex = CODEX_MCP.exec(tool);
  const claude = parseMcpToolName(tool);

  const [connection, name] =
    claude === undefined ? [codex?.[1], codex?.[2]] : [claude.server, claude.tool];

  return connection === undefined || name === undefined
    ? undefined
    : { server: connectionName(connection), connection, name };
}

export function isServerCallTool(tool: string): boolean {
  return (
    integrationOfRemoteTool(tool) !== undefined ||
    tool === CONNECTION_TOOL.SEARCH ||
    tool === CONNECTION_TOOL.EXECUTE ||
    nativeMcpCall(tool) !== undefined
  );
}

function nativeMcpView(
  tool: string,
  input: WireValue | undefined,
  output: WireValue | undefined,
): ToolCallView | undefined {
  const call = nativeMcpCall(tool);

  if (call === undefined) return undefined;

  return {
    kind: CALL_KIND.MCP_TOOL,
    subject: call.name,
    server: call.server,
    connection: call.connection,
    account: undefined,
    provider: integrationConnectionOf(call.connection)?.provider,
    input: input === undefined ? textBlock("") : jsonBlock(input),
    output: output === undefined ? undefined : jsonBlock(output),
  };
}

function connectionCall(
  kind: IntegrationCallView["kind"],
  field: string,
  input: WireValue | undefined,
  output: WireValue | undefined,
): ToolCallView {
  const connection = stringAt(input, "connection");

  return {
    kind,
    ...namedParts(input, output, field),
    provider: undefined,
    server: connection === undefined ? undefined : connectionName(connection),
    account: undefined,
    connection,
  };
}

interface ToolRead {
  readonly tool: string;
  readonly input: WireValue | undefined;
  readonly output: WireValue | undefined;
  readonly jobs: WorkerJobs | undefined;
}

type ToolReader = (call: ToolRead) => ToolCallView;

function delegateView({ input, output }: ToolRead): ToolCallView {
  const view = delegationView({ input, output }, undefined);

  return {
    kind: CALL_KIND.WORKER,
    subject: view.title ?? cardTitle(view.task),
    input: textBlock(view.task),
    output: view.result === undefined ? undefined : textBlock(view.result),
  };
}

function searchView({ input, output }: ToolRead, description: string | undefined): ToolCallView {
  return {
    kind: CALL_KIND.SEARCH,
    subject: stringAt(input, "pattern") ?? "",
    description,
    input: input === undefined ? textBlock("") : jsonBlock(input),
    output: output === undefined ? undefined : wordsOutput(output, "content"),
  };
}

const FOUND_FILES = "Found files";

const READ_WEB_SEARCH: ToolReader = ({ input, output }) => ({
  kind: CALL_KIND.WEB_SEARCH,
  subject: stringAt(input, "query") ?? "",
  input: textBlock(stringAt(input, "query") ?? ""),
  output: output === undefined ? undefined : jsonBlock(output),
});

const READ_INBOX_CALL: ToolReader = ({ tool, input, output }) => inboxToolView(tool, input, output);

const SHOWN_MEDIA_CALL: ToolReader = ({ input, output }) => ({
  kind: CALL_KIND.SHOW_IMAGE,
  subject: shownPaths(input),
  input: input === undefined ? textBlock("") : jsonBlock(input),
  output: output === undefined ? undefined : jsonBlock(output),
});

const MEMORY_REJECTED = "rejected";

function markdownBlock(text: string): ToolBlock {
  return { kind: TOOL_BLOCK.MARKDOWN, text };
}

function memoryRefusal(output: WireValue | undefined): string | undefined {
  return stringAt(output, "status") === MEMORY_REJECTED ? stringAt(output, "reason") : undefined;
}

function recalledMemories(output: WireValue | undefined): readonly string[] | undefined {
  const memories = isRecord(output) ? output.memories : undefined;

  if (!isWireArray(memories)) return undefined;

  return memories.flatMap((memory) => stringAt(memory, "text") ?? []);
}

function memoryItem(memory: string): string {
  return `- ${memory.replaceAll("\n", "\n  ")}`;
}

function recalledSubject(count: number, query: string): string {
  const memories = countWords(count, TERM.MEMORY);

  return query === "" ? memories : `${memories} about “${query}”`;
}

const SAVED_AUTOMATION_CALL: ToolReader = ({ input, output }) =>
  stringAt(input, "automationId") === undefined
    ? namedCall(CALL_KIND.CREATE_AUTOMATION, input, output, "name")
    : answeredCall(CALL_KIND.UPDATE_AUTOMATION, input, output, "automation", "name");

const SAVE_MEMORY_CALL: ToolReader = ({ input, output }) => {
  const text = stringAt(input, "text") ?? "";
  const refused = memoryRefusal(output);

  return {
    kind: CALL_KIND.REMEMBER,
    subject: cardTitle(text),
    input: markdownBlock(text),
    output: refused === undefined ? undefined : textBlock(refused),
  };
};

const SEARCH_MEMORY_CALL: ToolReader = ({ input, output }) => {
  const query = stringAt(input, "query") ?? "";
  const memories = recalledMemories(output);
  const refused = memoryRefusal(output);

  const answer =
    memories !== undefined
      ? markdownBlock(memories.map(memoryItem).join("\n"))
      : refused !== undefined
        ? textBlock(refused)
        : output === undefined
          ? undefined
          : jsonBlock(output);

  return {
    kind: CALL_KIND.RECALL,
    subject: memories === undefined ? query : recalledSubject(memories.length, query),
    input: textBlock(""),
    output: answer,
  };
};

const AGENT_TOOL_VIEWS = {
  [AGENT_TOOL.LOOK_AT_PICTURE]: ({ input, output }) => lookCall(input, output),
  [AGENT_TOOL.LIST_AGENTS]: ({ input, output }) =>
    namedCall(CALL_KIND.LIST_AGENTS, input, output, undefined),
  [AGENT_TOOL.READ_AGENT]: ({ input, output }) =>
    namedCall(CALL_KIND.READ_AGENT, input, output, "agentId"),
  [AGENT_TOOL.READ_AGENT_CHANGES]: ({ input, output }) =>
    namedCall(CALL_KIND.READ_AGENT, input, output, "agentId"),
  [AGENT_TOOL.MESSAGE_AGENT]: ({ input, output }) => ({
    ...namedCall(CALL_KIND.MESSAGE_AGENT, input, output, undefined),
    subject: messageWords(input) ?? "",
  }),
  [AGENT_TOOL.START_AGENT]: ({ input, output }) =>
    namedCall(
      CALL_KIND.START_AGENT,
      input,
      output,
      stringAt(input, "prompt") === undefined ? "task" : "prompt",
    ),
  [AGENT_TOOL.STOP_AGENT]: ({ input, output }) =>
    answeredAgentCall(CALL_KIND.STOP_AGENT, input, output),
  [AGENT_TOOL.UPDATE_AGENT]: ({ input, output }) =>
    answeredAgentCall(agentUpdateKind(input), input, output),
  [AGENT_TOOL.ARCHIVE_AGENT]: ({ input, output }) =>
    answeredAgentCall(CALL_KIND.ARCHIVE_AGENT, input, output),
  [AGENT_TOOL.UNARCHIVE_AGENT]: ({ input, output }) =>
    answeredAgentCall(CALL_KIND.UNARCHIVE_AGENT, input, output),
  [AGENT_TOOL.LIST_TASKS]: ({ input, output }) =>
    namedCall(CALL_KIND.LIST_TASKS, input, output, undefined),
  [AGENT_TOOL.READ_TASK]: ({ input, output }) =>
    answeredCall(CALL_KIND.READ_TASK, input, output, "task", "name"),
  [AGENT_TOOL.CREATE_TASK]: ({ input, output }) =>
    namedCall(CALL_KIND.CREATE_TASK, input, output, "name"),
  [AGENT_TOOL.CREATE_SECTION]: ({ input, output }) =>
    namedCall(CALL_KIND.CREATE_SECTION, input, output, "title"),
  [AGENT_TOOL.DELETE_SECTION]: ({ input, output }) =>
    answeredCall(CALL_KIND.DELETE_SECTION, input, output, "section", "title"),
  [AGENT_TOOL.UPDATE_TASK]: ({ input, output }) =>
    answeredCall(CALL_KIND.UPDATE_TASK, input, output, "task", "name"),
  [AGENT_TOOL.LIST_AUTOMATIONS]: ({ input, output }) =>
    namedCall(CALL_KIND.LIST_AUTOMATIONS, input, output, undefined),
  [AGENT_TOOL.SAVE_AUTOMATION]: SAVED_AUTOMATION_CALL,
  [AGENT_TOOL.DELETE_AUTOMATION]: ({ input, output }) =>
    answeredCall(CALL_KIND.DELETE_AUTOMATION, input, output, "automation", "name"),
  [AGENT_TOOL.RUN_AUTOMATION]: ({ input, output }) =>
    answeredCall(CALL_KIND.RUN_AUTOMATION, input, output, "automation", "name"),
  [AGENT_TOOL.LIST_MODELS]: ({ input, output }) =>
    namedCall(CALL_KIND.LIST_MODELS, input, output, undefined),
  [AGENT_TOOL.LIST_MACHINES]: ({ input, output }) =>
    namedCall(CALL_KIND.LIST_MACHINES, input, output, undefined),
  [AGENT_TOOL.SAVE_MEMORY]: SAVE_MEMORY_CALL,
  [AGENT_TOOL.SEARCH_MEMORY]: SEARCH_MEMORY_CALL,
  [AGENT_TOOL.LIST_MEMORIES]: ({ input, output }) =>
    namedCall(CALL_KIND.LIST_MEMORIES, input, output, undefined),
  [AGENT_TOOL.FORGET_MEMORY]: ({ input, output }) =>
    namedCall(CALL_KIND.FORGET_MEMORY, input, output, undefined),
  [AGENT_TOOL.WEB_SEARCH]: READ_WEB_SEARCH,
  [AGENT_TOOL.READ_WEB_PAGE]: ({ input, output }) => ({
    kind: CALL_KIND.WEB_PAGE,
    subject: pageName(stringAt(input, "url") ?? ""),
    page: stringAt(input, "url") ?? "",
    input: textBlock(stringAt(input, "url") ?? ""),
    output: output === undefined ? undefined : wordsOutput(output, "text"),
  }),
  [AGENT_TOOL.RUN_ON_MAC]: ({ input, output }) => {
    const command = stringAt(input, "command") ?? "";
    const notRun = machineNotRunOf(output);

    const description =
      notRun === undefined || notRun.outcome === NOT_RUN_OUTCOME.NO_ANSWER
        ? commandDescription(stringAt(input, "description"))
        : MACHINE_NOT_RUN_WORDS.COMMAND;

    const machine = callMachineOf(output);
    const namedMachine = stringAt(input, "machine");

    return {
      kind: CALL_KIND.MACHINE_COMMAND,
      subject: command,
      description,
      machine,
      namedMachine,
      notRun,
      input: { kind: TOOL_BLOCK.COMMAND, text: command },
      output: output === undefined ? undefined : machineCommandOutput(output),
    };
  },
  [AGENT_TOOL.COMPUTER]: ({ input, output }) => {
    const action = stringAt(input, "action");
    const notRun = machineNotRunOf(output);

    const description =
      notRun === undefined || notRun.outcome === NOT_RUN_OUTCOME.NO_ANSWER
        ? computerCallWords(action)
        : computerNotRunWords(action);

    const machine = callMachineOf(output);
    const namedMachine = stringAt(input, "machine");

    return {
      kind: CALL_KIND.COMPUTER,
      subject: computerAppName(input, output) ?? "",
      description,
      machine,
      namedMachine,
      notRun,
      appIcon: computerAppIcon(output),
      input: jsonBlock(input ?? {}),
      output: output === undefined ? undefined : computerOutput(output),
    };
  },
  [AGENT_TOOL.BROWSER]: ({ input, output }) => {
    const tab = browserTabName(input, output);
    const words = browserCallWords(browserActions(input), tab !== undefined);

    return {
      kind: CALL_KIND.BROWSER,
      subject: words === undefined ? "" : (tab ?? ""),
      description: words,
      refused: stringAt(output, "status") === BROWSER_NOT_RUN,
      input: input === undefined ? textBlock("") : jsonBlock(input),
      output: output === undefined ? undefined : browserOutput(output),
    };
  },
  [AGENT_TOOL.LIST_PORTS]: ({ input, output }) =>
    namedCall(CALL_KIND.LIST_PORTS, input, output, undefined),
  [AGENT_TOOL.SHARE_PORT]: ({ input, output }) => sharePortView(input, output),
  [AGENT_TOOL.READ_SANDBOX_SETUP]: ({ input, output }) =>
    setupCallView(CALL_KIND.READ_SANDBOX_SETUP, input, output),
  [AGENT_TOOL.EDIT_SANDBOX_SETUP]: ({ input, output }) =>
    setupCallView(CALL_KIND.EDIT_SANDBOX_SETUP, input, output),
  [AGENT_TOOL.EDIT_RUN_ACTION]: ({ input, output }) =>
    setupCallView(CALL_KIND.EDIT_RUN_ACTION, input, output),
  [AGENT_TOOL.BASH]: ({ input, output }) => {
    const command = stringAt(input, "command") ?? "";
    const description = commandDescription(stringAt(input, "description"));

    return {
      kind: CALL_KIND.COMMAND,
      subject: command,
      description,
      input: { kind: TOOL_BLOCK.COMMAND, text: command },
      output: output === undefined ? undefined : commandOutput(output),
    };
  },
  [AGENT_TOOL.READ_FILE]: ({ input, output }) => ({
    kind: CALL_KIND.READ_FILE,
    subject: stringAt(input, "filePath") ?? "",
    files: filesAt(input),
    input: textBlock(stringAt(input, "filePath") ?? ""),
    output: output === undefined ? undefined : wordsOutput(output, "content"),
  }),
  [AGENT_TOOL.WRITE_FILE]: ({ input, output }) => ({
    kind: CALL_KIND.WRITE_FILE,
    subject: stringAt(input, "filePath") ?? "",
    files: filesAt(input),
    input: textBlock(stringAt(input, "content") ?? ""),
    output: output === undefined ? undefined : wordsOutput(output, "path"),
  }),
  [AGENT_TOOL.GLOB]: (call) => searchView(call, FOUND_FILES),
  [AGENT_TOOL.GREP]: (call) => searchView(call, undefined),
  [AGENT_TOOL.APPLY_PATCH]: ({ input, output }) => {
    const patchText = stringAt(input, "patchText") ?? "";
    const paths = patchPaths(patchText);

    return {
      kind: CALL_KIND.EDIT,
      subject: pathsSubject(paths),
      files: stringAt(input, "root") === undefined ? paths : [],
      input: { kind: TOOL_BLOCK.PATCH, text: patchText },
      output: output === undefined ? undefined : patchOutput(output),
    };
  },
  [AGENT_TOOL.DELEGATE]: delegateView,
  [AGENT_TOOL.EDIT_DESCRIPTION]: ({ input, output }) => ({
    kind: CALL_KIND.EDIT_DESCRIPTION,
    subject: descriptionEditSummary(input),
    input: input === undefined ? textBlock("") : jsonBlock(input),
    output: output === undefined ? undefined : jsonBlock(output),
  }),
  [AGENT_TOOL.WRITE_TODOS]: ({ input }) => todosToolView(input),
  [AGENT_TOOL.POST_THREAD]: READ_INBOX_CALL,
  [AGENT_TOOL.WITHDRAW_ASK]: READ_INBOX_CALL,
  [AGENT_TOOL.LIST_THREADS]: READ_INBOX_CALL,
  [AGENT_TOOL.READ_THREAD]: READ_INBOX_CALL,
  [AGENT_TOOL.OPEN_PULL_REQUEST]: ({ input, output }) => openedPullRequestView(input, output),
  [AGENT_TOOL.POST_PULL_REQUEST_EVIDENCE]: ({ input, output }) =>
    pullRequestEvidenceView(input, output),
  [AGENT_TOOL.LOAD_SKILL]: ({ input, output }) => {
    const skillName = loadedSkill(input);

    return {
      kind: CALL_KIND.LOAD_SKILL,
      subject: skillName === undefined ? "" : skillWord(skillName),
      input: textBlock(skillName ?? ""),
      output: output === undefined ? undefined : skillOutput(output),
    };
  },
  [AGENT_TOOL.SHOW_PAGE]: ({ input, output }) => ({
    kind: CALL_KIND.SHOW_PAGE,
    subject: stringAt(input, "title") ?? "",
    input: textBlock(stringAt(input, "path") ?? stringAt(input, "html") ?? ""),
    output: output === undefined ? undefined : jsonBlock(output),
  }),
  [AGENT_TOOL.READ_COMMENTS]: ({ input, output }) =>
    namedCall(CALL_KIND.READ_COMMENTS, input, output, undefined),
  [AGENT_TOOL.REPLY_TO_COMMENT]: ({ input, output }) => ({
    ...namedCall(CALL_KIND.REPLY_TO_COMMENT, input, output, undefined),
    subject: cardTitle(stringAt(input, "text") ?? ""),
  }),
  [AGENT_TOOL.UPDATE_COMMENT]: ({ input, output }) =>
    namedCall(commentUpdateKind(input), input, output, undefined),
  [AGENT_TOOL.READ_PAGE]: ({ input, output }) => ({
    kind: CALL_KIND.READ_PAGE,
    subject: stringAt(isRecord(output) ? output.page : undefined, "title") ?? "",
    input: input === undefined ? textBlock("") : jsonBlock(input),
    output: output === undefined ? undefined : jsonBlock(output),
  }),
  [AGENT_TOOL.SHOW_MEDIA]: SHOWN_MEDIA_CALL,
  [AGENT_TOOL.SLEEP]: ({ input, output }) => {
    const seconds = isRecord(input) && isWireNumber(input.seconds) ? input.seconds : undefined;

    return {
      kind: CALL_KIND.SLEEP,
      subject: seconds === undefined ? "" : spanText(seconds),
      input: input === undefined ? textBlock("") : jsonBlock(input),
      output: output === undefined ? undefined : sleepOutput(output),
    };
  },
  [AGENT_TOOL.SCHEDULE_WAKEUP]: ({ input, output }) => {
    if (isRecord(input) && input.stop === true) {
      return namedCall(CALL_KIND.CANCEL_WAKEUP, input, output, undefined);
    }

    const booked = isRecord(output) ? output.wakeup : undefined;

    const held =
      isRecord(booked) && isWireNumber(booked.delaySeconds) ? booked.delaySeconds : undefined;

    const asked =
      isRecord(input) && isWireNumber(input.delaySeconds) ? input.delaySeconds : undefined;

    const seconds = held ?? asked;

    return {
      kind: CALL_KIND.SCHEDULE_WAKEUP,
      subject: seconds === undefined ? "" : spanText(seconds),
      input: input === undefined ? textBlock("") : jsonBlock(input),
      output: output === undefined ? undefined : jsonBlock(output),
    };
  },
  [AGENT_TOOL.SEND_SLACK_MESSAGE]: ({ input, output }) => slackMessageView(input, output),
  [AGENT_TOOL.LIST_WORKSPACE_MEMBERS]: ({ input, output }) =>
    namedCall(CALL_KIND.WORKSPACE_MEMBERS, input, output, undefined),
  [AGENT_TOOL.LIST_SLACK_CHANNELS]: ({ input, output }) =>
    namedCall(CALL_KIND.SLACK_CHANNELS, input, output, undefined),
  [AGENT_TOOL.READ_SLACK]: ({ input, output }) =>
    namedCall(CALL_KIND.SLACK_READ, input, output, undefined),
  [AGENT_TOOL.REACT_SLACK]: ({ input, output }) =>
    reactionCall(CALL_KIND.SLACK_REACT, input, output, "emoji"),
  [AGENT_TOOL.DRAFT_MCP_SERVER]: ({ input, output }) =>
    namedCall(CALL_KIND.MCP_SERVER_DRAFT, input, output, "name"),
  [AGENT_TOOL.SEND_FEEDBACK]: ({ input, output }) =>
    namedCall(CALL_KIND.SEND_FEEDBACK, input, output, undefined),
  [AGENT_TOOL.SEND_TO_USER]: ({ input, output }) =>
    namedCall(CALL_KIND.SEND_TO_USER, input, output, "text"),
  [AGENT_TOOL.READ_CHAT_MESSAGES]: ({ input, output }) =>
    namedCall(CALL_KIND.CHAT_READ, input, output, undefined),
  [AGENT_TOOL.READ_CHAT_THREAD]: ({ input, output }) =>
    namedCall(CALL_KIND.CHAT_THREAD_READ, input, output, undefined),
  [AGENT_TOOL.SEARCH_CHAT]: ({ input, output }) =>
    namedCall(CALL_KIND.CHAT_SEARCH, input, output, "keywords"),
  [AGENT_TOOL.REACT_CHAT]: ({ input, output }) =>
    reactionCall(CALL_KIND.CHAT_REACT, input, output, "name"),
  [AGENT_TOOL.REACT_TO_AGENT]: ({ input, output }) =>
    reactionCall(CALL_KIND.AGENT_REACT, input, output, "name"),
  [AGENT_TOOL.EDIT_CHAT]: ({ input, output }) =>
    namedCall(CALL_KIND.CHAT_EDIT, input, output, "text"),
  [AGENT_TOOL.CREATE_MANAGER]: ({ input, output }) =>
    namedCall(CALL_KIND.START_AGENT, input, output, "message"),
  [AGENT_TOOL.SETTINGS]: ({ input, output }) => namedCall(CALL_KIND.OTHER, input, output, "key"),
  [AGENT_TOOL.LIST_OPEN_ASKS]: ({ input, output }) =>
    namedCall(CALL_KIND.OTHER, input, output, undefined),
  [AGENT_TOOL.SKILLS]: ({ input, output }) => namedCall(CALL_KIND.OTHER, input, output, "action"),
  [AGENT_TOOL.WORKSPACE_SETUP]: ({ input, output }) =>
    namedCall(CALL_KIND.OTHER, input, output, "subject"),
} as const satisfies Record<AgentTool, ToolReader>;

type RetiredTool = Exclude<
  (typeof RETIRED_TOOL)[keyof typeof RETIRED_TOOL],
  | typeof RETIRED_TOOL.POST_CHAT
  | typeof RETIRED_TOOL.READ_CHAT
  | typeof RETIRED_TOOL.RESOLVE_ASK
  | typeof RETIRED_TOOL.EDIT_CHANNEL
  | typeof RETIRED_TOOL.CREATE_CHANNEL
  | typeof RETIRED_TOOL.UPDATE_CHANNEL
  | typeof RETIRED_TOOL.MOVE_THREAD
  | typeof RETIRED_TOOL.SHOW_CODE
  | typeof RETIRED_TOOL.DRAW_ON_BOARD
  | typeof RETIRED_TOOL.LOOK_AT_BOARD
  | typeof RETIRED_TOOL.QUEUE_QUESTION
  | typeof RETIRED_TOOL.WITHDRAW_QUESTION
  | typeof RETIRED_TOOL.END_CALL
>;

const RETIRED_TOOL_VIEWS = {
  [RETIRED_TOOL.WEB_FETCH]: ({ input, output }) => ({
    kind: CALL_KIND.WEB_PAGE,
    subject: pageName(stringAt(input, "url") ?? ""),
    page: stringAt(input, "url") ?? "",
    input: textBlock(stringAt(input, "url") ?? ""),
    output: output === undefined ? undefined : wordsOutput(output, "content"),
  }),
  [RETIRED_TOOL.SEARCH_WEB]: READ_WEB_SEARCH,
  [RETIRED_TOOL.LIST_CODING_AGENTS]: ({ input, output }) =>
    namedCall(CALL_KIND.LIST_AGENTS, input, output, undefined),
  [RETIRED_TOOL.EDIT_PLAN]: AGENT_TOOL_VIEWS[AGENT_TOOL.EDIT_DESCRIPTION],
  [RETIRED_TOOL.SHOW_IMAGE]: SHOWN_MEDIA_CALL,
  [RETIRED_TOOL.READ_CODING_AGENT]: ({ input, output }) =>
    namedCall(CALL_KIND.READ_AGENT, input, output, "agentId"),
  [RETIRED_TOOL.MESSAGE_CODING_AGENT]: ({ input, output }) =>
    namedCall(CALL_KIND.MESSAGE_AGENT, input, output, "text"),
  [RETIRED_TOOL.START_CODING_AGENT]: ({ input, output }) =>
    namedCall(
      CALL_KIND.START_AGENT,
      input,
      output,
      stringAt(input, "prompt") === undefined ? "task" : "prompt",
    ),
  [RETIRED_TOOL.MOVE_TASK]: ({ input, output }) =>
    answeredCall(CALL_KIND.MOVE_TASK, input, output, "task", "name"),
  [RETIRED_TOOL.CLOSE_INBOX_ITEM]: READ_INBOX_CALL,
  [RETIRED_TOOL.REPLY_INBOX]: READ_INBOX_CALL,
  [RETIRED_TOOL.POST_TO_INBOX]: READ_INBOX_CALL,
  [RETIRED_TOOL.READ_INBOX]: READ_INBOX_CALL,
  [RETIRED_TOOL.READ_THREADS]: READ_INBOX_CALL,
  [RETIRED_TOOL.LIST_ISSUES]: ({ input, output }) =>
    namedCall(CALL_KIND.LIST_ISSUES, input, output, undefined),
  [RETIRED_TOOL.READ_ISSUE]: ({ input, output }) => issueCall(CALL_KIND.READ_ISSUE, input, output),
  [RETIRED_TOOL.CREATE_ISSUE]: ({ input, output }) =>
    issueCall(CALL_KIND.CREATE_ISSUE, input, output),
  [RETIRED_TOOL.UPDATE_ISSUE]: ({ input, output }) =>
    issueCall(CALL_KIND.UPDATE_ISSUE, input, output),
  [RETIRED_TOOL.REMEMBER]: SAVE_MEMORY_CALL,
  [RETIRED_TOOL.RECALL]: SEARCH_MEMORY_CALL,
  [RETIRED_TOOL.RESOLVE_THREAD]: ({ input, output }) =>
    namedCall(CALL_KIND.RESOLVE_THREAD, input, output, undefined),
  [RETIRED_TOOL.REOPEN_THREAD]: ({ input, output }) =>
    namedCall(CALL_KIND.REOPEN_THREAD, input, output, undefined),
  [RETIRED_TOOL.END_TURN]: ({ input, output }) =>
    namedCall(CALL_KIND.END_TURN, input, output, undefined),
  [RETIRED_TOOL.POST_THREAD]: READ_INBOX_CALL,
  [RETIRED_TOOL.WITHDRAW_ASK]: READ_INBOX_CALL,
  [RETIRED_TOOL.LIST_THREADS]: READ_INBOX_CALL,
  [RETIRED_TOOL.READ_THREAD]: READ_INBOX_CALL,
  [RETIRED_TOOL.SEND_TO_USER]: AGENT_TOOL_VIEWS[AGENT_TOOL.SEND_TO_USER],
  [RETIRED_TOOL.READ_CHAT_MESSAGES]: AGENT_TOOL_VIEWS[AGENT_TOOL.READ_CHAT_MESSAGES],
  [RETIRED_TOOL.READ_CHAT_THREAD]: AGENT_TOOL_VIEWS[AGENT_TOOL.READ_CHAT_THREAD],
  [RETIRED_TOOL.SEARCH_CHAT]: AGENT_TOOL_VIEWS[AGENT_TOOL.SEARCH_CHAT],
  [RETIRED_TOOL.ADD_SUGGESTION]: ({ input, output }) =>
    namedCall(CALL_KIND.ADD_SUGGESTION, input, output, "label"),
  [RETIRED_TOOL.CREATE_AUTOMATION]: SAVED_AUTOMATION_CALL,
  [RETIRED_TOOL.UPDATE_AUTOMATION]: SAVED_AUTOMATION_CALL,
  [RETIRED_TOOL.RANK_INBOX]: ({ input, output }) =>
    namedCall(CALL_KIND.OTHER, input, output, undefined),
} as const satisfies Record<RetiredTool, ToolReader>;

const OTHER_TOOL_VIEWS = {
  [CLAUDE_CODE_TOOL.AGENT]: ({ input, output }) => subagentCallView(input, output),
  [CODEX_TOOL.SUBAGENT]: ({ input, output }) => subagentCallView(input, output),
  [CLAUDE_CODE_TOOL.SEND_MESSAGE]: ({ input, output }) =>
    namedCall(CALL_KIND.WORKER_MESSAGE, input, output, "to"),
  [CLAUDE_CODE_TOOL.TASK_STOP]: ({ input, output }) =>
    namedCall(
      CALL_KIND.STOP_BACKGROUND,
      input,
      output,
      stringAt(input, "task_id") === undefined ? "shell_id" : "task_id",
    ),
  [EVE_TOOL.TASK_WAIT]: ({ input, output }) =>
    namedCall(CALL_KIND.WORKER_WAIT, input, output, undefined),
  [EVE_TOOL.TASK_CANCEL]: ({ input, output, jobs }) => ({
    ...namedCall(CALL_KIND.WORKER_CANCEL, input, output, undefined),
    subject: stoppedTask(input, jobs),
  }),
  [CONNECTION_TOOL.SEARCH]: ({ input, output }) =>
    connectionCall(CALL_KIND.SEARCH_TOOLS, "query", input, output),
  [CONNECTION_TOOL.EXECUTE]: ({ input, output }) =>
    connectionCall(CALL_KIND.MCP_TOOL, "tool", input, output),
} satisfies Readonly<Record<string, ToolReader>>;

const TOOL_VIEWS: ReadonlyMap<string, ToolReader> = new Map(
  Object.entries({ ...AGENT_TOOL_VIEWS, ...RETIRED_TOOL_VIEWS, ...OTHER_TOOL_VIEWS }),
);

export function toolCallView(input: {
  readonly tool: string;
  readonly input: WireValue | undefined;
  readonly output: WireValue | undefined;
  readonly jobs?: WorkerJobs | undefined;
}): ToolCallView {
  const call = { ...input, jobs: input.jobs };

  return (
    TOOL_VIEWS.get(input.tool)?.(call) ??
    remoteToolView(input.tool, input.input, input.output) ??
    nativeMcpView(input.tool, input.input, input.output) ?? {
      kind: CALL_KIND.OTHER,
      subject: input.tool,
      input: input.input === undefined ? textBlock("") : jsonBlock(input.input),
      output: input.output === undefined ? undefined : jsonBlock(input.output),
    }
  );
}

export const TOOL_TARGET = {
  AGENT: "agent",
  PAGE: "page",
  DESCRIPTION: "description",
  INBOX: "inbox",
  TASK: "task",
  COMMENT: "comment",
  PULL_REQUEST: "pull-request",
  MESSAGE: "message",
  SLACK_MESSAGE: "slack-message",
} as const;

export interface SlackMessageAuthor {
  readonly name: string;
  readonly picture: string | undefined;
}

export type ToolTarget =
  | { readonly kind: typeof TOOL_TARGET.AGENT; readonly agent: string }
  | { readonly kind: typeof TOOL_TARGET.PAGE; readonly page: string }
  | { readonly kind: typeof TOOL_TARGET.DESCRIPTION }
  | {
      readonly kind: typeof TOOL_TARGET.INBOX;
      readonly key?: string;
      readonly item?: string;
    }
  | {
      readonly kind: typeof TOOL_TARGET.TASK;
      readonly task: string;
      readonly agent?: string;
    }
  | {
      readonly kind: typeof TOOL_TARGET.COMMENT;
      readonly task: string;
      readonly page: string | undefined;
      readonly media?: string | undefined;
      readonly thread: string | undefined;
    }
  | { readonly kind: typeof TOOL_TARGET.PULL_REQUEST; readonly url: string }
  | { readonly kind: typeof TOOL_TARGET.MESSAGE; readonly message: string }
  | {
      readonly kind: typeof TOOL_TARGET.SLACK_MESSAGE;
      readonly url: string;
      readonly author: SlackMessageAuthor | undefined;
    };

export function placeOfCommentTarget(
  target: Extract<ToolTarget, { readonly kind: typeof TOOL_TARGET.COMMENT }>,
): LinkDestination {
  const taskId = target.task;

  const on =
    target.media !== undefined
      ? { mediaId: target.media }
      : target.page === undefined
        ? undefined
        : { pageId: target.page };

  const thread =
    target.thread === undefined ? undefined : commentPlace({ taskId }, target.thread, on);

  if (thread !== undefined) return thread;

  return target.page === undefined
    ? { kind: LINK_DESTINATION.TASK, taskId }
    : { kind: LINK_DESTINATION.PAGE, taskId, pageId: target.page };
}

export function placeOfTaskTarget(
  target: Extract<ToolTarget, { readonly kind: typeof TOOL_TARGET.TASK }>,
): LinkDestination {
  return target.agent === undefined
    ? { kind: LINK_DESTINATION.TASK, taskId: target.task }
    : { kind: LINK_DESTINATION.AGENT, taskId: target.task, agentId: target.agent };
}

export const TARGET_HINT = {
  [TOOL_TARGET.AGENT]: "Open the agent",
  [TOOL_TARGET.PAGE]: "Open the page",
  [TOOL_TARGET.DESCRIPTION]: "Open the description",
  [TOOL_TARGET.INBOX]: "Open the Inbox",
  [TOOL_TARGET.TASK]: "Open the task",
  [TOOL_TARGET.COMMENT]: "Open the comments",
  [TOOL_TARGET.PULL_REQUEST]: "Open the pull request",
  [TOOL_TARGET.MESSAGE]: "Open the message",
  [TOOL_TARGET.SLACK_MESSAGE]: "Open the message in Slack",
} as const satisfies Record<ToolTarget["kind"], string>;

interface TargetedCall {
  readonly tool: string;
  readonly callId: string;
  readonly input: WireValue | undefined;
  readonly output: WireValue | undefined;
}

const TASK_TARGET: ToolTarget = { kind: TOOL_TARGET.DESCRIPTION };
const INBOX_TARGET: ToolTarget = { kind: TOOL_TARGET.INBOX };

function namedThread(call: TargetedCall): ToolTarget {
  const key = stringAt(call.input, "key");

  if (key === undefined || key === "") return INBOX_TARGET;
  const answered = isRecord(call.output) ? call.output.thread : undefined;

  const threads = isRecord(call.output) && isWireArray(call.output.inbox) ? call.output.inbox : [];

  const item = stringAt(
    stringAt(answered, "key") === key
      ? answered
      : threads.find((thread) => stringAt(thread, "key") === key),
    "id",
  );

  return item === undefined
    ? { kind: TOOL_TARGET.INBOX, key }
    : { kind: TOOL_TARGET.INBOX, key, item };
}

function readThread(call: TargetedCall): ToolTarget {
  const thread = isRecord(call.output) ? call.output.thread : undefined;
  const item = stringAt(thread, "id");
  const key = stringAt(thread, "key");

  if (item === undefined || key === undefined || stringAt(thread, "agentId") !== undefined) {
    return INBOX_TARGET;
  }

  return { kind: TOOL_TARGET.INBOX, key, item };
}

function namedAgent(call: TargetedCall): ToolTarget | undefined {
  const answer = isRecord(call.output) ? call.output.agent : undefined;
  const agent = stringAt(answer, "id") ?? stringAt(call.input, "agentId");

  if (agent === undefined || onAnotherTask(call)) return undefined;

  return { kind: TOOL_TARGET.AGENT, agent };
}

function onAnotherTask(call: TargetedCall): boolean {
  const answer = isRecord(call.output) ? call.output.agent : undefined;

  return isRecord(answer) && answer.onYourTask === false;
}

function startedAgent(call: TargetedCall): ToolTarget | undefined {
  const answer = isRecord(call.output) ? call.output.agent : undefined;
  const agent = stringAt(answer, "id");

  if (agent === undefined || onAnotherTask(call)) return undefined;

  return { kind: TOOL_TARGET.AGENT, agent };
}

function changedAgent(call: TargetedCall): ToolTarget | undefined {
  return agentUpdateKind(call.input) === CALL_KIND.ARCHIVE_AGENT ? undefined : namedAgent(call);
}

function planOf(task: string | undefined): ToolTarget {
  return task === undefined ? TASK_TARGET : { kind: TOOL_TARGET.TASK, task };
}

function namedDescription(call: TargetedCall): ToolTarget {
  return planOf(stringAt(call.input, "taskId"));
}

function commentedOn(call: TargetedCall): ToolTarget {
  const task = stringAt(call.input, "taskId");

  if (task === undefined) return TASK_TARGET;
  const answer = isRecord(call.output) ? call.output.page : undefined;
  const media = stringAt(call.input, "media") ?? stringAt(call.output, "mediaId");

  return {
    kind: TOOL_TARGET.COMMENT,
    task,
    page: stringAt(call.input, "page") ?? stringAt(answer, "id"),
    ...(media === undefined ? undefined : { media }),
    thread: stringAt(call.input, "thread") ?? stringAt(call.output, "thread"),
  };
}

function lookedDescription(call: TargetedCall): ToolTarget {
  if (threadPictureOf(call.input) !== undefined) return INBOX_TARGET;
  const address = stringAt(call.input, "address");

  return planOf(
    address === undefined ? undefined : descriptionAttachmentOf(address.trim())?.taskId,
  );
}

function threadPictureOf(input: WireValue | undefined) {
  const address = stringAt(input, "address");

  return address === undefined ? undefined : inboxAttachmentOf(address.trim());
}

function answeredTask(call: TargetedCall): ToolTarget | undefined {
  const answer = isRecord(call.output) ? call.output.task : undefined;
  const task = stringAt(answer, "id");

  return task === undefined ? undefined : { kind: TOOL_TARGET.TASK, task };
}

function shownPage(call: TargetedCall): ToolTarget | undefined {
  const answer = isRecord(call.output) ? call.output.page : undefined;
  const page = stringAt(answer, "id");

  return page === undefined ? undefined : { kind: TOOL_TARGET.PAGE, page };
}

export function shownPageVersion(
  call: TargetedCall,
): { readonly page: string; readonly version: number } | undefined {
  if (call.tool !== AGENT_TOOL.SHOW_PAGE || call.output === undefined || callRefused(call.output)) {
    return undefined;
  }

  const answer = isRecord(call.output) ? call.output.page : undefined;
  const page = stringAt(answer, "id");
  const version = isRecord(answer) ? answer.version : undefined;

  return page === undefined || !Predicate.isNumber(version) ? undefined : { page, version };
}

function readPage(call: TargetedCall): ToolTarget | undefined {
  const answer = isRecord(call.output) ? call.output.page : undefined;
  const own = isRecord(answer) && (answer.isYourTask === true || answer.isYours === true);

  return own ? shownPage(call) : undefined;
}

function openedPullRequest(call: TargetedCall): ToolTarget | undefined {
  const url = stringAt(call.output, "url");

  return url === undefined ? undefined : { kind: TOOL_TARGET.PULL_REQUEST, url };
}

function reactedMessage(call: TargetedCall): ToolTarget | undefined {
  const message = stringAt(call.input, "message_id");

  return message === undefined ? undefined : { kind: TOOL_TARGET.MESSAGE, message };
}

function reactedAgentMessage(call: TargetedCall): ToolTarget | undefined {
  const message = stringAt(call.output, "messageId");

  return message === undefined ? namedAgent(call) : { kind: TOOL_TARGET.MESSAGE, message };
}

function reactedSlackMessage(call: TargetedCall): ToolTarget | undefined {
  const url = stringAt(call.output, "link");

  if (url === undefined) return undefined;
  const answered = isRecord(call.output) ? call.output.author : undefined;
  const name = stringAt(answered, "name");

  const author = name === undefined ? undefined : { name, picture: stringAt(answered, "avatar") };

  return { kind: TOOL_TARGET.SLACK_MESSAGE, url, author };
}

const TOOL_TARGETS: ReadonlyMap<string, (call: TargetedCall) => ToolTarget | undefined> = new Map<
  AgentTool | (typeof RETIRED_TOOL)[keyof typeof RETIRED_TOOL],
  (call: TargetedCall) => ToolTarget | undefined
>([
  [AGENT_TOOL.SHOW_PAGE, shownPage],
  [AGENT_TOOL.READ_PAGE, readPage],
  [AGENT_TOOL.READ_AGENT, namedAgent],
  [AGENT_TOOL.MESSAGE_AGENT, namedAgent],
  [AGENT_TOOL.START_AGENT, startedAgent],
  [AGENT_TOOL.UNARCHIVE_AGENT, namedAgent],
  [AGENT_TOOL.STOP_AGENT, namedAgent],
  [AGENT_TOOL.REACT_TO_AGENT, reactedAgentMessage],
  [AGENT_TOOL.REACT_SLACK, reactedSlackMessage],
  [AGENT_TOOL.REACT_CHAT, reactedMessage],
  [AGENT_TOOL.UPDATE_TASK, answeredTask],
  [AGENT_TOOL.CREATE_TASK, answeredTask],
  [AGENT_TOOL.READ_TASK, answeredTask],
  [AGENT_TOOL.UPDATE_AGENT, changedAgent],
  [RETIRED_TOOL.READ_CODING_AGENT, namedAgent],
  [RETIRED_TOOL.MESSAGE_CODING_AGENT, namedAgent],
  [RETIRED_TOOL.START_CODING_AGENT, startedAgent],
  [AGENT_TOOL.EDIT_DESCRIPTION, namedDescription],
  [RETIRED_TOOL.EDIT_PLAN, namedDescription],
  [AGENT_TOOL.LOOK_AT_PICTURE, lookedDescription],
  [AGENT_TOOL.READ_COMMENTS, commentedOn],
  [AGENT_TOOL.REPLY_TO_COMMENT, commentedOn],
  [AGENT_TOOL.UPDATE_COMMENT, commentedOn],
  [RETIRED_TOOL.RESOLVE_THREAD, commentedOn],
  [RETIRED_TOOL.REOPEN_THREAD, commentedOn],
  [AGENT_TOOL.OPEN_PULL_REQUEST, openedPullRequest],
  [AGENT_TOOL.POST_PULL_REQUEST_EVIDENCE, openedPullRequest],
  [AGENT_TOOL.POST_THREAD, namedThread],
  [RETIRED_TOOL.POST_THREAD, namedThread],
  [RETIRED_TOOL.POST_TO_INBOX, namedThread],
  [AGENT_TOOL.WITHDRAW_ASK, namedThread],
  [RETIRED_TOOL.WITHDRAW_ASK, namedThread],
  [RETIRED_TOOL.CLOSE_INBOX_ITEM, () => INBOX_TARGET],
  [AGENT_TOOL.LIST_THREADS, () => INBOX_TARGET],
  [RETIRED_TOOL.LIST_THREADS, () => INBOX_TARGET],
  [AGENT_TOOL.READ_THREAD, readThread],
  [RETIRED_TOOL.READ_THREAD, readThread],
  [RETIRED_TOOL.READ_THREADS, () => INBOX_TARGET],
  [RETIRED_TOOL.READ_INBOX, () => INBOX_TARGET],
  [RETIRED_TOOL.REPLY_INBOX, () => INBOX_TARGET],
]);

export function callRefused(output: WireValue | undefined): boolean {
  return stringAt(output, "reason") !== undefined;
}

export function toolTarget(call: TargetedCall): ToolTarget | undefined {
  if (call.output === undefined || callRefused(call.output)) return undefined;

  return TOOL_TARGETS.get(call.tool)?.(call);
}

export interface TargetPlace {
  readonly workspace: string;
  readonly holder: MentionHolder | undefined;
  readonly agentId: string | undefined;
}

export function targetLink(target: ToolTarget, place: TargetPlace): string | undefined {
  if (target.kind === TOOL_TARGET.PULL_REQUEST || target.kind === TOOL_TARGET.SLACK_MESSAGE) {
    return target.url;
  }

  if (place.workspace === "") return undefined;
  const linked = (at: LinkDestination) => linkOf(at, place.workspace);

  switch (target.kind) {
    case TOOL_TARGET.TASK:
      return linked({ kind: LINK_DESTINATION.TASK, taskId: target.task });
    case TOOL_TARGET.DESCRIPTION: {
      const taskId = place.holder?.taskId;

      return taskId === undefined
        ? undefined
        : linked({ kind: LINK_DESTINATION.TASK, taskId: taskId });
    }

    case TOOL_TARGET.COMMENT:
      return linked(placeOfCommentTarget(target));

    case TOOL_TARGET.PAGE: {
      const taskId = place.holder?.taskId;

      if (taskId !== undefined) {
        return linked({ kind: LINK_DESTINATION.PAGE, taskId: taskId, pageId: target.page });
      }

      return place.agentId === undefined
        ? undefined
        : linked({ kind: LINK_DESTINATION.PAGE, agentId: place.agentId, pageId: target.page });
    }

    case TOOL_TARGET.INBOX:
      return target.item === undefined || place.agentId === undefined
        ? undefined
        : linked({
            kind: LINK_DESTINATION.INBOX_ITEM,
            agentId: place.agentId,
            itemId: target.item,
          });
    case TOOL_TARGET.MESSAGE:
      return place.agentId === undefined
        ? undefined
        : linked({
            kind: LINK_DESTINATION.MESSAGE,
            agentId: place.agentId,
            messageId: target.message,
          });
    case TOOL_TARGET.AGENT:
      return linked({ kind: LINK_DESTINATION.AGENT, agentId: target.agent });
  }
}

const AGENT_CALL_TOOLS: ReadonlySet<string> = new Set([
  AGENT_TOOL.READ_AGENT,
  AGENT_TOOL.READ_AGENT_CHANGES,
  AGENT_TOOL.MESSAGE_AGENT,
  AGENT_TOOL.START_AGENT,
  AGENT_TOOL.CREATE_MANAGER,
  AGENT_TOOL.ARCHIVE_AGENT,
  AGENT_TOOL.UNARCHIVE_AGENT,
  AGENT_TOOL.STOP_AGENT,
  AGENT_TOOL.UPDATE_AGENT,
  RETIRED_TOOL.READ_CODING_AGENT,
  RETIRED_TOOL.MESSAGE_CODING_AGENT,
  RETIRED_TOOL.START_CODING_AGENT,
]);

export interface CalledAgent {
  readonly id: string | undefined;
  readonly title: string | undefined;
  readonly model?: string | undefined;
}

export function calledAgent(call: Omit<TargetedCall, "callId">): CalledAgent | undefined {
  if (!AGENT_CALL_TOOLS.has(call.tool)) return undefined;
  const answer = isRecord(call.output) ? call.output.agent : undefined;
  const id = stringAt(answer, "id") ?? stringAt(call.input, "agentId");
  const title = stringAt(answer, "title");
  const model = stringAt(answer, "model");

  if (id === undefined && title === undefined) return undefined;

  return model === undefined ? { id, title } : { id, title, model };
}

const DELEGATION_FIELD = {
  TASK: "task",
  MESSAGE: "message",
  MODEL: "model",
  EFFORT: "effort",
  RESULT: "result",
  PROMPT: "prompt",
  DESCRIPTION: "description",
} as const;

export interface DelegationView {
  readonly task: string;
  readonly title?: string;
  readonly choice: ModelChoice | undefined;
  readonly result: string | undefined;
}

export function delegationView(
  part: {
    readonly input: WireValue | undefined;
    readonly output: WireValue | undefined;
  },
  own: ModelChoice | undefined,
): DelegationView {
  const settled =
    stringAt(part.output, DELEGATION_FIELD.MODEL) !== undefined &&
    stringAt(part.output, DELEGATION_FIELD.EFFORT) !== undefined;

  const model = settled
    ? stringAt(part.output, DELEGATION_FIELD.MODEL)
    : (stringAt(part.input, DELEGATION_FIELD.MODEL) ?? own?.model);

  const effort = settled
    ? stringAt(part.output, DELEGATION_FIELD.EFFORT)
    : (stringAt(part.input, DELEGATION_FIELD.EFFORT) ?? own?.effort);

  const title = stringAt(part.input, DELEGATION_FIELD.DESCRIPTION)?.trim();

  return {
    task:
      stringAt(part.input, DELEGATION_FIELD.TASK) ??
      stringAt(part.input, DELEGATION_FIELD.MESSAGE) ??
      stringAt(part.input, DELEGATION_FIELD.PROMPT) ??
      "",
    ...(title === undefined || title === "" ? undefined : { title }),
    choice: model !== undefined && effort !== undefined ? { model, effort } : undefined,
    result:
      stringAt(part.output, DELEGATION_FIELD.RESULT) ??
      (isWireString(part.output) ? part.output : undefined),
  };
}
