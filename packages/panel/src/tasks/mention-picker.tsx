import { INBOX_SCOPE_KIND } from "@repo/features/agent-view";
import type { AgentPullRequest, AgentSummary } from "@repo/features/agent-wire";
import {
  PRODUCT_MENTION_SOURCE,
  PRODUCT_SURFACE_EVENT,
  type ProductMentionSource,
  productMentionKind,
} from "@repo/features/analytics";
import { automationTriggerText } from "@repo/features/automation-list-model";
import type { AutomationSummary } from "@repo/features/automation-wire";
import { readerZone } from "@repo/features/date-mention";
import { DEVICE_PLATFORM_NAME } from "@repo/features/device-platform";
import {
  ENTITY_KIND,
  type EntityKind,
  entityOfMention,
  type KnownNames,
} from "@repo/features/entity-kind";
import { FEATURE_FLAG } from "@repo/features/feature-flags";
import type { InboxItemPlace } from "@repo/features/inbox-attachment-link";
import { inboxRowOf } from "@repo/features/inbox-digest";
import type { InboxItem } from "@repo/features/inbox-wire";
import { LINK_DESTINATION } from "@repo/features/link-grammar";
import { LIVE_READ } from "@repo/features/live-wire";
import { machineName, type ThisMac } from "@repo/features/machine-name";
import { readerLast } from "@repo/features/member-order";
import type { MentionHolder } from "@repo/features/mention-holder";
import { MENTION_FROM, MENTION_WIDEN, narrowingQuery } from "@repo/features/mention-kind";
import { type Mention, type MentionPlace, pageRepositoryOf } from "@repo/features/mention-link";
import {
  agentCandidate,
  appCandidates,
  automationCandidate,
  dateCandidates,
  descriptionCandidates,
  isKindChoice,
  MENTION_NO_MATCH,
  MENTION_OFFER_KIND,
  MENTION_SUGGESTED_GROUP,
  type MentionCandidate,
  type MentionHeld,
  type MentionOfferedKind,
  type MentionOfferFrom,
  type MentionOfferKind,
  type MentionOfferRow,
  type MentionServer,
  machineCandidates,
  mentionBack,
  mentionEmptyHidden,
  mentionGroups,
  mentionKinds,
  mentionPaths,
  mentionScope,
  mentionSubject,
  offeredAgents,
  offeredTasks,
  offeredThreads,
  type PlacedPage,
  pageCandidate,
  personCandidate,
  placedPages,
  pullRequestCandidate,
  serverCandidates,
  skillCandidate,
  taskCandidate,
  threadCandidate,
} from "@repo/features/mention-offer";
import { mentionedAgentNames } from "@repo/features/model-label";
import type { PageLine, PagePlace } from "@repo/features/page-wire";
import { hitRangesIn, searchHit } from "@repo/features/search-score";
import { searchTokens } from "@repo/features/search-tokens";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import type { SkillOption } from "@repo/features/skill-mention";
import type { TaskSummary } from "@repo/features/task-wire";
import { readFailedWords } from "@repo/features/words";
import { taskKey } from "@repo/features/workspace-key";
import { managersApart } from "@repo/features/workspace-managers-model";
import {
  type Workspace,
  type WorkspaceMachine,
  type WorkspaceMember,
  workspaceOfSlug,
} from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import type { AppInboxItems, AppStateSnapshot } from "@repo/host/app-state";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import { pagesQuery, useReadHold } from "@repo/host/react";
import type { TaskListCollections } from "@repo/host/task-list-following";
import { SHORTCUT_KEY, type ShortcutChord, shortcutKeys } from "@repo/settings/shortcuts";
import {
  BackButton,
  type ComboboxGroup,
  ComboboxList,
  comboboxOptionId,
  DocumentIcon,
  ErrorState,
  forkEffect,
  KeepFocus,
  MENU_SURFACE_INSET,
  MenuGlyph,
  type MenuRow,
  MenuSurface,
  POPOVER_WIDTH,
  ProviderMark,
  RectFloat,
  Shortcut,
  Spinner,
  TEXT_ELEMENT,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
  useComboboxField,
  useMinute,
} from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { eq, useLiveQuery } from "@tanstack/react-db";
import { skipToken, useQuery } from "@tanstack/react-query";
import { useCreateStore, useSelector } from "@tanstack/react-store";
import { Duration, Effect, Predicate } from "effect";
import { UsersIcon } from "lucide-react";
import { type RefObject, useEffect, useId, useMemo, useRef, useState } from "react";
import { tellAct } from "../act.js";
import type { Actor } from "../actor-model.js";
import { ACTOR_SIZE, ActorMark, AutomationCard, actorCard, automationActor } from "../actor-ref.js";
import { appPlatform } from "../app-platform.js";
import {
  type ComposerTrigger,
  type EditorAria,
  listAria,
  type MentionNode,
} from "../description-editor/contract.js";
import { useAutomations } from "../desktop/use-automations.js";
import { entityCard } from "../entities/entity-card.js";
import { EntityGlyph } from "../entities/entity-glyph.js";
import { entityMark } from "../entities/entity-mark.js";
import { unreadShown } from "../failure-report.js";
import { useFeatureFlag } from "../feature-flags.js";
import { type IntegrationToolsReads, useIntegrationTools } from "../integration-tools.js";
import { useThisMac } from "../machine-name.js";
import { useWorkspaceDirectory } from "../member-directory.js";
import { memberRows } from "../member-rows.js";
import { QUERY_ROOT } from "../query-keys.js";
import { Highlighted } from "../search-field.js";
import { useTaskListCollections, useTaskListRowAs } from "../task-list-collections.js";
import { Time } from "../time.js";
import {
  selectMachineCommandDevice,
  selectWorkspaces,
  useAppStateSlice,
} from "../use-app-state.js";
import { type AgentRowPlace, agentMenuRow, useAgentRowPlace } from "./agent-menu-row.js";
import { useComputerApps } from "./agent-pictures.js";
import { useOnThatMac } from "./computer-permission-note.js";
import {
  DATE_PICKER_CLOSE,
  type DatePicked,
  type DatePickerOpening,
  dateMentionNode,
  useDatePicker,
} from "./date-picker.js";
import { InboxItemChipCard } from "./inbox-item-chip.js";
import { inboxItemGlyph } from "./inbox-item-parts.js";
import { useAllowedApps, useMacApps, useMacAppsReadable } from "./mac-apps.js";
import { useMentionPathsRead } from "./mention-paths-read.js";
import { PageCard } from "./page-card.js";
import { PullRequestMark } from "./pull-request-mark.js";
import { skillOption } from "./skill-ref.js";
import { TaskKey } from "./task-standing.js";
import { INBOX_ITEMS_REACH, useInboxItems, useRetryInboxItems } from "./use-inbox-items.js";
import { useKnownNames } from "./use-known-names.js";
import { useServiceTaskSearch } from "./use-service-task-search.js";
import { MachineGlyph, MachineOwnerFace, useWorkspaceMachines } from "./workspace-machines.js";

const KIND_ENTITY = {
  [MENTION_FROM.FILES]: ENTITY_KIND.REPOSITORY,
  [MENTION_FROM.TASKS]: ENTITY_KIND.PLAN,
  [MENTION_FROM.PAGES]: ENTITY_KIND.PAGE,
  [MENTION_FROM.AGENTS]: ENTITY_KIND.AGENT,
  [MENTION_FROM.THREADS]: ENTITY_KIND.INBOX_ITEM,
  [MENTION_FROM.AUTOMATIONS]: ENTITY_KIND.AUTOMATION,
  [MENTION_FROM.PULL_REQUESTS]: ENTITY_KIND.PULL_REQUEST,
  [MENTION_FROM.SKILLS]: ENTITY_KIND.SKILL,
  [MENTION_FROM.DATES]: ENTITY_KIND.DATE,
  [MENTION_FROM.APPS]: ENTITY_KIND.MAC_APP,
  [MENTION_FROM.MACHINES]: ENTITY_KIND.MACHINE,
  [MENTION_FROM.SERVERS]: ENTITY_KIND.SERVER,
} as const satisfies Record<
  Exclude<
    MentionOfferFrom,
    typeof MENTION_FROM.DESCRIPTION | typeof MENTION_FROM.PEOPLE | typeof MENTION_FROM.MANAGERS
  >,
  EntityKind
>;

interface Closed {
  readonly start: number;
}

interface PickDateRow {
  readonly picksDate: true;
  readonly name: string;
}

const PICK_DATE_ROW: PickDateRow = { picksDate: true, name: "Pick a date" };

const PICK_DATE_KEY = "pick-date";

const CRUMB_CLASS =
  "mention-menu-crumb flex h-pane-bar flex-none items-center gap-icon-gap border-b border-border pr-list-inset pl-item-gap [--ui-fold:folded]";

export interface MentionSkills {
  readonly known: readonly SkillOption[] | undefined;
  readonly unread: boolean;
  readonly ask: () => void;
  readonly onChoose: (name: string) => void;
}

const NO_SERVERS: readonly MentionServer[] = [];

const SEARCH_PAUSE = Duration.millis(250);

const NO_WORKSPACES: readonly Workspace[] = [];

interface OfferedTask {
  readonly id: TaskSummary["id"];
  readonly workspaceId: TaskSummary["workspaceId"];
  readonly name: TaskSummary["name"];
  readonly number?: TaskSummary["number"] | undefined;
}

const NO_TASKS: readonly OfferedTask[] = [];

const MENU_LABEL = "Mention";

const BACK_LABEL = {
  WIDEN: MENTION_WIDEN,
  UP: "Up",
} as const;

const BACK_PLACE = {
  WIDEN: "all kinds",
  UP: "the folder above",
} as const;

interface PanelCandidate extends MentionCandidate {
  readonly drawn?: React.ReactNode | undefined;
  readonly taskKey?: { readonly workspaceName: string; readonly number: number } | undefined;
  readonly look?: Pick<MenuRow, "icon" | "before" | "end" | "card"> | undefined;
  readonly card?: React.ReactNode | undefined;
  readonly pullRequest?: MentionablePullRequest | undefined;
  readonly thread?: { readonly place: InboxItemPlace; readonly item: InboxItem } | undefined;
  readonly automation?: AutomationSummary | undefined;
}

type MentionRow = MentionOfferRow<PanelCandidate> | PickDateRow;

interface MentionMenuGroup {
  readonly title: string;
  readonly rows: readonly MentionRow[];
}

const NO_ROWS: readonly PanelCandidate[] = [];

interface Highlight {
  readonly start: number;
  readonly query: string;
  readonly key: string;
}

function isPickDate(row: MentionRow): row is PickDateRow {
  return "picksDate" in row;
}

function candidateOf(row: MentionRow): PanelCandidate | undefined {
  return isPickDate(row) || isKindChoice(row) ? undefined : row;
}

function opens(row: MentionRow): boolean {
  if (isPickDate(row)) return false;

  return isKindChoice(row) || row.kind === MENTION_OFFER_KIND.FOLDER;
}

function workspaceTaskRows(
  taskId: string | undefined,
  workspace: Workspace | undefined,
  tasks: readonly OfferedTask[],
  slug: string,
): readonly PanelCandidate[] {
  if (workspace === undefined) return [];

  return offeredTasks(tasks, taskId).flatMap((task): PanelCandidate[] => {
    if (task.workspaceId !== workspace.id) return [];
    const key = task.number === undefined ? undefined : taskKey(workspace.name, task.number);

    return [
      {
        ...taskCandidate(task, key, slug),
        detail: undefined,
        taskKey:
          task.number === undefined
            ? undefined
            : { workspaceName: workspace.name, number: task.number },
      },
    ];
  });
}

function agentRows(
  agents: readonly MentionableAgent[],
  place: AgentRowPlace,
  workspace: string,
  personalNames: boolean,
): readonly PanelCandidate[] {
  return agents.map((agent) => {
    const row = agentMenuRow(agent, place);
    const detail = Predicate.isString(row.detail) ? row.detail : undefined;

    const names =
      agent.summary === undefined
        ? { name: row.label }
        : mentionedAgentNames(agent.summary, personalNames, place.models);

    return {
      ...agentCandidate({ id: agent.id, ...names, detail }, workspace),
      look: { icon: row.icon, end: row.end, card: row.card },
    };
  });
}

function directoryPeople(
  members: readonly WorkspaceMember[],
  readerId: string | undefined,
): readonly MentionablePerson[] {
  return memberRows(members, readerId).map((row) => ({
    userId: row.member.userId,
    name: row.label,
    email: row.member.email,
    actor: row.actor,
  }));
}

function personRows(
  people: readonly MentionablePerson[],
  readerId: string | undefined,
  workspace: string,
): readonly PanelCandidate[] {
  return readerLast(people, readerId).map((person) => ({
    ...personCandidate(person, person.userId === readerId, workspace),
    card: actorCard(person.actor),
  }));
}

function unlistedThreadTasks(
  feed: AppInboxItems | undefined,
  listed: (taskId: string) => boolean,
): readonly string[] {
  if (feed === undefined) return [];

  return Object.keys(feed[INBOX_SCOPE_KIND.TASK]).filter((taskId) => !listed(taskId));
}

function threadRows(
  feed: AppInboxItems | undefined,
  taskId: string | undefined,
  workspace: Workspace | undefined,
  tasks: readonly OfferedTask[],
  slug: string,
): readonly PanelCandidate[] {
  if (feed === undefined || workspace === undefined) return [];

  const held: {
    readonly row: PanelCandidate;
    readonly holderTaskId: string;
    readonly updatedAt: number;
  }[] = [];

  const named = new Map<string, OfferedTask>();

  for (const each of tasks) if (each.workspaceId === workspace.id) named.set(each.id, each);

  for (const [itemTaskId, items] of Object.entries(feed[INBOX_SCOPE_KIND.TASK])) {
    const task = named.get(itemTaskId);

    if (task === undefined) continue;

    for (const item of items) {
      const place: InboxItemPlace = {
        kind: LINK_DESTINATION.INBOX_ITEM,
        taskId: itemTaskId,
        itemId: item.id,
      };

      const row: PanelCandidate = {
        ...threadCandidate(item, task.name, slug),
        thread: { place, item },
        card: <InboxItemChipCard place={place} fallback={null} />,
      };

      held.push({ row, holderTaskId: itemTaskId, updatedAt: item.updatedAt });
    }
  }

  return offeredThreads(held, taskId).map((each) => each.row);
}

function automationRows(
  automations: readonly AutomationSummary[],
  workspace: Workspace | undefined,
  now: number,
  slug: string,
): readonly PanelCandidate[] {
  return automations.map((automation) => ({
    ...automationCandidate(
      automation,
      automationTriggerText(automation.trigger, automation.repositories ?? [], now),
      slug,
    ),
    automation,
    card: <AutomationCard automation={automation} workspaceName={workspace?.name} />,
  }));
}

function pullRequestRows(
  pullRequests: readonly MentionablePullRequest[],
): readonly PanelCandidate[] {
  return pullRequests.map((pullRequest) => ({
    ...pullRequestCandidate(pullRequest, pullRequest.agent),
    pullRequest,
  }));
}

function pageRows(
  pages: readonly PlacedPage<PageLine>[],
  now: number,
  workspace: string,
): readonly PanelCandidate[] {
  return pages.map(({ page, place, where }) => ({
    ...pageCandidate(page, { place, where }, now, workspace),
    drawn:
      where !== undefined || page.version > 1 ? undefined : (
        <Time at={page.at} now={now} hint={false} />
      ),
    card: <PageCard place={place} page={page} />,
  }));
}

const selectPagePool = (state: AppStateSnapshot) => state[LIVE_READ.PAGES];

const selectNoPagePool = (): undefined => undefined;

function pageWhere(
  place: PagePlace,
  workspaceId: string,
  collections: Pick<TaskListCollections, "tasks" | "agents">,
  known: Pick<KnownNames, "agents">,
): string | undefined {
  if ("taskId" in place) {
    const task = collections.tasks.get(place.taskId);

    return task?.workspaceId === workspaceId ? task.name : undefined;
  }

  const agent = collections.agents.get(place.agentId);

  return agent?.workspaceId === workspaceId ? known.agents.get(place.agentId) : undefined;
}

function skillRows(skills: readonly SkillOption[]): readonly PanelCandidate[] {
  return skills.map((skill) => {
    const option = skillOption(skill);

    return {
      ...skillCandidate(skill),
      look: { icon: option.icon, end: option.hint, card: option.card },
    };
  });
}

function machineRows(
  machines: readonly WorkspaceMachine[],
  readerId: string | undefined,
  followerIds: ReadonlySet<string>,
  people: readonly MentionablePerson[],
  thisMac: ThisMac,
  place: MentionPlace,
): readonly PanelCandidate[] {
  const listed = machines.map((machine) => ({ deviceId: machine.id, name: machine.name }));
  const byId = new Map(machines.map((machine) => [machine.id, machine]));

  const offered = machines.map((machine) => ({
    id: machine.id,
    name: machineName({ deviceId: machine.id, name: machine.name }, listed, thisMac),
    written: machine.name,
    ownerId: machine.userId,
    terms: [
      machine.name,
      people.find((person) => person.userId === machine.userId)?.name ?? "",
      DEVICE_PLATFORM_NAME[machine.platform],
    ],
  }));

  return machineCandidates(offered, { readerId, followerIds }, place).flatMap((row) => {
    const machine = byId.get(row.id);

    if (machine === undefined) return [];

    return [
      {
        ...row,
        look: {
          icon: <MachineGlyph machine={machine} />,
          before:
            machine.userId === readerId ? undefined : <MachineOwnerFace userId={machine.userId} />,
        },
      },
    ];
  });
}

function toolsOf(
  reads: IntegrationToolsReads,
): (connection: string) => readonly { readonly name: string }[] | undefined {
  return (connection) => {
    const read = reads[connection];

    return read !== undefined && "tools" in read ? read.tools : undefined;
  };
}

function KindGlyph({ kind }: { kind: MentionOfferedKind }): React.JSX.Element {
  const { narrow } = kind;

  if (narrow.from === MENTION_FROM.SERVER) return <ProviderMark provider={narrow.provider} />;

  if (narrow.from === MENTION_FROM.DESCRIPTION) return <DocumentIcon />;

  if (narrow.from === MENTION_FROM.PEOPLE) return <UsersIcon aria-hidden="true" />;

  if (narrow.from === MENTION_FROM.MANAGERS) return <GLYPH.MANAGER />;

  return <EntityGlyph kind={KIND_ENTITY[narrow.from]} />;
}

function MentionRowMark({
  mention,
  name,
  workspace,
}: {
  mention: Mention;
  name: string;
  workspace: string;
}): React.JSX.Element {
  const known = useKnownNames();

  return (
    <>
      {entityMark(entityOfMention(mention), {
        name,
        known,
        workspace,
        tiles: undefined,
        standing: undefined,
      })}
    </>
  );
}

function RowGlyph({ row, workspace }: { row: MentionRow; workspace: string }): React.ReactNode {
  if (isPickDate(row)) return <EntityGlyph kind={ENTITY_KIND.DATE} />;

  if (isKindChoice(row)) return <KindGlyph kind={row.kind} />;

  if (row.kind === MENTION_OFFER_KIND.SKILL) return <EntityGlyph kind={ENTITY_KIND.SKILL} />;

  if (row.thread !== undefined) return inboxItemGlyph(inboxRowOf(row.thread.item));

  if (row.automation !== undefined) {
    return <ActorMark actor={automationActor(row.automation)} size={ACTOR_SIZE.INLINE} />;
  }

  if (row.pullRequest !== undefined) return <PullRequestMark pullRequest={row.pullRequest} />;

  if (row.mention === undefined) return null;

  return (
    <MentionRowMark mention={row.mention} name={row.written ?? row.name} workspace={workspace} />
  );
}

function rowKey(row: MentionRow): string {
  if (isPickDate(row)) return PICK_DATE_KEY;

  if (isKindChoice(row)) return JSON.stringify({ ...row.kind.narrow, keeps: row.more });

  if (row.kind === MENTION_OFFER_KIND.SKILL || row.automation !== undefined) return row.id;

  if (row.kind === MENTION_OFFER_KIND.FILE || row.kind === MENTION_OFFER_KIND.FOLDER) {
    return row.id;
  }

  if (row.thread !== undefined) return JSON.stringify(row.thread.place);

  return JSON.stringify(row.mention);
}

type RowCardOf = (row: MentionRow) => React.ReactNode;

type RowGlyphOf = (row: MentionRow) => React.ReactNode;

type MarkedWordsResult = { readonly label: React.ReactNode; readonly detail: React.ReactNode };

function markedWords(row: MentionRow, query: string): MarkedWordsResult {
  if (isPickDate(row)) return { label: row.name, detail: undefined };
  const subject = mentionSubject(row);
  const hit = searchHit(subject, query);
  const drawn = isKindChoice(row) ? undefined : (row.drawn ?? row.detail);

  if (hit === undefined) return { label: row.name, detail: drawn };

  return {
    label: <Highlighted text={row.name} ranges={hit.label} />,
    detail: Predicate.isString(drawn) ? (
      <Highlighted text={drawn} ranges={hitRangesIn(drawn, subject, hit)} />
    ) : (
      drawn
    ),
  };
}

type ShowMoreWords = {
  readonly label: React.ReactNode;
  readonly detail: React.ReactNode;
};

function showMoreWordsOf(row: MentionRow): ShowMoreWords {
  return {
    label: (
      <Text as={TEXT_ELEMENT.SPAN} tone={TEXT_TONE.MUTED}>
        {row.name}
      </Text>
    ),
    detail: undefined,
  };
}

function isShowMore(row: MentionRow): boolean {
  return !isPickDate(row) && isKindChoice(row) && row.more;
}

const WALK_INTO_CHORD: ShortcutChord = { key: SHORTCUT_KEY.RIGHT, plain: true };

function comboboxGroups(
  groups: readonly MentionMenuGroup[],
  query: string,
  at: number,
  rowCard: RowCardOf,
  rowGlyph: RowGlyphOf,
): ComboboxGroup[] {
  const highlighted = groups.flatMap((group) => group.rows)[at];
  const tokens = searchTokens(query);

  return groups.map((group) => ({
    label: group.title,
    options: group.rows.map((row) => {
      const named = candidateOf(row);
      const kind = !isPickDate(row) && isKindChoice(row);

      return {
        id: rowKey(row),
        ...(isShowMore(row) ? showMoreWordsOf(row) : markedWords(row, query)),
        words: row.name,
        replayMasked: named !== undefined,
        icon: isShowMore(row) ? null : (named?.look?.icon ?? rowGlyph(row)),
        before: named?.look?.before,
        hint:
          row === highlighted && opens(row) && !kind ? (
            <Shortcut keys={shortcutKeys(WALK_INTO_CHORD)} />
          ) : (
            (named?.look?.end ??
            (named?.taskKey === undefined ? undefined : (
              <TaskKey
                workspaceName={named.taskKey.workspaceName}
                number={named.taskKey.number}
                tokens={tokens}
              />
            )))
          ),
        card: named?.look?.card ?? named?.card ?? rowCard(row),
        opens: kind,
      };
    }),
  }));
}

interface Crumb {
  readonly kind: MentionOfferedKind;
  readonly folder: string | undefined;
  readonly back: (() => void) | undefined;
}

function MentionCrumb({ crumb }: { crumb: Crumb }): React.JSX.Element {
  const { kind, folder, back } = crumb;

  return (
    <KeepFocus className={CRUMB_CLASS}>
      {back === undefined ? null : (
        <BackButton
          label={folder === undefined ? BACK_LABEL.WIDEN : BACK_LABEL.UP}
          place={folder === undefined ? BACK_PLACE.WIDEN : BACK_PLACE.UP}
          keys={undefined}
          tabbable={false}
          onBack={back}
        />
      )}
      <MenuGlyph>
        {folder === undefined ? (
          <KindGlyph kind={kind} />
        ) : (
          <EntityGlyph kind={ENTITY_KIND.FOLDER} />
        )}
      </MenuGlyph>
      <Text
        as={TEXT_ELEMENT.SPAN}
        variant={TEXT_VARIANT.SECTION}
        truncate
        className="mention-menu-crumb-title"
      >
        {folder ?? kind.name}
      </Text>
    </KeepFocus>
  );
}

const WIDE_LIST = "wide";

const MENTION_READ = {
  MEMBERS: "members",
  AGENTS: "agents",
  FILES: "the repository's files",
  SKILLS: "skills",
  THREADS: "Inbox threads",
  AUTOMATIONS: "automations",
  APPS: "the apps on this Mac",
  ALLOWED_APPS: "the apps your machines allow",
  MACHINES: "machines",
} as const;

type MentionRead = (typeof MENTION_READ)[keyof typeof MENTION_READ];

interface MentionReadFailure {
  readonly read: MentionRead;
  readonly retry: () => void;
}

function MentionMenu({
  id,
  crumb,
  groups,
  query,
  at,
  reading,
  failures,
  rowCard,
  rowGlyph,
  onHover,
  onChoose,
}: {
  id: string;
  crumb: Crumb | undefined;
  groups: readonly MentionMenuGroup[];
  query: string;
  at: number;
  reading: boolean;
  failures: readonly MentionReadFailure[];
  rowCard: RowCardOf;
  rowGlyph: RowGlyphOf;
  onHover: (index: number) => void;
  onChoose: (row: MentionRow) => void;
}): React.JSX.Element {
  const rows = groups.flatMap((group) => group.rows);
  const noted = reading || failures.length > 0;

  return (
    <MenuSurface className="mention-menu" inset={MENU_SURFACE_INSET.NONE}>
      {crumb === undefined ? null : <MentionCrumb crumb={crumb} />}
      <ComboboxList
        key={crumb === undefined ? WIDE_LIST : JSON.stringify([crumb.kind.narrow, crumb.folder])}
        id={id}
        label={MENU_LABEL}
        groups={comboboxGroups(groups, query, at, rowCard, rowGlyph)}
        active={at}
        onActiveChange={onHover}
        onChoose={(index) => {
          const row = rows[index];

          if (row !== undefined) onChoose(row);
        }}
        headed={crumb === undefined}
        empty={noted ? undefined : MENTION_NO_MATCH}
        note={
          noted ? (
            <>
              {reading ? <Spinner delay label="Loading" /> : null}
              {failures.map((failure) => (
                <ErrorState
                  failure={unreadShown(FAILURE_SURFACE.MENTIONS_READ)}
                  key={failure.read}
                  onRetry={failure.retry}
                >
                  {readFailedWords(failure.read)}
                </ErrorState>
              ))}
            </>
          ) : undefined
        }
      />
    </MenuSurface>
  );
}

export interface MentionPicker {
  readonly menu: React.ReactNode;
  readonly aria: EditorAria;
  readonly onTrigger: (trigger: ComposerTrigger | undefined) => void;
  readonly onKey: (event: KeyboardEvent) => boolean;
  readonly pickDate: (opening: DatePickerOpening) => void;
}

export const MENTION_MENU_SIDE = {
  BELOW: "below",
  ABOVE: "above",
} as const;

export type MentionMenuSide = (typeof MENTION_MENU_SIDE)[keyof typeof MENTION_MENU_SIDE];

type WordBoxResult = {
  left: number;
  top: number;
  right: number;
  bottom: number;
};

export function wordBox(word: ComposerTrigger): WordBoxResult {
  const { left, top, bottom } = word.rect;

  return { left, top, right: left, bottom };
}

export interface MentionableAgent {
  readonly id: string;
  readonly name: string;
  readonly actor: Actor;
  readonly task?: { readonly id: string; readonly name?: string | undefined } | undefined;
  readonly archived?: boolean | undefined;
  readonly summary?: AgentSummary | undefined;
}

interface MentionablePerson {
  readonly userId: string;
  readonly name: string;
  readonly email: string | undefined;
  readonly actor: Actor;
}

export interface MentionablePullRequest
  extends Pick<AgentPullRequest, "number" | "title" | "url" | "state" | "checks" | "queued"> {
  readonly agent: string | undefined;
}

export type MentionAgentsReader = (
  words: string | undefined,
) => Promise<readonly MentionableAgent[]>;

const NO_AGENTS: readonly MentionableAgent[] = [];
const NO_PULL_REQUESTS: readonly MentionablePullRequest[] = [];

export interface MentionSource {
  readonly holder: MentionHolder | undefined;
  readonly taskName: string;
  readonly workspace: string;
  readonly repository: string | null;
  readonly everyRepository?: boolean | undefined;
  readonly workspaceId?: string | undefined;
  readonly text: () => string;
  readonly askText?: (() => void) | undefined;
  readonly agents?: readonly MentionableAgent[] | undefined;
  readonly readAgents?: MentionAgentsReader | undefined;
  readonly pullRequests?: readonly MentionablePullRequest[] | undefined;
}

function heldKinds(
  source: MentionSource,
  self: string | undefined,
  held: {
    readonly tasks: number;
    readonly pages: number;
    readonly people: number;
    readonly threads: number;
    readonly automations: number;
    readonly skills: number;
    readonly machines: number;
    readonly apps: number;
    readonly servers: number;
    readonly files: boolean;
  },
): ReadonlySet<MentionOfferFrom> {
  const { holder } = source;
  const taskId = holder?.taskId;

  const agents =
    source.readAgents !== undefined ||
    (taskId !== undefined && (source.agents ?? NO_AGENTS).some((agent) => agent.id !== self));

  const offered: readonly (readonly [MentionOfferFrom, boolean])[] = [
    [MENTION_FROM.MANAGERS, source.readAgents !== undefined],
    [MENTION_FROM.AGENTS, agents],
    [MENTION_FROM.TASKS, held.tasks > 0],
    [MENTION_FROM.PEOPLE, held.people > 0],
    [MENTION_FROM.DESCRIPTION, taskId !== undefined],
    [MENTION_FROM.PAGES, held.pages > 0],
    [MENTION_FROM.FILES, held.files],
    [MENTION_FROM.THREADS, held.threads > 0],
    [MENTION_FROM.AUTOMATIONS, held.automations > 0],
    [MENTION_FROM.PULL_REQUESTS, (source.pullRequests ?? NO_PULL_REQUESTS).length > 0],
    [MENTION_FROM.SKILLS, held.skills > 0],
    [MENTION_FROM.MACHINES, held.machines > 0],
    [MENTION_FROM.APPS, held.apps > 0],
    [MENTION_FROM.SERVERS, held.servers > 0],
  ];

  return new Set(offered.flatMap(([from, offers]) => (offers ? [from] : [])));
}

interface WordsTyped {
  readonly wordAt: number;
  readonly words: string;
}

const readerIds = new WeakMap<MentionAgentsReader, number>();
let readersTold = 0;

function readerIdOf(reader: MentionAgentsReader | undefined): number | undefined {
  if (reader === undefined) return undefined;
  const known = readerIds.get(reader);

  if (known !== undefined) return known;
  readersTold += 1;
  readerIds.set(reader, readersTold);

  return readersTold;
}

function useRested(wordAt: number | undefined, words: string | undefined): boolean {
  const rested = useCreateStore<WordsTyped | undefined>(undefined);
  useEffect(() => {
    if (wordAt === undefined || words === undefined) {
      rested.setState(() => undefined);

      return;
    }

    const typed = { wordAt, words };

    return forkEffect(
      Effect.andThen(
        Effect.sleep(SEARCH_PAUSE),
        Effect.sync(() => rested.setState(() => typed)),
      ),
    );
  }, [wordAt, words, rested]);
  const restedOn = useSelector(rested);

  return words === undefined || (restedOn?.wordAt === wordAt && restedOn?.words === words);
}

export function useMentionPicker({
  source,
  self,
  skills,
  servers = NO_SERVERS,
  macApps = false,
  room,
  side,
  onChoose,
  onRetype,
}: {
  source: MentionSource | undefined;
  self?: string | undefined;
  skills?: MentionSkills | undefined;
  servers?: readonly MentionServer[] | undefined;
  macApps?: boolean | undefined;
  room: RefObject<HTMLElement | null>;
  side: MentionMenuSide;
  onChoose: (mention: MentionNode) => void;
  onRetype: (words: string) => void;
}): MentionPicker {
  const now = useMinute();
  const listId = useId();
  const [trigger, setTrigger] = useState<ComposerTrigger | undefined>(undefined);
  const [highlight, setHighlight] = useState<Highlight | undefined>(undefined);
  const [closed, setClosed] = useState<Closed | undefined>(undefined);
  const [narrowing, setNarrowing] = useState<MentionHeld | undefined>(undefined);

  if (trigger === undefined && (closed !== undefined || narrowing !== undefined)) {
    setClosed(undefined);
    setNarrowing(undefined);
  }

  const holder = source?.holder;
  const taskId = holder?.taskId;
  const agentPlace = useAgentRowPlace(taskId);
  const personalNames = useFeatureFlag(FEATURE_FLAG.MANAGER_PERSONAL_NAME) === true;
  const workspaceId = source?.workspaceId;
  const repository = source?.repository ?? null;
  const place: MentionPlace = { workspace: source?.workspace ?? "", repository };
  const shut = trigger !== undefined && closed !== undefined && closed.start === trigger.start;
  const open = source !== undefined && trigger !== undefined && !shut;

  const askSkills = skills?.ask;
  const askedAt = open ? trigger.start : undefined;
  useEffect(() => {
    if (askedAt !== undefined) askSkills?.();
  }, [askedAt, askSkills]);

  const askText = source?.askText;
  useEffect(() => {
    if (askedAt !== undefined) askText?.();
  }, [askedAt, askText]);

  const collections = useTaskListCollections();
  const workspaces = useAppStateSlice(selectWorkspaces) ?? NO_WORKSPACES;

  const ownTaskId = taskId ?? undefined;

  const ownWorkspaceId = useTaskListRowAs(
    collections.tasks,
    ownTaskId,
    (task) => task?.workspaceId,
  );

  const planNumber = useTaskListRowAs(collections.tasks, ownTaskId, (task) => task?.number);
  const followers = useTaskListRowAs(collections.tasks, ownTaskId, (task) => task?.followers);

  const tasksWorkspaceId =
    workspaceId ??
    ownWorkspaceId ??
    (source === undefined ? undefined : workspaceOfSlug(workspaces, source.workspace))?.id;

  const tasksWorkspace = workspaces.find((each) => each.id === tasksWorkspaceId);

  const paths = useMentionPathsRead(
    {
      taskId,
      workspace: place.workspace,
      workspaceId,
      repository,
      everyRepository: source?.everyRepository === true,
    },
    open,
  );

  const slug = place.workspace;
  const pathRows = paths.rows;
  const pathsSearched = useMemo(() => mentionPaths(pathRows ?? NO_ROWS), [pathRows]);

  const { data: workspaceTasks } = useLiveQuery((q) =>
    !open || tasksWorkspaceId === undefined
      ? undefined
      : q
          .from({ task: collections.tasks })
          .where(({ task }) => eq(task.workspaceId, tasksWorkspaceId))
          .orderBy(({ task }) => task.createdAt, "desc")
          .orderBy(({ task }) => task.id, "desc")
          .select(({ task }) => ({
            id: task.id,
            workspaceId: task.workspaceId,
            name: task.name,
            number: task.number,
          })),
  );

  const directory = useWorkspaceDirectory(open ? tasksWorkspace : undefined);
  const { readerId } = directory;

  const people =
    directory.members === undefined ? [] : directoryPeople(directory.members, readerId);

  const taskRowsOffered = useMemo(
    () =>
      open ? workspaceTaskRows(taskId, tasksWorkspace, workspaceTasks ?? NO_TASKS, slug) : NO_ROWS,
    [open, taskId, tasksWorkspace, workspaceTasks, slug],
  );

  const threadsAsked = open && tasksWorkspace !== undefined;
  const feedRead = useInboxItems(INBOX_ITEMS_REACH.WHOLE, threadsAsked);
  const retryInboxItems = useRetryInboxItems();
  const feed = { data: heldValue(feedRead) };

  const threadRowsOffered = useMemo(
    () =>
      threadsAsked
        ? threadRows(feed.data, taskId, tasksWorkspace, workspaceTasks ?? NO_TASKS, slug)
        : NO_ROWS,
    [threadsAsked, feed.data, taskId, tasksWorkspace, workspaceTasks],
  );

  const threadTasksOutside = threadsAsked
    ? unlistedThreadTasks(feed.data, (each) => collections.tasks.has(each))
    : [];

  const threadTasksAsked = useRef(new Set<string>());
  useEffect(() => {
    if (!threadsAsked) threadTasksAsked.current.clear();

    for (const outside of threadTasksOutside) {
      if (threadTasksAsked.current.has(outside)) continue;
      threadTasksAsked.current.add(outside);
      tellAct(ACT_KIND.TASKS_LOAD, { taskId: outside });
    }
  });

  const automationsAsked = open && tasksWorkspace !== undefined;
  const automations = useAutomations(automationsAsked ? tasksWorkspace.id : undefined);
  const automationsRead = automationsAsked ? automations.read : undefined;

  const automationRowsOffered =
    automationsRead !== undefined && "automations" in automationsRead
      ? automationRows(automationsRead.automations, tasksWorkspace, now, place.workspace)
      : [];

  const planKey =
    tasksWorkspace === undefined || planNumber === undefined
      ? undefined
      : taskKey(tasksWorkspace.name, planNumber);

  const appsReadable = useMacAppsReadable();
  const appsAsked = open && macApps && appsReadable;
  const onThatMac = useOnThatMac(appsAsked ? self : undefined);
  const apps = useMacApps(open && macApps && onThatMac === true);
  const allowedApps = useAllowedApps(open && macApps && onThatMac !== undefined);
  const keptApps = useComputerApps();
  const thisDevice = useAppStateSlice(selectMachineCommandDevice);
  const thisMac = useThisMac();

  const machinesAsked = open && tasksWorkspace !== undefined;
  const machines = useWorkspaceMachines(tasksWorkspace?.id, machinesAsked);

  const appRowsOffered =
    !open || onThatMac === undefined
      ? []
      : appCandidates(
          {
            onMac: onThatMac ? apps.apps : [],
            allowed: allowedApps.machines,
            kept: keptApps,
            thisDevice,
            thisMac,
            ownNameOf: (deviceId) => machines.machines.find((each) => each.id === deviceId)?.name,
          },
          place,
        );

  const followerIds = new Set((followers ?? []).map((follower) => follower.userId));

  const machineRowsOffered = machinesAsked
    ? machineRows(machines.machines, readerId, followerIds, people, thisMac, place)
    : [];

  const ownPages = useMemo(
    (): PagePlace | undefined =>
      taskId !== undefined ? { taskId } : self === undefined ? undefined : { agentId: self },
    [taskId, self],
  );

  useReadHold(pagesQuery(open ? ownPages : undefined));
  const pagePool = useAppStateSlice(open ? selectPagePool : selectNoPagePool);
  const known = useKnownNames();

  const { pagesHere, pagesOffered } = useMemo(() => {
    if (pagePool === undefined || tasksWorkspaceId === undefined) {
      return { pagesHere: NO_ROWS, pagesOffered: NO_ROWS };
    }

    const placed = placedPages(pagePool, ownPages, (each) =>
      pageWhere(each, tasksWorkspaceId, collections, known),
    );

    const here = pageRows(placed.here, now, slug);

    return { pagesHere: here, pagesOffered: [...here, ...pageRows(placed.elsewhere, now, slug)] };
  }, [pagePool, ownPages, tasksWorkspaceId, collections, known, now, slug]);

  const kinds = open
    ? mentionKinds(
        heldKinds(source, self, {
          tasks: taskRowsOffered.length,
          pages: pagesOffered.length,
          people: people.length,
          threads: threadRowsOffered.length,
          automations: automationRowsOffered.length,
          skills: (skills?.known ?? []).length,
          machines: machineRowsOffered.length,
          apps: appRowsOffered.length,
          servers: servers.length,
          files: paths.offered,
        }),
        servers,
      )
    : [];

  const scope = open ? mentionScope(trigger, narrowing, kinds) : undefined;
  const term = scope?.term ?? "";

  const tasksSought =
    open &&
    tasksWorkspace !== undefined &&
    (scope?.kind === undefined || scope.kind.narrow.from === MENTION_FROM.TASKS);

  useServiceTaskSearch(term, tasksSought);

  const readAgents = source?.readAgents;
  const wordAt = open ? trigger.start : undefined;
  const words = open && term.trim() !== "" ? term.trim() : undefined;

  const rested = useRested(wordAt, words);

  const agentsQuery = useQuery({
    queryKey: [QUERY_ROOT.MENTION_AGENTS, readerIdOf(readAgents), wordAt, words],
    queryFn: readAgents === undefined ? skipToken : () => readAgents(words),
    enabled: open && wordAt !== undefined && rested,
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: 0,
    retry: false,
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[1] === readerIdOf(readAgents) && previousQuery?.queryKey[2] === wordAt
        ? previous
        : undefined,
  });

  const wantsAgents =
    agentsQuery.isPlaceholderData ||
    agentsQuery.isPending ||
    (agentsQuery.isError && agentsQuery.isFetching);

  const agentsFailed = agentsQuery.isError && !agentsQuery.isFetching;
  const workspaceAgentsRead = agentsQuery.data;

  const tools = useIntegrationTools(
    (open ? servers : NO_SERVERS).flatMap((server) =>
      server.provider === undefined ? [] : [server.connection],
    ),
  );

  const narrow = scope?.kind?.narrow;

  const own: readonly MentionableAgent[] =
    taskId === undefined || !open
      ? []
      : (source?.agents ?? NO_AGENTS).map((agent) => ({ ...agent, task: { id: taskId } }));

  const pullRequestsOffered = open
    ? pullRequestRows(source?.pullRequests ?? NO_PULL_REQUESTS)
    : NO_ROWS;

  const agentsApart = managersApart(
    offeredAgents(own, workspaceAgentsRead ?? NO_AGENTS, self, term.trim() !== ""),
    (agent) => agent.summary,
  );

  const offered =
    scope === undefined || source === undefined
      ? []
      : mentionGroups<PanelCandidate>(
          {
            suggested: [
              ...agentRows(
                offeredAgents(own, NO_AGENTS, self, false),
                agentPlace,
                slug,
                personalNames,
              ),
              ...threadRowsOffered.filter(
                (row) =>
                  row.thread !== undefined &&
                  "taskId" in row.thread.place &&
                  row.thread.place.taskId === taskId,
              ),
              ...pullRequestsOffered,
              ...pagesHere,
            ],
            description:
              taskId !== undefined
                ? descriptionCandidates(
                    { taskId, name: source.taskName, key: planKey },
                    source.text(),
                    place,
                  )
                : NO_ROWS,
            tasks: taskRowsOffered,
            pages: pagesOffered,
            managers: agentRows(agentsApart.managers, agentPlace, slug, personalNames),
            agents: agentRows(agentsApart.agents, agentPlace, slug, personalNames),
            people: personRows(people, readerId, slug),
            files: pathsSearched,
            threads: threadRowsOffered,
            automations: automationRowsOffered,
            pullRequests: pullRequestsOffered,
            skills: skillRows(skills?.known ?? []),
            machines: machineRowsOffered,
            apps: appRowsOffered,
            servers: (connection, withTools) =>
              serverCandidates(
                connection === undefined
                  ? servers
                  : servers.filter((server) => server.connection === connection),
                toolsOf(tools),
                withTools,
                place,
              ),
            dates: (words) => dateCandidates(words, now, readerZone(), place),
          },
          scope,
          kinds,
        );

  const groups: readonly MentionMenuGroup[] =
    scope?.kind !== undefined && narrow?.from === MENTION_FROM.DATES
      ? [{ title: scope.kind.name, rows: [...(offered[0]?.rows ?? []), PICK_DATE_ROW] }]
      : offered;

  const rows = groups.flatMap((group) => group.rows);

  const reading =
    open &&
    (directory.reading ||
      (readAgents !== undefined && wantsAgents) ||
      (paths.reading && !paths.failed) ||
      (skills !== undefined && skills.known === undefined && !skills.unread) ||
      (threadsAsked && feedRead.standing === HELD_STANDING.NEVER) ||
      (automationsAsked && automationsRead === undefined) ||
      (appsAsked && onThatMac === undefined) ||
      apps.reading ||
      allowedApps.reading ||
      machines.reading);

  const failures: readonly MentionReadFailure[] = open
    ? [
        ...(directory.refused ? [{ read: MENTION_READ.MEMBERS, retry: directory.retry }] : []),
        ...(readAgents !== undefined && agentsFailed
          ? [{ read: MENTION_READ.AGENTS, retry: () => void agentsQuery.refetch() }]
          : []),
        ...(paths.failed ? [{ read: MENTION_READ.FILES, retry: paths.retry }] : []),
        ...(skills?.unread === true ? [{ read: MENTION_READ.SKILLS, retry: skills.ask }] : []),
        ...(threadsAsked && feedRead.standing === HELD_STANDING.NEVER_FAILED
          ? [{ read: MENTION_READ.THREADS, retry: retryInboxItems }]
          : []),
        ...(automationsRead !== undefined && "failure" in automationsRead
          ? [{ read: MENTION_READ.AUTOMATIONS, retry: automations.reload }]
          : []),
        ...(apps.failed ? [{ read: MENTION_READ.APPS, retry: apps.retry }] : []),
        ...(allowedApps.failed
          ? [{ read: MENTION_READ.ALLOWED_APPS, retry: allowedApps.retry }]
          : []),
        ...(machinesAsked && machines.failed
          ? [{ read: MENTION_READ.MACHINES, retry: machines.retry }]
          : []),
      ]
    : [];

  const shown = open && (rows.length > 0 || !mentionEmptyHidden(term));

  const heldKey =
    highlight !== undefined &&
    trigger !== undefined &&
    highlight.start === trigger.start &&
    highlight.query === trigger.query
      ? highlight.key
      : undefined;

  const at = Math.max(
    heldKey === undefined ? 0 : rows.findIndex((row) => rowKey(row) === heldKey),
    0,
  );

  const shownKey = rows[at] === undefined ? undefined : rowKey(rows[at]);
  const wordStart = trigger?.start;
  const wordQuery = trigger?.query;
  useEffect(() => {
    if (reading || shownKey === undefined || wordStart === undefined || wordQuery === undefined)
      return;
    setHighlight((held) =>
      held?.start === wordStart && held.query === wordQuery && held.key === shownKey
        ? held
        : { start: wordStart, query: wordQuery, key: shownKey },
    );
  }, [reading, shownKey, wordStart, wordQuery]);

  const highlightRow = (index: number) => {
    const row = rows[index];

    if (trigger !== undefined && row !== undefined)
      setHighlight({ start: trigger.start, query: trigger.query, key: rowKey(row) });
  };

  const narrowTo = (next: MentionHeld | undefined) => {
    if (trigger === undefined) return;
    setNarrowing(next);
    setHighlight(undefined);
  };

  const openRow = (row: MentionRow) => {
    if (trigger === undefined || scope === undefined) return;
    const { start } = trigger;

    if (isPickDate(row)) return;

    if (isKindChoice(row)) {
      narrowTo(undefined);
      onRetype(row.query);

      return;
    }

    if (row.kind !== MENTION_OFFER_KIND.FOLDER) return;
    const entry = narrowingQuery(MENTION_FROM.FILES, "");
    const within = scope.kind?.narrow.from === MENTION_FROM.FILES;
    const walked = { path: row.id, entry };
    narrowTo({
      start,
      narrow: { from: MENTION_FROM.FILES },
      entry,
      typed: true,
      walked: within ? [...scope.walked, walked] : [walked],
    });
    onRetype(entry);
  };

  const backTo = trigger === undefined ? undefined : mentionBack(scope, trigger.start);

  const back =
    backTo === undefined
      ? undefined
      : () => {
          narrowTo(backTo.to);

          if (backTo.words !== undefined) onRetype(backTo.words);
        };

  const datePicker = useDatePicker(room);

  const pickSourceOf = (row: MentionRow): ProductMentionSource => {
    if (scope?.kind !== undefined) return PRODUCT_MENTION_SOURCE.NARROWED;
    const group = groups.find((each) => each.rows.includes(row));

    return group?.title === MENTION_SUGGESTED_GROUP
      ? PRODUCT_MENTION_SOURCE.SUGGESTED
      : PRODUCT_MENTION_SOURCE.SEARCH;
  };

  const recordMentionPick = (
    kind: MentionOfferKind,
    mentionSource: ProductMentionSource,
    hadQuery = term.trim() !== "",
  ) => {
    appPlatform().recordSurfaceEvent(PRODUCT_SURFACE_EVENT.MENTION_PICKER_PICK, {
      mention_kind: productMentionKind(kind),
      mention_source: mentionSource,
      had_query: hadQuery,
    });
  };

  const pickNewDate = (word: ComposerTrigger) => {
    const editing = document.activeElement;
    const hadQuery = term.trim() !== "";
    setClosed({ start: word.start });
    datePicker.open({
      at: word.rect,
      date: undefined,
      onClose: ({ date, zone, changed, how }: DatePicked) => {
        const kept = how === DATE_PICKER_CLOSE.CLEAR || !changed ? undefined : date;

        if (
          (kept !== undefined || how !== DATE_PICKER_CLOSE.LEAVE) &&
          editing instanceof HTMLElement
        )
          editing.focus();

        if (kept !== undefined) {
          recordMentionPick(MENTION_OFFER_KIND.DATE, PRODUCT_MENTION_SOURCE.NARROWED, hadQuery);
          onChoose(dateMentionNode(kept, place, zone));
        }
      },
    });
  };

  const choose = (row: MentionRow) => {
    if (isPickDate(row)) {
      if (trigger !== undefined) pickNewDate(trigger);
    } else if (isKindChoice(row)) openRow(row);
    else if (row.kind === MENTION_OFFER_KIND.FOLDER && row.mention === undefined) openRow(row);
    else if (row.kind === MENTION_OFFER_KIND.SKILL) {
      recordMentionPick(row.kind, pickSourceOf(row));
      skills?.onChoose(row.id);
    } else {
      recordMentionPick(row.kind, pickSourceOf(row));
      onChoose({ name: row.written ?? row.name, target: row.target });
    }
  };

  const closeList = () => {
    if (trigger !== undefined) setClosed({ start: trigger.start });
  };

  const activeId = rows.length === 0 ? undefined : comboboxOptionId(listId, at);

  const field = useComboboxField({
    open: shown,
    active: at,
    count: rows.length,
    controls: listId,
    activeId,
    onActiveChange: highlightRow,
    onChoose: (index) => {
      const row = rows[index];

      if (row !== undefined) choose(row);
    },
    onEnter: () => {
      const row = rows[at];

      if (row !== undefined) choose(row);
    },
    onEscape: () => closeList(),
  });

  const onKey = (event: KeyboardEvent): boolean => {
    if (!shown) return false;
    const bare = !event.shiftKey && !event.altKey && !event.metaKey && !event.ctrlKey;

    const stepsBack =
      (event.key === "Backspace" || event.key === "ArrowLeft") &&
      bare &&
      term === "" &&
      backTo?.words === undefined;

    if (back !== undefined && (stepsBack || (event.key === "Escape" && bare))) {
      if (event.key === "Escape") event.stopPropagation();
      back();

      return true;
    }

    if (event.key === "Escape") return field.onKeyDown(event);
    const row = rows[at];

    if (row === undefined) return false;

    if (event.key === "ArrowRight" && bare && opens(row)) {
      openRow(row);

      return true;
    }

    if (event.key === "Tab") {
      choose(row);

      return true;
    }

    if (event.key === "Enter" && event.shiftKey) return false;

    if ((event.key === "Home" || event.key === "End") && !bare) return false;

    return field.onKeyDown(event);
  };

  const rowGlyph: RowGlyphOf = (row) => <RowGlyph row={row} workspace={place.workspace} />;

  const rowCard: RowCardOf = (row) => {
    const candidate = candidateOf(row);
    const mention = candidate?.mention;

    if (candidate === undefined || mention === undefined) return undefined;

    return entityCard(entityOfMention(mention), {
      own: undefined,
      glyph: rowGlyph(row),
      name: candidate.written ?? row.name,
      workspace: place.workspace,
      wordsWorkspaceId: tasksWorkspaceId,
      repository: pageRepositoryOf(candidate.target) ?? repository ?? undefined,
      gone: undefined,
    });
  };

  const rowsShown = !shown ? null : (
    <MentionMenu
      id={listId}
      crumb={
        scope?.kind === undefined
          ? undefined
          : { kind: scope.kind, folder: scope.walked.at(-1)?.path, back }
      }
      groups={groups}
      query={term}
      at={at}
      reading={reading && rows.length === 0}
      failures={failures}
      rowCard={rowCard}
      rowGlyph={rowGlyph}
      onHover={highlightRow}
      onChoose={choose}
    />
  );

  const list = (
    <RectFloat
      open={shown}
      anchor={() => (trigger === undefined ? undefined : wordBox(trigger))}
      side={side}
      width={POPOVER_WIDTH.REGULAR}
      onPressAway={closeList}
      holds={(target) => room.current?.contains(target) === true}
    >
      {rowsShown}
    </RectFloat>
  );

  const menu = (
    <>
      {list}
      {datePicker.popover}
    </>
  );

  return {
    menu,
    aria: listAria(field.field),
    onTrigger: setTrigger,
    onKey,
    pickDate: datePicker.open,
  };
}
