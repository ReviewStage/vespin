import { signedInAccountId } from "@repo/credentials/snapshot";
import { handedServers, type NamedServer } from "@repo/features/agent-servers-model";
import { AGENT_BOUNDS } from "@repo/features/agent-wire";
import {
  PRODUCT_MENTION_SOURCE,
  PRODUCT_SURFACE_EVENT,
  productMentionKind,
} from "@repo/features/analytics";
import { bareMentionMatches } from "@repo/features/bare-mention";
import { readerZone } from "@repo/features/date-mention";
import { entityOfDestination } from "@repo/features/entity-kind";
import { LINK_DESTINATION, MENTION_SIGIL } from "@repo/features/link-grammar";
import { LIVE_READ } from "@repo/features/live-wire";
import { MENTION_FROM, typedMentionKind } from "@repo/features/mention-kind";
import {
  agentCandidate,
  dateCandidates,
  descriptionCandidates,
  isKindChoice,
  MENTION_NO_MATCH,
  MENTION_OFFER_KIND,
  MENTION_SUGGESTED_GROUP,
  type MentionCandidate,
  type MentionOffered,
  type MentionOfferFrom,
  type MentionOfferKind,
  type MentionOfferRow,
  type MentionSources,
  mentionEmptyHidden,
  mentionOffer,
  mentionPaths,
  type PlacedPage,
  pageCandidate,
  pathCandidates,
  placedPages,
  pullRequestCandidate,
  type RepositoryPath,
} from "@repo/features/mention-offer";
import { agentName, providerOf } from "@repo/features/model-label";
import { PAGE_OWNER, type PageLine, type PagePlace } from "@repo/features/page-wire";
import { mentionPill, type Pill } from "@repo/features/pill-words";
import { pullRequestMarkState } from "@repo/features/pull-request-model";
import { TASK_TREE_ENTRY } from "@repo/features/task-wire";
import { taskKey } from "@repo/features/workspace-key";
import { ACT_KIND } from "@repo/host/acts";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { selectAccount } from "@repo/host/app-state-reads";
import {
  type BareMentionOffer,
  BUZZ,
  buzz,
  type CaretBareContext,
  CHIP_MARK,
  type ChipMark,
  GLYPH,
  type Glyph,
  MENTION_PICK,
  type MentionCrumb,
  type MentionSuggestion,
  type MentionSuggestionGroup,
  mentionPickOf,
  type NativeBareHighlight,
  type NativeWord,
  PULL_REQUEST_LOOK,
  placeMentionSources,
  type SharedAgentMention,
  useChipMarkOf,
} from "@repo/ui-native";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { appStateQuery } from "./host/app-state-query.js";
import { useHostActs, useHostCount } from "./host/host-provider.js";
import { useLiveFollow } from "./host/live-follow.js";
import { useIntegrationsRead } from "./integrations/signed-in-workspace.js";
import { useIntegrationTools } from "./integrations/use-integration-tools.js";
import { useMemberFaces } from "./member-pictures.js";
import { useMentionSource, usePeopleAndManagerMentions } from "./mention-source.js";
import { useTaskPullRequestsRow } from "./tasks/task-windows.js";
import { useModelCatalog } from "./tasks/use-start.js";
import { useSettledFocus } from "./use-settled-focus.js";

const KIND_GLYPH = {
  [MENTION_OFFER_KIND.AGENT]: GLYPH.AGENT,
  [MENTION_OFFER_KIND.TASK]: GLYPH.TASK,
  [MENTION_OFFER_KIND.PERSON]: GLYPH.PERSON,
  [MENTION_OFFER_KIND.SECTION]: GLYPH.HEADING,
  [MENTION_OFFER_KIND.PAGE]: GLYPH.PAGE,
  [MENTION_OFFER_KIND.FILE]: GLYPH.FILE,
  [MENTION_OFFER_KIND.FOLDER]: GLYPH.FOLDER,
  [MENTION_OFFER_KIND.THREAD]: GLYPH.THREAD,
  [MENTION_OFFER_KIND.AUTOMATION]: GLYPH.AUTOMATION,
  [MENTION_OFFER_KIND.PULL_REQUEST]: GLYPH.PULL_REQUEST,
  [MENTION_OFFER_KIND.DATE]: GLYPH.DATE,
  [MENTION_OFFER_KIND.MACHINE]: GLYPH.MAC,
  [MENTION_OFFER_KIND.SKILL]: GLYPH.SKILL,
  [MENTION_OFFER_KIND.APP]: GLYPH.APP,
  [MENTION_OFFER_KIND.COMPUTER]: GLYPH.COMPUTER_USE,
  [MENTION_OFFER_KIND.SERVER]: GLYPH.MCP_SERVER,
  [MENTION_OFFER_KIND.TOOL]: GLYPH.MCP_SERVER,
} as const satisfies Record<MentionOfferKind, Glyph>;

const FROM_GLYPH = {
  [MENTION_FROM.MANAGERS]: GLYPH.MANAGER,
  [MENTION_FROM.AGENTS]: GLYPH.AGENT,
  [MENTION_FROM.TASKS]: GLYPH.TASK,
  [MENTION_FROM.PEOPLE]: GLYPH.PEOPLE,
  [MENTION_FROM.DESCRIPTION]: GLYPH.FILE_TEXT,
  [MENTION_FROM.PAGES]: GLYPH.PAGE,
  [MENTION_FROM.FILES]: GLYPH.REPOSITORY,
  [MENTION_FROM.THREADS]: GLYPH.THREAD,
  [MENTION_FROM.AUTOMATIONS]: GLYPH.AUTOMATION,
  [MENTION_FROM.PULL_REQUESTS]: GLYPH.PULL_REQUEST,
  [MENTION_FROM.DATES]: GLYPH.DATE,
  [MENTION_FROM.MACHINES]: GLYPH.MAC,
  [MENTION_FROM.SKILLS]: GLYPH.SKILL,
  [MENTION_FROM.APPS]: GLYPH.APP,
  [MENTION_FROM.SERVERS]: GLYPH.MCP_SERVER,
} as const satisfies Record<MentionOfferFrom, Glyph>;

const PATHS_QUERY_ROOT = "mention-repository-paths";

const ALLOWED_APPS_QUERY_ROOT = "mention-allowed-apps";

const NO_SERVERS: readonly NamedServer[] = [];

function selectIntegrationTools(
  state: AppStateSnapshot,
): AppStateSnapshot[typeof LIVE_READ.INTEGRATION_TOOLS] {
  return state[LIVE_READ.INTEGRATION_TOOLS];
}

const ALLOWED_APPS_FRESH_MS = 30_000;

async function repositoryPaths(
  acts: ReturnType<typeof useHostActs>,
  place:
    | { readonly taskId: string }
    | { readonly workspaceId: string; readonly repository: string },
): Promise<readonly RepositoryPath[]> {
  const answer = await acts[ACT_KIND.TASKS_TREE]({ ...place, path: "", recursive: true });

  if (!("folder" in answer)) throw new Error("The repository's paths were not read.");

  return answer.folder.entries.map((entry) => ({
    path: entry.name,
    folder: entry.kind === TASK_TREE_ENTRY.FOLDER,
  }));
}

const FOUND_AGENTS_QUERY_ROOT = "mention-found-agents";

const AGENT_SEARCH_PAUSE_MS = 250;

const NO_FOUND: readonly SharedAgentMention[] = [];

const KNOWN_MENTION_FROM: ReadonlySet<string> = new Set(Object.values(MENTION_FROM));

const AGENT_SEARCH_FROM: ReadonlySet<string> = new Set([
  MENTION_FROM.AGENTS,
  MENTION_FROM.MANAGERS,
]);

function knownTypedKind(
  query: string,
  servers: readonly NamedServer[] | undefined,
): ReturnType<typeof typedMentionKind> {
  const typed = typedMentionKind(query);

  if (typed === undefined) return undefined;

  if (KNOWN_MENTION_FROM.has(typed.word)) return typed;

  return servers?.some((server) => server.provider === typed.word) ? typed : undefined;
}

function mentionTerm(query: string, servers: readonly NamedServer[] | undefined): string {
  const typed = knownTypedKind(query, servers);

  return (typed === undefined ? query : query.slice(typed.entry.length)).trim();
}

function agentSearchWords(
  query: string,
  servers: readonly NamedServer[] | undefined,
): string | undefined {
  const typed = knownTypedKind(query, servers);

  if (typed !== undefined && !AGENT_SEARCH_FROM.has(typed.word)) return undefined;
  const words = mentionTerm(query, servers);

  return words === "" ? undefined : words.slice(0, AGENT_BOUNDS.MAX_SEARCH_CHARS);
}

function useRestedWords(words: string | undefined): string | undefined {
  const [rested, setRested] = useState<string | undefined>(undefined);

  useEffect(() => {
    if (words === undefined) return setRested(undefined);
    const timer = setTimeout(() => setRested(words), AGENT_SEARCH_PAUSE_MS);

    return () => clearTimeout(timer);
  }, [words]);

  return words === undefined ? undefined : rested;
}

function useFoundAgents(
  workspaceId: string | undefined,
  step: string | undefined,
  words: string | undefined,
  tasks: ReadonlyMap<string, { readonly name: string }> | undefined,
): readonly SharedAgentMention[] {
  const acts = useHostActs();
  const rested = useRestedWords(words);
  const models = useModelCatalog()?.models;

  const { data } = useQuery({
    queryKey: [FOUND_AGENTS_QUERY_ROOT, workspaceId, rested],
    enabled: workspaceId !== undefined && rested !== undefined,
    retry: false,
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const answer = await acts[ACT_KIND.AGENTS_WORKSPACE_LIST]({
        workspaceId: workspaceId ?? "",
        words: rested ?? "",
        includeArchived: true,
      });

      if ("failure" in answer) throw new Error(answer.failure);

      return answer.agents;
    },
  });

  return useMemo(
    () =>
      words === undefined || step === undefined || data === undefined
        ? NO_FOUND
        : data.map(
            (agent): SharedAgentMention => ({
              ...agentCandidate(
                {
                  id: agent.id,
                  name: agentName(agent, models),
                  detail: agent.taskId === null ? undefined : tasks?.get(agent.taskId)?.name,
                },
                step,
              ),
              taskId: agent.taskId ?? undefined,
              archived: agent.archivedAt !== undefined && agent.archivedAt !== null,
              summary: agent,
            }),
          ),
    [words, step, data, models, tasks],
  );
}

const selectNoPages = (): undefined => undefined;

const selectPagePool = (state: AppStateSnapshot) => state[LIVE_READ.PAGES];

const NO_OFFER: MentionOffered = { narrowed: undefined, groups: [], term: "" };

const NONE_PENDING: ReadonlySet<MentionOfferFrom> = new Set();

interface Candidates {
  readonly sources: Omit<MentionSources, "description" | "dates">;
  readonly marks: ReadonlyMap<string, ChipMark>;
}

function suggestion(
  row: MentionOfferRow,
  markOf: (row: MentionCandidate) => ChipMark | undefined,
  ownerOf: (row: MentionCandidate) => ChipMark | undefined,
  heardOf: (row: MentionCandidate) => string | undefined,
): MentionSuggestion {
  if (isKindChoice(row)) {
    return { id: row.query, glyph: FROM_GLYPH[row.from], name: row.name, opens: true };
  }

  return {
    id: row.id,
    glyph: KIND_GLYPH[row.kind],
    mark: markOf(row),
    owner: ownerOf(row),
    heard: heardOf(row),
    name: row.name,
    detail: row.detail,
    opens: row.walk !== undefined,
  };
}

export interface MentionsOffered {
  readonly query: string;
  readonly groups: readonly MentionSuggestionGroup[];
  readonly empty: string | undefined;
  readonly crumb: MentionCrumb | undefined;
  readonly pick: (group: string, id: string) => void;
}

export interface MentionPills {
  readonly word: { readonly query: string } | undefined;
  readonly bareWord?: CaretBareContext | undefined;
  readonly focused?: boolean | undefined;
  readonly pick: (pill: Pill, word?: NativeWord | undefined) => void;
  readonly rewrite: (words: string) => void;
}

function useMentionState(
  place: {
    readonly workspaceId: string | undefined;
    readonly taskId: string | undefined;
    readonly agentId?: string | undefined;
    readonly repository?: string | null | undefined;
    readonly description?: string | undefined;
    readonly apps?: boolean | undefined;
    readonly servers?: boolean | undefined;
  },
  pills: MentionPills,
  ahead: boolean,
  skills?: MentionSkills | undefined,
): MentionsState {
  const { workspaceId, taskId, agentId, description } = place;
  const { word } = pills;
  const asking = word !== undefined && workspaceId !== undefined;
  const settled = useSettledFocus(ahead && pills.focused === true);
  const whole = useMentionSource(workspaceId, asking);
  const eager = usePeopleAndManagerMentions(settled ? workspaceId : undefined);
  const shared = whole ?? eager;
  const acts = useHostActs();
  const count = useHostCount();
  const readTask = asking ? taskId : undefined;
  const readAgent = asking && taskId === undefined ? agentId : undefined;

  useLiveFollow(readTask, (id) => acts[ACT_KIND.TASKS_PAGES_FOLLOW]({ taskId: id }));
  useLiveFollow(readAgent, (id) => acts[ACT_KIND.TASKS_PAGES_FOLLOW]({ agentId: id }));

  const pagePool = useQuery({
    ...appStateQuery,
    select: asking ? selectPagePool : selectNoPages,
  }).data;

  const ownPages = useMemo(
    (): PagePlace | undefined =>
      readTask !== undefined
        ? { taskId: readTask }
        : readAgent === undefined
          ? undefined
          : { agentId: readAgent },
    [readTask, readAgent],
  );

  const ownRead =
    ownPages === undefined
      ? undefined
      : "taskId" in ownPages
        ? pagePool?.[PAGE_OWNER.TASK][ownPages.taskId]
        : pagePool?.[PAGE_OWNER.AGENT][ownPages.agentId];

  const pagesRead =
    ownPages === undefined || ownRead?.rows !== undefined || ownRead?.failed === true;

  const current = taskId === undefined ? undefined : shared?.tasks.get(taskId);
  const repository = current?.repository ?? place.repository ?? null;
  const readsPaths = asking && repository !== null;

  const { data: paths, isPending: pathsPending } = useQuery({
    queryKey: [PATHS_QUERY_ROOT, workspaceId, taskId, repository],
    enabled: readsPaths,
    staleTime: Number.POSITIVE_INFINITY,
    retry: false,
    queryFn: () =>
      repositoryPaths(
        acts,
        taskId === undefined
          ? { workspaceId: workspaceId ?? "", repository: repository ?? "" }
          : { taskId },
      ),
  });

  const { data: account } = useQuery({ ...appStateQuery, select: selectAccount });
  const accountId = signedInAccountId(account);
  const readsApps = asking && place.apps === true && accountId !== undefined;

  const { data: allowedApps, isPending: appsPending } = useQuery({
    queryKey: [ALLOWED_APPS_QUERY_ROOT, accountId],
    enabled: readsApps,
    staleTime: ALLOWED_APPS_FRESH_MS,
    retry: false,
    queryFn: async () => {
      const answer = await acts[ACT_KIND.HOSTS_ALLOWED_APPS]({});

      if ("failure" in answer) throw new Error("The apps your machines allow could not be read.");

      return answer.machines;
    },
  });

  const readsServers = asking && place.servers === true;
  const integrationsRead = useIntegrationsRead(readsServers);
  const integrations = integrationsRead.held?.rows;

  const servers = useMemo(
    () =>
      !readsServers || integrations === undefined ? undefined : handedServers(integrations, []),
    [readsServers, integrations],
  );

  useIntegrationTools(
    (servers ?? NO_SERVERS).flatMap((server) =>
      server.provider === undefined ? [] : [server.connection],
    ),
  );

  const toolsWorkspaceId = integrationsRead.workspaceId;
  const allToolsHeld = useQuery({ ...appStateQuery, select: selectIntegrationTools }).data;
  const toolsHeld = toolsWorkspaceId === undefined ? undefined : allToolsHeld?.[toolsWorkspaceId];

  const taskPullRequests = useTaskPullRequestsRow(readTask);
  const markOf = useChipMarkOf();
  const member = useMemberFaces(workspaceId);

  const deferred = useDeferredValue(word?.query);
  const query = deferred ?? (word === undefined ? undefined : "");
  const agentWords = asking && query !== undefined ? agentSearchWords(query, servers) : undefined;
  const found = useFoundAgents(workspaceId, shared?.rows.step, agentWords, shared?.tasks);
  const typed = query !== undefined && mentionTerm(query, servers) !== "";

  const foundMarks = useMemo(() => {
    const built = new Map<string, ChipMark>();

    for (const agent of found) {
      const summary = agent.summary;

      if (summary === undefined) continue;

      if (summary.face !== undefined) {
        built.set(agent.target, {
          kind: CHIP_MARK.MANAGER,
          face: summary.face,
          working: false,
        });
      } else {
        const harness = summary.model === undefined ? undefined : providerOf(summary.model);

        if (harness !== undefined) built.set(agent.target, { kind: CHIP_MARK.HARNESS, harness });
      }
    }

    return built;
  }, [found]);

  const foundNamed = useMemo(
    () =>
      new Map(
        found.map((agent) => [
          agent.target,
          { kind: LINK_DESTINATION.AGENT, agentId: agent.id } as const,
        ]),
      ),
    [found],
  );

  const candidates = useMemo((): Candidates | undefined => {
    if (shared === undefined) return undefined;
    const { step } = shared.rows;
    const now = Date.now();
    const marks = new Map<string, ChipMark>();

    const placed =
      pagePool === undefined
        ? undefined
        : placedPages(pagePool, ownPages, (each) =>
            "taskId" in each
              ? shared.tasks.get(each.taskId)?.name
              : shared.agentNames.get(each.agentId),
          );

    const pageRowsOf = (pages: readonly PlacedPage<PageLine>[] | undefined) =>
      (pages ?? []).map(({ page, place, where }) =>
        pageCandidate(page, { place, where }, now, step),
      );

    const pullRequests = (taskPullRequests?.pullRequests ?? []).flatMap(
      (pullRequest): MentionCandidate[] => {
        const { url } = pullRequest;

        if (url === undefined) return [];
        const look = PULL_REQUEST_LOOK[pullRequestMarkState(pullRequest)];
        marks.set(url, { kind: CHIP_MARK.GLYPH, glyph: look.symbol, tone: look.tone });

        return [
          pullRequestCandidate(
            { url, number: pullRequest.number, title: pullRequest.title },
            pullRequest.agentId === undefined
              ? undefined
              : shared.agentNames.get(pullRequest.agentId),
          ),
        ];
      },
    );

    const unread: readonly [MentionOfferFrom, boolean][] = [
      [MENTION_FROM.PAGES, !pagesRead],
      [MENTION_FROM.SKILLS, skills?.reading === true],
      [MENTION_FROM.APPS, readsApps && appsPending],
      [MENTION_FROM.SERVERS, readsServers && servers === undefined],
      [MENTION_FROM.FILES, readsPaths && pathsPending],
    ];

    const pending = unread.some(([, waits]) => waits)
      ? new Set(unread.flatMap(([from, waits]) => (waits ? [from] : [])))
      : NONE_PENDING;

    const sources = placeMentionSources(shared.rows, {
      taskId,
      agentId,
      typed,
      found,
      followerIds: new Set((current?.followers ?? []).map((follower) => follower.userId)),
      pages: pageRowsOf(placed?.here),
      pagesElsewhere: pageRowsOf(placed?.elsewhere),
      pullRequests,
      files: mentionPaths(pathCandidates(paths ?? [], { workspace: step, repository })),
      skills: skills?.rows,
      allowedApps: readsApps ? (allowedApps ?? []) : undefined,
      servers,
      toolsOf: (connection) => {
        const read = toolsHeld?.[connection]?.rows;

        return read !== undefined && "tools" in read ? read.tools : undefined;
      },
      pending,
    });

    return { sources, marks };
  }, [
    shared,
    taskId,
    agentId,
    description,
    current,
    pagePool,
    ownPages,
    pagesRead,
    taskPullRequests,
    paths,
    repository,
    readsPaths,
    pathsPending,
    typed,
    found,
    skills,
    readsApps,
    allowedApps,
    appsPending,
    readsServers,
    servers,
    toolsHeld,
  ]);

  const step = shared?.rows.step;
  const workspaceName = shared?.workspaceName;
  const describedName = current?.name;
  const describedNumber = current?.number;

  const offer = useMemo((): MentionOffered => {
    if (candidates === undefined || step === undefined || query === undefined) return NO_OFFER;

    const sections =
      description === undefined || taskId === undefined || describedName === undefined
        ? []
        : descriptionCandidates(
            {
              taskId,
              name: describedName,
              key:
                workspaceName === undefined || describedNumber === undefined
                  ? undefined
                  : taskKey(workspaceName, describedNumber),
            },
            description,
            { workspace: step, repository: null },
            `${MENTION_SIGIL}${query}`,
          );

    const dates = (words: string) =>
      dateCandidates(words, Date.now(), readerZone(), { workspace: step, repository: null });

    return mentionOffer({ ...candidates.sources, description: sections, dates }, query);
  }, [candidates, step, query, description, taskId, describedName, describedNumber, workspaceName]);

  const bareOffer = useMemo((): MentionOffered => {
    if (candidates === undefined || step === undefined) return NO_OFFER;

    const sections =
      description === undefined || taskId === undefined || describedName === undefined
        ? []
        : descriptionCandidates(
            {
              taskId,
              name: describedName,
              key:
                workspaceName === undefined || describedNumber === undefined
                  ? undefined
                  : taskKey(workspaceName, describedNumber),
            },
            description,
            { workspace: step, repository: null },
          );

    return mentionOffer({ ...candidates.sources, description: sections, dates: () => [] }, "");
  }, [candidates, step, description, taskId, describedName, describedNumber, workspaceName]);

  const pillsRef = useRef(pills);
  const countRef = useRef(count);

  useEffect(() => {
    pillsRef.current = pills;
    countRef.current = count;
  });

  const markOfRow = useCallback(
    (row: MentionCandidate): ChipMark | undefined => {
      const own = candidates?.marks.get(row.target) ?? shared?.marks.get(row.target);

      if (own !== undefined) return own;
      const destination = shared?.named.get(row.target) ?? foundNamed.get(row.target);

      const resolved =
        destination === undefined ? undefined : markOf(entityOfDestination(destination));

      const fallback = resolved ?? foundMarks.get(row.target);

      if (fallback !== undefined) return fallback;

      return row.mention === undefined ? undefined : markOf(row.mention);
    },
    [candidates, shared, foundNamed, foundMarks, markOf],
  );

  const ownerOfRow = useCallback(
    (row: MentionCandidate): ChipMark | undefined => {
      if (row.kind !== MENTION_OFFER_KIND.MACHINE) return undefined;
      const ownerId = shared?.rows.machines.find(({ id }) => id === row.id)?.ownerId ?? undefined;

      const owner =
        ownerId === undefined || ownerId === shared?.rows.readerId ? undefined : member(ownerId);

      return owner === undefined ? undefined : { kind: CHIP_MARK.FACE, ...owner };
    },
    [shared, member],
  );

  const heardOfRow = useCallback(
    (row: MentionCandidate): string | undefined => shared?.heard.get(row.target),
    [shared],
  );

  const offeredOf = useCallback(
    (offered: MentionOffered, words: string): MentionsOffered | undefined => {
      const { groups, narrowed, term } = offered;

      if (groups.length === 0 && mentionEmptyHidden(term)) return undefined;
      const narrowedBy = typedMentionKind(words);

      const crumb =
        narrowed === undefined || narrowedBy === undefined
          ? undefined
          : {
              name: narrowed.name,
              glyph: FROM_GLYPH[narrowed.from],
              mark:
                narrowed.provider === undefined
                  ? undefined
                  : ({ kind: CHIP_MARK.PROVIDER, provider: narrowed.provider } as const),
              onBack: () =>
                pillsRef.current.rewrite(
                  `${MENTION_SIGIL}${narrowed.back ?? words.slice(narrowedBy.entry.length)}`,
                ),
            };

      return {
        query: words,
        groups: groups.map((group) => ({
          title: group.title,
          rows: group.rows.map((row) => suggestion(row, markOfRow, ownerOfRow, heardOfRow)),
        })),
        empty: groups.length === 0 ? MENTION_NO_MATCH : undefined,
        crumb,
        pick: (title, id) => {
          const picked = mentionPickOf(offered, title, id);

          if (picked === undefined) return;
          buzz(BUZZ.SELECTION);

          if (picked.offerKind !== undefined) {
            countRef.current(PRODUCT_SURFACE_EVENT.MENTION_PICKER_PICK, {
              mention_kind: productMentionKind(picked.offerKind),
              mention_source:
                offered.narrowed !== undefined
                  ? PRODUCT_MENTION_SOURCE.NARROWED
                  : title === MENTION_SUGGESTED_GROUP
                    ? PRODUCT_MENTION_SOURCE.SUGGESTED
                    : PRODUCT_MENTION_SOURCE.SEARCH,
              had_query: term.trim() !== "",
            });
          }

          if (picked.kind === MENTION_PICK.REWRITE) return pillsRef.current.rewrite(picked.words);
          pillsRef.current.pick(picked.pill);
        },
      };
    },
    [markOfRow, ownerOfRow, heardOfRow],
  );

  const offered = useMemo(
    () =>
      !asking || whole === undefined || query === undefined ? undefined : offeredOf(offer, query),
    [asking, whole, query, offer, offeredOf],
  );

  const bare = useMemo(
    () => (candidates === undefined ? undefined : offeredOf(bareOffer, "")),
    [candidates, bareOffer, offeredOf],
  );

  const bareContext = pills.focused === true && word === undefined ? pills.bareWord : undefined;
  const readerId = shared?.rows.readerId;

  const bareMatched = useMemo(() => {
    if (bareContext === undefined || candidates === undefined) return undefined;

    return bareMentionMatches(
      [...candidates.sources.people, ...candidates.sources.managers],
      bareContext.before,
      bareContext.after,
      readerId,
    );
  }, [bareContext, candidates, readerId]);

  const bareHighlight = useMemo((): NativeBareHighlight | undefined => {
    if (bareContext === undefined || bareMatched === undefined) return undefined;
    const start = bareContext.caret - bareMatched.word.length;

    return start < 0 ? undefined : { start, length: bareMatched.word.length };
  }, [bareContext, bareMatched]);

  const bareSuggestion = useMemo((): BareMentionOffer | undefined => {
    if (bareContext === undefined || bareMatched === undefined) return undefined;
    const start = bareContext.caret - bareMatched.word.length;

    if (start < 0) return undefined;
    const targetWord: NativeWord = { start, text: bareMatched.word.query };

    return {
      suggestions: bareMatched.rows.map((row) =>
        suggestion(row, markOfRow, ownerOfRow, heardOfRow),
      ),
      pick: (id) => {
        const row = bareMatched.rows.find((each) => each.id === id);

        if (row === undefined) return;
        buzz(BUZZ.SELECTION);
        countRef.current(PRODUCT_SURFACE_EVENT.MENTION_PICKER_PICK, {
          mention_kind: productMentionKind(row.kind),
          mention_source: PRODUCT_MENTION_SOURCE.SUGGESTED,
          had_query: true,
        });
        pillsRef.current.pick(mentionPill(row.written ?? row.name, row.target), targetWord);
      },
    };
  }, [bareContext, bareMatched, markOfRow, ownerOfRow, heardOfRow]);

  return {
    offered,
    bare,
    bareSuggestion,
    bareHighlight,
    typed: word?.query,
  };
}

export interface MentionSkills {
  readonly rows: readonly MentionCandidate[];
  readonly reading: boolean;
}

export interface MentionsState {
  readonly offered: MentionsOffered | undefined;
  readonly bare: MentionsOffered | undefined;
  readonly bareSuggestion: BareMentionOffer | undefined;
  readonly bareHighlight: NativeBareHighlight | undefined;
  readonly typed: string | undefined;
}

export function useMentionOffer(
  place: Parameters<typeof useMentionState>[0],
  pills: MentionPills,
): MentionsOffered | undefined {
  return useMentionState(place, pills, false).offered;
}

export function useComposerMentions(
  place: Parameters<typeof useMentionState>[0],
  pills: MentionPills,
  skills?: MentionSkills | undefined,
): MentionsState {
  return useMentionState(place, pills, true, skills);
}
