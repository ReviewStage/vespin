import {
  GITHUB_HOST,
  githubRepositoryFullNameSchema,
  isGithubHost,
  isGithubRepositoryName,
  isLowercaseUuid,
} from "@repo/wire";
import { Schema as EffectSchema, Option } from "effect";
import { isUtcDayKey } from "./admin-wire.js";
import { HOST_WIRE, hostConnectPath, hostUserCodeOf } from "./host-wire.js";
import { inAppScheme, isLinkHome, LINK_ORIGIN, RESERVED_WORKSPACE_SLUGS } from "./link-home.js";
import { parsedUrl } from "./parsed-url.js";
import { taskNumberIn, writtenTaskKeyOf } from "./workspace-key.js";

export { commitShaSchema } from "@repo/wire";

export const LINK_DESTINATION = {
  HOME: "home",
  BOARD: "board",
  TASK: "task",
  SECTION: "section",
  COMMENT: "comment",
  VERSION: "version",
  PAGE: "page",
  AGENT: "agent",
  WORKER: "worker",
  CHANGES: "changes",
  PULL_REQUEST_THREAD: "pull-request-thread",
  MESSAGE: "message",
  INBOX: "inbox",
  INBOX_ITEM: "inbox-item",
  AUTOMATIONS: "automations",
  AUTOMATION: "automation",
  AUTOMATION_RUN: "automation-run",
  SETTINGS: "settings",
  PERSON: "person",
  ADMIN: "admin",
} as const;

export const ADMIN_LINK_SECTION = {
  COST: "cost",
  BILLING: "billing",
  RELIABILITY: "reliability",
  AGENTS: "agents",
  TOOLS: "tools",
  PROMPTS: "prompts",
  WORKSPACES: "workspaces",
  USERS: "users",
  LIMITS: "limits",
} as const;

export type AdminLinkSection = (typeof ADMIN_LINK_SECTION)[keyof typeof ADMIN_LINK_SECTION];

const ADMIN_LINK_SECTIONS: ReadonlySet<string> = new Set(Object.values(ADMIN_LINK_SECTION));

export const PULL_REQUEST_THREAD_VIEW = {
  CONVERSATION: "conversation",
  FILES: "files",
} as const;

export type PullRequestThreadView =
  (typeof PULL_REQUEST_THREAD_VIEW)[keyof typeof PULL_REQUEST_THREAD_VIEW];

const THREAD_VIEWS: ReadonlySet<string> = new Set(Object.values(PULL_REQUEST_THREAD_VIEW));

const STEP = {
  PLAN: "plan",
  TASK: "task",
  TASKS: "tasks",
  VERSION: "version",
  PAGE: "page",
  WORK: "work",
  AGENT: "agent",
  WORKER: "worker",
  CHANGES: "changes",
  THREAD: "thread",
  MESSAGE: "message",
  FILES: "files",
  INBOX: "inbox",
  CHANNEL: "channel",
  AUTOMATIONS: "automations",
  AUTOMATION: "automation",
  RUN: "run",
  SETTINGS: "settings",
  PERSON: "person",
  ADMIN: "admin",
  USER: "user",
  WORKSPACE: "workspace",
  DAY: "day",
} as const;

const COMMENT_QUERY = "comment";

const MACHINE_FRAGMENT = "machine-";

const TASK_STEPS: ReadonlySet<string> = new Set([STEP.PLAN, STEP.TASK]);

export function currentTaskPath(path: string): string {
  const [, workspace, step, rest] = /^\/([^/?#]+)\/([^/?#]+)(.*)$/su.exec(path) ?? [];

  return workspace !== undefined && step === STEP.PLAN
    ? `/${workspace}/${STEP.TASK}${rest ?? ""}`
    : path;
}

const LINK_BOUNDS = {
  MAX_LINK_CHARS: 24_000,
  MAX_STEP_CHARS: 200,
} as const;

const ID = /^[A-Za-z0-9_-]+$/u;

const WORKSPACE_PLACES: ReadonlySet<string> = new Set([
  LINK_DESTINATION.HOME,
  LINK_DESTINATION.BOARD,
]);

const SETTINGS_PAGE = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/u;

const WHOLE = /^\d{1,15}$/u;

const ANCHOR = /^[\p{L}\p{M}\p{N}\p{Pc}-]+$/u;

export const GITHUB_ORIGIN = `https://${GITHUB_HOST}`;

export const GITHUB_DEFAULT_BRANCH = "HEAD";

export { githubRepositoryFullNameSchema };

export const GITHUB_PAGE = {
  PULL_REQUEST: "pull-request",
  ISSUE: "issue",
  FILE: "file",
  FOLDER: "folder",
} as const;

const GITHUB_STEP = {
  [GITHUB_PAGE.PULL_REQUEST]: "pull",
  [GITHUB_PAGE.ISSUE]: "issues",
  [GITHUB_PAGE.FILE]: "blob",
  [GITHUB_PAGE.FOLDER]: "tree",
} as const;

const WEB_PROTOCOLS: ReadonlySet<string> = new Set(["https:", "http:"]);

const OPENABLE_LINK_MAX_CHARS = 2_048;

const OPENABLE_SCHEME = {
  WEB: /^https?:\/\//iu,
  MAIL: /^mailto:/iu,
} as const;

const COMMIT = /^[0-9a-f]{7,40}$/u;

const LINES_FRAGMENT = /^#L(\d{1,9})(?:-L(\d{1,9}))?$/u;

const PAGE_NUMBER = /^[1-9]\d{0,8}$/u;

const MENTION_PROTOCOL = "mention:";

const LEGACY_PROTOCOL = "luke:";

const SCHEME_PROTOCOLS: ReadonlySet<string> = new Set([MENTION_PROTOCOL, LEGACY_PROTOCOL]);

export const SCHEME_LINK_HOST = {
  PLAN: "plan",
  FILE: "file",
  FOLDER: "folder",
  MCP: "mcp",
  DATE: "date",
  MAC_APP: "mac-app",
  COMPUTER: "computer",
  MACHINE: "machine",
  SLACK_USER: "slack-user",
  SLACK_USERGROUP: "slack-usergroup",
} as const;

export type SchemeLinkHost = (typeof SCHEME_LINK_HOST)[keyof typeof SCHEME_LINK_HOST];

export const MENTION_SIGIL = "@";

const LABEL_SPECIAL = /[[\]\\]/gu;

const LABEL_ESCAPE = /\\([[\]\\])/gu;

const TARGET_BREAKING = /[()<>\s]/gu;

const TARGET_SPECIAL = /[()!'*]/gu;

const SPACE_CODE = 0x20;
const DELETE_CODE = 0x7f;

const idSchema = EffectSchema.String.check(
  EffectSchema.isMaxLength(LINK_BOUNDS.MAX_STEP_CHARS),
  EffectSchema.isPattern(ID),
);

const anchorSchema = EffectSchema.String.check(EffectSchema.isPattern(ANCHOR));

const pageAnchorSchema = EffectSchema.String.check(
  EffectSchema.isMaxLength(LINK_BOUNDS.MAX_STEP_CHARS),
  EffectSchema.isPattern(ANCHOR),
);

const wholeSchema = EffectSchema.Int.check(EffectSchema.isGreaterThanOrEqualTo(0));

const linkDestinationSchema = EffectSchema.Union([
  EffectSchema.Struct({ kind: EffectSchema.Literal(LINK_DESTINATION.HOME) }),
  EffectSchema.Struct({ kind: EffectSchema.Literal(LINK_DESTINATION.BOARD) }),
  EffectSchema.Struct({ kind: EffectSchema.Literal(LINK_DESTINATION.TASK), taskId: idSchema }),
  EffectSchema.Struct({
    kind: EffectSchema.Literal(LINK_DESTINATION.SECTION),
    taskId: idSchema,
    anchor: anchorSchema,
  }),
  EffectSchema.Struct({
    kind: EffectSchema.Literal(LINK_DESTINATION.COMMENT),
    taskId: idSchema,
    mediaId: idSchema,
    threadId: idSchema,
  }),
  EffectSchema.Struct({
    kind: EffectSchema.Literal(LINK_DESTINATION.COMMENT),
    agentId: idSchema,
    mediaId: idSchema,
    threadId: idSchema,
  }),
  EffectSchema.Struct({
    kind: EffectSchema.Literal(LINK_DESTINATION.COMMENT),
    agentId: idSchema,
    pageId: idSchema,
    threadId: idSchema,
  }),
  EffectSchema.Struct({
    kind: EffectSchema.Literal(LINK_DESTINATION.COMMENT),
    taskId: idSchema,
    pageId: EffectSchema.optionalKey(idSchema),
    threadId: idSchema,
  }),
  EffectSchema.Struct({
    kind: EffectSchema.Literal(LINK_DESTINATION.VERSION),
    taskId: idSchema,
    revision: wholeSchema,
  }),
  EffectSchema.Struct({
    kind: EffectSchema.Literal(LINK_DESTINATION.PAGE),
    taskId: idSchema,
    pageId: idSchema,
    anchor: EffectSchema.optionalKey(pageAnchorSchema),
  }),
  EffectSchema.Struct({
    kind: EffectSchema.Literal(LINK_DESTINATION.PAGE),
    agentId: idSchema,
    pageId: idSchema,
    anchor: EffectSchema.optionalKey(pageAnchorSchema),
  }),
  EffectSchema.Struct({
    kind: EffectSchema.Literal(LINK_DESTINATION.AGENT),
    taskId: EffectSchema.optionalKey(idSchema),
    agentId: idSchema,
  }),
  EffectSchema.Struct({
    kind: EffectSchema.Literal(LINK_DESTINATION.WORKER),
    taskId: EffectSchema.optionalKey(idSchema),
    agentId: idSchema,
    callId: idSchema,
  }),
  EffectSchema.Struct({
    kind: EffectSchema.Literal(LINK_DESTINATION.CHANGES),
    taskId: EffectSchema.optionalKey(idSchema),
    agentId: idSchema,
  }),
  EffectSchema.Struct({
    kind: EffectSchema.Literal(LINK_DESTINATION.PULL_REQUEST_THREAD),
    taskId: EffectSchema.optionalKey(idSchema),
    agentId: idSchema,
    threadId: idSchema,
    view: EffectSchema.Literals(Object.values(PULL_REQUEST_THREAD_VIEW)),
  }),
  EffectSchema.Struct({
    kind: EffectSchema.Literal(LINK_DESTINATION.MESSAGE),
    taskId: EffectSchema.optionalKey(idSchema),
    agentId: idSchema,
    messageId: idSchema,
  }),
  EffectSchema.Struct({
    kind: EffectSchema.Literal(LINK_DESTINATION.INBOX),
  }),
  EffectSchema.Struct({
    kind: EffectSchema.Literal(LINK_DESTINATION.INBOX_ITEM),
    taskId: idSchema,
    itemId: idSchema,
    messageId: EffectSchema.optionalKey(idSchema),
  }),
  EffectSchema.Struct({
    kind: EffectSchema.Literal(LINK_DESTINATION.INBOX_ITEM),
    agentId: idSchema,
    itemId: idSchema,
    messageId: EffectSchema.optionalKey(idSchema),
  }),
  EffectSchema.Struct({
    kind: EffectSchema.Literal(LINK_DESTINATION.INBOX_ITEM),
    itemId: idSchema,
    messageId: EffectSchema.optionalKey(idSchema),
  }),
  EffectSchema.Struct({ kind: EffectSchema.Literal(LINK_DESTINATION.AUTOMATIONS) }),
  EffectSchema.Struct({
    kind: EffectSchema.Literal(LINK_DESTINATION.AUTOMATION),
    automationId: idSchema,
  }),
  EffectSchema.Struct({
    kind: EffectSchema.Literal(LINK_DESTINATION.AUTOMATION_RUN),
    automationId: idSchema,
    runId: idSchema,
  }),
  EffectSchema.Struct({
    kind: EffectSchema.Literal(LINK_DESTINATION.PERSON),
    userId: idSchema,
    machineId: EffectSchema.optionalKey(idSchema),
  }),
  EffectSchema.Struct({
    kind: EffectSchema.Literal(LINK_DESTINATION.SETTINGS),
    page: EffectSchema.optionalKey(
      EffectSchema.String.check(EffectSchema.isPattern(SETTINGS_PAGE)),
    ),
    sub: EffectSchema.optionalKey(EffectSchema.String.check(EffectSchema.isPattern(SETTINGS_PAGE))),
  }),
  EffectSchema.Struct({
    kind: EffectSchema.Literal(LINK_DESTINATION.ADMIN),
    section: EffectSchema.optionalKey(EffectSchema.Literals(Object.values(ADMIN_LINK_SECTION))),
    userId: EffectSchema.optionalKey(idSchema),
    workspaceId: EffectSchema.optionalKey(idSchema),
    day: EffectSchema.optionalKey(
      EffectSchema.String.check(EffectSchema.makeFilter((value: string) => isUtcDayKey(value))),
    ),
  }),
]);

export type LinkDestination = typeof linkDestinationSchema.Type;

export type LinkDestinationKind = LinkDestination["kind"];

export interface ReadLink {
  readonly workspace: string;
  readonly place: LinkDestination;
}

const readPlace = EffectSchema.decodeUnknownOption(linkDestinationSchema);

export const isLinkDestination = EffectSchema.is(linkDestinationSchema);

export function encodedStep(step: string): string {
  return encodeURIComponent(step).replace(
    TARGET_SPECIAL,
    (special) => `%${special.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

export function encodedPath(path: string): string {
  return path.split("/").map(encodedStep).join("/");
}

export function decodedStep(step: string): string | undefined {
  try {
    return decodeURIComponent(step);
  } catch {
    return undefined;
  }
}

export function machineOfFragment(fragment: string): string | undefined {
  if (!fragment.startsWith(MACHINE_FRAGMENT)) return undefined;
  const machineId = decodedStep(fragment.slice(MACHINE_FRAGMENT.length));

  return machineId !== undefined && ID.test(machineId) ? machineId : undefined;
}

function boundedStep(step: string): string | undefined {
  return step.length > LINK_BOUNDS.MAX_STEP_CHARS * 3 ? undefined : decodedStep(step);
}

function namesItemPicture(more: readonly string[]): boolean {
  const [step, id, ...after] = more;

  return step === STEP.FILES && id !== undefined && isLowercaseUuid(id) && after.length === 0;
}

function inboxItemFields(itemId: string, more: readonly string[]) {
  const [step, messageId, ...after] = more;

  if (more.length === 0 || namesItemPicture(more)) {
    return { kind: LINK_DESTINATION.INBOX_ITEM, itemId };
  }

  return step === STEP.MESSAGE && messageId !== undefined && after.length === 0
    ? { kind: LINK_DESTINATION.INBOX_ITEM, itemId, messageId }
    : undefined;
}

function taskStepOf(step: string): string {
  const key = writtenTaskKeyOf(step);

  return key === undefined ? step : String(key.number);
}

function taskFields(taskId: string, rest: readonly string[]) {
  const [step, id, ...more] = rest;

  if (step === STEP.AGENT && id !== undefined) return agentFields(taskId, id, more);

  if (step === STEP.INBOX && id !== undefined) {
    const item = inboxItemFields(id, more);

    return item === undefined ? undefined : { ...item, taskId: taskId };
  }

  if (id === undefined || more.length > 0) return undefined;

  switch (step) {
    case STEP.VERSION:
      return WHOLE.test(id)
        ? { kind: LINK_DESTINATION.VERSION, taskId: taskId, revision: Number(id) }
        : undefined;
    case STEP.PAGE:
      return { kind: LINK_DESTINATION.PAGE, taskId: taskId, pageId: id };
    case STEP.WORK:
      return WHOLE.test(id) ? { kind: LINK_DESTINATION.TASK, taskId: taskId } : undefined;
    case STEP.WORKER:
      return { kind: LINK_DESTINATION.TASK, taskId: taskId };
    case STEP.FILES:
      return isLowercaseUuid(id) ? { kind: LINK_DESTINATION.TASK, taskId: taskId } : undefined;
    default:
      return undefined;
  }
}

function agentFields(taskId: string | undefined, agentId: string, rest: readonly string[]) {
  const [step, id, ...more] = rest;
  const task = taskId === undefined ? {} : { taskId: taskId };

  if (step === undefined) return { kind: LINK_DESTINATION.AGENT, ...task, agentId };

  if (step === STEP.CHANGES && id === undefined)
    return { kind: LINK_DESTINATION.CHANGES, ...task, agentId };

  if (step === STEP.CHANGES) return threadFields(task, agentId, rest);

  if (step === STEP.INBOX && taskId === undefined && id !== undefined) {
    const item = inboxItemFields(id, more);

    return item === undefined ? undefined : { ...item, agentId };
  }

  if (id === undefined || more.length > 0) return undefined;

  if (step === STEP.MESSAGE)
    return { kind: LINK_DESTINATION.MESSAGE, ...task, agentId, messageId: id };

  if (step === STEP.PAGE && taskId === undefined)
    return { kind: LINK_DESTINATION.PAGE, agentId, pageId: id };

  if (step === STEP.WORKER) return { kind: LINK_DESTINATION.WORKER, ...task, agentId, callId: id };

  return undefined;
}

function threadFields(
  task: { readonly taskId?: string },
  agentId: string,
  rest: readonly string[],
) {
  const [, view, step, threadId, ...more] = rest;

  if (view === undefined || !THREAD_VIEWS.has(view) || step !== STEP.THREAD) return undefined;

  if (threadId === undefined || more.length > 0) return undefined;

  return { kind: LINK_DESTINATION.PULL_REQUEST_THREAD, ...task, agentId, threadId, view };
}

function placeFields(steps: readonly string[]) {
  const [step, id, ...rest] = steps;

  if (step !== undefined && TASK_STEPS.has(step)) {
    return id === undefined ? undefined : taskFields(id, rest);
  }

  switch (step) {
    case undefined:
      return { kind: LINK_DESTINATION.HOME };
    case STEP.TASKS:
      return id === undefined ? { kind: LINK_DESTINATION.BOARD } : undefined;
    case STEP.AGENT:
      return id === undefined ? undefined : agentFields(undefined, id, rest);
    case STEP.INBOX:
      return inboxFields(id, rest);
    case STEP.CHANNEL:
      return id === undefined || rest.length > 0 ? undefined : { kind: LINK_DESTINATION.INBOX };
    case STEP.AUTOMATIONS:
      return id === undefined ? { kind: LINK_DESTINATION.AUTOMATIONS } : undefined;
    case STEP.AUTOMATION:
      if (id === undefined) return undefined;

      if (rest.length === 0) return { kind: LINK_DESTINATION.AUTOMATION, automationId: id };

      return rest.length === 2 && rest[0] === STEP.RUN
        ? { kind: LINK_DESTINATION.AUTOMATION_RUN, automationId: id, runId: rest[1] }
        : undefined;
    case STEP.PERSON:
      return id === undefined || rest.length > 0
        ? undefined
        : { kind: LINK_DESTINATION.PERSON, userId: id };
    case STEP.SETTINGS:
      return settingsFields(id, rest);
    case STEP.ADMIN:
      return adminFields(id, rest);
    default:
      return undefined;
  }
}

function settingsFields(page: string | undefined, rest: readonly string[]) {
  if (page === undefined) return { kind: LINK_DESTINATION.SETTINGS };

  if (rest.length === 0) return { kind: LINK_DESTINATION.SETTINGS, page };

  return rest.length === 1 ? { kind: LINK_DESTINATION.SETTINGS, page, sub: rest[0] } : undefined;
}

function inboxFields(step: string | undefined, rest: readonly string[]) {
  if (step === undefined) return { kind: LINK_DESTINATION.INBOX };

  if (TASK_STEPS.has(step)) {
    const [taskId, ...more] = rest;

    return taskId === undefined || more.length > 0 ? undefined : { kind: LINK_DESTINATION.INBOX };
  }

  return inboxItemFields(step, rest);
}

function adminFields(step: string | undefined, rest: readonly string[]) {
  if (step === undefined) return { kind: LINK_DESTINATION.ADMIN };
  const [id, ...more] = rest;

  if (more.length > 0) return undefined;

  if (step === STEP.USER)
    return id === undefined ? undefined : { kind: LINK_DESTINATION.ADMIN, userId: id };

  if (step === STEP.WORKSPACE)
    return id === undefined ? undefined : { kind: LINK_DESTINATION.ADMIN, workspaceId: id };

  if (step === STEP.DAY)
    return id === undefined ? undefined : { kind: LINK_DESTINATION.ADMIN, day: id };

  return id === undefined && ADMIN_LINK_SECTIONS.has(step)
    ? { kind: LINK_DESTINATION.ADMIN, section: step }
    : undefined;
}

function taskLink(taskId: string, hash: string): LinkDestination | undefined {
  if (hash === "" || hash === "#") {
    return Option.getOrUndefined(readPlace({ kind: LINK_DESTINATION.TASK, taskId: taskId }));
  }

  const anchor = decodedStep(hash.slice(1))?.toLowerCase();

  return Option.getOrUndefined(
    readPlace({ kind: LINK_DESTINATION.SECTION, taskId: taskId, anchor }),
  );
}

const isAnchor = EffectSchema.is(pageAnchorSchema);

export function fragmentAnchor(hash: string): string | undefined {
  const anchor = decodedStep(hash.replace(/^#/u, ""))?.toLowerCase();

  return anchor !== undefined && isAnchor(anchor) ? anchor : undefined;
}

function anchoredPlace(place: LinkDestination | undefined, hash: string) {
  if (place?.kind !== LINK_DESTINATION.PAGE) return place;
  const anchor = fragmentAnchor(hash);

  return anchor === undefined ? place : { ...place, anchor };
}

function commentFields(steps: readonly string[], threadId: string) {
  const [holder, holderId, step, id, ...more] = steps;

  if (holder === undefined || holderId === undefined || id === undefined || more.length > 0) {
    return undefined;
  }

  const home = TASK_STEPS.has(holder)
    ? { taskId: holderId }
    : holder === STEP.AGENT
      ? { agentId: holderId }
      : undefined;

  const on =
    step === STEP.PAGE
      ? { pageId: id }
      : step === STEP.FILES && isLowercaseUuid(id)
        ? { mediaId: id }
        : undefined;

  return home === undefined || on === undefined
    ? undefined
    : { kind: LINK_DESTINATION.COMMENT, ...home, ...on, threadId };
}

function commentOnPlace(
  steps: readonly string[],
  thread: readonly string[],
  hash: string,
): LinkDestination | undefined {
  const [threadId] = thread;

  if (thread.length !== 1 || threadId === undefined || fragmentAnchor(hash) !== undefined) {
    return undefined;
  }

  return Option.getOrUndefined(readPlace(commentFields(steps, threadId)));
}

function personLink(userId: string, hash: string): LinkDestination | undefined {
  const machineId = machineOfFragment(hash.replace(/^#/u, ""));

  return Option.getOrUndefined(
    readPlace({
      kind: LINK_DESTINATION.PERSON,
      userId,
      ...(machineId !== undefined && { machineId }),
    }),
  );
}

function placePath(place: LinkDestination): readonly string[] {
  switch (place.kind) {
    case LINK_DESTINATION.HOME:
      return [];
    case LINK_DESTINATION.BOARD:
      return [STEP.TASKS];
    case LINK_DESTINATION.TASK:
    case LINK_DESTINATION.SECTION:
      return [STEP.TASK, place.taskId];
    case LINK_DESTINATION.COMMENT:
      return commentPath(place);
    case LINK_DESTINATION.VERSION:
      return [STEP.TASK, place.taskId, STEP.VERSION, String(place.revision)];
    case LINK_DESTINATION.PAGE:
      return "taskId" in place
        ? [STEP.TASK, place.taskId, STEP.PAGE, place.pageId]
        : [STEP.AGENT, place.agentId, STEP.PAGE, place.pageId];
    case LINK_DESTINATION.AGENT:
      return agentPath(place.taskId, place.agentId);
    case LINK_DESTINATION.WORKER:
      return [...agentPath(place.taskId, place.agentId), STEP.WORKER, place.callId];
    case LINK_DESTINATION.CHANGES:
      return [...agentPath(place.taskId, place.agentId), STEP.CHANGES];
    case LINK_DESTINATION.PULL_REQUEST_THREAD:
      return [
        ...agentPath(place.taskId, place.agentId),
        STEP.CHANGES,
        place.view,
        STEP.THREAD,
        place.threadId,
      ];
    case LINK_DESTINATION.MESSAGE:
      return [...agentPath(place.taskId, place.agentId), STEP.MESSAGE, place.messageId];
    case LINK_DESTINATION.INBOX:
      return [STEP.INBOX];
    case LINK_DESTINATION.INBOX_ITEM:
      return [...inboxItemPath(place), ...messagePath(place.messageId)];
    case LINK_DESTINATION.AUTOMATIONS:
      return [STEP.AUTOMATIONS];
    case LINK_DESTINATION.AUTOMATION:
      return [STEP.AUTOMATION, place.automationId];
    case LINK_DESTINATION.AUTOMATION_RUN:
      return [STEP.AUTOMATION, place.automationId, STEP.RUN, place.runId];
    case LINK_DESTINATION.PERSON:
      return [STEP.PERSON, place.userId];
    case LINK_DESTINATION.SETTINGS:
      if (place.page === undefined) return [STEP.SETTINGS];

      return place.sub === undefined
        ? [STEP.SETTINGS, place.page]
        : [STEP.SETTINGS, place.page, place.sub];
    case LINK_DESTINATION.ADMIN:
      if (place.userId !== undefined) return [STEP.ADMIN, STEP.USER, place.userId];

      if (place.workspaceId !== undefined) return [STEP.ADMIN, STEP.WORKSPACE, place.workspaceId];

      if (place.day !== undefined) return [STEP.ADMIN, STEP.DAY, place.day];

      return place.section === undefined ? [STEP.ADMIN] : [STEP.ADMIN, place.section];
  }
}

function commentPath(place: CommentDestination): readonly string[] {
  const holder = "taskId" in place ? [STEP.TASK, place.taskId] : [STEP.AGENT, place.agentId];

  if ("mediaId" in place) return [...holder, STEP.FILES, place.mediaId];

  return place.pageId === undefined ? holder : [...holder, STEP.PAGE, place.pageId];
}

function inboxItemPath(
  place: Extract<LinkDestination, { readonly kind: typeof LINK_DESTINATION.INBOX_ITEM }>,
): readonly string[] {
  if ("taskId" in place && place.taskId !== undefined) {
    return [STEP.TASK, place.taskId, STEP.INBOX, place.itemId];
  }

  return "agentId" in place
    ? [STEP.AGENT, place.agentId, STEP.INBOX, place.itemId]
    : [STEP.INBOX, place.itemId];
}

function messagePath(messageId: string | undefined): readonly string[] {
  return messageId === undefined ? [] : [STEP.MESSAGE, messageId];
}

function agentPath(taskId: string | undefined, agentId: string): readonly string[] {
  return taskId === undefined ? [STEP.AGENT, agentId] : [STEP.TASK, taskId, STEP.AGENT, agentId];
}

export function linkOf(place: LinkDestination, workspace: string): string {
  const link = [LINK_ORIGIN, workspace, ...placePath(place)]
    .map((step, index) => (index === 0 ? step : encodedStep(step)))
    .join("/");

  if (place.kind === LINK_DESTINATION.SECTION && place.anchor !== "") {
    return `${link}#${encodedStep(place.anchor)}`;
  }

  if (place.kind === LINK_DESTINATION.PAGE && place.anchor !== undefined) {
    return `${link}#${encodedStep(place.anchor)}`;
  }

  if (place.kind === LINK_DESTINATION.COMMENT) {
    return `${link}?${new URLSearchParams({ [COMMENT_QUERY]: place.threadId })}`;
  }

  if (place.kind === LINK_DESTINATION.PERSON && place.machineId !== undefined) {
    return `${link}#${MACHINE_FRAGMENT}${encodedStep(place.machineId)}`;
  }

  return link;
}

export function readLink(target: string): ReadLink | undefined {
  if (target.length > LINK_BOUNDS.MAX_LINK_CHARS) return undefined;
  const url = parsedUrl(target);

  if (url === undefined || !isLinkHome(url)) return undefined;
  const [first, ...encoded] = url.pathname.replace(/\/$/u, "").split("/");
  const steps = encoded.map(boundedStep);
  const [workspace, ...after] = steps;

  if (first !== "" || workspace === undefined || workspace === "") return undefined;

  if (workspace.length > LINK_BOUNDS.MAX_STEP_CHARS) return undefined;

  if (RESERVED_WORKSPACE_SLUGS.has(workspace.toLowerCase())) return undefined;

  if (!after.every((step): step is string => step !== undefined && step !== "")) return undefined;
  const [step, written, ...rest] = after;
  const taskStep = step !== undefined && TASK_STEPS.has(step);
  const taskId = taskStep && written !== undefined ? taskStepOf(written) : written;
  const taskOwn = taskStep && taskId !== undefined && rest.length === 0;
  const placeSteps = taskStep && taskId !== undefined ? [step, taskId, ...rest] : after;
  const thread = url.searchParams.getAll(COMMENT_QUERY);

  const read =
    taskOwn && thread.length === 1
      ? Option.getOrUndefined(
          readPlace({ kind: LINK_DESTINATION.COMMENT, taskId: taskId, threadId: thread[0] }),
        )
      : taskOwn
        ? taskLink(taskId, url.hash)
        : (commentOnPlace(placeSteps, thread, url.hash) ??
          anchoredPlace(Option.getOrUndefined(readPlace(placeFields(placeSteps))), url.hash));

  const place = read?.kind === LINK_DESTINATION.PERSON ? personLink(read.userId, url.hash) : read;

  if (place === undefined) return undefined;

  if (WORKSPACE_PLACES.has(place.kind) && !ID.test(workspace)) return undefined;

  return { workspace, place };
}

export function taskNumberOf(place: LinkDestination): number | undefined {
  return "taskId" in place ? taskNumberIn(place.taskId) : undefined;
}

export function withTaskId(place: LinkDestination, taskId: string): LinkDestination {
  return "taskId" in place ? { ...place, taskId: taskId } : place;
}

type AgentDestination = Extract<LinkDestination, { readonly kind: typeof LINK_DESTINATION.AGENT }>;

type MessageDestination = Extract<
  LinkDestination,
  { readonly kind: typeof LINK_DESTINATION.MESSAGE }
>;

type InboxItemDestination = Extract<
  LinkDestination,
  { readonly kind: typeof LINK_DESTINATION.INBOX_ITEM }
>;

export function agentPlace(agentId: string, taskId?: string | null): AgentDestination {
  return taskId === null || taskId === undefined
    ? { kind: LINK_DESTINATION.AGENT, agentId }
    : { kind: LINK_DESTINATION.AGENT, taskId, agentId };
}

export function messagePlace(
  agentId: string,
  taskId: string | null | undefined,
  messageId: string,
): MessageDestination {
  return taskId === null || taskId === undefined
    ? { kind: LINK_DESTINATION.MESSAGE, agentId, messageId }
    : { kind: LINK_DESTINATION.MESSAGE, taskId, agentId, messageId };
}

export function inboxItemPlace(item: {
  readonly itemId: string;
  readonly taskId?: string | null | undefined;
  readonly agentId?: string | null | undefined;
  readonly messageId?: string | undefined;
}): InboxItemDestination {
  const { itemId, taskId, agentId, messageId } = item;
  const message = messageId === undefined ? undefined : { messageId };

  if (taskId !== null && taskId !== undefined) {
    return { kind: LINK_DESTINATION.INBOX_ITEM, taskId, itemId, ...message };
  }

  return agentId === null || agentId === undefined
    ? { kind: LINK_DESTINATION.INBOX_ITEM, itemId, ...message }
    : { kind: LINK_DESTINATION.INBOX_ITEM, agentId, itemId, ...message };
}

export type CommentDestination = Extract<
  LinkDestination,
  { readonly kind: typeof LINK_DESTINATION.COMMENT }
>;

export type CommentHolder = { readonly taskId: string } | { readonly agentId: string };

export type CommentSubject = { readonly pageId: string } | { readonly mediaId: string };

export function commentSubjectOf(thread: {
  readonly page?: { readonly id: string };
  readonly media?: { readonly id: string };
}): CommentSubject | undefined {
  if (thread.page !== undefined) return { pageId: thread.page.id };

  return thread.media === undefined ? undefined : { mediaId: thread.media.id };
}

export function commentPlace(
  holder: CommentHolder,
  threadId: string,
  on: CommentSubject | undefined,
): CommentDestination | undefined {
  const place = Option.getOrUndefined(
    readPlace({ kind: LINK_DESTINATION.COMMENT, ...holder, ...on, threadId }),
  );

  return place?.kind === LINK_DESTINATION.COMMENT ? place : undefined;
}

export type PageDestination = Extract<
  LinkDestination,
  { readonly kind: typeof LINK_DESTINATION.PAGE }
>;

export function pageOfPlace(place: LinkDestination | undefined): PageDestination | undefined {
  if (place?.kind === LINK_DESTINATION.PAGE) return place;

  if (place?.kind !== LINK_DESTINATION.COMMENT || !("pageId" in place)) return undefined;
  const { pageId } = place;

  if (pageId === undefined) return undefined;

  return "taskId" in place
    ? { kind: LINK_DESTINATION.PAGE, taskId: place.taskId, pageId }
    : { kind: LINK_DESTINATION.PAGE, agentId: place.agentId, pageId };
}

export function pageOnAgentTask(
  place: LinkDestination,
  taskOfAgent: (agentId: string) => string | null | undefined,
): LinkDestination {
  if (!("agentId" in place)) return place;

  if (place.kind === LINK_DESTINATION.COMMENT && "pageId" in place) {
    const taskId = taskOfAgent(place.agentId);

    if (taskId === null || taskId === undefined) return place;

    return commentPlace({ taskId }, place.threadId, { pageId: place.pageId }) ?? place;
  }

  if (place.kind !== LINK_DESTINATION.PAGE) return place;
  const taskId = taskOfAgent(place.agentId);

  if (taskId === null || taskId === undefined) return place;
  const { agentId: _agentId, ...rest } = place;

  return { ...rest, taskId: taskId };
}

export function taskLinkStep(task: {
  readonly id: string;
  readonly number?: number | undefined;
}): string {
  return task.number === undefined ? task.id : String(task.number);
}

interface LinkWorkspace {
  readonly id: string;
  readonly slug?: string | undefined;
}

export function linkWorkspaceStep(
  workspaceId: string,
  workspaces: readonly LinkWorkspace[],
): string;
export function linkWorkspaceStep(
  workspaceId: string | undefined,
  workspaces: readonly LinkWorkspace[],
): string | undefined;
export function linkWorkspaceStep(
  workspaceId: string | undefined,
  workspaces: readonly LinkWorkspace[],
): string | undefined {
  const workspace = workspaces.find(({ id }) => id === workspaceId);

  return workspace?.slug ?? workspace?.id ?? workspaceId;
}

const ACCOUNT_DESTINATION = {
  CONNECT: "connect",
} as const;

const accountDestinationSchema = EffectSchema.Struct({
  kind: EffectSchema.Literal(ACCOUNT_DESTINATION.CONNECT),
  code: EffectSchema.String.check(
    EffectSchema.makeFilter((value: string) => hostUserCodeOf(value) === value),
  ),
});

type AccountDestination = typeof accountDestinationSchema.Type;

export type AccountDestinationKind = AccountDestination["kind"];

export const isAccountDestination = EffectSchema.is(accountDestinationSchema);

export interface AccountLink {
  readonly place: AccountDestination;
}

export type ShownLink = ReadLink | AccountLink;

const CONNECT_PREFIX = `${HOST_WIRE.CONNECT_PATH}/`;

function readAccountLink(target: string): AccountLink | undefined {
  if (target.length > LINK_BOUNDS.MAX_LINK_CHARS) return undefined;
  const url = parsedUrl(target);

  if (url === undefined || !isLinkHome(url)) return undefined;
  const path = url.pathname.replace(/\/$/u, "");

  if (!path.startsWith(CONNECT_PREFIX)) return undefined;
  const typed = boundedStep(path.slice(CONNECT_PREFIX.length));
  const code = typed === undefined ? undefined : hostUserCodeOf(typed);

  return code === undefined ? undefined : { place: { kind: ACCOUNT_DESTINATION.CONNECT, code } };
}

function accountLinkOf(place: AccountDestination): string {
  return `${LINK_ORIGIN}${hostConnectPath(place.code)}`;
}

export function readShownLink(target: string): ShownLink | undefined {
  return readAccountLink(target) ?? readLink(target);
}

export function appLinkOf(target: string): string | undefined {
  const read = readShownLink(target);

  if (read === undefined) return undefined;

  return inAppScheme(
    "workspace" in read ? linkOf(read.place, read.workspace) : accountLinkOf(read.place),
  );
}

interface GitHubLines {
  readonly startLine: number;
  readonly endLine: number;
}

export interface NumberedAddress {
  readonly repository: string;
  readonly number: number;
}

export type GitHubPage =
  | ({ readonly kind: typeof GITHUB_PAGE.PULL_REQUEST } & NumberedAddress)
  | ({ readonly kind: typeof GITHUB_PAGE.ISSUE } & NumberedAddress)
  | {
      readonly kind: typeof GITHUB_PAGE.FILE;
      readonly repository: string;
      readonly ref: string;
      readonly path: string;
      readonly lines?: GitHubLines;
    }
  | {
      readonly kind: typeof GITHUB_PAGE.FOLDER;
      readonly repository: string;
      readonly ref: string;
      readonly path: string;
    };

function repositoryPath(encoded: readonly string[]): string | undefined {
  const steps = encoded.map(decodedStep);

  const whole = steps.every(
    (step): step is string => step !== undefined && step !== "" && step !== "." && step !== "..",
  );

  return whole && steps.length > 0 ? steps.join("/") : undefined;
}

function fragmentLines(ref: string, hash: string): GitHubLines | false | undefined {
  const lines = LINES_FRAGMENT.exec(hash);

  if (lines === null || !COMMIT.test(ref)) return undefined;
  const startLine = Number(lines[1]);
  const endLine = lines[2] === undefined ? startLine : Number(lines[2]);

  return startLine >= 1 && startLine <= endLine ? { startLine, endLine } : false;
}

function repositoryPageOf(
  repository: string,
  step: string,
  [ref, ...encoded]: readonly string[],
  hash: string,
): GitHubPage | undefined {
  if (ref === undefined) return undefined;

  if (step === GITHUB_STEP[GITHUB_PAGE.FOLDER]) {
    const path = repositoryPath(encoded.at(-1) === "" ? encoded.slice(0, -1) : encoded);

    return path === undefined ? undefined : { kind: GITHUB_PAGE.FOLDER, repository, ref, path };
  }

  const path = repositoryPath(encoded);
  const lines = fragmentLines(ref, hash);

  if (path === undefined || lines === false) return undefined;
  const file = { kind: GITHUB_PAGE.FILE, repository, ref, path } as const;

  return lines === undefined ? file : { ...file, lines };
}

function gitHubStepsOf(target: string) {
  const url = parsedUrl(target);

  if (url === undefined || !isGithubHost(url.hostname) || !WEB_PROTOCOLS.has(url.protocol)) {
    return undefined;
  }

  const [first, owner, name, step, ...rest] = url.pathname.split("/");
  const repository = `${owner}/${name}`;

  if (first !== "" || step === undefined || !isGithubRepositoryName(repository)) return undefined;

  return { repository, step, rest, hash: url.hash };
}

function namesRepositoryPage(step: string, ref: string | undefined): boolean {
  const kind = step === GITHUB_STEP[GITHUB_PAGE.FILE] || step === GITHUB_STEP[GITHUB_PAGE.FOLDER];

  return kind && ref !== undefined && (ref === GITHUB_DEFAULT_BRANCH || COMMIT.test(ref));
}

export function readGitHubPage(target: string): GitHubPage | undefined {
  const page = gitHubStepsOf(target);

  if (page === undefined) return undefined;
  const { repository, step, rest, hash } = page;

  if (step === GITHUB_STEP[GITHUB_PAGE.PULL_REQUEST] || step === GITHUB_STEP[GITHUB_PAGE.ISSUE]) {
    const number = rest[0];

    if (number === undefined || !PAGE_NUMBER.test(number)) return undefined;

    const kind =
      step === GITHUB_STEP[GITHUB_PAGE.ISSUE] ? GITHUB_PAGE.ISSUE : GITHUB_PAGE.PULL_REQUEST;

    return { kind, repository, number: Number(number) };
  }

  if (!namesRepositoryPage(step, rest[0])) return undefined;

  return repositoryPageOf(repository, step, rest, hash);
}

export function gitHubFilePageRepositoryOf(target: string): string | undefined {
  const page = gitHubStepsOf(target);

  return page !== undefined && namesRepositoryPage(page.step, page.rest[0])
    ? page.repository
    : undefined;
}

export function gitHubPageLink(page: GitHubPage): string {
  const repository = `${GITHUB_ORIGIN}/${encodedPath(page.repository)}/${GITHUB_STEP[page.kind]}`;

  if (page.kind === GITHUB_PAGE.PULL_REQUEST || page.kind === GITHUB_PAGE.ISSUE) {
    return `${repository}/${page.number}`;
  }

  const at = `${repository}/${encodedPath(page.ref)}/${encodedPath(page.path)}`;

  if (page.kind === GITHUB_PAGE.FOLDER || page.lines === undefined) return at;
  const { startLine, endLine } = page.lines;

  return startLine === endLine ? `${at}#L${startLine}` : `${at}#L${startLine}-L${endLine}`;
}

export function pullRequestAddressOf(target: string): NumberedAddress | undefined {
  const page = readGitHubPage(target);

  return page?.kind === GITHUB_PAGE.PULL_REQUEST
    ? { repository: page.repository, number: page.number }
    : undefined;
}

export function samePullRequest(one: string, other: string): boolean {
  const first = pullRequestAddressOf(one);
  const second = pullRequestAddressOf(other);

  return (
    first !== undefined &&
    second !== undefined &&
    first.number === second.number &&
    first.repository.toLowerCase() === second.repository.toLowerCase()
  );
}

export function issueAddressOf(target: string): NumberedAddress | undefined {
  const page = readGitHubPage(target);

  return page?.kind === GITHUB_PAGE.ISSUE
    ? { repository: page.repository, number: page.number }
    : undefined;
}

export const GITHUB_COMMENT = {
  COMMENT: "comment",
  REVIEW: "review",
} as const;

export type GitHubCommentKind = (typeof GITHUB_COMMENT)[keyof typeof GITHUB_COMMENT];

export interface GitHubComment {
  readonly kind: GitHubCommentKind;
  readonly page: string;
}

const GITHUB_COMMENT_FRAGMENT = {
  [GITHUB_COMMENT.COMMENT]: /^#(?:(?:discussion_)?r|issuecomment-)\d{1,20}$/u,
  [GITHUB_COMMENT.REVIEW]: /^#pullrequestreview-\d{1,20}$/u,
} as const;

export function githubCommentOf(target: string): GitHubComment | undefined {
  const page = readGitHubPage(target);

  if (page?.kind !== GITHUB_PAGE.PULL_REQUEST && page?.kind !== GITHUB_PAGE.ISSUE) {
    return undefined;
  }

  const hash = parsedUrl(target)?.hash ?? "";

  const kind = Object.values(GITHUB_COMMENT).find((each) =>
    GITHUB_COMMENT_FRAGMENT[each].test(hash),
  );

  return kind === undefined ? undefined : { kind, page: gitHubPageLink(page) };
}

export const OPENABLE_LINK = {
  WEB: "web",
  MAIL: "mail",
} as const;

export type OpenableLink = (typeof OPENABLE_LINK)[keyof typeof OPENABLE_LINK];

export function openableLinkOf(href: string): OpenableLink | undefined {
  if (href.length > OPENABLE_LINK_MAX_CHARS || parsedUrl(href) === undefined) return undefined;

  if (OPENABLE_SCHEME.WEB.test(href)) return OPENABLE_LINK.WEB;

  return OPENABLE_SCHEME.MAIL.test(href) ? OPENABLE_LINK.MAIL : undefined;
}

export interface SchemeLink {
  readonly host: string;
  readonly steps: readonly string[];
  readonly hash: string;
  readonly search: string;
}

export function readSchemeLink(target: string): SchemeLink | undefined {
  const url = parsedUrl(target);

  if (url === undefined || !SCHEME_PROTOCOLS.has(url.protocol)) return undefined;
  const steps = url.pathname.replace(/^\//u, "").split("/");

  return { host: url.host, steps, hash: url.hash, search: url.search };
}

export function schemeLinkOf(host: SchemeLinkHost, path: string): string {
  return `${MENTION_PROTOCOL}//${host}/${path}`;
}

function escapedLabel(words: string): string {
  const oneLine = [...words]
    .map((character) => {
      const code = character.codePointAt(0) ?? 0;

      return code < SPACE_CODE || code === DELETE_CODE ? " " : character;
    })
    .join("");

  return oneLine.replace(LABEL_SPECIAL, (special) => `\\${special}`);
}

export function readLabel(written: string): string {
  return written.replace(LABEL_ESCAPE, "$1");
}

export function linkTarget(address: string): string {
  return address.replace(TARGET_BREAKING, (special) => {
    if (special === "(") return "%28";

    if (special === ")") return "%29";

    return encodeURIComponent(special);
  });
}

export function markdownLink(label: string, target: string): string {
  return `[${escapedLabel(label)}](${linkTarget(target)})`;
}

const MARKDOWN_LINK_ALONE = /^\[((?:\\[[\]\\]|[^[\]\\\n])+)\]\(([^()<>\s]+)\)$/u;

export function readMarkdownLink(
  words: string,
): { readonly label: string; readonly target: string } | undefined {
  const [, label, target] = MARKDOWN_LINK_ALONE.exec(words.trim()) ?? [];

  return label === undefined || target === undefined
    ? undefined
    : { label: readLabel(label), target };
}

export function mentionMarkdownLink(name: string, target: string): string {
  return markdownLink(`${MENTION_SIGIL}${name}`, target);
}
