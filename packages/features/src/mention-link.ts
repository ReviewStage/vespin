import { LEGACY_APP_WORD } from "@repo/wire";
import { Schema as EffectSchema, Option } from "effect";
import { slackAvatarUrl } from "./account-picture.js";
import { dateLabel, isDateMoment, isDateRange } from "./date-mention.js";
import {
  agentServerNamed,
  agentServerNameSchema,
  INTEGRATION_NAME,
  integrationConnectionNameSchema,
  integrationConnectionOf,
  integrationOfHost,
  integrationProviderSchema,
} from "./integration-wire.js";
import {
  decodedStep,
  encodedPath,
  encodedStep,
  GITHUB_COMMENT,
  GITHUB_DEFAULT_BRANCH,
  GITHUB_ORIGIN,
  GITHUB_PAGE,
  type GitHubCommentKind,
  gitHubFilePageRepositoryOf,
  gitHubPageLink,
  githubCommentOf,
  LINK_DESTINATION,
  type LinkDestination,
  linkOf,
  linkTarget,
  MENTION_SIGIL,
  mentionMarkdownLink,
  type ReadLink,
  readGitHubPage,
  readLabel,
  readLink,
  readSchemeLink,
  SCHEME_LINK_HOST,
  type SchemeLink,
  schemeLinkOf,
  taskNumberOf,
  withTaskId,
} from "./link-grammar.js";
import { isLinkHome } from "./link-home.js";
import { LINK_SITE_LIST, linkSiteName, linkSiteOf } from "./link-site.js";
import { fenceAfter, fenceOpened } from "./markdown-fence.js";
import { parsedUrl } from "./parsed-url.js";
import { PRODUCT_NAME } from "./product-name.js";
import { headingAnchor } from "./section-anchor.js";
import { DESCRIPTION_SECTION_BOUNDS } from "./task-wire.js";

export const MENTION_KIND = {
  TASK: "plan",
  SECTION: "section",
  FILE: "file",
  FOLDER: "folder",
  SERVER: "server",
  TOOL: "tool",
  LINK: "link",
  PAGE: "page",
  AGENT: "agent",
  PERSON: "person",
  APP: "app",
  DATE: "date",
  MAC_APP: "mac-app",
  COMPUTER: "computer",
  MACHINE: "machine",
  SLACK_USER: "slack-user",
  SLACK_USERGROUP: "slack-usergroup",
} as const;

const MENTION_BOUNDS = {
  MAX_TARGET_CHARS: 24_000,
  MAX_ANCHOR_CHARS: DESCRIPTION_SECTION_BOUNDS.MAX_HEADING_CHARS * 2 + 16,
  MAX_TASK_ID_CHARS: 200,
  MAX_PATH_CHARS: 1_000,
  MAX_URL_CHARS: 2_000,
  MAX_LABEL_CHARS: 2_000,
  MAX_LINK_NAME_CHARS: 60,
  MAX_APP_CHARS: 255,
  MAX_MENTIONS: 20,
} as const;

const APP_STEP = "app";

const APP_STEPS = [APP_STEP, LEGACY_APP_WORD] as const;

const TOOL_NAME = /^[A-Za-z0-9_.-]{1,128}$/u;

const DOT_STEPS: ReadonlySet<string> = new Set([".", ".."]);

const WEB_PROTOCOLS: ReadonlySet<string> = new Set(["https:", "http:"]);

const SECRET_PARAM = /token|secret|key|sig|auth|pass|code|session|credential/iu;

const KIND_STEP = /^[a-z]{1,8}$/u;

const ANCHOR = /^[\p{L}\p{M}\p{N}\p{Pc}-]+$/u;

const COMMIT = /^[0-9a-f]{7,40}$/u;

const TICKS = /`+/gu;

const SPACE_CODE = 0x20;
const DELETE_CODE = 0x7f;

const ENCODED_STEP = /%(?:2[Ff]|5[Cc]|2[Ee])/u;

const BLOCK_START_LINE = /^ {0,3}(?:#{1,6}(?:\s|$)|[-*+](?:\s|$)|\d{1,9}[.)](?:\s|$))/u;

const QUOTE_MARKERS = /^(?: {0,3}> ?)+/u;

const INDENTED_LINE = /^(?: {4}|\t)/u;

const LIST_ITEM_LINE = /^ {0,3}(?:[-*+]|\d{1,9}[.)])(?:\s|$)/u;

const AUTOLINK = /<([A-Za-z][A-Za-z0-9+.-]{1,31}:[^\s<>]*)>/gu;

const BARE_ADDRESS = /(?<![^\s*_~(])https?:\/\/[^\s<]+/gu;

const TRAILING_PUNCTUATION: ReadonlySet<string> = new Set(["?", "!", ".", ",", ":", "*", "_", "~"]);

const taskIdSchema = EffectSchema.String.check(
  EffectSchema.isNonEmpty(),
  EffectSchema.isMaxLength(MENTION_BOUNDS.MAX_TASK_ID_CHARS),
);

const slackUserIdSchema = EffectSchema.String.check(
  EffectSchema.isMaxLength(32),
  EffectSchema.isPattern(/^[UW][A-Z0-9]+$/u),
);

const slackUsergroupIdSchema = EffectSchema.String.check(
  EffectSchema.isMaxLength(32),
  EffectSchema.isPattern(/^S[A-Z0-9]+$/u),
);

const slackAvatarSchema = EffectSchema.String.check(
  EffectSchema.isMaxLength(MENTION_BOUNDS.MAX_URL_CHARS),
  EffectSchema.makeFilter((value) => slackAvatarUrl(value) === value),
);

const thingIdSchema = EffectSchema.String.check(
  EffectSchema.isMaxLength(MENTION_BOUNDS.MAX_TASK_ID_CHARS),
  EffectSchema.isPattern(/^[A-Za-z0-9_-]+$/u),
);

const pathSchema = EffectSchema.String.check(
  EffectSchema.isNonEmpty(),
  EffectSchema.isMaxLength(MENTION_BOUNDS.MAX_PATH_CHARS),
  EffectSchema.makeFilter(
    (path) =>
      !path.startsWith("/") &&
      !path.includes("\\") &&
      ![...path].some((character) => {
        const code = character.codePointAt(0) ?? 0;

        return code < SPACE_CODE || code === DELETE_CODE;
      }) &&
      !ENCODED_STEP.test(path) &&
      path.split("/").every((step) => step !== ".." && step !== "." && step !== ""),
  ),
);

const lineSchema = EffectSchema.Int.check(EffectSchema.isGreaterThanOrEqualTo(1));

const linesSchema = EffectSchema.Struct({
  commit: EffectSchema.String.check(EffectSchema.isPattern(COMMIT)),
  startLine: lineSchema,
  endLine: lineSchema,
}).check(EffectSchema.makeFilter(({ startLine, endLine }) => startLine <= endLine));

const dateMomentSchema = EffectSchema.String.check(EffectSchema.makeFilter(isDateMoment));

const linkUrlSchema = EffectSchema.String.check(
  EffectSchema.isNonEmpty(),
  EffectSchema.isMaxLength(MENTION_BOUNDS.MAX_URL_CHARS),
);

const toolNameSchema = EffectSchema.String.check(
  EffectSchema.isPattern(TOOL_NAME),
  EffectSchema.makeFilter((name) => !DOT_STEPS.has(name)),
);

const customServerNameSchema = agentServerNameSchema.check(
  EffectSchema.makeFilter((name) => integrationConnectionOf(name) === undefined),
);

const anchorSchema = EffectSchema.String.check(
  EffectSchema.isMaxLength(MENTION_BOUNDS.MAX_ANCHOR_CHARS),
  EffectSchema.isPattern(ANCHOR),
);

const mentionSchema = EffectSchema.Union([
  EffectSchema.Struct({
    kind: EffectSchema.Literal(MENTION_KIND.TASK),
    taskId: taskIdSchema,
  }),
  EffectSchema.Struct({
    kind: EffectSchema.Literal(MENTION_KIND.SECTION),
    taskId: taskIdSchema,
    anchor: anchorSchema,
  }),
  EffectSchema.Struct({
    kind: EffectSchema.Literal(MENTION_KIND.FILE),
    path: pathSchema,
    lines: EffectSchema.optionalKey(linesSchema),
  }),
  EffectSchema.Struct({ kind: EffectSchema.Literal(MENTION_KIND.FOLDER), path: pathSchema }),
  EffectSchema.Struct({
    kind: EffectSchema.Literal(MENTION_KIND.SERVER),
    provider: integrationProviderSchema,
    connection: EffectSchema.optionalKey(integrationConnectionNameSchema),
  }),
  EffectSchema.Struct({
    kind: EffectSchema.Literal(MENTION_KIND.SERVER),
    server: customServerNameSchema,
  }),
  EffectSchema.Struct({
    kind: EffectSchema.Literal(MENTION_KIND.TOOL),
    provider: integrationProviderSchema,
    connection: EffectSchema.optionalKey(integrationConnectionNameSchema),
    tool: toolNameSchema,
  }),
  EffectSchema.Struct({
    kind: EffectSchema.Literal(MENTION_KIND.TOOL),
    server: customServerNameSchema,
    tool: toolNameSchema,
  }),
  EffectSchema.Struct({
    kind: EffectSchema.Literal(MENTION_KIND.LINK),
    provider: integrationProviderSchema,
    url: linkUrlSchema,
  }),
  EffectSchema.Struct({
    kind: EffectSchema.Literal(MENTION_KIND.LINK),
    site: EffectSchema.Literals(LINK_SITE_LIST),
    url: linkUrlSchema,
  }),
  EffectSchema.Struct({
    kind: EffectSchema.Literal(MENTION_KIND.PAGE),
    taskId: taskIdSchema,
    pageId: thingIdSchema,
    anchor: EffectSchema.optionalKey(anchorSchema),
  }),
  EffectSchema.Struct({
    kind: EffectSchema.Literal(MENTION_KIND.PAGE),
    agentId: thingIdSchema,
    pageId: thingIdSchema,
    anchor: EffectSchema.optionalKey(anchorSchema),
  }),
  EffectSchema.Struct({
    kind: EffectSchema.Literal(MENTION_KIND.AGENT),
    agentId: thingIdSchema,
  }),
  EffectSchema.Struct({
    kind: EffectSchema.Literal(MENTION_KIND.PERSON),
    userId: thingIdSchema,
  }),
  EffectSchema.Struct({
    kind: EffectSchema.Literal(MENTION_KIND.APP),
    taskId: taskIdSchema,
  }),
  EffectSchema.Struct({
    kind: EffectSchema.Literal(MENTION_KIND.MAC_APP),
    app: EffectSchema.String.check(
      EffectSchema.isNonEmpty(),
      EffectSchema.isMaxLength(MENTION_BOUNDS.MAX_APP_CHARS),
    ),
    machine: EffectSchema.optionalKey(thingIdSchema),
  }),
  EffectSchema.Struct({ kind: EffectSchema.Literal(MENTION_KIND.COMPUTER) }),
  EffectSchema.Struct({
    kind: EffectSchema.Literal(MENTION_KIND.MACHINE),
    machineId: thingIdSchema,
  }),
  EffectSchema.Struct({
    kind: EffectSchema.Literal(MENTION_KIND.SLACK_USER),
    slackUserId: slackUserIdSchema,
    avatar: EffectSchema.optionalKey(slackAvatarSchema),
  }),
  EffectSchema.Struct({
    kind: EffectSchema.Literal(MENTION_KIND.SLACK_USERGROUP),
    slackUsergroupId: slackUsergroupIdSchema,
  }),
  EffectSchema.Struct({
    kind: EffectSchema.Literal(MENTION_KIND.DATE),
    start: dateMomentSchema,
    end: EffectSchema.optionalKey(dateMomentSchema),
  }).check(
    EffectSchema.makeFilter(({ start, end }) => end === undefined || isDateRange(start, end)),
  ),
]);

export type Mention = typeof mentionSchema.Type;

export type DescriptionMention = Extract<
  Mention,
  { readonly kind: typeof MENTION_KIND.TASK | typeof MENTION_KIND.SECTION }
>;

export type TaskMention = Extract<
  Mention,
  { readonly kind: typeof MENTION_KIND.PAGE | typeof MENTION_KIND.AGENT }
>;

export type PersonMention = Extract<Mention, { readonly kind: typeof MENTION_KIND.PERSON }>;

export type MacAppMention = Extract<Mention, { readonly kind: typeof MENTION_KIND.MAC_APP }>;

export type ComputerMention = Extract<Mention, { readonly kind: typeof MENTION_KIND.COMPUTER }>;

export type MachineMention = Extract<Mention, { readonly kind: typeof MENTION_KIND.MACHINE }>;

export type ServerMention = Extract<Mention, { readonly provider: string }>;

export function isMentionableTool(name: string): boolean {
  return TOOL_NAME.test(name) && !DOT_STEPS.has(name);
}

export type MentionLines = typeof linesSchema.Type;

export interface MentionPlace {
  readonly workspace: string;
  readonly repository: string | null;
}

export interface MentionLink {
  readonly start: number;
  readonly end: number;
  readonly label: string;
  readonly target: string;
}

export interface MentionInWords extends MentionLink {
  readonly mention: Mention;
}

const readMention = EffectSchema.decodeUnknownOption(mentionSchema);

function decodedSteps(steps: readonly string[]): string | undefined {
  const read = steps.map(decodedStep);

  return read.every((step) => step !== undefined) ? read.join("/") : undefined;
}

function decodedPath(steps: readonly string[]): string | undefined {
  return decodedSteps(steps.at(-1) === "" ? steps.slice(0, -1) : steps);
}

export type ServerOrToolMention = Extract<
  Mention,
  { readonly kind: typeof MENTION_KIND.SERVER | typeof MENTION_KIND.TOOL }
>;

export function mentionedServerName(mention: ServerOrToolMention): string {
  return "server" in mention ? mention.server : (mention.connection ?? mention.provider);
}

function serverOfSegment(segment: string) {
  const account = integrationConnectionOf(segment);

  if (account === undefined)
    return agentServerNamed(segment) ? { server: segment } : { provider: segment };

  return account.place === 1
    ? { provider: account.provider }
    : { provider: account.provider, connection: segment };
}

function schemeFields({ host, steps, hash, search }: SchemeLink) {
  switch (host) {
    case SCHEME_LINK_HOST.FILE:
      return { kind: MENTION_KIND.FILE, path: decodedPath(steps) };
    case SCHEME_LINK_HOST.FOLDER:
      return { kind: MENTION_KIND.FOLDER, path: decodedPath(steps) };
    case SCHEME_LINK_HOST.MCP: {
      const [segment, tool, ...rest] = steps;

      if (rest.length > 0 || hash !== "" || search !== "") return undefined;
      const server = serverOfSegment(segment ?? "");

      if (tool === undefined) return { kind: MENTION_KIND.SERVER, ...server };

      return { kind: MENTION_KIND.TOOL, ...server, tool: decodedStep(tool) };
    }

    case SCHEME_LINK_HOST.DATE: {
      const [start, end, ...rest] = steps;

      if (rest.length > 0 || hash !== "" || search !== "") return undefined;
      const moments = { kind: MENTION_KIND.DATE, start: decodedStep(start ?? "") };

      return end === undefined ? moments : { ...moments, end: decodedStep(end) };
    }

    case SCHEME_LINK_HOST.MAC_APP: {
      const [app, machine, ...rest] = steps;

      if (rest.length > 0 || hash !== "" || search !== "") return undefined;
      const named = { kind: MENTION_KIND.MAC_APP, app: decodedStep(app ?? "") };

      return machine === undefined ? named : { ...named, machine: decodedStep(machine) };
    }

    case SCHEME_LINK_HOST.COMPUTER:
      return steps.join("") === "" && hash === "" && search === ""
        ? { kind: MENTION_KIND.COMPUTER }
        : undefined;

    case SCHEME_LINK_HOST.MACHINE: {
      const [machineId, ...rest] = steps;

      if (rest.length > 0 || hash !== "" || search !== "") return undefined;

      return { kind: MENTION_KIND.MACHINE, machineId: decodedStep(machineId ?? "") };
    }

    case SCHEME_LINK_HOST.SLACK_USER: {
      const [slackUserId, avatar, ...rest] = steps;

      if (rest.length > 0 || hash !== "" || search !== "") return undefined;
      const person = { kind: MENTION_KIND.SLACK_USER, slackUserId: decodedStep(slackUserId ?? "") };

      return avatar === undefined ? person : { ...person, avatar: decodedStep(avatar) };
    }

    case SCHEME_LINK_HOST.SLACK_USERGROUP: {
      const [slackUsergroupId, ...rest] = steps;

      if (rest.length > 0 || hash !== "" || search !== "") return undefined;

      return {
        kind: MENTION_KIND.SLACK_USERGROUP,
        slackUsergroupId: decodedStep(slackUsergroupId ?? ""),
      };
    }

    case SCHEME_LINK_HOST.PLAN: {
      const taskId = decodedStep(steps.join("/"));

      if (hash === "") return { kind: MENTION_KIND.TASK, taskId };
      const heading = decodedStep(hash.slice(1));

      if (heading === undefined || heading === "") return undefined;

      return { kind: MENTION_KIND.SECTION, taskId, anchor: headingAnchor(heading) };
    }

    default:
      return undefined;
  }
}

function placeFields(place: LinkDestination, hash: string) {
  if (taskNumberOf(place) !== undefined) return undefined;

  if (
    hash !== "" &&
    place.kind !== LINK_DESTINATION.TASK &&
    place.kind !== LINK_DESTINATION.SECTION &&
    place.kind !== LINK_DESTINATION.PAGE
  ) {
    return undefined;
  }

  switch (place.kind) {
    case LINK_DESTINATION.TASK:
      return { kind: MENTION_KIND.TASK, taskId: place.taskId };
    case LINK_DESTINATION.SECTION:
      return { kind: MENTION_KIND.SECTION, taskId: place.taskId, anchor: place.anchor };
    case LINK_DESTINATION.PAGE:
      return { ...place, kind: MENTION_KIND.PAGE };
    case LINK_DESTINATION.AGENT:
      return { kind: MENTION_KIND.AGENT, agentId: place.agentId };
    case LINK_DESTINATION.PERSON:
      return { kind: MENTION_KIND.PERSON, userId: place.userId };
    default:
      return undefined;
  }
}

function appFields(url: URL) {
  const step = APP_STEPS.map((each) => `/${each}`).find((each) => url.pathname.endsWith(each));

  if (step !== undefined && url.hash === "") {
    const task = new URL(url.href);
    task.pathname = url.pathname.slice(0, -step.length);
    task.search = "";
    const place = readLink(task.href)?.place;

    return place?.kind === LINK_DESTINATION.TASK && taskNumberOf(place) === undefined
      ? { kind: MENTION_KIND.APP, taskId: place.taskId }
      : undefined;
  }

  const place = readLink(url.href)?.place;

  return place === undefined ? undefined : placeFields(place, url.hash);
}

function repositoryFields(target: string, repository: string | null) {
  const own = (named: string) => named.toLowerCase() === repository?.toLowerCase();
  const page = readGitHubPage(target);

  if (page?.kind === GITHUB_PAGE.FOLDER && own(page.repository)) {
    return { kind: MENTION_KIND.FOLDER, path: page.path };
  }

  if (page?.kind === GITHUB_PAGE.FILE && own(page.repository)) {
    const file = { kind: MENTION_KIND.FILE, path: page.path };

    return page.lines === undefined
      ? file
      : { ...file, lines: { commit: page.ref, ...page.lines } };
  }

  const claimed = gitHubFilePageRepositoryOf(target);

  return claimed !== undefined && own(claimed) ? { kind: MENTION_KIND.FILE } : undefined;
}

function withoutCredentials(url: URL): string {
  const kept = new URL(url.href);
  kept.username = "";
  kept.password = "";

  for (const name of [...kept.searchParams.keys()]) {
    if (SECRET_PARAM.test(name)) kept.searchParams.delete(name);
  }

  return kept.href;
}

function linkFields(url: URL) {
  if (!WEB_PROTOCOLS.has(url.protocol)) return undefined;
  const address = linkTarget(withoutCredentials(url));
  const provider = integrationOfHost(url.hostname);

  if (provider !== undefined) return { kind: MENTION_KIND.LINK, provider, url: address };
  const site = linkSiteOf(url);

  return site === undefined ? undefined : { kind: MENTION_KIND.LINK, site, url: address };
}

function fieldsOf(target: string, repository: string | null) {
  const scheme = readSchemeLink(target);

  if (scheme !== undefined) return schemeFields(scheme);
  const url = parsedUrl(target);

  if (url === undefined) return undefined;

  if (isLinkHome(url)) return appFields(url);

  return repositoryFields(target, repository) ?? linkFields(url);
}

interface TextStretch {
  readonly start: number;
  readonly end: number;
}

function markSpans(text: string, code: Uint8Array, from: number, to: number): void {
  const runs = [...text.slice(from, Math.max(from, to)).matchAll(TICKS)].map((run) => ({
    start: from + run.index,
    end: from + run.index + run[0].length,
  }));

  for (let index = 0; index < runs.length; index += 1) {
    const opening = runs[index];

    if (opening === undefined) continue;
    const length = opening.end - opening.start;
    let closing = index + 1;

    for (let run = runs[closing]; run !== undefined; run = runs[closing]) {
      if (run.end - run.start === length) {
        code.fill(1, opening.end, run.start);
        index = closing;
        break;
      }

      closing += 1;
    }
  }
}

function codeIn(text: string): Uint8Array {
  const code = new Uint8Array(text.length + 1);
  let fence: string | undefined;
  let open = true;
  let inList = false;
  let depth = 0;
  let paragraph = 0;
  let start = 0;

  for (const line of text.split("\n")) {
    const end = start + line.length;
    const fenced = fence !== undefined || fenceOpened(line) !== undefined;
    fence = fenceAfter(fence, line);
    const blank = line.trim() === "";
    const indented = !blank && INDENTED_LINE.test(line);

    if (!blank && !indented) inList = LIST_ITEM_LINE.test(line);
    const indentedCode: boolean = indented && !inList && open;
    open = blank || indentedCode;

    if (fenced || indentedCode) code.fill(1, start, end + 1);
    const markers = QUOTE_MARKERS.exec(line)?.[0] ?? "";
    const inner = line.slice(markers.length);
    const lineDepth = [...markers].filter((character) => character === ">").length;
    const empty = inner.trim() === "";

    if (empty || BLOCK_START_LINE.test(inner) || lineDepth !== depth) {
      markSpans(text, code, paragraph, start - 1);
      paragraph = empty ? end + 1 : start;
    }

    depth = lineDepth;
    start = end + 1;
  }

  markSpans(text, code, paragraph, text.length);

  return code;
}

export function insideCode(text: string, at: number): boolean {
  return codeIn(text)[at] === 1;
}

function labelEndsIn(text: string): (open: number) => number | undefined {
  let stop = 0;
  let closed = false;

  return (open) => {
    if (open >= stop) {
      stop = open + 1;

      while (stop < text.length && text[stop] !== "]" && text[stop] !== "\n") {
        stop += text[stop] === "\\" ? 2 : 1;
      }

      closed = text[stop] === "]";
    }

    return closed ? stop : undefined;
  };
}

function firstFrom(text: string, pattern: RegExp): (from: number) => number {
  let next = -1;

  return (from) => {
    if (next < from) {
      pattern.lastIndex = from;
      next = pattern.exec(text)?.index ?? text.length;
    }

    return next;
  };
}

function repositoryTarget(
  kind: typeof MENTION_KIND.FILE | typeof MENTION_KIND.FOLDER,
  path: string,
  place: MentionPlace,
  lines: MentionLines | undefined,
): string {
  if (place.repository === null) {
    const host = kind === MENTION_KIND.FOLDER ? SCHEME_LINK_HOST.FOLDER : SCHEME_LINK_HOST.FILE;

    return schemeLinkOf(host, `${encodedPath(path)}${kind === MENTION_KIND.FOLDER ? "/" : ""}`);
  }

  const repository = place.repository;

  if (kind === MENTION_KIND.FOLDER) {
    return gitHubPageLink({
      kind: GITHUB_PAGE.FOLDER,
      repository,
      ref: GITHUB_DEFAULT_BRANCH,
      path,
    });
  }

  if (lines === undefined) {
    return gitHubPageLink({ kind: GITHUB_PAGE.FILE, repository, ref: GITHUB_DEFAULT_BRANCH, path });
  }

  const { commit, startLine, endLine } = lines;

  return gitHubPageLink({
    kind: GITHUB_PAGE.FILE,
    repository,
    ref: commit,
    path,
    lines: { startLine, endLine },
  });
}

export function encodeMention(mention: Mention, place: MentionPlace): string {
  const workspace = place.workspace;

  switch (mention.kind) {
    case MENTION_KIND.FILE:
      return repositoryTarget(mention.kind, mention.path, place, mention.lines);
    case MENTION_KIND.FOLDER:
      return repositoryTarget(mention.kind, mention.path, place, undefined);
    case MENTION_KIND.TASK:
      return linkOf({ kind: LINK_DESTINATION.TASK, taskId: mention.taskId }, workspace);
    case MENTION_KIND.SECTION:
      return linkOf(
        { kind: LINK_DESTINATION.SECTION, taskId: mention.taskId, anchor: mention.anchor },
        workspace,
      );
    case MENTION_KIND.SERVER:
      return schemeLinkOf(SCHEME_LINK_HOST.MCP, mentionedServerName(mention));
    case MENTION_KIND.TOOL:
      return schemeLinkOf(
        SCHEME_LINK_HOST.MCP,
        `${mentionedServerName(mention)}/${encodedStep(mention.tool)}`,
      );
    case MENTION_KIND.LINK:
      return linkTarget(mention.url);
    case MENTION_KIND.PAGE:
      return linkOf({ ...mention, kind: LINK_DESTINATION.PAGE }, workspace);
    case MENTION_KIND.AGENT:
      return linkOf({ kind: LINK_DESTINATION.AGENT, agentId: mention.agentId }, workspace);
    case MENTION_KIND.PERSON:
      return linkOf({ kind: LINK_DESTINATION.PERSON, userId: mention.userId }, workspace);
    case MENTION_KIND.APP:
      return `${linkOf({ kind: LINK_DESTINATION.TASK, taskId: mention.taskId }, workspace)}/${APP_STEP}`;
    case MENTION_KIND.MAC_APP:
      return schemeLinkOf(
        SCHEME_LINK_HOST.MAC_APP,
        mention.machine === undefined
          ? encodedStep(mention.app)
          : `${encodedStep(mention.app)}/${encodedStep(mention.machine)}`,
      );
    case MENTION_KIND.COMPUTER:
      return schemeLinkOf(SCHEME_LINK_HOST.COMPUTER, "");
    case MENTION_KIND.MACHINE:
      return schemeLinkOf(SCHEME_LINK_HOST.MACHINE, encodedStep(mention.machineId));
    case MENTION_KIND.SLACK_USER:
      return schemeLinkOf(
        SCHEME_LINK_HOST.SLACK_USER,
        mention.avatar === undefined
          ? encodedStep(mention.slackUserId)
          : `${encodedStep(mention.slackUserId)}/${encodedStep(mention.avatar)}`,
      );
    case MENTION_KIND.SLACK_USERGROUP:
      return schemeLinkOf(SCHEME_LINK_HOST.SLACK_USERGROUP, encodedStep(mention.slackUsergroupId));
    case MENTION_KIND.DATE:
      return schemeLinkOf(
        SCHEME_LINK_HOST.DATE,
        mention.end === undefined ? mention.start : `${mention.start}/${mention.end}`,
      );
  }
}

export function slackUserMention(slackUserId: string, avatar: string | undefined): Mention {
  const mention = { kind: MENTION_KIND.SLACK_USER, slackUserId } as const;
  const picture = slackAvatarUrl(avatar);

  return picture !== undefined && EffectSchema.is(slackAvatarSchema)(picture)
    ? { ...mention, avatar: picture }
    : mention;
}

export function slackUsergroupMention(slackUsergroupId: string): Mention {
  return { kind: MENTION_KIND.SLACK_USERGROUP, slackUsergroupId };
}

export function decodeMention(target: string, repository: string | null): Mention | undefined {
  if (target.length > MENTION_BOUNDS.MAX_TARGET_CHARS) return undefined;

  return Option.getOrUndefined(readMention(fieldsOf(target, repository)));
}

export function pageRepositoryOf(target: string): string | undefined {
  const page = readGitHubPage(target);

  if (page?.kind !== GITHUB_PAGE.FILE && page?.kind !== GITHUB_PAGE.FOLDER) return undefined;

  return page.repository;
}

function withoutControls(words: string): string {
  return [...words]
    .map((character) => {
      const code = character.codePointAt(0) ?? 0;

      return code < SPACE_CODE || code === DELETE_CODE ? " " : character;
    })
    .join("");
}

function readableLink(href: string): string {
  const url = new URL(href);

  const steps = url.pathname
    .split("/")
    .filter((step) => step !== "")
    .map((step) => withoutControls(decodedStep(step) ?? step));

  const kind = steps.length >= 3 && KIND_STEP.test(steps.at(-2) ?? "");
  const kept = steps.slice(kind ? -3 : -2);
  const name = kept.length === 0 ? url.hostname : kept.join("/");
  const bound = MENTION_BOUNDS.MAX_LINK_NAME_CHARS;

  return name.length <= bound ? name : `…${name.slice(-(bound - 1))}`;
}

function isMentionLabel(label: string): boolean {
  return label.startsWith(MENTION_SIGIL) && label.length > MENTION_SIGIL.length;
}

export function mentionName(label: string): string {
  return isMentionLabel(label) ? label.slice(MENTION_SIGIL.length) : label;
}

const OWN_KINDS: ReadonlySet<Mention["kind"]> = new Set([
  MENTION_KIND.TASK,
  MENTION_KIND.SECTION,
  MENTION_KIND.PAGE,
  MENTION_KIND.AGENT,
  MENTION_KIND.PERSON,
]);

const BARE_NAME = {
  TASK: "Description",
  PAGE: "Page",
  AGENT: "Agent",
  PERSON: "Person",
  APP: PRODUCT_NAME,
  COMPUTER: "Computer",
  MACHINE: "Machine",
  SLACK_USER: "Slack user",
  SLACK_USERGROUP: "Slack user group",
} as const;

function linesName(path: string, lines: MentionLines | undefined): string {
  const name = path.split("/").at(-1) ?? path;

  if (lines === undefined) return name;

  const span =
    lines.startLine === lines.endLine
      ? String(lines.startLine)
      : `${lines.startLine}–${lines.endLine}`;

  return `${name}:${span}`;
}

function bareName(mention: Mention): string {
  switch (mention.kind) {
    case MENTION_KIND.TASK:
      return BARE_NAME.TASK;
    case MENTION_KIND.SECTION:
      return mention.anchor;
    case MENTION_KIND.FILE:
      return linesName(mention.path, mention.lines);
    case MENTION_KIND.FOLDER:
      return mention.path.split("/").at(-1) ?? mention.path;
    case MENTION_KIND.SERVER:
      return "server" in mention ? mention.server : INTEGRATION_NAME[mention.provider];
    case MENTION_KIND.TOOL:
      return mention.tool;
    case MENTION_KIND.LINK:
      return "site" in mention
        ? linkSiteName(mention.site, mention.url)
        : readableLink(mention.url);
    case MENTION_KIND.PAGE:
      return BARE_NAME.PAGE;
    case MENTION_KIND.AGENT:
      return BARE_NAME.AGENT;
    case MENTION_KIND.PERSON:
      return BARE_NAME.PERSON;
    case MENTION_KIND.APP:
      return BARE_NAME.APP;
    case MENTION_KIND.DATE:
      return dateLabel(mention);
    case MENTION_KIND.MAC_APP:
      return mention.app;
    case MENTION_KIND.COMPUTER:
      return BARE_NAME.COMPUTER;
    case MENTION_KIND.MACHINE:
      return BARE_NAME.MACHINE;
    case MENTION_KIND.SLACK_USER:
      return BARE_NAME.SLACK_USER;
    case MENTION_KIND.SLACK_USERGROUP:
      return BARE_NAME.SLACK_USERGROUP;
  }
}

function isBareLabel(label: string, target: string): boolean {
  if (label === "" || label === target) return true;
  const spelled = parsedUrl(label);

  return spelled !== undefined && spelled.href === parsedUrl(target)?.href;
}

export function isBareLink(label: string, target: string): boolean {
  return isBareLabel(label.trim(), target);
}

export function mayNameChip(target: string): boolean {
  if (decodeMention(target, null) !== undefined || readLink(target) !== undefined) return true;

  return parsedUrl(target)?.origin === GITHUB_ORIGIN;
}

function linkMention(
  label: string,
  target: string,
  repository: string | null,
): { readonly mention: Mention; readonly name: string } | undefined {
  const mention = decodeMention(target, repository);

  if (mention === undefined) return undefined;
  const words = label.trim();

  if (isBareLabel(words, target)) return { mention, name: bareName(mention) };

  return { mention, name: mentionName(words) };
}

export const LINK_CHIP = {
  MENTION: "mention",
  PLACE: "place",
} as const;

export type LinkChip =
  | {
      readonly kind: typeof LINK_CHIP.MENTION;
      readonly mention: Mention;
      readonly name: string;
    }
  | {
      readonly kind: typeof LINK_CHIP.PLACE;
      readonly link: ReadLink;
      readonly name: string | undefined;
    };

export function linkChipOf(
  label: string,
  target: string,
  repository: string | null,
): LinkChip | undefined {
  const found = linkMention(label, target, repository ?? pageRepositoryOf(target) ?? null);

  if (found !== undefined) return { kind: LINK_CHIP.MENTION, ...found };
  const link = readLink(target);

  if (link === undefined) return undefined;
  const name = isBareLabel(label.trim(), target) ? undefined : mentionName(label.trim());

  return { kind: LINK_CHIP.PLACE, link, name };
}

const GITHUB_COMMENT_WORDS: Readonly<Record<GitHubCommentKind, string>> = {
  [GITHUB_COMMENT.COMMENT]: "Comment on",
  [GITHUB_COMMENT.REVIEW]: "Review on",
};

export function githubCommentLabel(url: string, key: string): string {
  const comment = githubCommentOf(url);

  return comment === undefined ? key : `${GITHUB_COMMENT_WORDS[comment.kind]} ${key}`;
}

function commentWordsIn(url: string, name: string): string {
  const comment = githubCommentOf(url);

  if (comment === undefined) return "";
  const words = `${GITHUB_COMMENT_WORDS[comment.kind]} `;

  return name.startsWith(words) ? words : "";
}

export function mentionChipLabel(mention: Mention, name: string): string {
  if (mention.kind !== MENTION_KIND.LINK) return name;
  const page = readGitHubPage(mention.url);

  if (page?.kind !== GITHUB_PAGE.PULL_REQUEST) return name;
  const words = commentWordsIn(mention.url, name);
  const named = name.slice(words.length);
  const [key = ""] = named.split(/\s/u, 1);

  return key.length < named.length && key.endsWith(`#${page.number}`) ? `${words}${key}` : name;
}

export function mentionWrittenTitle(mention: Mention, name: string): string | undefined {
  if (mention.kind !== MENTION_KIND.LINK) return undefined;
  const page = readGitHubPage(mention.url);

  if (page?.kind !== GITHUB_PAGE.PULL_REQUEST) return undefined;
  const words = commentWordsIn(mention.url, name);
  const named = name.slice(words.length);
  const shown = mentionChipLabel(mention, named);
  const title = shown === named ? named.trim() : named.slice(shown.length).trim();

  return title === "" || /^\S*#\d+$/u.test(title) ? undefined : title;
}

export function pastedLinkChip(words: string, repository: string | null): LinkChip | undefined {
  const address = words.trim();

  if (address === "" || /\s/u.test(address)) return undefined;

  return linkChipOf(address, address, repository);
}

export function mentionMarkdown(mention: Mention, name: string, place: MentionPlace): string {
  return mentionMarkdownLink(name, encodeMention(mention, place));
}

function escapedAt(text: string, at: number): boolean {
  let backslashes = 0;

  while (text[at - 1 - backslashes] === "\\") backslashes += 1;

  return backslashes % 2 === 1;
}

function opensPicture(text: string, at: number): boolean {
  return text[at - 1] === "!" && !escapedAt(text, at - 1);
}

export function mentionLinksIn(text: string): readonly MentionLink[] {
  const found: MentionLink[] = [];
  const opener = `[${MENTION_SIGIL}`;
  const labelEnd = labelEndsIn(text);
  const nextClose = firstFrom(text, /\)/gu);
  const nextSpace = firstFrom(text, /\s/gu);
  let code: Uint8Array | undefined;

  for (let at = text.indexOf(opener); at !== -1; at = text.indexOf(opener, at + 1)) {
    if (opensPicture(text, at)) continue;
    const close = labelEnd(at);

    if (close === undefined || text[close + 1] !== "(") continue;
    code ??= codeIn(text);

    if (code[at] === 1) continue;
    const targetEnd = nextClose(close + 2);

    if (targetEnd === text.length || nextSpace(close + 2) < targetEnd) continue;
    const written = text.slice(close + 2, targetEnd);
    const angled = written.length > 2 && written.startsWith("<") && written.endsWith(">");
    const target = angled ? written.slice(1, -1) : written;
    const label = readLabel(text.slice(at + 1, close));
    found.push({ start: at, end: targetEnd + 1, label, target });
    at = targetEnd;
  }

  return found;
}

const PLACEHOLDER_MARKS = /%(?:7B|7D|3C|3E)/iu;

export function homeLinksIn(text: string): readonly MentionLink[] {
  return linksIn(text).filter((link) => {
    const url = parsedUrl(link.target);

    return url !== undefined && isLinkHome(url);
  });
}

export function placeholderLinksIn(text: string): readonly string[] {
  return homeLinksIn(text)
    .map((link) => link.target)
    .filter((target) => PLACEHOLDER_MARKS.test(parsedUrl(target)?.pathname ?? ""));
}

export function mentionsIn(
  text: string,
  repository: string | null,
  limit: number = MENTION_BOUNDS.MAX_MENTIONS,
): readonly MentionInWords[] {
  const found: MentionInWords[] = [];

  for (const link of mentionLinksIn(text)) {
    if (found.length === limit) break;
    const mention = decodeMention(link.target, repository);

    if (mention !== undefined) found.push({ ...link, mention });
  }

  return found;
}

export function askedInWords(words: string): readonly string[] {
  const agentIds: string[] = [];

  for (const { mention } of mentionsIn(words, null, Number.POSITIVE_INFINITY)) {
    if (
      mention.kind === MENTION_KIND.AGENT &&
      !agentIds.some((id) => id.toLowerCase() === mention.agentId.toLowerCase())
    ) {
      agentIds.push(mention.agentId);
    }
  }

  return agentIds;
}

const TITLE_QUOTES: ReadonlySet<string> = new Set(['"', "'"]);

type DestinationRead = { readonly target: string; readonly at: number } | { readonly stop: number };

const LINE_ENDS: ReadonlySet<string> = new Set(["\n", "\r"]);

function angledDestination(words: string, open: number): DestinationRead {
  for (let at = open + 1; at < words.length; at += 1) {
    const character = words[at] ?? "";

    if (character === ">") return { target: words.slice(open + 1, at), at: at + 1 };

    if (character === "<" || LINE_ENDS.has(character)) break;

    if (character === "\\") {
      if (LINE_ENDS.has(words[at + 1] ?? "")) break;
      at += 1;
    }
  }

  return { stop: open + 1 };
}

function bareDestination(words: string, open: number): DestinationRead {
  let depth = 0;
  let at = open;

  for (; at < words.length; at += 1) {
    const character = words[at] ?? "";

    if (character === "\\") at += 1;
    else if (character === "(") depth += 1;
    else if (character === ")" && depth > 0) depth -= 1;
    else if (character === ")" || /\s/u.test(character)) break;
  }

  return depth > 0 ? { stop: at } : { target: words.slice(open, at), at };
}

function bareEndsIn(text: string): ReadonlyMap<number, number> {
  const ends = new Map<number, number>();
  let opens: number[] = [];

  for (let at = 0; at <= text.length; at += 1) {
    const character = text[at] ?? "\n";

    if (character === "\\") at += 1;
    else if (character === "(") opens.push(at + 1);
    else if (character === ")" || /\s/u.test(character)) {
      const open = opens.pop();

      if (open !== undefined) ends.set(open, at);

      if (character !== ")") opens = [];
    }
  }

  return ends;
}

function pairedDestination(
  words: string,
  open: number,
  ends: ReadonlyMap<number, number>,
): DestinationRead {
  const at = ends.get(open);

  return at === undefined ? { stop: open } : { target: words.slice(open, at), at };
}

function destinationEnd(
  words: string,
  open: number,
  bareEnds?: ReadonlyMap<number, number>,
): { readonly target: string; readonly end: number } | { readonly stop: number } {
  const read =
    words[open] === "<"
      ? angledDestination(words, open)
      : bareEnds === undefined
        ? bareDestination(words, open)
        : pairedDestination(words, open, bareEnds);

  if ("stop" in read) return read;
  const { target, at } = read;

  if (words[at] === ")") return { target, end: at };
  let titleAt = at;

  while (words[titleAt] === " " || words[titleAt] === "\t") titleAt += 1;
  const quote = words[titleAt] ?? "";

  if (titleAt === at || !TITLE_QUOTES.has(quote) || words.lastIndexOf(quote) <= titleAt) {
    return { stop: at };
  }

  const closing = words.indexOf(quote, titleAt + 1);

  if (words[closing + 1] !== ")") return { stop: at };

  return { target, end: closing + 1 };
}

function bareAddressOf(spelled: string): string {
  let opens = 0;
  let closes = 0;

  for (const character of spelled) {
    if (character === "(") opens += 1;
    else if (character === ")") closes += 1;
  }

  let end = spelled.length;

  while (end > 0) {
    const last = spelled[end - 1] ?? "";

    if (last === ")" && closes > opens) closes -= 1;
    else if (!TRAILING_PUNCTUATION.has(last)) break;
    end -= 1;
  }

  return spelled.slice(0, end);
}

function bareLinksIn(text: string): readonly MentionLink[] {
  return writtenLinksIn(text, false);
}

export function bareAddressesIn(text: string): readonly MentionLink[] {
  return [...bareLinksIn(text)].sort((first, second) => first.start - second.start);
}

function linksIn(text: string): readonly MentionLink[] {
  return [...writtenLinksIn(text, true)].sort((first, second) => first.start - second.start);
}

function writtenLinksIn(text: string, labeled: boolean): readonly MentionLink[] {
  const found: MentionLink[] = [];
  const taken: TextStretch[] = [];
  const labelEnd = labelEndsIn(text);
  let bareEnds: ReadonlyMap<number, number> | undefined;

  for (let at = text.indexOf("["); at !== -1; at = text.indexOf("[", at + 1)) {
    if (escapedAt(text, at)) continue;
    const close = labelEnd(at);

    if (close === undefined || text[close + 1] !== "(") continue;
    bareEnds ??= bareEndsIn(text);
    const link = destinationEnd(text, close + 2, bareEnds);

    if (!("end" in link)) continue;
    const picture = opensPicture(text, at);
    taken.push({ start: picture ? at - 1 : at, end: link.end + 1 });

    if (close - at - 1 > MENTION_BOUNDS.MAX_LABEL_CHARS) continue;
    const label = readLabel(text.slice(at + 1, close));

    if (picture) continue;

    if (labeled) {
      found.push({ start: at, end: link.end + 1, label, target: link.target });
      continue;
    }

    if (isMentionLabel(label) || !isBareLink(label, link.target)) continue;
    found.push({ start: at, end: link.end + 1, label: link.target, target: link.target });
  }

  const isTaken = (start: number) =>
    taken.some((stretch) => start >= stretch.start && start < stretch.end);

  for (const autolink of text.matchAll(AUTOLINK)) {
    if (isTaken(autolink.index)) continue;
    const target = autolink[1] ?? "";
    const end = autolink.index + autolink[0].length;
    taken.push({ start: autolink.index, end });
    found.push({ start: autolink.index, end, label: target, target });
  }

  for (const spelled of text.matchAll(BARE_ADDRESS)) {
    const start = spelled.index;

    if (isTaken(start)) continue;
    const target = bareAddressOf(spelled[0]);
    found.push({ start, end: start + target.length, label: target, target });
  }

  if (found.length === 0) return found;
  const code = codeIn(text);

  return found.filter((link) => code[link.start] !== 1);
}

interface NumberedTask {
  readonly workspace: string;
  readonly number: number;
}

export type NumberedTaskIdOf = (task: NumberedTask) => string | undefined;

interface HandedMentionsOptions {
  readonly limit?: number | undefined;
  readonly taskIdOf?: NumberedTaskIdOf | undefined;
}

function numberedTaskOf(target: string): NumberedTask | undefined {
  const read = readLink(target);
  const number = read === undefined ? undefined : taskNumberOf(read.place);

  return read === undefined || number === undefined
    ? undefined
    : { workspace: read.workspace, number };
}

function numberedMention(
  target: string,
  repository: string | null,
  taskIdOf: NumberedTaskIdOf,
): Mention | undefined {
  const read = readLink(target);
  const number = read === undefined ? undefined : taskNumberOf(read.place);

  if (read === undefined || number === undefined) return undefined;
  const taskId = taskIdOf({ workspace: read.workspace, number });

  if (taskId === undefined) return undefined;

  return decodeMention(linkOf(withTaskId(read.place, taskId), read.workspace), repository);
}

export function numberedTasksIn(text: string): readonly NumberedTask[] {
  const found: NumberedTask[] = [];

  for (const link of [...mentionLinksIn(text), ...bareLinksIn(text)]) {
    if (found.length === MENTION_BOUNDS.MAX_MENTIONS) break;
    const task = numberedTaskOf(link.target);

    if (task === undefined) continue;

    const seen = found.some(
      (each) => each.workspace === task.workspace && each.number === task.number,
    );

    if (!seen) found.push(task);
  }

  return found;
}

export function handedMentionsIn(
  text: string,
  repository: string | null,
  { limit = MENTION_BOUNDS.MAX_MENTIONS, taskIdOf }: HandedMentionsOptions = {},
): readonly MentionInWords[] {
  const written = [...mentionLinksIn(text), ...bareLinksIn(text)].sort(
    (first, second) => first.start - second.start,
  );

  const found: MentionInWords[] = [];

  for (const link of written) {
    if (found.length === limit) break;

    const mention =
      decodeMention(link.target, repository) ??
      (taskIdOf === undefined ? undefined : numberedMention(link.target, repository, taskIdOf));

    if (mention === undefined) continue;

    if (isMentionLabel(link.label) || OWN_KINDS.has(mention.kind)) found.push({ ...link, mention });
  }

  return found;
}

export type MemberMention = Extract<
  Mention,
  { readonly kind: typeof MENTION_KIND.PERSON | typeof MENTION_KIND.AGENT }
>;

function namesMember(mention: Mention): mention is MemberMention {
  return mention.kind === MENTION_KIND.PERSON || mention.kind === MENTION_KIND.AGENT;
}

export function memberMentionOf(words: string): MemberMention | undefined {
  const [link] = mentionLinksIn(words);
  const whole = link !== undefined && link.start === 0 && link.end === words.length;
  const mention = decodeMention(whole ? link.target : words, null);

  return mention !== undefined && namesMember(mention) ? mention : undefined;
}

export function withoutMemberLinks(text: string): string {
  let out = "";
  let at = 0;

  for (const found of handedMentionsIn(text, null, { limit: text.length })) {
    if (!namesMember(found.mention)) continue;
    const name = linkMention(found.label, found.target, null)?.name ?? found.label;
    out += `${text.slice(at, found.start)}@${name}`;
    at = found.end;
  }

  return out + text.slice(at);
}

export const LINK_PIECE = {
  WORDS: "words",
  LINK: "link",
} as const;

export type LinkPiece =
  | { readonly kind: typeof LINK_PIECE.WORDS; readonly words: string }
  | {
      readonly kind: typeof LINK_PIECE.LINK;
      readonly label: string;
      readonly target: string;
      readonly name: string;
    };

function wordsPiece(words: string): readonly LinkPiece[] {
  return words === "" ? [] : [{ kind: LINK_PIECE.WORDS, words }];
}

interface LinkSpan {
  readonly start: number;
  readonly end: number;
  readonly label: string;
  readonly target: string;
  readonly picture: boolean;
}

function spannedLinks(words: string): readonly LinkSpan[] {
  const spans: LinkSpan[] = [];
  let from = 0;
  let open: number | undefined;

  for (let at = 0; at < words.length; at += 1) {
    const character = words[at];

    if (character === "\\") at += 1;
    else if (character === "\n") open = undefined;
    else if (character === "[") open = at;
    else if (character === "]" && open !== undefined) {
      const link = words[at + 1] === "(" ? destinationEnd(words, at + 2) : undefined;

      if (link !== undefined && "end" in link) {
        const mark = open - 1;
        const picture = mark >= from && words[mark] === "!" && !escapedAt(words, mark);

        spans.push({
          start: picture ? mark : open,
          end: link.end + 1,
          label: readLabel(words.slice(open + 1, at)),
          target: link.target,
          picture,
        });

        from = link.end + 1;
        at = link.end;
      } else if (link !== undefined) {
        at = link.stop - 1;
      }

      open = undefined;
    }
  }

  return spans;
}

export function linkSpans(words: string): readonly Pick<LinkSpan, "start" | "end">[] {
  return spannedLinks(words).map(({ start, end }) => ({ start, end }));
}

export function linkPieces(words: string): readonly LinkPiece[] {
  const pieces: LinkPiece[] = [];
  let from = 0;

  for (const { start, end, label, target, picture } of spannedLinks(words)) {
    pieces.push(...wordsPiece(words.slice(from, start)));

    pieces.push(
      ...(picture
        ? wordsPiece(label)
        : [
            {
              kind: LINK_PIECE.LINK,
              label,
              target,
              name: linkMention(label, target, null)?.name ?? label,
            } as const,
          ]),
    );

    from = end;
  }

  return [...pieces, ...wordsPiece(words.slice(from))];
}

export function linkLabels(words: string): string {
  return linkPieces(words)
    .map((piece) => (piece.kind === LINK_PIECE.WORDS ? piece.words : piece.name))
    .join("");
}
