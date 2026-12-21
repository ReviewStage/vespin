import { Array as Arr, Predicate, Struct } from "effect";
import type { IntegrationProvider } from "./integration-wire.js";
import { COMPUTER_ACTION, type ComputerAction } from "./machine-command-wire.js";
import { cardTitle } from "./plain-words.js";
import { countWords } from "./words.js";

export const CALL_KIND = {
  COMMAND: "command",
  MACHINE_COMMAND: "mac-command",
  BROWSER: "browser",
  COMPUTER: "computer",
  READ_FILE: "read-file",
  WRITE_FILE: "write-file",
  EDIT: "edit",
  SEARCH: "search",
  WEB_SEARCH: "web-search",
  WEB_PAGE: "web-page",
  LOAD_SKILL: "load-skill",
  LOOK_AT_PICTURE: "look-at-picture",
  LOOK_AT_THREAD_PICTURE: "look-at-thread-picture",
  READ_DESCRIPTION_PDF: "read-description-pdf",
  EDIT_DESCRIPTION: "edit-description",
  TODOS: "todos",
  INBOX_POST: "inbox-post",
  INBOX_CLOSE: "inbox-close",
  INBOX_READ: "inbox-read",
  INBOX_THREAD_READ: "inbox-thread-read",
  INBOX_REPLY: "inbox-reply",
  INBOX_WITHDRAW: "inbox-withdraw",
  WORKER: "worker",
  WORKER_WAIT: "worker-wait",
  WORKER_CANCEL: "worker-cancel",
  WORKER_MESSAGE: "worker-message",
  STOP_BACKGROUND: "stop-background",
  LIST_AGENTS: "list-agents",
  READ_AGENT: "read-agent",
  MESSAGE_AGENT: "message-agent",
  START_AGENT: "start-agent",
  ADD_SUGGESTION: "add-suggestion",
  ARCHIVE_AGENT: "archive-agent",
  UNARCHIVE_AGENT: "unarchive-agent",
  LIST_MODELS: "list-models",
  LIST_MACHINES: "list-machines",
  STOP_AGENT: "stop-agent",
  LIST_PORTS: "list-ports",
  SHARE_PORT: "share-port",
  UNSHARE_PORT: "unshare-port",
  READ_SANDBOX_SETUP: "read-sandbox-setup",
  EDIT_SANDBOX_SETUP: "edit-sandbox-setup",
  EDIT_RUN_ACTION: "edit-run-action",
  UPDATE_AGENT: "update-agent",
  READ_TASK: "read-task",
  CREATE_SECTION: "create-section",
  DELETE_SECTION: "delete-section",
  LIST_AUTOMATIONS: "list-automations",
  CREATE_AUTOMATION: "create-automation",
  UPDATE_AUTOMATION: "update-automation",
  DELETE_AUTOMATION: "delete-automation",
  RUN_AUTOMATION: "run-automation",
  MOVE_TASK: "move-task",
  UPDATE_TASK: "update-task",
  LIST_ISSUES: "list-issues",
  READ_ISSUE: "read-issue",
  CREATE_ISSUE: "create-issue",
  UPDATE_ISSUE: "update-issue",
  CREATE_TASK: "create-task",
  SHOW_PAGE: "show-page",
  READ_PAGE: "read-page",
  SHOW_IMAGE: "show-image",
  OPEN_PULL_REQUEST: "open-pull-request",
  PULL_REQUEST_EVIDENCE: "pull-request-evidence",
  SLEEP: "sleep",
  SLACK_MESSAGE: "slack-message",
  SLACK_CHANNELS: "slack-channels",
  WORKSPACE_MEMBERS: "workspace-members",
  SLACK_READ: "slack-read",
  SLACK_REACT: "slack-react",
  MCP_SERVER_DRAFT: "mcp-server-draft",
  SEND_FEEDBACK: "send-feedback",
  SCHEDULE_WAKEUP: "schedule-wakeup",
  CANCEL_WAKEUP: "cancel-wakeup",
  END_TURN: "end-turn",
  SEND_TO_USER: "send-to-user",
  CHAT_READ: "chat-read",
  CHAT_THREAD_READ: "chat-thread-read",
  CHAT_SEARCH: "chat-search",
  CHAT_REACT: "chat-react",
  AGENT_REACT: "agent-react",
  CHAT_EDIT: "chat-edit",
  LIST_TASKS: "list-tasks",
  REMEMBER: "remember",
  RECALL: "recall",
  LIST_MEMORIES: "list-memories",
  FORGET_MEMORY: "forget-memory",
  READ_COMMENTS: "read-comments",
  REPLY_TO_COMMENT: "reply-to-comment",
  RESOLVE_THREAD: "resolve-thread",
  REOPEN_THREAD: "reopen-thread",
  SEARCH_TOOLS: "search-tools",
  MCP_TOOL: "mcp-tool",
  OTHER: "other",
} as const;

export type CallKind = (typeof CALL_KIND)[keyof typeof CALL_KIND];

export const CALL_WORDS = {
  [CALL_KIND.COMMAND]: { verb: "Ran", code: true },
  [CALL_KIND.MACHINE_COMMAND]: { verb: "Ran", code: true },
  [CALL_KIND.BROWSER]: { verb: "Used the browser", code: false },
  [CALL_KIND.COMPUTER]: { verb: "Used an app", code: false },
  [CALL_KIND.READ_FILE]: { verb: "Read", code: true },
  [CALL_KIND.WRITE_FILE]: { verb: "Wrote", code: true },
  [CALL_KIND.EDIT]: { verb: "Edited", code: true },
  [CALL_KIND.SEARCH]: { verb: "Searched for", code: true },
  [CALL_KIND.WEB_SEARCH]: { verb: "Searched the web for", code: false },
  [CALL_KIND.WEB_PAGE]: { verb: "Fetched", code: true },
  [CALL_KIND.LOAD_SKILL]: { verb: "Loaded skill", code: true },
  [CALL_KIND.LOOK_AT_PICTURE]: { verb: "Looked at a picture in the description", code: false },
  [CALL_KIND.LOOK_AT_THREAD_PICTURE]: { verb: "Looked at a picture in a thread", code: false },
  [CALL_KIND.READ_DESCRIPTION_PDF]: { verb: "Read a PDF in the description:", code: false },
  [CALL_KIND.EDIT_DESCRIPTION]: { verb: "Updated the description:", code: false },
  [CALL_KIND.TODOS]: { verb: "Updated the to-dos:", code: false },
  [CALL_KIND.INBOX_POST]: { verb: "Posted a thread:", code: false },
  [CALL_KIND.INBOX_CLOSE]: { verb: "Resolved a thread:", code: false },
  [CALL_KIND.INBOX_READ]: { verb: "Read threads", code: false },
  [CALL_KIND.INBOX_THREAD_READ]: { verb: "Read a thread:", code: false },
  [CALL_KIND.INBOX_REPLY]: { verb: "Replied in a thread:", code: false },
  [CALL_KIND.INBOX_WITHDRAW]: { verb: "Withdrew an ask:", code: false },
  [CALL_KIND.WORKER]: { verb: "Asked the worker", code: false },
  [CALL_KIND.WORKER_WAIT]: { verb: "Waited for the worker", code: false },
  [CALL_KIND.WORKER_CANCEL]: { verb: "Stopped the worker", code: false },
  [CALL_KIND.WORKER_MESSAGE]: { verb: "Messaged the worker", code: false },
  [CALL_KIND.STOP_BACKGROUND]: { verb: "Stopped", code: true },
  [CALL_KIND.LIST_AGENTS]: { verb: "Listed the agents", code: false },
  [CALL_KIND.READ_AGENT]: { verb: "Read the agent", code: false },
  [CALL_KIND.MESSAGE_AGENT]: { verb: "Messaged the agent", code: false },
  [CALL_KIND.SLACK_MESSAGE]: { verb: "Sent on Slack:", code: false },
  [CALL_KIND.SLACK_CHANNELS]: { verb: "Listed the Slack channels", code: false },
  [CALL_KIND.WORKSPACE_MEMBERS]: { verb: "Listed the members", code: false },
  [CALL_KIND.SLACK_READ]: { verb: "Read Slack", code: false },
  [CALL_KIND.SLACK_REACT]: { verb: "Reacted on Slack:", code: false },
  [CALL_KIND.MCP_SERVER_DRAFT]: { verb: "Drafted an MCP server:", code: true },
  [CALL_KIND.SEND_FEEDBACK]: { verb: "Sent feedback", code: false },
  [CALL_KIND.START_AGENT]: { verb: "Started an agent", code: false },
  [CALL_KIND.ADD_SUGGESTION]: { verb: "Suggested:", code: false },
  [CALL_KIND.ARCHIVE_AGENT]: { verb: "Archived the agent", code: false },
  [CALL_KIND.UNARCHIVE_AGENT]: { verb: "Unarchived the agent", code: false },
  [CALL_KIND.LIST_MODELS]: { verb: "Listed the models", code: false },
  [CALL_KIND.LIST_MACHINES]: { verb: "Listed the machines", code: false },
  [CALL_KIND.STOP_AGENT]: { verb: "Stopped the agent", code: false },
  [CALL_KIND.LIST_PORTS]: { verb: "Listed the ports", code: false },
  [CALL_KIND.SHARE_PORT]: { verb: "Shared port", code: true },
  [CALL_KIND.UNSHARE_PORT]: { verb: "Stopped sharing the port", code: false },
  [CALL_KIND.READ_SANDBOX_SETUP]: { verb: "Read the cloud setup", code: false },
  [CALL_KIND.EDIT_SANDBOX_SETUP]: { verb: "Saved a cloud setup script", code: false },
  [CALL_KIND.EDIT_RUN_ACTION]: { verb: "Changed the run actions", code: false },
  [CALL_KIND.UPDATE_AGENT]: { verb: "Changed the agent", code: false },
  [CALL_KIND.READ_TASK]: { verb: "Read the task", code: false },
  [CALL_KIND.CREATE_SECTION]: { verb: "Made the section", code: false },
  [CALL_KIND.DELETE_SECTION]: { verb: "Deleted the section", code: false },
  [CALL_KIND.LIST_AUTOMATIONS]: { verb: "Listed the automations", code: false },
  [CALL_KIND.CREATE_AUTOMATION]: { verb: "Made the automation", code: false },
  [CALL_KIND.UPDATE_AUTOMATION]: { verb: "Changed the automation", code: false },
  [CALL_KIND.DELETE_AUTOMATION]: { verb: "Deleted the automation", code: false },
  [CALL_KIND.RUN_AUTOMATION]: { verb: "Ran the automation", code: false },
  [CALL_KIND.MOVE_TASK]: { verb: "Moved the task", code: false },
  [CALL_KIND.UPDATE_TASK]: { verb: "Updated the task", code: false },
  [CALL_KIND.LIST_ISSUES]: { verb: "Listed the issues", code: false },
  [CALL_KIND.READ_ISSUE]: { verb: "Read the issue", code: false },
  [CALL_KIND.CREATE_ISSUE]: { verb: "Filed the issue", code: false },
  [CALL_KIND.UPDATE_ISSUE]: { verb: "Updated the issue", code: false },
  [CALL_KIND.CREATE_TASK]: { verb: "Made the task", code: false },
  [CALL_KIND.SHOW_PAGE]: { verb: "Showed a page:", code: false },
  [CALL_KIND.READ_PAGE]: { verb: "Read the page", code: false },
  [CALL_KIND.SHOW_IMAGE]: { verb: "Showed", code: true },
  [CALL_KIND.OPEN_PULL_REQUEST]: { verb: "Opened pull request", code: false },
  [CALL_KIND.PULL_REQUEST_EVIDENCE]: {
    verb: "Wrote How I checked this on pull request",
    code: false,
  },
  [CALL_KIND.SLEEP]: { verb: "Waited", code: false },
  [CALL_KIND.SCHEDULE_WAKEUP]: { verb: "Set a wakeup in", code: false },
  [CALL_KIND.CANCEL_WAKEUP]: { verb: "Canceled the wakeup", code: false },
  [CALL_KIND.END_TURN]: { verb: "Ended the turn", code: false },
  [CALL_KIND.SEND_TO_USER]: { verb: "Said in the chat:", code: false },
  [CALL_KIND.CHAT_READ]: { verb: "Read the chat", code: false },
  [CALL_KIND.CHAT_THREAD_READ]: { verb: "Read a thread of the chat", code: false },
  [CALL_KIND.CHAT_SEARCH]: { verb: "Searched the chat:", code: false },
  [CALL_KIND.CHAT_REACT]: { verb: "Reacted in the chat:", code: false },
  [CALL_KIND.AGENT_REACT]: { verb: "Reacted to the agent's message:", code: false },
  [CALL_KIND.CHAT_EDIT]: { verb: "Edited in the chat:", code: false },
  [CALL_KIND.LIST_TASKS]: { verb: "Listed the tasks", code: false },
  [CALL_KIND.REMEMBER]: { verb: "Saved to memory:", code: false },
  [CALL_KIND.RECALL]: { verb: "Recalled", code: false },
  [CALL_KIND.LIST_MEMORIES]: { verb: "Listed the memories", code: false },
  [CALL_KIND.FORGET_MEMORY]: { verb: "Forgot a memory", code: false },
  [CALL_KIND.READ_COMMENTS]: { verb: "Read the comments", code: false },
  [CALL_KIND.REPLY_TO_COMMENT]: { verb: "Replied to a comment:", code: false },
  [CALL_KIND.RESOLVE_THREAD]: { verb: "Resolved a thread", code: false },
  [CALL_KIND.REOPEN_THREAD]: { verb: "Reopened a thread", code: false },
  [CALL_KIND.SEARCH_TOOLS]: { verb: "Searched the tools", code: false },
  [CALL_KIND.MCP_TOOL]: { verb: "Ran", code: true },
  [CALL_KIND.OTHER]: { verb: "Used", code: true },
} as const satisfies Record<CallKind, { verb: string; code: boolean }>;

const ON_YOUR_MAC = "On your Mac";

const BROWSER_ACTION_WORDS: ReadonlyMap<string, string> = new Map([
  ["list", "listed the tabs"],
  ["open", "opened"],
  ["navigate", "went to a page"],
  ["back", "went back"],
  ["forward", "went forward"],
  ["click", "clicked"],
  ["type", "typed"],
  ["key", "pressed a key"],
  ["scroll", "scrolled"],
  ["wait", "waited"],
  ["screenshot", "took a screenshot"],
  ["snapshot", "read the page"],
  ["console", "read the console"],
  ["close", "closed"],
  ["record", "started recording"],
  ["mark", "marked recording"],
  ["stop_recording", "stopped recording"],
]);

const COMPUTER_ACTION_WORDS = {
  [COMPUTER_ACTION.LIST_APPS]: "Listed the apps",
  [COMPUTER_ACTION.GET_APP_STATE]: "Looked at",
  [COMPUTER_ACTION.CLICK]: "Clicked in",
  [COMPUTER_ACTION.TYPE_TEXT]: "Typed in",
  [COMPUTER_ACTION.PRESS_KEY]: "Pressed a key in",
  [COMPUTER_ACTION.SCROLL]: "Scrolled in",
  [COMPUTER_ACTION.DRAG]: "Dragged in",
  [COMPUTER_ACTION.SET_VALUE]: "Set a value in",
  [COMPUTER_ACTION.PERFORM_SECONDARY_ACTION]: "Acted in",
  [COMPUTER_ACTION.RECORD]: "Started recording",
  [COMPUTER_ACTION.MARK]: "Marked recording",
  [COMPUTER_ACTION.STOP_RECORDING]: "Stopped recording",
} as const satisfies { readonly [Action in ComputerAction]: string };

const COMPUTER_ACTION_NOT_RUN_WORDS = {
  [COMPUTER_ACTION.LIST_APPS]: "Didn't list the apps",
  [COMPUTER_ACTION.GET_APP_STATE]: "Didn't look at",
  [COMPUTER_ACTION.CLICK]: "Didn't click in",
  [COMPUTER_ACTION.TYPE_TEXT]: "Didn't type in",
  [COMPUTER_ACTION.PRESS_KEY]: "Didn't press a key in",
  [COMPUTER_ACTION.SCROLL]: "Didn't scroll in",
  [COMPUTER_ACTION.DRAG]: "Didn't drag in",
  [COMPUTER_ACTION.SET_VALUE]: "Didn't set a value in",
  [COMPUTER_ACTION.PERFORM_SECONDARY_ACTION]: "Didn't act in",
  [COMPUTER_ACTION.RECORD]: "Didn't start recording",
  [COMPUTER_ACTION.MARK]: "Didn't mark recording",
  [COMPUTER_ACTION.STOP_RECORDING]: "Didn't stop recording",
} as const satisfies { readonly [Action in ComputerAction]: string };

export const MACHINE_NOT_RUN_WORDS = {
  COMMAND: "Didn't run",
  APP: "Didn't use",
} as const;

const COMPUTER_ACTIONS: ReadonlySet<string> = new Set(Object.values(COMPUTER_ACTION));

function isComputerAction(action: string): action is ComputerAction {
  return COMPUTER_ACTIONS.has(action);
}

export function computerCallWords(action: string | undefined): string | undefined {
  return action === undefined || !isComputerAction(action)
    ? undefined
    : COMPUTER_ACTION_WORDS[action];
}

export function computerNotRunWords(action: string | undefined): string {
  return action === undefined || !isComputerAction(action)
    ? MACHINE_NOT_RUN_WORDS.APP
    : COMPUTER_ACTION_NOT_RUN_WORDS[action];
}

export function browserCallWords(
  actions: readonly string[],
  tabNamed: boolean,
): string | undefined {
  const said = [
    ...new Set(actions.flatMap((action) => BROWSER_ACTION_WORDS.get(action) ?? [])),
  ].join(", ");

  if (said === "") return undefined;
  const line = `${said.charAt(0).toUpperCase()}${said.slice(1)}`;

  return tabNamed ? `${line} in` : `${line} in the browser`;
}

const AGENT_CALL_WORDS = {
  [CALL_KIND.READ_AGENT]: { verb: "Read", subject: false },
  [CALL_KIND.MESSAGE_AGENT]: { verb: "Messaged", subject: true },
  [CALL_KIND.START_AGENT]: { verb: "Started", subject: true },
  [CALL_KIND.ARCHIVE_AGENT]: { verb: "Archived", subject: false },
  [CALL_KIND.UNARCHIVE_AGENT]: { verb: "Unarchived", subject: false },
  [CALL_KIND.STOP_AGENT]: { verb: "Stopped", subject: false },
  [CALL_KIND.UPDATE_AGENT]: { verb: "Changed", subject: false },
} as const satisfies Partial<Record<CallKind, { verb: string; subject: boolean }>>;

type AgentCallKind = keyof typeof AGENT_CALL_WORDS;

export function isAgentCallKind(kind: CallKind): kind is AgentCallKind {
  return Object.hasOwn(AGENT_CALL_WORDS, kind);
}

export function agentCallLine(kind: AgentCallKind, subject: string | undefined): CallLine {
  const words = AGENT_CALL_WORDS[kind];

  return {
    verb: words.verb,
    subject: words.subject && subject !== undefined ? cardTitle(subject) : undefined,
    code: false,
  };
}

const MADE_CALL_WORDS = {
  [CALL_KIND.SHOW_PAGE]: "Showed",
  [CALL_KIND.READ_PAGE]: "Read",
  [CALL_KIND.EDIT_DESCRIPTION]: "Updated",
  [CALL_KIND.LOOK_AT_PICTURE]: "Looked at a picture in",
  [CALL_KIND.READ_COMMENTS]: "Read the comments on",
  [CALL_KIND.REPLY_TO_COMMENT]: "Replied to a comment on",
  [CALL_KIND.RESOLVE_THREAD]: "Resolved a thread on",
  [CALL_KIND.REOPEN_THREAD]: "Reopened a thread on",
  [CALL_KIND.INBOX_POST]: "Posted",
  [CALL_KIND.INBOX_THREAD_READ]: "Read",
  [CALL_KIND.INBOX_WITHDRAW]: "Withdrew an ask on",
  [CALL_KIND.CREATE_TASK]: "Made",
  [CALL_KIND.READ_TASK]: "Read",
  [CALL_KIND.UPDATE_TASK]: "Updated",
  [CALL_KIND.OPEN_PULL_REQUEST]: "Opened",
  [CALL_KIND.PULL_REQUEST_EVIDENCE]: "Wrote How I checked this on",
  [CALL_KIND.CHAT_REACT]: "Reacted to",
  [CALL_KIND.AGENT_REACT]: "Reacted to a message from",
  [CALL_KIND.SLACK_REACT]: "Reacted on Slack to",
} as const satisfies Partial<Record<CallKind, string>>;

export type MadeCallKind = keyof typeof MADE_CALL_WORDS;

export function isMadeCallKind(kind: CallKind): kind is MadeCallKind {
  return Object.hasOwn(MADE_CALL_WORDS, kind);
}

export function madeCallLine(kind: MadeCallKind): CallLine {
  return { verb: MADE_CALL_WORDS[kind], subject: undefined, code: false };
}

export function reactionLine(line: CallLine, unknownName: string | undefined): CallLine {
  return unknownName === undefined
    ? { ...line, verb: line.verb.replace(/:$/u, ""), subject: undefined }
    : { ...line, subject: unknownName };
}

export function searchToolsLine(query: string | undefined): CallLine {
  const subject = query === undefined || query === "" ? "tools" : `tools for “${query}”`;

  return { verb: "Searched", subject, code: false };
}

export function isCommandKind(kind: CallKind): boolean {
  return kind === CALL_KIND.COMMAND || kind === CALL_KIND.MACHINE_COMMAND;
}

export const CALL_MARK = {
  LEADS: "leads",
  NONE: "none",
} as const;

export type CallMark = (typeof CALL_MARK)[keyof typeof CALL_MARK];

export interface PlacedCall {
  readonly kind: CallKind;
  readonly server?: string | undefined;
  readonly provider?: IntegrationProvider | undefined;
  readonly account?: string | undefined;
}

export function callPlace(call: PlacedCall, mark: CallMark): string | undefined {
  const { kind, server, provider, account } = call;

  if (kind === CALL_KIND.MCP_TOOL || kind === CALL_KIND.SEARCH_TOOLS) {
    if (mark === CALL_MARK.NONE || provider === undefined) return server;

    return account;
  }

  return kind === CALL_KIND.MACHINE_COMMAND || kind === CALL_KIND.COMPUTER
    ? ON_YOUR_MAC
    : undefined;
}

export interface CallLine {
  readonly verb: string;
  readonly subject: string | undefined;
  readonly code: boolean;
}

export function callLine(
  kind: CallKind,
  subject: string | undefined,
  description: string | undefined,
): CallLine {
  const words = CALL_WORDS[kind];

  if (description === undefined) return { verb: words.verb, subject, code: words.code };

  if (
    kind === CALL_KIND.BROWSER ||
    kind === CALL_KIND.COMPUTER ||
    kind === CALL_KIND.OPEN_PULL_REQUEST ||
    kind === CALL_KIND.PULL_REQUEST_EVIDENCE ||
    kind === CALL_KIND.SLACK_MESSAGE ||
    kind === CALL_KIND.READ_SANDBOX_SETUP ||
    kind === CALL_KIND.EDIT_SANDBOX_SETUP ||
    kind === CALL_KIND.EDIT_RUN_ACTION
  ) {
    return { verb: description, subject, code: false };
  }

  return {
    verb: description,
    subject: subject === undefined ? undefined : firstLine(subject),
    code: true,
  };
}

function firstLine(text: string): string {
  return (
    text
      .split("\n")
      .find((line) => line.trim() !== "")
      ?.trim() ?? ""
  );
}

export function commandDescription(description: string | undefined): string | undefined {
  const words = description?.replace(/\s+/gu, " ").trim();

  return words === undefined || words === "" ? undefined : words;
}

const FILE_CALLS: ReadonlySet<CallKind> = new Set([
  CALL_KIND.READ_FILE,
  CALL_KIND.WRITE_FILE,
  CALL_KIND.EDIT,
]);

export function calledFile(
  kind: CallKind,
  files: readonly string[] | undefined,
): string | undefined {
  return FILE_CALLS.has(kind) ? files?.[0] : undefined;
}

export function moreFiles(files: readonly string[] | undefined): string | undefined {
  return files === undefined || files.length < 2 ? undefined : `+${files.length - 1} more`;
}

const WEB_SCHEME = /^https?:\/\//iu;

export function siteName(href: string): string | undefined {
  if (!WEB_SCHEME.test(href) || !URL.canParse(href)) return undefined;

  return new URL(href).hostname.replace(/^www\./u, "");
}

export function pageName(url: string): string {
  return url.replace(/^https?:\/\//, "").replace(/\/$/, "");
}

export const ROW_PART = {
  WORDS: "words",
  CALL: "call",
  LONE_CALL: "lone-call",
  SUBAGENT: "subagent",
  AGENT: "agent",
  NOTE: "note",
  ARRIVED: "arrived",
  NOTICE: "notice",
} as const;

type RowPart = (typeof ROW_PART)[keyof typeof ROW_PART];

export interface RowReading<B> {
  readonly key: (block: B, index: number) => string;
  readonly part: (block: B) => RowPart;
  readonly running: (block: B) => boolean;
}

export const TURN_ROW = {
  BLOCK: "block",
  GROUP: "group",
} as const;

export type TurnRow<B> =
  | { readonly kind: typeof TURN_ROW.BLOCK; readonly key: string; readonly block: B }
  | {
      readonly kind: typeof TURN_ROW.GROUP;
      readonly key: string;
      readonly blocks: readonly B[];
      readonly summary: string;
      readonly open: boolean;
      readonly running: boolean;
    };

export function readAlike<Value>(a: Value, b: Value, depth: number): boolean {
  if (Object.is(a, b)) return true;

  if (Arr.isArray(a) || Arr.isArray(b)) {
    return (
      Arr.isArray(a) &&
      Arr.isArray(b) &&
      a.length === b.length &&
      a.every((item, at) => readAlike(item, b[at], depth))
    );
  }

  if (depth <= 0 || !Predicate.isObject(a) || !Predicate.isObject(b)) return false;
  const keys = Object.keys(a);

  return (
    keys.length === Object.keys(b).length &&
    keys.every((key) => Object.hasOwn(b, key) && readAlike(a[key], b[key], depth - 1))
  );
}

export function sameFieldsBy<T extends object>(
  a: T,
  b: T,
  by: { readonly [K in keyof T]?: (ours: T[K], theirs: T[K]) => boolean },
): boolean {
  const keys = Struct.keys(a);

  return (
    keys.length === Object.keys(b).length &&
    keys.every((key) => {
      const read = by[key];

      return (
        Object.hasOwn(b, key) &&
        (read === undefined ? Object.is(a[key], b[key]) : read(a[key], b[key]))
      );
    })
  );
}

export const TURN_ROW_DEPTH = 3;

export function sameTurnRow<B>(a: TurnRow<B>, b: TurnRow<B>): boolean {
  return readAlike(a, b, TURN_ROW_DEPTH);
}

interface Held {
  readonly calls: number;
  readonly subagents: number;
  readonly startedAgents: number;
  readonly words: number;
}

const WRITTEN_REPLY = "written reply";

function groupSummary({ calls, subagents, startedAgents, words }: Held): string {
  const tools = calls + startedAgents;

  const said = [
    ...(tools > 0 ? [countWords(tools, { one: "tool call", many: "tool calls" })] : []),
    ...(subagents > 0 ? [countWords(subagents, { one: "subagent", many: "subagents" })] : []),
    ...(words > 0 ? [WRITTEN_REPLY] : []),
  ].join(", ");

  return `${said.charAt(0).toUpperCase()}${said.slice(1)}`;
}

function isWork(part: RowPart): boolean {
  return part === ROW_PART.CALL || part === ROW_PART.SUBAGENT || part === ROW_PART.AGENT;
}

function runsWithCalls(part: RowPart): boolean {
  return isWork(part) || part === ROW_PART.NOTE;
}

interface Keyed<B> {
  readonly key: string;
  readonly block: B;
}

export function turnRows<B>(
  blocks: readonly B[],
  read: RowReading<B>,
  turn: {
    readonly moving: boolean;
    readonly delegated?: boolean;
  },
): readonly TurnRow<B>[] {
  const rows: TurnRow<B>[] = [];
  let group: Keyed<B>[] = [];
  const foldsWords = turn.delegated === true && !turn.moving;

  const flush = (trailing: boolean) => {
    const held = counted(group, read);
    const work = held.calls + held.subagents + held.startedAgents;
    const [first] = group;

    if (first === undefined) return;
    const open = trailing && turn.moving;

    if (held.words > 0 || (work > 0 && (group.length > 1 || open))) {
      rows.push({
        kind: TURN_ROW.GROUP,
        key: first.key,
        blocks: group.map((each) => each.block),
        summary: groupSummary(held),
        open,
        running: group.some((each) => read.running(each.block)),
      });
    } else {
      rows.push(
        ...group.map((each) => ({ kind: TURN_ROW.BLOCK, key: each.key, block: each.block })),
      );
    }

    group = [];
  };

  for (const [index, block] of blocks.entries()) {
    const each = { key: read.key(block, index), block };

    const part = read.part(block);

    if (runsWithCalls(part) || (foldsWords && part === ROW_PART.WORDS)) {
      group.push(each);
      continue;
    }

    flush(false);
    rows.push({ kind: TURN_ROW.BLOCK, key: each.key, block });
  }

  flush(true);

  return rows;
}

function counted<B>(blocks: readonly Keyed<B>[], read: RowReading<B>): Held {
  let calls = 0;
  let subagents = 0;
  let startedAgents = 0;
  let words = 0;

  for (const { block } of blocks) {
    const part = read.part(block);

    if (part === ROW_PART.CALL || part === ROW_PART.LONE_CALL) calls += 1;

    if (part === ROW_PART.SUBAGENT) subagents += 1;

    if (part === ROW_PART.AGENT) startedAgents += 1;

    if (part === ROW_PART.WORDS) words += 1;
  }

  return { calls, subagents, startedAgents, words };
}
