import { repositoryParts } from "@repo/wire";
import { type ComputerApps, computerAppNamed } from "./agent-parts.js";
import { fileName } from "./code-ref-words.js";
import {
  type DateSpan,
  dateChipText,
  dateLabel,
  dateOfWords,
  suggestedDates,
} from "./date-mention.js";
import { descriptionSections } from "./description-sections.js";
import type { MachineAllowedAppsAnswer } from "./host-wire.js";
import { INTEGRATION_PROVIDER, type IntegrationProvider } from "./integration-wire.js";
import { GITHUB_ORIGIN, LINK_DESTINATION, linkOf, linkTarget } from "./link-grammar.js";
import { machineName, THIS_MAC, type ThisMac } from "./machine-name.js";
import { MENTION_BROWSE, MENTION_FROM, narrowingQuery, typedMentionKind } from "./mention-kind.js";
import {
  decodeMention,
  encodeMention,
  isMentionableTool,
  MENTION_KIND,
  type Mention,
  type MentionPlace,
} from "./mention-link.js";
import { PAGE_OWNER, type PagePlace } from "./page-wire.js";
import { LOOSE_FROM, type SearchSubject, searchHit } from "./search-score.js";
import { searchTokens } from "./search-tokens.js";
import { sectionAnchors } from "./section-anchor.js";
import { skillWord } from "./skill-word.js";
import { sinceText } from "./time-format.js";
import { MCP_SERVER_LABEL, noMatchWords, showMoreWords, TERM } from "./words.js";
import { namesTaskKey } from "./workspace-key.js";

const MENTION_OFFER_GROUP = {
  SUGGESTED: "Suggested",
  DATES: "Dates",
  MANAGERS: "Managers",
  AGENTS: "Agents",
  TASKS: "Tasks",
  PEOPLE: "People",
  DESCRIPTION: "Description",
  PAGES: "Pages",
  FILES: "Files and folders",
  THREADS: "Threads",
  AUTOMATIONS: "Automations",
  PULL_REQUESTS: "Pull requests",
  SKILLS: "Skills",
  MACHINES: "Machines",
  APPS: "Apps",
  SERVERS: MCP_SERVER_LABEL.many,
} as const;

export const MENTION_SUGGESTED_GROUP = MENTION_OFFER_GROUP.SUGGESTED;

export const MENTION_OFFER_KIND = {
  AGENT: "agent",
  TASK: "task",
  PERSON: "person",
  SECTION: "section",
  PAGE: "page",
  FILE: "file",
  FOLDER: "folder",
  THREAD: "thread",
  AUTOMATION: "automation",
  PULL_REQUEST: "pull-request",
  SKILL: "skill",
  DATE: "date",
  MACHINE: "machine",
  APP: "app",
  COMPUTER: "computer",
  SERVER: "server",
  TOOL: "tool",
} as const;

export type MentionOfferKind = (typeof MENTION_OFFER_KIND)[keyof typeof MENTION_OFFER_KIND];

const PER_GROUP = 4;

const PER_KIND = 50;

const OFFERED_FROM = [
  MENTION_FROM.MANAGERS,
  MENTION_FROM.PEOPLE,
  MENTION_FROM.AGENTS,
  MENTION_FROM.TASKS,
  MENTION_FROM.PULL_REQUESTS,
  MENTION_FROM.FILES,
  MENTION_FROM.PAGES,
  MENTION_FROM.THREADS,
  MENTION_FROM.AUTOMATIONS,
  MENTION_FROM.DESCRIPTION,
  MENTION_FROM.SKILLS,
  MENTION_FROM.DATES,
  MENTION_FROM.MACHINES,
  MENTION_FROM.APPS,
  MENTION_FROM.SERVERS,
] as const;

export type MentionOfferFrom = (typeof OFFERED_FROM)[number];

const FROM_GROUP = {
  [MENTION_FROM.MANAGERS]: MENTION_OFFER_GROUP.MANAGERS,
  [MENTION_FROM.AGENTS]: MENTION_OFFER_GROUP.AGENTS,
  [MENTION_FROM.TASKS]: MENTION_OFFER_GROUP.TASKS,
  [MENTION_FROM.PEOPLE]: MENTION_OFFER_GROUP.PEOPLE,
  [MENTION_FROM.DESCRIPTION]: MENTION_OFFER_GROUP.DESCRIPTION,
  [MENTION_FROM.PAGES]: MENTION_OFFER_GROUP.PAGES,
  [MENTION_FROM.FILES]: MENTION_OFFER_GROUP.FILES,
  [MENTION_FROM.THREADS]: MENTION_OFFER_GROUP.THREADS,
  [MENTION_FROM.AUTOMATIONS]: MENTION_OFFER_GROUP.AUTOMATIONS,
  [MENTION_FROM.PULL_REQUESTS]: MENTION_OFFER_GROUP.PULL_REQUESTS,
  [MENTION_FROM.SKILLS]: MENTION_OFFER_GROUP.SKILLS,
  [MENTION_FROM.DATES]: MENTION_OFFER_GROUP.DATES,
  [MENTION_FROM.MACHINES]: MENTION_OFFER_GROUP.MACHINES,
  [MENTION_FROM.APPS]: MENTION_OFFER_GROUP.APPS,
  [MENTION_FROM.SERVERS]: MENTION_OFFER_GROUP.SERVERS,
} as const satisfies Record<MentionOfferFrom, string>;

const FROM_LIST = {
  [MENTION_FROM.MANAGERS]: "managers",
  [MENTION_FROM.AGENTS]: "agents",
  [MENTION_FROM.TASKS]: "tasks",
  [MENTION_FROM.PEOPLE]: "people",
  [MENTION_FROM.DESCRIPTION]: "description",
  [MENTION_FROM.PAGES]: "pages",
  [MENTION_FROM.THREADS]: "threads",
  [MENTION_FROM.AUTOMATIONS]: "automations",
  [MENTION_FROM.PULL_REQUESTS]: "pullRequests",
  [MENTION_FROM.SKILLS]: "skills",
  [MENTION_FROM.MACHINES]: "machines",
  [MENTION_FROM.APPS]: "apps",
} as const;

type ListedFrom = keyof typeof FROM_LIST;

const DESCRIPTION_WORDS = {
  SECTION: "Section",
  WHOLE: "The whole description",
} as const;

export const MENTION_NO_MATCH = noMatchWords(TERM.RESULT);

const MENTION_DETAIL = {
  YOU: "You",
  PULL_REQUEST: "Pull request",
  VERSION: (version: number) => `Version ${version}`,
  SKILL: "Skill",
  SERVER: MCP_SERVER_LABEL.one,
  TOOL: "Tool",
} as const;

const APP_DETAIL = {
  ALLOWED: "Always allowed",
  RUNNING: "Running",
  WRITTEN: (name: string, machine: string) => `${name} on ${machine}`,
} as const;

const COMPUTER_WORDS = {
  NAME: "Computer",
  TERMS: ["Mac", "screen"],
} as const;

const TOOL_JOIN = " · ";

export interface MentionCandidate {
  readonly id: string;
  readonly kind: MentionOfferKind;
  readonly name: string;
  readonly detail?: string | undefined;
  readonly key?: string | undefined;
  readonly terms?: readonly string[] | undefined;
  readonly target: string;
  readonly mention?: Mention | undefined;
  readonly walk?: string | undefined;
  readonly written?: string | undefined;
}

type MentionNarrow =
  | { readonly from: MentionOfferFrom }
  | {
      readonly from: typeof MENTION_FROM.SERVER;
      readonly connection: string;
      readonly provider: IntegrationProvider;
    };

export interface MentionOfferedKind {
  readonly narrow: MentionNarrow;
  readonly name: string;
  readonly keyword: string | undefined;
}

export interface MentionKindChoice {
  readonly kind: MentionOfferedKind;
  readonly from: MentionOfferFrom;
  readonly name: string;
  readonly query: string;
  readonly more: boolean;
}

export type MentionOfferRow<Row extends MentionCandidate = MentionCandidate> =
  | Row
  | MentionKindChoice;

export interface MentionGroup<Row extends MentionCandidate = MentionCandidate> {
  readonly title: string;
  readonly rows: readonly MentionOfferRow<Row>[];
}

export interface MentionOffered {
  readonly narrowed:
    | {
        readonly from: MentionOfferFrom;
        readonly name: string;
        readonly provider?: IntegrationProvider | undefined;
        readonly back?: string | undefined;
      }
    | undefined;
  readonly groups: readonly MentionGroup[];
  readonly term: string;
}

export interface MentionPaths<Row extends MentionCandidate = MentionCandidate> {
  readonly rows: readonly Row[];
  readonly found: (term: string) => readonly Row[];
}

export interface MentionSources<Row extends MentionCandidate = MentionCandidate> {
  readonly suggested: readonly Row[];
  readonly managers: readonly Row[];
  readonly agents: readonly Row[];
  readonly tasks: readonly Row[];
  readonly people: readonly Row[];
  readonly description: readonly Row[];
  readonly pages: readonly Row[];
  readonly files: MentionPaths<Row>;
  readonly threads: readonly Row[];
  readonly automations: readonly Row[];
  readonly pullRequests: readonly Row[];
  readonly skills?: readonly Row[] | undefined;
  readonly machines: readonly Row[];
  readonly apps?: readonly Row[] | undefined;
  readonly servers?:
    | ((connection: string | undefined, tools: boolean) => readonly Row[])
    | undefined;
  readonly connected?: readonly MentionServer[] | undefined;
  readonly dates: (words: string) => readonly Row[];
  readonly pending?: ReadonlySet<MentionOfferFrom> | undefined;
}

export type MentionServer =
  | {
      readonly provider: IntegrationProvider;
      readonly connection: string;
      readonly name: string;
    }
  | { readonly provider?: undefined; readonly connection: string; readonly name: string };

interface MentionWalked {
  readonly path: string;
  readonly entry: string;
}

export interface MentionHeld {
  readonly start: number;
  readonly narrow: MentionNarrow;
  readonly entry: string;
  readonly typed: boolean;
  readonly walked: readonly MentionWalked[];
}

export interface MentionScope {
  readonly kind: MentionOfferedKind | undefined;
  readonly entry: string;
  readonly typed: boolean;
  readonly walked: readonly MentionWalked[];
  readonly term: string;
}

export interface MentionBack {
  readonly to: MentionHeld | undefined;
  readonly words: string | undefined;
}

function isPath(row: MentionCandidate): boolean {
  return row.kind === MENTION_OFFER_KIND.FILE || row.kind === MENTION_OFFER_KIND.FOLDER;
}

export function isKindChoice<Row extends MentionCandidate>(
  row: MentionOfferRow<Row>,
): row is MentionKindChoice {
  return "query" in row && "more" in row;
}

export function mentionSubject(row: MentionOfferRow): SearchSubject {
  if (isKindChoice(row)) return { label: row.name, lines: [], key: undefined, loose: false };

  return { label: row.name, lines: row.terms ?? [], key: row.key, loose: isPath(row) };
}

function scoreOf(row: MentionOfferRow, query: string): number {
  const subject = mentionSubject(row);
  const written = isKindChoice(row) ? undefined : row.written;
  const named = searchHit(subject, query)?.score ?? 0;

  if (written === undefined || written === row.name) return named;

  return Math.max(named, searchHit({ ...subject, label: written }, query)?.score ?? 0);
}

function bestScore(group: MentionGroup<MentionCandidate>, query: string): number {
  return Math.max(
    0,
    ...group.rows.flatMap((row) => (isKindChoice(row) ? [] : [scoreOf(row, query)])),
  );
}

function byBestMatch<Row extends MentionCandidate>(
  groups: readonly MentionGroup<Row>[],
  query: string,
): readonly MentionGroup<Row>[] {
  return groups
    .map((group) => ({ group, score: bestScore(group, query) }))
    .toSorted((one, other) => other.score - one.score)
    .map(({ group }) => group);
}

function matching<Row extends MentionOfferRow>(
  rows: readonly Row[],
  query: string,
): readonly Row[] {
  if (query.trim() === "") return rows;

  return rows
    .flatMap((row) => {
      const score = scoreOf(row, query);

      return score > 0 ? [{ row, score }] : [];
    })
    .sort((one, other) => other.score - one.score)
    .map(({ row }) => row);
}

function best<Row extends MentionOfferRow>(rows: readonly Row[], query: string): readonly Row[] {
  return matching(rows, query).slice(0, PER_KIND);
}

function dateCandidate(
  date: DateSpan,
  now: number,
  zone: string,
  place: MentionPlace,
): MentionCandidate {
  const mention: Mention = { kind: MENTION_KIND.DATE, ...date };
  const target = encodeMention(mention, place);
  const whole = dateLabel(date, zone);

  return {
    id: target,
    kind: MENTION_OFFER_KIND.DATE,
    name: dateChipText(date, now, zone),
    detail: whole,
    terms: [whole],
    written: whole,
    target,
    mention,
  };
}

export function dateCandidates(
  query: string,
  now: number,
  zone: string,
  place: MentionPlace,
): readonly MentionCandidate[] {
  if (query.trim() === "") {
    return suggestedDates(now, zone).map((date) => dateCandidate(date, now, zone, place));
  }

  const date = dateOfWords(query, now, zone);

  return date === undefined ? [] : [dateCandidate(date, now, zone, place)];
}

export interface DescriptionHolder {
  readonly taskId: string;
  readonly name: string;
  readonly key?: string | undefined;
}

function headingWithout(heading: string, typing: string | undefined): string {
  if (typing === undefined || typing === "") return heading;
  const words = typing.trim().split(/\s+/u);
  const held = heading.split(/\s+/u);
  const at = held.findIndex((_, start) => words.every((word, step) => held[start + step] === word));

  if (at === -1) return heading;

  return [...held.slice(0, at), ...held.slice(at + words.length)].join(" ").trim();
}

export function descriptionCandidates(
  holder: DescriptionHolder,
  text: string,
  place: MentionPlace,
  typing?: string,
): readonly MentionCandidate[] {
  const { taskId, name, key } = holder;

  const headings = descriptionSections(text).map((section) =>
    headingWithout(section.heading, typing),
  );

  const anchors = sectionAnchors(headings);

  const sections = headings.flatMap((heading, at): MentionCandidate[] => {
    const anchor = anchors[at] ?? "";

    if (anchor === "") return [];
    const mention: Mention = { kind: MENTION_KIND.SECTION, taskId, anchor };

    return [
      {
        id: anchor,
        kind: MENTION_OFFER_KIND.SECTION,
        name: heading,
        detail: DESCRIPTION_WORDS.SECTION,
        target: encodeMention(mention, place),
        mention,
      },
    ];
  });

  const mention: Mention = { kind: MENTION_KIND.TASK, taskId };

  const whole: MentionCandidate = {
    id: taskId,
    kind: MENTION_OFFER_KIND.TASK,
    name,
    detail: DESCRIPTION_WORDS.WHOLE,
    key,
    terms: key === undefined ? undefined : [key],
    target: encodeMention(mention, place),
    mention,
  };

  return [...sections, whole];
}

export interface RepositoryPath {
  readonly path: string;
  readonly folder: boolean;
}

export function pathCandidates(
  paths: readonly RepositoryPath[],
  place: MentionPlace,
  within?: string,
): readonly MentionCandidate[] {
  if (place.repository === null) return [];

  return paths.map(({ path, folder }): MentionCandidate => {
    const name = fileName(path);
    const shown = within === undefined ? path : `${within}/${path}`;

    const mention: Mention = folder
      ? { kind: MENTION_KIND.FOLDER, path }
      : { kind: MENTION_KIND.FILE, path };

    return {
      id: shown,
      kind: folder ? MENTION_OFFER_KIND.FOLDER : MENTION_OFFER_KIND.FILE,
      name: folder ? `${name}/` : name,
      detail: shown.slice(0, -name.length - 1) || undefined,
      terms: [shown],
      walk: folder ? narrowingQuery(MENTION_FROM.FILES, `${shown}/`) : undefined,
      target: encodeMention(mention, place),
      mention,
    };
  });
}

export interface RepositoryPaths {
  readonly repository: string;
  readonly paths: readonly RepositoryPath[];
}

function repositoryFolder(
  id: string,
  address: string,
  name: string,
  detail?: string,
): MentionCandidate {
  const target = `${GITHUB_ORIGIN}/${address}`;

  return {
    id,
    kind: MENTION_OFFER_KIND.FOLDER,
    name: `${name}/`,
    detail,
    terms: [id],
    walk: narrowingQuery(MENTION_FROM.FILES, `${id}/`),
    target,
    mention: decodeMention(target, null),
  };
}

function ownerFolder(owner: string): MentionCandidate {
  return { ...repositoryFolder(owner, owner, owner), target: "", mention: undefined };
}

function rootFolders(
  repositories: readonly RepositoryPaths[],
  qualified: boolean,
): readonly MentionCandidate[] {
  const folders = repositories.map(({ repository }) => {
    const { owner, repo } = repositoryParts(repository);

    return qualified
      ? repositoryFolder(repository, repository, repo, owner)
      : repositoryFolder(repo, repository, repo);
  });

  if (!qualified) return folders;
  const owners = new Set(repositories.map(({ repository }) => repositoryParts(repository).owner));

  return [...[...owners].map(ownerFolder), ...folders];
}

export function repositoriesPathCandidates(
  repositories: readonly RepositoryPaths[],
  workspace: string,
): readonly MentionCandidate[] {
  const [only] = repositories;

  if (repositories.length === 1 && only !== undefined) {
    return pathCandidates(only.paths, { workspace, repository: only.repository });
  }

  const names = repositories.map(({ repository }) => repositoryParts(repository).repo);
  const qualified = new Set(names).size < names.length;

  const files = repositories.flatMap(({ repository, paths }) =>
    pathCandidates(
      paths,
      { workspace, repository },
      qualified ? repository : repositoryParts(repository).repo,
    ),
  );

  return [...rootFolders(repositories, qualified), ...files];
}

interface PathsFound<Row> {
  readonly matched: readonly { readonly row: Row; readonly score: number }[];
  readonly ranked: readonly Row[];
}

export function mentionPaths<Row extends MentionCandidate>(
  rows: readonly Row[],
): MentionPaths<Row> {
  const all = rows.map((row) => ({ row, score: 0 }));
  const kept = new Map<string, PathsFound<Row>>();

  const found = (term: string): readonly Row[] => {
    const known = kept.get(term);

    if (known !== undefined) return known.ranked;

    for (const word of kept.keys()) {
      if (!term.startsWith(word) && !word.startsWith(term)) kept.delete(word);
    }

    const shorter = [...kept.keys()]
      .filter((word) => term.startsWith(word) && searchTokens(word).join("").length >= LOOSE_FROM)
      .sort((one, other) => other.length - one.length)
      .at(0);

    const among = shorter === undefined ? all : (kept.get(shorter)?.matched ?? all);

    const matched = among
      .map(({ row }) => ({ row, score: scoreOf(row, term) }))
      .filter((each) => each.score > 0);

    const ranked = [...matched]
      .sort((one, other) => other.score - one.score)
      .map((each) => each.row);

    kept.set(term, { matched, ranked });

    return ranked;
  };

  return { rows, found };
}

interface OfferedAgentRow {
  readonly id: string;
  readonly name: string;
  readonly detail?: string | undefined;
}

export function agentCandidate(agent: OfferedAgentRow, workspace: string): MentionCandidate {
  const mention: Mention = { kind: MENTION_KIND.AGENT, agentId: agent.id };

  return {
    id: agent.id,
    kind: MENTION_OFFER_KIND.AGENT,
    name: agent.name,
    detail: agent.detail,
    terms: agent.detail === undefined ? undefined : [agent.detail],
    target: encodeMention(mention, { workspace, repository: null }),
    mention,
  };
}

export function offeredAgents<
  Agent extends { readonly id: string; readonly archived?: boolean | undefined },
>(
  own: readonly Agent[],
  workspace: readonly Agent[],
  self: string | undefined,
  typed: boolean,
): readonly Agent[] {
  const seen = new Set<string>(self === undefined ? [] : [self]);

  return [...own, ...workspace].filter((agent) => {
    if (seen.has(agent.id) || (agent.archived === true && !typed)) return false;
    seen.add(agent.id);

    return true;
  });
}

export function offeredTasks<Task extends { readonly id: string }>(
  tasks: readonly Task[],
  taskId: string | undefined,
): readonly Task[] {
  return taskId === undefined ? tasks : tasks.filter((task) => task.id !== taskId);
}

export function offeredThreads<
  Thread extends { readonly holderTaskId: string; readonly updatedAt: number },
>(threads: readonly Thread[], taskId: string | undefined): readonly Thread[] {
  const own = (thread: Thread) => Number(thread.holderTaskId === taskId);

  return [...threads].sort(
    (first, second) => own(second) - own(first) || second.updatedAt - first.updatedAt,
  );
}

export function taskCandidate(
  task: { readonly id: string; readonly name: string },
  key: string | undefined,
  workspace: string,
): MentionCandidate {
  const mention: Mention = { kind: MENTION_KIND.TASK, taskId: task.id };

  return {
    id: task.id,
    kind: MENTION_OFFER_KIND.TASK,
    name: task.name,
    detail: key,
    key,
    terms: key === undefined ? undefined : [key],
    target: encodeMention(mention, { workspace, repository: null }),
    mention,
  };
}

export function personCandidate(
  person: {
    readonly userId: string;
    readonly name: string;
    readonly email?: string | undefined;
  },
  you: boolean,
  workspace: string,
): MentionCandidate {
  const mention: Mention = { kind: MENTION_KIND.PERSON, userId: person.userId };

  return {
    id: person.userId,
    kind: MENTION_OFFER_KIND.PERSON,
    name: person.name,
    detail: you ? MENTION_DETAIL.YOU : person.email,
    terms: person.email === undefined ? undefined : [person.email],
    target: encodeMention(mention, { workspace, repository: null }),
    mention,
  };
}

export interface PlacedPage<Page> {
  readonly page: Page;
  readonly place: PagePlace;
  readonly where: string | undefined;
}

type HeldPages<Page> = Readonly<Record<string, { readonly rows?: readonly Page[] | undefined }>>;

export interface HeldPagePool<Page> {
  readonly [PAGE_OWNER.TASK]: HeldPages<Page>;
  readonly [PAGE_OWNER.AGENT]: HeldPages<Page>;
}

function placedIn<Page>(
  held: HeldPages<Page>,
  placeOf: (id: string) => PagePlace,
  own: string | undefined,
  whereOf: (place: PagePlace) => string | undefined,
): readonly PlacedPage<Page>[] {
  return Object.entries(held).flatMap(([id, read]) => {
    const place = placeOf(id);
    const where = id === own ? undefined : whereOf(place);

    if (id !== own && where === undefined) return [];

    return (read.rows ?? []).map((page) => ({ page, place, where }));
  });
}

export interface PlacedPages<Page> {
  readonly here: readonly PlacedPage<Page>[];
  readonly elsewhere: readonly PlacedPage<Page>[];
}

export function placedPages<Page extends { readonly at: number }>(
  pool: HeldPagePool<Page>,
  own: PagePlace | undefined,
  whereOf: (place: PagePlace) => string | undefined,
): PlacedPages<Page> {
  const ownTask = own !== undefined && "taskId" in own ? own.taskId : undefined;
  const ownAgent = own !== undefined && "agentId" in own ? own.agentId : undefined;

  const placed = [
    ...placedIn(pool[PAGE_OWNER.TASK], (taskId) => ({ taskId }), ownTask, whereOf),
    ...placedIn(pool[PAGE_OWNER.AGENT], (agentId) => ({ agentId }), ownAgent, whereOf),
  ];

  return {
    here: placed.filter((each) => each.where === undefined),
    elsewhere: placed
      .filter((each) => each.where !== undefined)
      .sort((a, b) => b.page.at - a.page.at),
  };
}

export function pageCandidate(
  page: {
    readonly id: string;
    readonly title: string;
    readonly version: number;
    readonly at: number;
  },
  { place, where }: Omit<PlacedPage<unknown>, "page">,
  now: number,
  workspace: string,
): MentionCandidate {
  const mention: Mention = { ...place, kind: MENTION_KIND.PAGE, pageId: page.id };

  return {
    id: page.id,
    kind: MENTION_OFFER_KIND.PAGE,
    name: page.title,
    detail:
      where ?? (page.version > 1 ? MENTION_DETAIL.VERSION(page.version) : sinceText(page.at, now)),
    terms: where === undefined ? undefined : [where],
    target: encodeMention(mention, { workspace, repository: null }),
    mention,
  };
}

export function threadCandidate(
  item: { readonly id: string; readonly title: string },
  holder: string,
  workspace: string,
): MentionCandidate {
  return {
    id: item.id,
    kind: MENTION_OFFER_KIND.THREAD,
    name: item.title,
    detail: holder,
    terms: [holder],
    target: linkOf({ kind: LINK_DESTINATION.INBOX_ITEM, itemId: item.id }, workspace),
  };
}

export function pullRequestCandidate(
  pullRequest: { readonly url: string; readonly number: number; readonly title: string },
  publisher: string | undefined,
): MentionCandidate {
  const detail = publisher ?? MENTION_DETAIL.PULL_REQUEST;

  const mention: Mention = {
    kind: MENTION_KIND.LINK,
    provider: INTEGRATION_PROVIDER.GITHUB,
    url: pullRequest.url,
  };

  return {
    id: pullRequest.url,
    kind: MENTION_OFFER_KIND.PULL_REQUEST,
    name: `#${pullRequest.number} ${pullRequest.title}`,
    detail,
    terms: [detail, MENTION_DETAIL.PULL_REQUEST],
    target: linkTarget(pullRequest.url),
    mention,
  };
}

export function automationCandidate(
  automation: { readonly id: string; readonly name: string },
  fires: string,
  workspace: string,
): MentionCandidate {
  return {
    id: automation.id,
    kind: MENTION_OFFER_KIND.AUTOMATION,
    name: automation.name,
    detail: fires,
    terms: [fires],
    target: linkOf({ kind: LINK_DESTINATION.AUTOMATION, automationId: automation.id }, workspace),
  };
}

export function skillCandidate(skill: {
  readonly name: string;
  readonly description: string;
}): MentionCandidate {
  const word = skillWord(skill.name);

  return {
    id: skill.name,
    kind: MENTION_OFFER_KIND.SKILL,
    name: word,
    detail: skill.description === "" ? MENTION_DETAIL.SKILL : skill.description,
    terms: [skill.name, skill.description],
    target: word,
  };
}

export interface OfferedMachine {
  readonly id: string;
  readonly name: string;
  readonly written?: string | undefined;
  readonly ownerId: string | null;
  readonly terms: readonly string[];
}

export function machineCandidates(
  machines: readonly OfferedMachine[],
  people: { readonly readerId: string | undefined; readonly followerIds: ReadonlySet<string> },
  place: MentionPlace,
): readonly MentionCandidate[] {
  const rank = ({ ownerId }: OfferedMachine) =>
    ownerId === null
      ? 2
      : ownerId === people.readerId
        ? 0
        : people.followerIds.has(ownerId)
          ? 1
          : 2;

  return machines
    .map((machine, at) => ({ machine, at }))
    .sort((one, other) => rank(one.machine) - rank(other.machine) || one.at - other.at)
    .map(({ machine }): MentionCandidate => {
      const mention: Mention = { kind: MENTION_KIND.MACHINE, machineId: machine.id };

      return {
        id: machine.id,
        kind: MENTION_OFFER_KIND.MACHINE,
        name: machine.name,
        written: machine.written,
        terms: machine.terms,
        target: encodeMention(mention, place),
        mention,
      };
    });
}

interface MacAppOffered {
  readonly name: string;
  readonly bundleId?: string | undefined;
  readonly running: boolean;
  readonly allowed: boolean;
}

type MachineAllowedApps = MachineAllowedAppsAnswer["machines"][number];

export interface MentionAppSources {
  readonly onMac: readonly MacAppOffered[];
  readonly allowed: readonly MachineAllowedApps[];
  readonly kept: ComputerApps;
  readonly thisDevice: string | undefined;
  readonly thisMac: ThisMac;
  readonly ownNameOf: (deviceId: string | undefined) => string | undefined;
}

interface MachineApp {
  readonly app: string;
  readonly name: string;
  readonly machine: string | undefined;
  readonly machineName: string;
  readonly ownName: string | undefined;
  readonly allowed: boolean;
  readonly running: boolean;
}

function allowedAppName(app: string): string {
  if (/\s/u.test(app) || !app.includes(".")) return app;
  const last = app.slice(app.lastIndexOf(".") + 1);

  return last === "" ? app : `${last.charAt(0).toUpperCase()}${last.slice(1)}`;
}

function byName(one: MachineApp, other: MachineApp): number {
  return one.name.localeCompare(other.name);
}

function machineAppsOf({
  onMac,
  allowed,
  kept,
  thisDevice,
  thisMac,
  ownNameOf,
}: MentionAppSources): MachineApp[] {
  const ownRows = onMac.map(
    ({ name, bundleId, running, allowed: always }): MachineApp => ({
      app: bundleId ?? name,
      name,
      machine: thisDevice,
      machineName: THIS_MAC,
      ownName: ownNameOf(thisDevice),
      allowed: always,
      running,
    }),
  );

  const listedHere = onMac.length > 0;

  const others = allowed.flatMap((machine) => {
    if (listedHere && machine.deviceId === thisDevice) return [];
    const posted = new Map((machine.looks ?? []).map((look) => [look.app, look.name]));
    const called = machineName({ deviceId: machine.deviceId, name: machine.name }, [], thisMac);

    return machine.apps.map(
      (app): MachineApp => ({
        app,
        name:
          posted.get(app) ??
          computerAppNamed(kept, app, machine.deviceId)?.name ??
          allowedAppName(app),
        machine: machine.deviceId,
        machineName: called,
        ownName: ownNameOf(machine.deviceId) ?? machine.name,
        allowed: true,
        running: false,
      }),
    );
  });

  const here = (each: MachineApp) => (each.machine === thisDevice ? 0 : 1);

  return [
    ...ownRows.toSorted(
      (one, other) => Number(other.running) - Number(one.running) || byName(one, other),
    ),
    ...others.toSorted(
      (one, other) =>
        here(one) - here(other) ||
        one.machineName.localeCompare(other.machineName) ||
        (one.machine ?? "").localeCompare(other.machine ?? "") ||
        byName(one, other),
    ),
  ];
}

export function appCandidates(
  sources: MentionAppSources,
  place: MentionPlace,
): readonly MentionCandidate[] {
  const offered = machineAppsOf(sources);

  if (offered.length === 0) return [];
  const machines = new Set(offered.map((each) => each.machine ?? each.machineName));
  const named = machines.size > 1;
  const onHowMany = new Map<string, number>();

  for (const each of offered) onHowMany.set(each.app, (onHowMany.get(each.app) ?? 0) + 1);

  const rows = offered.map((each): MentionCandidate => {
    const state = each.allowed ? APP_DETAIL.ALLOWED : each.running ? APP_DETAIL.RUNNING : undefined;
    const twinned = (onHowMany.get(each.app) ?? 0) > 1;

    const mention: Mention = {
      kind: MENTION_KIND.MAC_APP,
      app: each.app,
      ...(each.machine === undefined ? undefined : { machine: each.machine }),
    };

    const target = encodeMention(mention, place);

    return {
      id: target,
      kind: MENTION_OFFER_KIND.APP,
      name: each.name,
      detail: named ? each.machineName : state,
      written:
        twinned && each.ownName !== undefined
          ? APP_DETAIL.WRITTEN(each.name, each.ownName)
          : undefined,
      terms: [each.app, each.machineName],
      target,
      mention,
    };
  });

  const computer: Mention = { kind: MENTION_KIND.COMPUTER };
  const computerTarget = encodeMention(computer, place);

  return [
    {
      id: computerTarget,
      kind: MENTION_OFFER_KIND.COMPUTER,
      name: COMPUTER_WORDS.NAME,
      terms: COMPUTER_WORDS.TERMS,
      target: computerTarget,
      mention: computer,
    },
    ...rows,
  ];
}

export function serverCandidates(
  servers: readonly MentionServer[],
  toolsOf: (connection: string) => readonly { readonly name: string }[] | undefined,
  tools: boolean,
  place: MentionPlace,
): readonly MentionCandidate[] {
  return servers.flatMap(({ provider, connection, name }) => {
    const account = connection === provider ? undefined : { connection };

    const own = provider === undefined ? { server: connection } : { provider, ...account };

    const mention: Mention = { kind: MENTION_KIND.SERVER, ...own };
    const target = encodeMention(mention, place);

    const server: MentionCandidate = {
      id: target,
      kind: MENTION_OFFER_KIND.SERVER,
      name,
      detail: MENTION_DETAIL.SERVER,
      target,
      mention,
    };

    const read = tools ? toolsOf(connection) : undefined;

    if (read === undefined) return [server];

    const rows = read.flatMap((tool): MentionCandidate[] => {
      if (!isMentionableTool(tool.name)) return [];
      const named: Mention = { kind: MENTION_KIND.TOOL, ...own, tool: tool.name };
      const written = encodeMention(named, place);

      return [
        {
          id: written,
          kind: MENTION_OFFER_KIND.TOOL,
          name: `${name}${TOOL_JOIN}${tool.name}`,
          detail: MENTION_DETAIL.TOOL,
          terms: [tool.name, name],
          target: written,
          mention: named,
        },
      ];
    });

    return [server, ...rows];
  });
}

function sameNarrow(first: MentionNarrow, second: MentionNarrow): boolean {
  if (first.from !== MENTION_FROM.SERVER || second.from !== MENTION_FROM.SERVER) {
    return first.from === second.from;
  }

  return first.connection === second.connection;
}

function ownFrom(kind: MentionOfferedKind): MentionOfferFrom | undefined {
  const { narrow } = kind;

  return narrow.from === MENTION_FROM.SERVER ? undefined : narrow.from;
}

export function mentionKinds(
  held: ReadonlySet<MentionOfferFrom>,
  servers: readonly MentionServer[],
): readonly MentionOfferedKind[] {
  const own = OFFERED_FROM.flatMap((from): MentionOfferedKind[] =>
    from === MENTION_FROM.DATES || held.has(from)
      ? [{ narrow: { from }, name: FROM_GROUP[from], keyword: from }]
      : [],
  );

  const named = new Set<IntegrationProvider>();

  const connected = servers.flatMap(({ provider, connection, name }): MentionOfferedKind[] => {
    if (provider === undefined) return [];
    const first = !named.has(provider);
    named.add(provider);

    return [
      {
        narrow: { from: MENTION_FROM.SERVER, connection, provider },
        name,
        keyword: first ? provider : undefined,
      },
    ];
  });

  return [...own, ...connected];
}

export interface MentionWord {
  readonly start: number;
  readonly query: string;
}

export function mentionScope(
  word: MentionWord,
  held: MentionHeld | undefined,
  kinds: readonly MentionOfferedKind[],
): MentionScope {
  const { query } = word;

  const kept =
    held?.start === word.start && query.startsWith(held.entry)
      ? kinds.find((kind) => sameNarrow(kind.narrow, held.narrow))
      : undefined;

  if (held !== undefined && kept !== undefined) {
    const standing = held.walked.findIndex((level) => !query.startsWith(level.entry));
    const walked = standing === -1 ? held.walked : held.walked.slice(0, standing);
    const from = walked.at(-1)?.entry ?? held.entry;

    return {
      kind: kept,
      entry: held.entry,
      typed: held.typed,
      walked,
      term: query.slice(from.length),
    };
  }

  const typed = typedMentionKind(query);
  const kind = typed === undefined ? undefined : kinds.find((each) => each.keyword === typed.word);

  if (typed === undefined || kind === undefined) {
    return { kind: undefined, entry: "", typed: false, walked: [], term: query };
  }

  return {
    kind,
    entry: typed.entry,
    typed: true,
    walked: [],
    term: query.slice(typed.entry.length),
  };
}

export function mentionBack(
  scope: MentionScope | undefined,
  start: number,
): MentionBack | undefined {
  if (scope?.kind === undefined) return undefined;
  const { kind, entry, typed, walked, term } = scope;

  if (walked.length > 0) {
    return {
      to: { start, narrow: kind.narrow, entry, typed, walked: walked.slice(0, -1) },
      words: undefined,
    };
  }

  return { to: undefined, words: typed ? term : undefined };
}

function kindChoice(
  kind: MentionOfferedKind,
  from: MentionOfferFrom,
  term: string,
  more: number,
): MentionKindChoice {
  return more > 0
    ? { kind, from, name: showMoreWords(more), query: narrowingQuery(from, term), more: true }
    : { kind, from, name: kind.name, query: narrowingQuery(from, ""), more: false };
}

function listOf<Row extends MentionCandidate>(
  sources: MentionSources<Row>,
  from: ListedFrom,
): readonly Row[] {
  return sources[FROM_LIST[from]] ?? [];
}

function parentOf(path: string): string {
  return path.slice(0, Math.max(0, path.lastIndexOf("/")));
}

function fileRows<Row extends MentionCandidate>(
  paths: MentionPaths<Row>,
  folder: string | undefined,
  term: string,
): readonly Row[] {
  const within = (row: Row) => folder === undefined || row.id.startsWith(`${folder}/`);

  if (term.trim() !== "") return paths.found(term).filter(within).slice(0, PER_KIND);

  const entries = paths.rows
    .filter((row) => within(row) && parentOf(row.id) === (folder ?? ""))
    .toSorted(
      (one, other) =>
        Number(other.kind === MENTION_OFFER_KIND.FOLDER) -
        Number(one.kind === MENTION_OFFER_KIND.FOLDER),
    )
    .map((row) => ({ ...row, detail: undefined }));

  const itself =
    folder === undefined
      ? []
      : paths.rows
          .filter(
            (row) =>
              row.kind === MENTION_OFFER_KIND.FOLDER &&
              row.id === folder &&
              row.mention !== undefined,
          )
          .map((row) => ({ ...row, walk: undefined }));

  return [...itself, ...entries].slice(0, PER_KIND);
}

function narrowedRows<Row extends MentionCandidate>(
  sources: MentionSources<Row>,
  narrow: MentionNarrow,
  folder: string | undefined,
  term: string,
): readonly Row[] {
  switch (narrow.from) {
    case MENTION_FROM.FILES:
      return fileRows(sources.files, folder, term);
    case MENTION_FROM.DATES:
      return sources.dates(term);
    case MENTION_FROM.SERVERS:
      return best(sources.servers?.(undefined, term.trim() !== "") ?? [], term);
    case MENTION_FROM.SERVER:
      return best(sources.servers?.(narrow.connection, true) ?? [], term);
    default:
      return best(listOf(sources, narrow.from), term);
  }
}

function cappedGroup<Row extends MentionCandidate>(
  title: string,
  found: readonly Row[],
  kind: MentionOfferedKind | undefined,
  term: string,
): MentionGroup<Row> {
  const shown = found.slice(0, PER_GROUP);
  const more = found.length - shown.length;
  const from = kind === undefined ? undefined : ownFrom(kind);

  return {
    title,
    rows:
      more > 0 && kind !== undefined && from !== undefined
        ? [...shown, kindChoice(kind, from, term, more)]
        : shown,
  };
}

function keyed(row: MentionOfferRow, query: string): boolean {
  return !isKindChoice(row) && row.key !== undefined && namesTaskKey(query, row.key);
}

export function mentionGroups<Row extends MentionCandidate>(
  sources: MentionSources<Row>,
  scope: MentionScope,
  kinds: readonly MentionOfferedKind[],
): readonly MentionGroup<Row>[] {
  const { kind, term } = scope;

  if (kind !== undefined) {
    const folder = scope.walked.at(-1)?.path;
    const rows = narrowedRows(sources, kind.narrow, folder, term);

    return rows.length === 0 ? [] : [{ title: folder ?? kind.name, rows }];
  }

  const browsed = kinds.flatMap((each) => {
    const from = ownFrom(each);

    return from === undefined ? [] : [kindChoice(each, from, term, 0)];
  });

  const shown = (groups: readonly MentionGroup<Row>[]) =>
    groups.filter((group) => group.rows.length > 0);

  const kindOf = (from: MentionOfferFrom) => kinds.find((each) => each.narrow.from === from);

  const group = (from: MentionOfferFrom, found: readonly Row[]) =>
    cappedGroup(FROM_GROUP[from], found, kindOf(from), term);

  if (term.trim() === "") {
    return shown([
      group(MENTION_FROM.MANAGERS, sources.managers),
      group(MENTION_FROM.PEOPLE, sources.people),
      { title: MENTION_OFFER_GROUP.SUGGESTED, rows: sources.suggested.slice(0, PER_GROUP) },
      { title: MENTION_BROWSE, rows: browsed },
    ]);
  }

  const listed = (from: ListedFrom) => group(from, matching(listOf(sources, from), term));
  const description = listed(MENTION_FROM.DESCRIPTION);
  const tasks = listed(MENTION_FROM.TASKS);
  const keyedGroup = [description, tasks].find((each) => each.rows.some((row) => keyed(row, term)));

  const ranked = [
    listed(MENTION_FROM.MANAGERS),
    listed(MENTION_FROM.PEOPLE),
    listed(MENTION_FROM.AGENTS),
    tasks,
    listed(MENTION_FROM.PULL_REQUESTS),
    group(MENTION_FROM.FILES, sources.files.found(term)),
    listed(MENTION_FROM.PAGES),
    listed(MENTION_FROM.THREADS),
    listed(MENTION_FROM.AUTOMATIONS),
    description,
  ].filter((each) => each !== keyedGroup);

  return shown([
    { title: MENTION_BROWSE, rows: matching(browsed, term) },
    { title: MENTION_OFFER_GROUP.DATES, rows: sources.dates(term) },
    ...(keyedGroup === undefined ? [] : [keyedGroup]),
    ...byBestMatch(
      [
        ...ranked,
        listed(MENTION_FROM.SKILLS),
        listed(MENTION_FROM.MACHINES),
        listed(MENTION_FROM.APPS),
        group(MENTION_FROM.SERVERS, matching(sources.servers?.(undefined, true) ?? [], term)),
      ],
      term,
    ),
  ]);
}

function heldKinds(sources: MentionSources): ReadonlySet<MentionOfferFrom> {
  return new Set(
    OFFERED_FROM.filter((from) => {
      if (sources.pending?.has(from) === true) return true;

      if (from === MENTION_FROM.FILES) return sources.files.rows.length > 0;

      if (from === MENTION_FROM.DATES || from === MENTION_FROM.SERVERS) return false;

      return listOf(sources, from).length > 0;
    }),
  );
}

export function mentionEmptyHidden(term: string): boolean {
  return /\s/u.test(term.trim());
}

function walkedByWords(
  files: MentionPaths,
  scope: MentionScope,
  query: string,
): { readonly scope: MentionScope; readonly name: string; readonly back: string } | undefined {
  const term = scope.term.trim();

  if (scope.kind?.narrow.from !== MENTION_FROM.FILES) return undefined;
  const slash = term.lastIndexOf("/");

  if (slash <= 0) return undefined;
  const path = term.slice(0, slash);
  const rest = term.slice(slash + 1);

  const folder = files.rows.find(
    (row) => row.kind === MENTION_OFFER_KIND.FOLDER && row.id === path,
  );

  if (folder === undefined) return undefined;
  const up = parentOf(path);

  return {
    scope: {
      ...scope,
      walked: [{ path, entry: query.slice(0, query.length - rest.length) }],
      term: rest,
    },
    name: folder.name,
    back: narrowingQuery(MENTION_FROM.FILES, up === "" ? "" : `${up}/`),
  };
}

export function mentionOffer(sources: MentionSources, query: string): MentionOffered {
  const connected = sources.connected ?? [];
  const held = heldKinds(sources);

  const kinds = mentionKinds(
    connected.length === 0 ? held : new Set([...held, MENTION_FROM.SERVERS]),
    connected,
  );

  const scope = mentionScope({ start: 0, query }, undefined, kinds);
  const walked = walkedByWords(sources.files, scope, query);
  const active = walked?.scope ?? scope;
  const groups = mentionGroups(sources, active, kinds);

  const narrowed =
    scope.kind === undefined
      ? undefined
      : scope.kind.narrow.from === MENTION_FROM.SERVER
        ? {
            from: MENTION_FROM.SERVERS,
            name: scope.kind.name,
            provider: scope.kind.narrow.provider,
            back: undefined,
          }
        : {
            from: scope.kind.narrow.from,
            name: walked?.name ?? scope.kind.name,
            back: walked?.back,
          };

  return {
    narrowed,
    groups,
    term: active.term,
  };
}
