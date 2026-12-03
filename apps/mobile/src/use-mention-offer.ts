/**
 * use-mention-offer.ts -- what an `@` being typed offers in a composer or a description, as the panel's mention picker offers it: the place's agents, tasks, people, the description's sections, pages, the task's repository's files and folders, threads, automations, pull requests, dates and machines, and each pick sent as the mention's link the panel writes.
 *
 * An `@` starting the word the caret stands in offers, with nothing typed
 * after it, what the task suggests (its own agents, threads, pull requests
 * and pages, as the panel's Suggested holds them) and then the workspace's
 * people, the reader first; with words typed, the date they name, then the
 * workspace's agents (the task's own first, and archived ones the service
 * finds once the typing rests), tasks and people, the task's pages, the
 * workspace's threads and the task's pull requests the words find, as
 * `@repo/features/mention-offer` groups and scores them, each row wearing
 * the mark the chip a pick writes leads with (`useChipMarkOf`), a pull
 * request its state's and a thread its ask's. Every composer draws pills
 * (`PillField`), so the word is the one its caret stands in, as the field
 * tells it; a pick puts the mention's pill in its place, already the link
 * the panel's chip writes, and a kind's row or the crumb rewrites the word
 * (`@people:`, or back to `@`). The workspace's rows come from the app's one
 * source (`useMentionSource`), and the place's own (its task's pages and
 * pull requests, its repository's paths) are read only while its field
 * holds the keyboard or an `@` is being typed, so a box that is not in use,
 * such as a feed card scrolled past, reads nothing.
 */

import { AGENT_BOUNDS } from "@repo/features/agent-wire";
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
  type MentionCandidate,
  type MentionOffered,
  type MentionOfferFrom,
  type MentionOfferKind,
  type MentionOfferRow,
  type MentionSources,
  mentionOffer,
  mentionPaths,
  pageCandidate,
  pathCandidates,
  pullRequestCandidate,
  type RepositoryPath,
} from "@repo/features/mention-offer";
import { agentName } from "@repo/features/model-label";
import { PAGE_OWNER } from "@repo/features/page-wire";
import type { Pill } from "@repo/features/pill-words";
import { pullRequestMarkState } from "@repo/features/pull-request-model";
import { TASK_TREE_ENTRY } from "@repo/features/task-wire";
import { taskKey } from "@repo/features/workspace-key";
import { ACT_KIND } from "@repo/host/acts";
import type { AppStateSnapshot } from "@repo/host/app-state";
import {
  BUZZ,
  buzz,
  CHIP_MARK,
  type ChipMark,
  GLYPH,
  type Glyph,
  MENTION_PICK,
  type MentionCrumb,
  type MentionSuggestion,
  type MentionSuggestionGroup,
  mentionPickOf,
  PULL_REQUEST_LOOK,
  placeMentionSources,
  type SharedAgentMention,
  useChipMarkOf,
} from "@repo/ui-native";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useDeferredValue, useEffect, useMemo, useState } from "react";
import { appStateQuery } from "./host/app-state-query.js";
import { useHostActs } from "./host/host-provider.js";
import { useLiveFollow } from "./host/live-follow.js";
import { useMentionSource } from "./mention-source.js";
import { useTaskPullRequestsRow } from "./tasks/task-windows.js";
import { useModelCatalog } from "./tasks/use-start.js";

/** The glyph each kind's row leads with, as the panel's rows lead with their kind's. */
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
  [MENTION_OFFER_KIND.APP]: GLYPH.COMPUTER_USE,
  [MENTION_OFFER_KIND.COMPUTER]: GLYPH.COMPUTER_USE,
  [MENTION_OFFER_KIND.SERVER]: GLYPH.PLUG,
  [MENTION_OFFER_KIND.TOOL]: GLYPH.PLUG,
} as const satisfies Record<MentionOfferKind, Glyph>;

/** The glyph each kind's row under Browse, and its crumb, lead with, as the panel's kind rows lead with theirs. */
const FROM_GLYPH = {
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
  [MENTION_FROM.APPS]: GLYPH.COMPUTER_USE,
  [MENTION_FROM.SERVERS]: GLYPH.PLUG,
} as const satisfies Record<MentionOfferFrom, Glyph>;

/** The repository's paths a task's `@` offers, read once per task and repository, as the panel holds them for the window's life. */
const PATHS_QUERY_ROOT = "mention-repository-paths";

/** The paths of the repository the task names, the whole tree at its default branch; a refusal fails the read, never an empty repository. */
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

/** The workspace's agents a word typed after an `@` names, archived ones among them, asked of the service for each word the typing rests on. */
const FOUND_AGENTS_QUERY_ROOT = "mention-found-agents";

/** How long the typing rests on a word before the service is asked for the agents it names, as the panel's `SEARCH_PAUSE`. */
const AGENT_SEARCH_PAUSE_MS = 250;

/** No agent found, while no word is typed after the `@` or the list is narrowed to another kind. */
const NO_FOUND: readonly SharedAgentMention[] = [];

/** The words typed after the `@`, or after the kind it narrows to (`agents:`), trimmed: what the panel's list searches by. */
function mentionTerm(query: string): string {
  const typed = typedMentionKind(query);

  return (typed === undefined ? query : query.slice(typed.entry.length)).trim();
}

/** The words the service is asked for the agents they name, once a word is typed; none while the list is narrowed to a kind other than agents. */
function agentSearchWords(query: string): string | undefined {
  const typed = typedMentionKind(query);

  if (typed !== undefined && typed.word !== MENTION_FROM.AGENTS) return undefined;
  const words = mentionTerm(query);

  return words === "" ? undefined : words.slice(0, AGENT_BOUNDS.MAX_SEARCH_CHARS);
}

/** `words` once the typing has rested on them, or the last words it rested on until then; none while no words are typed. */
function useRestedWords(words: string | undefined): string | undefined {
  const [rested, setRested] = useState<string | undefined>(undefined);

  useEffect(() => {
    if (words === undefined) return setRested(undefined);
    const timer = setTimeout(() => setRested(words), AGENT_SEARCH_PAUSE_MS);

    return () => clearTimeout(timer);
  }, [words]);

  return words === undefined ? undefined : rested;
}

/**
 * The workspace's agents the service finds for `words`, archived ones among
 * them, as the panel's `@` asks it once the typing rests, so an archived
 * agent is offered however many the workspace holds; the last words' agents
 * stand until the next land, and none while no words are typed. Note that
 * each says its task's name beside it and is found by it, as the panel's
 * row is, since the service finds an agent by its task's name too.
 */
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
            }),
          ),
    [words, step, data, models, tasks],
  );
}

/** No page read, while the place's field is not in use or it stands on no task. */
const selectNoPages = (): undefined => undefined;

/** The pages of the task `taskId`, as the host holds them, as a `select`. */
function pagesOf(taskId: string) {
  return (state: AppStateSnapshot) => state[LIVE_READ.PAGES][PAGE_OWNER.TASK][taskId]?.rows;
}

/** No offer: what stands before the place's workspace is known, or before the words typed are taken up. */
const NO_OFFER: MentionOffered = { narrowed: undefined, groups: [] };

/** No kind still being read. */
const NONE_PENDING: ReadonlySet<MentionOfferFrom> = new Set();

/** The rows an `@` may offer in the place, built once each time what the place reads moves rather than at each key. */
interface Candidates {
  /** Every kind's rows but the description's sections and the dates, which the words typed shape. */
  readonly sources: Omit<MentionSources, "description" | "dates">;
  /** The mark a pull request's row wears, its state's, by the link a pick writes. */
  readonly marks: ReadonlyMap<string, ChipMark>;
}

/** A row as the list draws it: a kind's by its query, which names it uniquely in its group, its chevron saying a press narrows to it. */
function suggestion(
  row: MentionOfferRow,
  markOf: (row: MentionCandidate) => ChipMark | undefined,
): MentionSuggestion {
  if (isKindChoice(row)) {
    return { id: row.query, glyph: FROM_GLYPH[row.from], name: row.name, opens: true };
  }

  return {
    id: row.id,
    glyph: KIND_GLYPH[row.kind],
    mark: markOf(row),
    name: row.name,
    detail: row.detail,
    // Note that a folder's row walks into it rather than naming it, as the panel's → does; the folder heads its own list to be named.
    opens: row.walk !== undefined,
  };
}

/** How long a field's taking the keyboard may wait for the JavaScript thread to idle before its rows are built anyway, in milliseconds: past the keyboard's rise, and before a first `@` is likely typed. */
const SETTLE_TIMEOUT = 600;

/**
 * Whether a field that holds the keyboard has settled into it: true once the
 * JavaScript thread first idles after the field took the keyboard, or once
 * `SETTLE_TIMEOUT` has passed, so the work that follows a focus lands after
 * the keyboard has risen rather than on the tap; false while it does not.
 */
function useSettledFocus(focused: boolean): boolean {
  const [settled, setSettled] = useState(false);

  useEffect(() => {
    if (!focused) return setSettled(false);
    const idle = requestIdleCallback(() => setSettled(true), { timeout: SETTLE_TIMEOUT });

    return () => cancelIdleCallback(idle);
  }, [focused]);

  return focused && settled;
}

/** What an `@` being typed offers, what stands where nothing matches, and the press that writes one. */
export interface MentionsOffered {
  /** The words after the `@` it answers, which a native list holds a pick to, so it never acts on a row the words have moved past. */
  readonly query: string;
  readonly groups: readonly MentionSuggestionGroup[];
  readonly empty: string | undefined;
  /** The kind the list is narrowed to, and the press back to every kind; none for every kind. */
  readonly crumb: MentionCrumb | undefined;
  readonly pick: (group: string, id: string) => void;
}

/** A field that draws pills: the `@` word its caret stands in, and the door that puts a picked mention's pill in its place. */
export interface MentionPills {
  readonly word: { readonly query: string } | undefined;
  /** Whether the field holds the keyboard, from which what an `@` offers is read, so its rows stand read by the time one is typed. */
  readonly focused?: boolean | undefined;
  readonly pick: (pill: Pill) => void;
  /** Writes plain words in the `@` word's place, the caret after them, as a kind's row writes `@people:`. */
  readonly rewrite: (words: string) => void;
}

/**
 * What the `@` word the caret of the field drawing `pills` stands in
 * offers in the place, a pick putting the mention's pill there; none while
 * no `@` word stands, or before the place's workspace is known. Note that
 * the workspace's rows come from the app's one source, wanted from the
 * moment the field takes the keyboard, so its kinds stand read when the `@`
 * is typed rather than popping in under it, and the place's own rows (its
 * task's pages and pull requests, its repository's paths) are read from
 * then too, never by a box not in use. The rows are built once each time
 * what is read moves, and each key only searches them, on a deferred copy
 * of the words, so a keystroke never waits on the account's thousands of
 * tasks; a row's mark is worked out only for the rows drawn.
 */
function useMentionState(
  place: {
    readonly workspaceId: string | undefined;
    readonly taskId: string | undefined;
    /** The agent whose composer it is, which its own `@` never offers, as the panel's leaves it out. */
    readonly agentId?: string | undefined;
    /** The repository the place works on where no task names one, as a Manager's or New task's picked one, whose files and folders its `@` offers, as the panel's place of no task offers them. */
    readonly repository?: string | null | undefined;
    /** The words of the task's description being edited, whose sections its `@` offers, the task itself standing among them rather than among the tasks, as the panel's description offers them. */
    readonly description?: string | undefined;
  },
  pills: MentionPills,
  /** Whether the rows are built from the moment the field takes the keyboard, so what a bare `@` offers stands ready for a native list to open on the keystroke, rather than only once an `@` is typed. */
  ahead: boolean,
): MentionsState {
  const { workspaceId, taskId, agentId, description } = place;
  const { word } = pills;
  const asking = word !== undefined && workspaceId !== undefined;
  // Note that the place's rows are read while its field holds the keyboard as well as while an `@` is typed, and nothing is read otherwise, so a change to any of the account's while the field is idle, as each step of a working agent's turn makes, draws the composer's page nothing again.
  const reading = asking || (pills.focused === true && workspaceId !== undefined);
  const settled = useSettledFocus(ahead && pills.focused === true);
  // Note that a field whose native list opens on the keystroke takes the rows once its taking the keyboard has settled, so the list stands with the `@` rather than once the rows are built, and the tap that takes the keyboard pays nothing for them; any other field takes them only while an `@` is typed.
  const building = asking || (settled && reading);
  const shared = useMentionSource(workspaceId, reading, building);
  const acts = useHostActs();
  const readTask = reading ? taskId : undefined;

  useLiveFollow(readTask, (id) => acts[ACT_KIND.TASKS_PAGES_FOLLOW]({ taskId: id }));

  const pages = useQuery({
    ...appStateQuery,
    select: useMemo(() => (readTask === undefined ? selectNoPages : pagesOf(readTask)), [readTask]),
  }).data;

  const current = taskId === undefined ? undefined : shared?.tasks.get(taskId);
  // Note that a place no task holds reads its repository's tree through its workspace, as the panel's does.
  const repository = current?.repository ?? place.repository ?? null;
  const readsPaths = reading && workspaceId !== undefined && repository !== null;

  // Note that the task's repository's paths are read once and held while the app runs, as the panel holds them, since a repository's files rarely move while a word is typed.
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

  // Note that the task's pull requests are read only while the field is in use, so a box no one types in reads none of its own.
  const taskPullRequests = useTaskPullRequestsRow(readTask);
  const markOf = useChipMarkOf();

  // Note that the words are searched on a deferred copy of them, so a key draws the field at once and the search over every row follows when React has the time, the list showing the last words' rows meanwhile; until a first copy has come, the list opens on what nothing typed offers, so it stands with the `@` rather than once the search catches up.
  const deferred = useDeferredValue(word?.query);
  const query = deferred ?? (word === undefined ? undefined : "");
  const agentWords = asking && query !== undefined ? agentSearchWords(query) : undefined;
  const found = useFoundAgents(workspaceId, shared?.rows.step, agentWords, shared?.tasks);
  // Note that an archived agent is offered only once a word is typed, as the panel's list offers it.
  const typed = query !== undefined && mentionTerm(query) !== "";

  // The entity each found agent's row names, by the link a pick writes, whose chip's mark its row wears.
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
    if (!building || shared === undefined) return undefined;
    const { step } = shared.rows;
    const now = Date.now();
    const marks = new Map<string, ChipMark>();

    const pageRows =
      taskId === undefined
        ? []
        : (pages ?? []).map((page) => pageCandidate(page, taskId, now, step));

    // Note that a pull request with no address yet offers nothing, since a pick writes its GitHub address.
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

    // The place's kinds still on their way, which Browse keeps in place until they land.
    const unread: readonly [MentionOfferFrom, boolean][] = [
      [MENTION_FROM.PAGES, taskId !== undefined && pages === undefined],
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
      describing: description !== undefined,
      followerIds: new Set((current?.followers ?? []).map((follower) => follower.userId)),
      pages: pageRows,
      pullRequests,
      files: mentionPaths(pathCandidates(paths ?? [], { workspace: step, repository })),
      pending,
    });

    return { sources, marks };
  }, [
    building,
    shared,
    taskId,
    agentId,
    description,
    current,
    pages,
    taskPullRequests,
    paths,
    repository,
    readsPaths,
    pathsPending,
    typed,
    found,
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

  // What nothing typed after an `@` offers, held while the field holds the keyboard, which a native list stands the moment an `@` is typed.
  const bareOffer = useMemo(
    (): MentionOffered =>
      candidates === undefined
        ? NO_OFFER
        : mentionOffer({ ...candidates.sources, description: [], dates: () => [] }, ""),
    [candidates],
  );

  // A drawn row's mark: a pull request's state, else a thread's ask, else its entity's chip mark, worked out now for the few rows drawn.
  const markOfTarget = (target: string): ChipMark | undefined => {
    const own = candidates?.marks.get(target) ?? shared?.marks.get(target);

    if (own !== undefined) return own;
    const destination = shared?.named.get(target) ?? foundNamed.get(target);

    return destination === undefined ? undefined : markOf(entityOfDestination(destination));
  };

  // Note that a row no place of ours names, such as a repository's file, wears the mark of the mention it writes, so a file's row leads with its type's icon as its chip will.
  const markOfRow = (row: MentionCandidate): ChipMark | undefined =>
    markOfTarget(row.target) ?? (row.mention === undefined ? undefined : markOf(row.mention));

  // What `offered` offers for the words `words`, drawn as the list draws it, with its crumb and its pick.
  const offeredOf = (offered: MentionOffered, words: string): MentionsOffered | undefined => {
    const { groups, narrowed } = offered;

    // Note that once the words run past a space with nothing found, the offer closes, as the panel's list closes, so a sentence that began with an `@` goes on unhindered.
    if (groups.length === 0 && words.includes(" ")) return undefined;
    const narrowedBy = typedMentionKind(words);

    const crumb =
      narrowed === undefined || narrowedBy === undefined
        ? undefined
        : {
            name: narrowed.name,
            glyph: FROM_GLYPH[narrowed.from],
            // Note that the way back keeps the words searched and deletes the `kind:`, as the panel's crumb does.
            // Note that a folder walked into steps back out to the folder it stands in.
            onBack: () =>
              pills.rewrite(
                `${MENTION_SIGIL}${narrowed.back ?? words.slice(narrowedBy.entry.length)}`,
              ),
          };

    return {
      query: words,
      groups: groups.map((group) => ({
        title: group.title,
        rows: group.rows.map((row) => suggestion(row, markOfRow)),
      })),
      empty: groups.length === 0 ? MENTION_NO_MATCH : undefined,
      crumb,
      pick: (title, id) => {
        const picked = mentionPickOf(offered, title, id);

        if (picked === undefined) return;
        buzz(BUZZ.SELECTION);

        if (picked.kind === MENTION_PICK.REWRITE) return pills.rewrite(picked.words);
        pills.pick(picked.pill);
      },
    };
  };

  return {
    offered: !asking || query === undefined ? undefined : offeredOf(offer, query),
    bare: candidates === undefined ? undefined : offeredOf(bareOffer, ""),
    typed: word?.query,
  };
}

/** What an `@` offers in a composer: what the `@` word the caret stands in offers, and what a bare `@` offers, held while the field holds the keyboard. */
export interface MentionsState {
  /** What the `@` word offers; none while no `@` word stands. */
  readonly offered: MentionsOffered | undefined;
  /** What a bare `@` offers, held ready while the field holds the keyboard, which a native list stands the moment an `@` is typed; none before the place is read. */
  readonly bare: MentionsOffered | undefined;
  /** The words after the `@` the caret stands in as last told, ahead of the deferred search; none while no `@` word stands. */
  readonly typed: string | undefined;
}

/**
 * What the `@` word the caret of the field drawing `pills` stands in
 * offers in the place, a pick putting the mention's pill there; none while
 * no `@` word stands, or before the place's workspace is known.
 */
export function useMentionOffer(
  place: Parameters<typeof useMentionState>[0],
  pills: MentionPills,
): MentionsOffered | undefined {
  return useMentionState(place, pills, false).offered;
}

/** What an `@` offers in a composer's field of pills, and what a bare `@` offers there, built once the field has settled into the keyboard, which the field's native list stands the moment an `@` is typed. */
export function useComposerMentions(
  place: Parameters<typeof useMentionState>[0],
  pills: MentionPills,
): MentionsState {
  return useMentionState(place, pills, true);
}
