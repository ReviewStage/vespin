import type { ListedAgent } from "@repo/features/agent-wire";
import { CREATE_WITH_AGENT_WORDS } from "@repo/features/automation-agent-brief";
import {
  AUTOMATION_NEXT,
  AUTOMATION_RUN_STANDING,
  AUTOMATIONS_ORDER,
  AUTOMATIONS_ORDER_WORDS,
  AUTOMATIONS_TAB,
  AUTOMATIONS_TAB_WORDS,
  AUTOMATIONS_TABS_HEARD,
  type AutomationGroup,
  type AutomationsOrder,
  automationFoldsWith,
  automationGroups,
  automationManager,
  automationNext,
  automationOwner,
  automationRanLine,
  automationRunStanding,
  automationTriggerText,
  DEFAULT_AUTOMATIONS_ORDER,
  finishedAutomations,
  RUNS_SHOWN,
  type RunsShown,
  shownRuns,
} from "@repo/features/automation-list-model";
import {
  AUTOMATION_PRESET,
  type AutomationPresetName,
  automationPreset,
} from "@repo/features/automation-presets";
import { AUTOMATION_CALL_FAILURE } from "@repo/features/automation-view";
import {
  AUTOMATION_LIST_GROUP,
  AUTOMATION_SCOPE,
  type AutomationListGroup,
  type AutomationScope,
  type AutomationSummary,
  type AutomationWorkspaceRun,
} from "@repo/features/automation-wire";
import {
  AUTOMATION_FINISHED,
  AUTOMATION_PHONE_WORDS,
  AUTOMATION_RUN_REFUSAL_WORDS,
  AUTOMATION_SUGGESTION_WORDS,
  AUTOMATION_TAKE_OVER_WORDS,
  automationLastRunWords,
  automationNextText,
  automationOwnerFor,
  automationOwnerName,
  automationPhoneLine,
  READING_AUTOMATIONS,
} from "@repo/features/automation-words";
import { ENTITY_KIND } from "@repo/features/entity-kind";
import { GLYPH_STATE, glyphStateWords } from "@repo/features/glyph-state";
import { INTEGRATION_PROVIDER } from "@repo/features/integration-wire";
import { LINK_DESTINATION } from "@repo/features/link-grammar";
import { agentName } from "@repo/features/model-label";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { suggestedWords } from "@repo/features/suggestion-model";
import { TRIGGER_PROVIDER, type TriggerProvider } from "@repo/features/trigger-catalog";
import { VIEW_CHOICE_KEY } from "@repo/features/view-choice-wire";
import { managesWorkspace } from "@repo/features/workspace-role";
import { WORKSPACE_ROLE, type Workspace } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import { type Experiment, experimentOn, INTRO } from "@repo/settings";
import {
  BackButton,
  BUTTON_VARIANT,
  Button,
  CHOICE_BAR_LOOK,
  ChoiceBar,
  COLLECTION_STATE,
  CollectionPage,
  type CollectionState,
  ConfirmDialog,
  DetailPage,
  EmptyState,
  ERROR_STATE_PLACEMENT,
  ErrorState,
  FailedMark,
  FiringGlyph,
  GAP,
  Inline,
  ListRow,
  NOT_FOUND_THING,
  NotFound,
  OneLine,
  PAGE_FRAME,
  ProviderMark,
  RowHint,
  RowHintOptions,
  STATUS_TONE,
  SuggestionCard,
  SuggestionCards,
  type SuggestionNeeds,
  SwitchRoom,
  TIME_LOOK,
  Time,
  TOOLBAR_INSET,
  Toolbar,
  type ToolbarProps,
  Tooltip,
  useMinute,
  VisuallyHidden,
} from "@repo/ui";
import { ACTOR_KIND, actorName, SOMEONE_REASON } from "@repo/ui/actor-model";
import {
  ArrowDownAZIcon,
  CalendarClockIcon,
  CalendarPlusIcon,
  ClockIcon,
  GLYPH,
  HistoryIcon,
  PowerIcon,
  PowerOffIcon,
  SlidersHorizontalIcon,
} from "@repo/ui/icons";
import { ReplayMask, ReplayUnmask } from "@repo/ui/session-replay-marks";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Schema } from "effect";
import { PlusIcon, ZapIcon } from "lucide-react";
import { Fragment, useCallback, useMemo, useState } from "react";
import { unreachedAs } from "../act.js";
import { actMutation } from "../act-mutations.js";
import { ACTOR_SIZE, ActorMark, AutomationCard, automationActor } from "../actor-ref.js";
import { useAutomationsPlace } from "../automations-route.js";
import { useCoarsePointer } from "../coarse-pointer.js";
import { commandHead, PANEL_COMMAND } from "../command-items.js";
import { DRAFT_PLACE, useDraftWriter } from "../composer-drafts.js";
import { LinkWorkspaceProvider, useLinkItems, useOpenInTab } from "../copy-link-item.js";
import { EntityGlyph } from "../entities/entity-glyph.js";
import { unreadShown } from "../failure-report.js";
import { workspaceIntegrationsQuery, workspaceIntegrationsRetryMutation } from "../live-reads.js";
import { MemberDirectory, useCreator } from "../member-directory.js";
import { PageIntro } from "../page-intro.js";
import { useAutomationsDoor } from "../places/routed-doors.js";
import { SHELL_ROOM, type ShellRoom } from "../shell-room.js";
import { StateGlyph, stateEndMark } from "../state-glyph.js";
import { useTaskListCollections } from "../task-list-collections.js";
import { agentActor } from "../tasks/agent-model.js";
import { SendingAgent } from "../tasks/agent-ref.js";
import { AUTOMATIONS_PAGE } from "../tasks/automations-place.js";
import { askChiefComposer } from "../tasks/chief-composer.js";
import { useOpenPlace } from "../tasks/use-open-link.js";
import type { TasksControl } from "../tasks/use-tasks-tab.js";
import { useChiefOfStaff, useWorkspaceManagers } from "../tasks/workspace-managers.js";
import { useToast } from "../toast.js";
import { appStateQuery, selectFixtureStaged, useAppStateSlice } from "../use-app-state.js";
import { keptKey, useKeptLeaving } from "../use-kept.js";
import { useAccountChoice, useDeviceFold } from "../view-choices.js";
import { useExperimentsIn } from "../workspace-experiments.js";
import { useWorkspacesRead } from "../workspaces-read.js";
import { type MenuAction, type MenuEntry, rowMenu } from "./action-menu.js";
import { openRunAgent } from "./automation-agent-run.js";
import {
  AutomationEditor,
  AutomationPageSkeleton,
  AutomationSwitch,
  automationActionGroups,
  runNowAction,
  type SentryOffer,
  useAutomationTurn,
} from "./automation-editor.js";
import {
  AutomationGroupList,
  AutomationListHeads,
  AutomationListSkeleton,
  AutomationOwnerFrame,
  AutomationRowMeta,
  AutomationsToolbar,
} from "./automation-list-frame.js";
import { OWNER_MARK_SIZE, OwnerMark } from "./automation-owner.js";
import { RunsSkeleton, STANDING_GLYPH } from "./automation-runs-panel.js";
import { runningRuns, runsCount, runsShownChoices, WorkspaceRuns } from "./automation-runs-tab.js";
import { automationDeleteQuestion } from "./automation-words.js";
import { PhoneHead, PlaceMore, phoneBar, phoneFindGroups, useMenuAsk } from "./phone-head.js";
import {
  useWorkspaceOlderRuns,
  useWorkspaceRuns,
  type WorkspaceRunsRead,
} from "./use-automation-runs.js";
import {
  type AutomationWriteAnswer,
  useAutomationDeletion,
  useAutomations,
} from "./use-automations.js";
import { resetViewAction, VIEW_OPTIONS, ViewOptions } from "./view-options.js";

const NO_MANAGERS: readonly ListedAgent[] = [];

const NO_RUNS: readonly AutomationWorkspaceRun[] = [];

const OPEN_MANAGER = "Open";

const RAN_WORD = "Ran";

const ROW_THING = "Automation";

const AUTOMATIONS = "Automations";

const NEW_AUTOMATION = "New automation";
const CREATE_WITH_AGENT = CREATE_WITH_AGENT_WORDS.TITLE;

/** What Create with an agent lays in the Chief of Staff's box for the member to finish, sending nothing. */
const ASK_CHIEF_FOR_AUTOMATION = "Make me an automation that ";

const UNREAD_LINE = "The automations could not be read.";

const FOLDED_AT_FIRST: readonly AutomationListGroup[] = [AUTOMATION_LIST_GROUP.FINISHED];

const KEPT_FOLDS = keptKey(
  "app.automationsFolded",
  Schema.fromJsonString(Schema.Array(Schema.Literals(Object.values(AUTOMATION_LIST_GROUP)))),
);

const RUNS_UNREAD_LINE = "The runs could not be read.";
const READING_RUNS = "Reading the runs…";

const WORKSPACES_UNREAD_LINE = "The workspaces could not be read.";

const NO_WORKSPACE_HINT = "Choose a workspace first";

const ORDER_ICON = {
  [AUTOMATIONS_ORDER.CREATED]: <CalendarPlusIcon />,
  [AUTOMATIONS_ORDER.UPDATED]: <ClockIcon />,
  [AUTOMATIONS_ORDER.NAME]: <ArrowDownAZIcon />,
  [AUTOMATIONS_ORDER.LAST_RUN]: <HistoryIcon />,
  [AUTOMATIONS_ORDER.NEXT_RUN]: <CalendarClockIcon />,
} as const satisfies Record<AutomationsOrder, React.JSX.Element>;

const KEPT_ORDER = keptKey(
  "app.automationsOrder",
  Schema.fromJsonString(Schema.Literals(Object.values(AUTOMATIONS_ORDER))),
);

interface AutomationsOrdering {
  readonly order: AutomationsOrder;
  readonly onOrder: (order: AutomationsOrder) => void;
}

function orderEntries({ order, onOrder }: AutomationsOrdering): MenuEntry[][] {
  return [
    [
      {
        ...commandHead(PANEL_COMMAND.ORDER_BY),
        items: Object.values(AUTOMATIONS_ORDER).map((each) => ({
          label: AUTOMATIONS_ORDER_WORDS[each],
          icon: ORDER_ICON[each],
          checked: order === each,
          onSelect: () => onOrder(each),
        })),
      },
    ],
    [
      resetViewAction(order === DEFAULT_AUTOMATIONS_ORDER, () =>
        onOrder(DEFAULT_AUTOMATIONS_ORDER),
      ),
    ],
  ];
}

function OwnerCell({
  owner,
  mine,
  workspace,
}: {
  owner: AutomationScope;
  mine: boolean;
  workspace: Workspace | undefined;
}): React.JSX.Element {
  const name = automationOwnerName(owner, workspace?.name, mine);

  return (
    <Tooltip label={name}>
      <AutomationOwnerFrame
        owner={owner}
        mark={
          <OwnerMark
            owner={owner}
            workspace={workspace}
            mine={mine}
            size={OWNER_MARK_SIZE.INLINE}
          />
        }
        name={
          <OneLine className="automation-owner-name" words={name}>
            {owner === AUTOMATION_SCOPE.WORKSPACE ? <ReplayMask>{name}</ReplayMask> : name}
          </OneLine>
        }
      />
    </Tooltip>
  );
}

function MakerCell({
  automation,
  workspace,
}: {
  automation: AutomationSummary;
  workspace: Workspace | undefined;
}): React.JSX.Element {
  const maker = useCreator(
    automation.creatorId === undefined ? {} : { ownerId: automation.creatorId },
  );

  const owner = automationOwner(automation);
  const mine = automation.mine === true;

  if (maker.kind === ACTOR_KIND.SOMEONE) {
    return <OwnerCell owner={owner} mine={mine} workspace={workspace} />;
  }

  const name = actorName(maker);

  return (
    <Tooltip label={`${name}, ${automationOwnerFor(owner, workspace?.name, mine)}`}>
      <AutomationOwnerFrame
        owner={owner}
        mark={<ActorMark actor={maker} size={ACTOR_SIZE.INLINE} />}
        name={
          <OneLine className="automation-owner-name" words={name}>
            <ReplayMask>{name}</ReplayMask>
          </OneLine>
        }
      />
    </Tooltip>
  );
}

function ManagerMark({ manager }: { manager: ListedAgent }): React.JSX.Element {
  const name = agentName(manager);

  return (
    <Tooltip label={name}>
      <span className="automation-manager inline-flex min-w-0 items-center gap-item-gap">
        <ActorMark actor={agentActor(manager, name)} size={ACTOR_SIZE.INLINE} />
        <OneLine className="automation-manager-name" words={name}>
          <ReplayMask>{name}</ReplayMask>
        </OneLine>
      </span>
    </Tooltip>
  );
}

type UseRunNowResult = { readonly running: boolean; readonly run: () => void };

function useRunNow(automationId: string): UseRunNowResult {
  const runAutomation = useMutation(actMutation(ACT_KIND.AUTOMATIONS_RUN));
  const toast = useToast();

  const run = () => {
    runAutomation
      .mutateAsync({ automationId, idempotencyKey: crypto.randomUUID() })
      .catch(unreachedAs(AUTOMATION_CALL_FAILURE.UNANSWERED))
      .then((answer) => {
        if ("failure" in answer) {
          toast({
            words: AUTOMATION_RUN_REFUSAL_WORDS[answer.failure],
            replayUnmasked: true,
            tone: STATUS_TONE.DANGER,
            failure: {
              surface: FAILURE_SURFACE.AUTOMATION_RUN,
              cause: answer,
              about: { automationId },
            },
          });
        }
      });
  };

  return { running: runAutomation.isPending, run };
}

const TAKING_ROLES: ReadonlySet<string> = new Set([WORKSPACE_ROLE.OWNER, WORKSPACE_ROLE.ADMIN]);

function useTakeOver(
  automation: AutomationSummary,
  workspace: Workspace | undefined,
  onTakeOver: () => Promise<AutomationWriteAnswer>,
): MenuAction | undefined {
  const toast = useToast();

  const maker = useCreator(
    automation.creatorId === undefined ? {} : { ownerId: automation.creatorId },
  );

  const left = maker.kind === ACTOR_KIND.SOMEONE && maker.reason === SOMEONE_REASON.FORMER;

  if (!left || workspace === undefined || !TAKING_ROLES.has(workspace.role)) return undefined;

  return {
    label: AUTOMATION_TAKE_OVER_WORDS.ACT,
    icon: <GLYPH.PERSON />,
    onSelect: () => {
      void onTakeOver().then((answer) => {
        if ("failure" in answer) {
          toast({
            words: AUTOMATION_TAKE_OVER_WORDS.REFUSED,
            replayUnmasked: true,
            tone: STATUS_TONE.DANGER,
            failure: {
              surface: FAILURE_SURFACE.AUTOMATION_SAVE,
              cause: answer,
              about: { automationId: automation.id },
            },
          });
        }
      });
    },
  };
}

interface AutomationRowProps {
  automation: AutomationSummary;
  workspace: Workspace | undefined;
  managers: readonly ListedAgent[] | undefined;
  now: number;
  onOpen: () => void;
  onToggle: (enabled: boolean) => Promise<AutomationWriteAnswer>;
  onTakeOver: () => Promise<AutomationWriteAnswer>;
  onDelete: () => void;
}

function AutomationRow({
  narrow,
  ...row
}: AutomationRowProps & { narrow: boolean }): React.JSX.Element {
  return narrow ? <PhoneAutomationRow {...row} /> : <WideAutomationRow {...row} />;
}

function WideAutomationRow({
  automation,
  workspace,
  managers,
  now,
  onOpen,
  onToggle,
  onTakeOver,
  onDelete,
}: AutomationRowProps): React.JSX.Element {
  const runNow = useRunNow(automation.id);
  const takeOver = useTakeOver(automation, workspace, onTakeOver);
  const state = STANDING_GLYPH[automationRunStanding(automation.lastRun)];
  const next = automationNext(automation);
  const nextWords = automationNextText(automation, now);
  const links = useLinkItems()({ kind: LINK_DESTINATION.AUTOMATION, automationId: automation.id });

  const openInTab = useOpenInTab()({
    kind: LINK_DESTINATION.AUTOMATION,
    automationId: automation.id,
  });

  const working = state === GLYPH_STATE.WORKING ? glyphStateWords(state, false) : undefined;
  const ran = next.kind === AUTOMATION_NEXT.RAN ? automation.lastRun : null;

  const line =
    ran === null
      ? automationTriggerText(automation.trigger, automation.repositories ?? [])
      : automationRanLine(ran);

  const hiddenWorking = working === undefined ? null : <VisuallyHidden>{working}</VisuallyHidden>;
  const coarse = useCoarsePointer();

  return (
    <RowHintOptions
      card={<AutomationCard automation={automation} workspaceName={workspace?.name} />}
    >
      <ListRow
        leading={<ActorMark actor={automationActor(automation)} size={ACTOR_SIZE.ROW} />}
        title={<span className="automation-row-name">{automation.name}</span>}
        muted={!automation.enabled}
        titleReplayMasked
        description={line}
        descriptionReplayMasked
        metaPresses
        meta={
          <AutomationRowMeta
            lead={hiddenWorking}
            manager={managerColumn(automation, managers)}
            owner={<MakerCell automation={automation} workspace={workspace} />}
            next={
              <>
                {stateEndMark(state, true)}
                {ran !== null ? (
                  <OneLine className="automation-row-when" words={nextWords}>
                    <ReplayUnmask>
                      {RAN_WORD}{" "}
                      <Time at={ran.firedAt} now={now} look={TIME_LOOK.PROVENANCE} hint />
                    </ReplayUnmask>
                  </OneLine>
                ) : next.kind === AUTOMATION_NEXT.AT ? (
                  <OneLine className="automation-row-when" words={nextWords}>
                    <ReplayUnmask>
                      Next: <Time at={next.at} now={now} look={TIME_LOOK.SCHEDULED} hint />
                    </ReplayUnmask>
                  </OneLine>
                ) : nextWords === undefined ? null : (
                  <OneLine className="automation-row-when" words={nextWords}>
                    <ReplayUnmask>{nextWords}</ReplayUnmask>
                  </OneLine>
                )}
              </>
            }
          />
        }
        actions={
          ran === null ? (
            <AutomationSwitch automation={automation} write={onToggle} />
          ) : (
            <SwitchRoom />
          )
        }
        hint={{ Hint: RowHint, label: automation.name }}
        onPress={onOpen}
        onOpenInTab={openInTab}
        menu={rowMenu(
          ROW_THING,
          automationActionGroups({
            links,
            runNow: runNowAction(runNow.running, runNow.run),
            takeOver,
            onDelete,
          }),
          undefined,
          true,
        )}
        more={!coarse}
      />
    </RowHintOptions>
  );
}

function managerColumn(
  automation: AutomationSummary,
  managers: readonly ListedAgent[] | undefined,
): React.ReactNode {
  if (managers === undefined) return undefined;
  const manager = automationManager(automation, managers);

  if (manager === undefined) return null;
  const name = agentName(manager);

  return (
    <ReplayMask>
      <SendingAgent actor={agentActor(manager, name)} agentId={manager.id} />
    </ReplayMask>
  );
}

function PhoneRowMark({ automation }: { automation: AutomationSummary }): React.JSX.Element {
  const state = STANDING_GLYPH[automationRunStanding(automation.lastRun)];

  return (
    <StateGlyph
      state={state}
      glyph={
        state === GLYPH_STATE.FAILED ? <FailedMark /> : <FiringGlyph of={automation.trigger} />
      }
    />
  );
}

function PhoneAutomationRow({
  automation,
  workspace,
  managers,
  now,
  onOpen,
  onToggle,
  onTakeOver,
  onDelete,
}: AutomationRowProps): React.JSX.Element {
  const runNow = useRunNow(automation.id);
  const takeOver = useTakeOver(automation, workspace, onTakeOver);
  const turn = useAutomationTurn(automation, onToggle);
  const links = useLinkItems()({ kind: LINK_DESTINATION.AUTOMATION, automationId: automation.id });
  const coarse = useCoarsePointer();
  const run = automation.lastRun;
  const working = run !== null && automationRunStanding(run) === AUTOMATION_RUN_STANDING.WORKING;
  const manager = managers === undefined ? undefined : automationManager(automation, managers);
  const openPlace = useOpenPlace();

  const openManager =
    manager === undefined || openPlace === undefined
      ? undefined
      : {
          label: `${OPEN_MANAGER} ${agentName(manager)}`,
          icon: (
            <ActorMark actor={agentActor(manager, agentName(manager))} size={ACTOR_SIZE.INLINE} />
          ),
          onSelect: () => openPlace({ kind: LINK_DESTINATION.AGENT, agentId: manager.id }),
          replayMasked: true,
        };

  return (
    <RowHintOptions
      card={<AutomationCard automation={automation} workspaceName={workspace?.name} />}
    >
      <ListRow
        leading={<PhoneRowMark automation={automation} />}
        title={<span className="automation-row-name">{automation.name}</span>}
        muted={!automation.enabled}
        titleReplayMasked
        description={automationPhoneLine(automation, now)}
        descriptionReplayMasked
        foot={
          manager === undefined ? (
            <ReplayUnmask>{automationLastRunWords(automation)}</ReplayUnmask>
          ) : (
            <Inline gap={GAP.TIGHT}>
              <ManagerMark manager={manager} />
              <ReplayUnmask>· {automationLastRunWords(automation)}</ReplayUnmask>
            </Inline>
          )
        }
        meta={
          run === null || working ? undefined : (
            <ReplayUnmask>
              <Time at={run.firedAt} now={now} />
            </ReplayUnmask>
          )
        }
        chevron
        hint={{ Hint: RowHint, label: automation.name }}
        onPress={onOpen}
        menu={rowMenu(
          ROW_THING,
          automationActionGroups({
            openManager,
            links,
            runNow: runNowAction(runNow.running, runNow.run),
            turn: {
              label: automation.enabled
                ? AUTOMATION_PHONE_WORDS.TURN_OFF
                : AUTOMATION_PHONE_WORDS.TURN_ON,
              icon: automation.enabled ? <PowerOffIcon /> : <PowerIcon />,
              onSelect: () => turn(!automation.enabled),
            },
            takeOver,
            onDelete,
          }),
          undefined,
          true,
        )}
        more={!coarse}
      />
    </RowHintOptions>
  );
}

interface AutomationRowsShown {
  workspace: Workspace | undefined;
  managers: readonly ListedAgent[] | undefined;
  now: number;
  narrow: boolean;
  onOpen: (automation: AutomationSummary) => void;
  onToggle: (automation: AutomationSummary, enabled: boolean) => Promise<AutomationWriteAnswer>;
  onTakeOver: (automation: AutomationSummary) => Promise<AutomationWriteAnswer>;
  onDelete: (automation: AutomationSummary) => void;
}

function AutomationGroupRows({
  automations,
  shown,
}: {
  automations: readonly AutomationSummary[];
  shown: AutomationRowsShown;
}): React.JSX.Element {
  return (
    <>
      {automations.map((automation) => (
        <AutomationRow
          key={automation.id}
          automation={automation}
          workspace={shown.workspace}
          managers={shown.managers}
          now={shown.now}
          narrow={shown.narrow}
          onOpen={() => shown.onOpen(automation)}
          onToggle={(enabled) => shown.onToggle(automation, enabled)}
          onTakeOver={() => shown.onTakeOver(automation)}
          onDelete={() => shown.onDelete(automation)}
        />
      ))}
    </>
  );
}

function AutomationList({
  groups,
  finished,
  ...shown
}: AutomationRowsShown & {
  groups: readonly AutomationGroup[];
  finished: readonly AutomationSummary[];
}): React.JSX.Element {
  const coarse = useCoarsePointer();
  const staged = useQuery({ ...appStateQuery, select: selectFixtureStaged }).data === true;

  const folds = useDeviceFold(
    VIEW_CHOICE_KEY.AUTOMATIONS_FOLDED,
    KEPT_FOLDS,
    FOLDED_AT_FIRST,
    staged,
  );

  const fold = (group: AutomationListGroup) => ({
    folded: folds.value.includes(group),
    onToggle: () => {
      const asked = !folds.value.includes(group);
      folds.change((standing) => automationFoldsWith(standing, group, asked));
    },
  });

  return (
    <>
      {shown.narrow || (groups.length === 0 && finished.length === 0) ? null : (
        <AutomationListHeads managers={shown.managers !== undefined} more={!coarse} />
      )}
      {groups.map((group) => {
        const mine = group.automations.some((automation) => automation.mine === true);
        const allMine = group.automations.every((automation) => automation.mine === true);
        const name = automationOwnerName(group.owner, shown.workspace?.name, allMine);

        return (
          <AutomationGroupList
            key={group.owner}
            name={name}
            nameMasked={group.owner === AUTOMATION_SCOPE.WORKSPACE}
            headed
            glyph={
              <OwnerMark
                owner={group.owner}
                workspace={shown.workspace}
                mine={mine}
                size={OWNER_MARK_SIZE.INLINE}
              />
            }
            fold={fold(group.owner)}
            count={group.automations.length}
            phone={shown.narrow}
          >
            <AutomationGroupRows automations={group.automations} shown={shown} />
          </AutomationGroupList>
        );
      })}
      {finished.length === 0 ? null : (
        <AutomationGroupList
          name={AUTOMATION_FINISHED}
          nameMasked={false}
          headed
          glyph={<HistoryIcon />}
          fold={fold(AUTOMATION_LIST_GROUP.FINISHED)}
          count={finished.length}
          phone={shown.narrow}
        >
          <AutomationGroupRows automations={finished} shown={shown} />
        </AutomationGroupList>
      )}
    </>
  );
}

function listState(
  workspacesUnread: boolean,
  read: ReturnType<typeof useAutomations>["read"],
): CollectionState {
  if (workspacesUnread) return COLLECTION_STATE.ERROR;

  if (read === undefined) return COLLECTION_STATE.LOADING;

  return "failure" in read ? COLLECTION_STATE.ERROR : COLLECTION_STATE.READY;
}

function useRowDeletion(
  listed: readonly AutomationSummary[],
  workspaceId: string | undefined,
  onDeleted: (automationId: string) => void,
) {
  const [asking, setAsking] = useState<AutomationSummary | undefined>(undefined);

  const asked =
    asking !== undefined && listed.some((each) => each.id === asking.id) ? asking : undefined;

  const confirm = useAutomationDeletion(asked?.id, workspaceId, onDeleted);
  const { ask: askConfirm } = confirm;

  const ask = useCallback(
    (automation: AutomationSummary) => {
      setAsking(automation);
      askConfirm();
    },
    [askConfirm],
  );

  return { asked, confirm, ask };
}

function AutomationsHead({
  tasks,
  room,
  phoneStart,
  ordering,
}: {
  tasks: TasksControl;
  room: ShellRoom;
  phoneStart: React.ReactNode;
  ordering?: AutomationsOrdering | undefined;
}): React.JSX.Element {
  const door = useAutomationsDoor(tasks);
  const optionsAsk = useMenuAsk();
  const workspace = tasks.workspace;
  const openNew = () => door.open({ kind: AUTOMATIONS_PAGE.NEW });
  const drafts = useDraftWriter();

  const chief = useChiefOfStaff(workspace?.id, tasks.me, tasks.signedIn, tasks.agentsCarried).agent;

  // Note that Create with an agent asks the reader's Chief of Staff, its box laid with the ask's opening words after any already written and focused, and sends nothing.
  const askChief =
    chief === undefined
      ? undefined
      : () => {
          // Note that a second press leaves the words it already laid, so they are never doubled.
          drafts.update({ kind: DRAFT_PLACE.AGENT, taskId: null, agentId: chief.id }, (was) =>
            was.text.trimEnd().endsWith(ASK_CHIEF_FOR_AUTOMATION.trimEnd())
              ? was
              : { ...was, text: suggestedWords(was.text, ASK_CHIEF_FOR_AUTOMATION) },
          );
          tasks.placeLeave.arrive(() => tasks.agentView.onOpen(chief.id), askChiefComposer);
        };

  const narrow = room === SHELL_ROOM.NARROW;

  const options =
    ordering === undefined ? null : (
      <ViewOptions
        shown={tasks.shown}
        asked={narrow ? { ask: optionsAsk.ask } : undefined}
        groups={() => orderEntries(ordering)}
      />
    );

  return narrow ? (
    <>
      <PhoneHead
        place="automations"
        start={phoneStart}
        title={AUTOMATIONS}
        titleReplayUnmasked
        end={
          <PlaceMore
            thing="Automation list"
            shown={tasks.shown}
            replayUnmasked
            groups={(opener) => [
              [
                {
                  label: NEW_AUTOMATION,
                  icon: <PlusIcon />,
                  disabled: workspace === undefined,
                  onSelect: openNew,
                },
                {
                  label: CREATE_WITH_AGENT,
                  icon: <EntityGlyph kind={ENTITY_KIND.AGENT} />,
                  disabled: askChief === undefined,
                  onSelect: () => askChief?.(),
                },
              ],
              ...(ordering === undefined
                ? []
                : [
                    [
                      {
                        label: VIEW_OPTIONS,
                        icon: <SlidersHorizontalIcon />,
                        opens: true,
                        onSelect: () => optionsAsk.onAsk(opener),
                      },
                    ],
                  ]),
              ...phoneFindGroups(),
            ]}
          />
        }
      />
      {options}
    </>
  ) : (
    <AutomationsToolbar>
      {options}
      <Tooltip label={workspace === undefined ? NO_WORKSPACE_HINT : undefined}>
        <Button
          variant={BUTTON_VARIANT.PRIMARY}
          disabled={askChief === undefined}
          focusableWhenDisabled
          onClick={askChief}
        >
          {CREATE_WITH_AGENT}
        </Button>
      </Tooltip>
      <Tooltip label={workspace === undefined ? NO_WORKSPACE_HINT : undefined}>
        <Button
          variant={BUTTON_VARIANT.OUTLINE}
          icon={<PlusIcon />}
          disabled={workspace === undefined}
          focusableWhenDisabled
          onClick={openNew}
        >
          New automation
        </Button>
      </Tooltip>
    </AutomationsToolbar>
  );
}

const SUGGESTIONS: readonly {
  readonly preset: AutomationPresetName;
  readonly glyph: React.ReactNode;
  readonly experiment?: Experiment;
  readonly integration?: TriggerProvider;
}[] = [
  {
    preset: AUTOMATION_PRESET.MEMORY_DIGEST,
    glyph: <GLYPH.MEMORY />,
  },
  {
    preset: AUTOMATION_PRESET.RED_MAIN_TRIAGE,
    glyph: <GLYPH.CHECKS />,
  },
  {
    preset: AUTOMATION_PRESET.SENTRY_ALERT_INVESTIGATION,
    glyph: <ProviderMark provider={INTEGRATION_PROVIDER.SENTRY} />,
    integration: TRIGGER_PROVIDER.SENTRY,
  },
];

function useOfferedPresets(workspaceId: string | undefined): readonly AutomationPresetName[] {
  const experiments = useExperimentsIn(workspaceId);

  return SUGGESTIONS.flatMap(({ experiment, preset }) =>
    experiment === undefined || experimentOn(experiments, experiment) ? [preset] : [],
  );
}

interface SuggestionStanding {
  readonly needs?: SuggestionNeeds;
  readonly asks?: boolean;
}

function sentryNeeds(
  sentry: SentryOffer,
  workspace: Workspace | undefined,
): SuggestionStanding | undefined {
  const read = sentry.read;

  if (read === undefined || !read.configured) return undefined;

  if (read.installations.length > 0) return {};
  const manages = workspace !== undefined && managesWorkspace(workspace);
  const mark = <ProviderMark provider={INTEGRATION_PROVIDER.SENTRY} />;

  return manages
    ? { needs: { mark, words: AUTOMATION_SUGGESTION_WORDS.CONNECT_SENTRY } }
    : { needs: { mark, words: AUTOMATION_SUGGESTION_WORDS.ASK_SENTRY }, asks: true };
}

function SuggestedAutomations({
  tasks,
  listed,
}: {
  tasks: TasksControl;
  listed: readonly AutomationSummary[];
}): React.JSX.Element | null {
  const door = useAutomationsDoor(tasks);
  const workspace = tasks.workspace;
  const offered = useOfferedPresets(workspace?.id);
  const sentry = useWorkspaceSentry(workspace?.id);

  const taken = new Set(
    listed.flatMap((automation) =>
      automation.mine === true || automation.scope === AUTOMATION_SCOPE.WORKSPACE
        ? [automation.preset]
        : [],
    ),
  );

  const cards = SUGGESTIONS.flatMap(({ preset, glyph, integration }) => {
    if (!offered.includes(preset) || taken.has(preset)) return [];

    const standing: SuggestionStanding | undefined =
      integration === undefined ? {} : sentryNeeds(sentry, workspace);

    if (standing === undefined) return [];
    const filled = automationPreset(preset);

    const press = () => {
      if (standing.needs !== undefined) sentry.onInstall();
      door.open({ kind: AUTOMATIONS_PAGE.NEW, preset });
    };

    return [
      <SuggestionCard
        key={preset}
        glyph={glyph}
        name={filled.name}
        detail={filled.description}
        needs={standing.needs}
        disabled={workspace === undefined || standing.asks === true}
        onPress={press}
      />,
    ];
  });

  if (cards.length === 0) return null;

  return (
    <div className="automation-suggestions mt-page-section-gap">
      <SuggestionCards title={AUTOMATION_SUGGESTION_WORDS.SUGGESTED}>{cards}</SuggestionCards>
    </div>
  );
}

export function AutomationRows({
  listed,
  order,
  workspace,
  managers,
  narrow,
  automations,
  onOpen,
  onDeleted,
}: {
  listed: readonly AutomationSummary[];
  order: AutomationsOrder;
  workspace: Workspace | undefined;
  managers?: readonly ListedAgent[] | undefined;
  narrow: boolean;
  automations: Pick<ReturnType<typeof useAutomations>, "toggle" | "change">;
  onOpen: (automation: AutomationSummary) => void;
  onDeleted: (automationId: string) => void;
}): React.JSX.Element {
  const now = useMinute();
  const { toggle, change } = automations;
  const deletion = useRowDeletion(listed, workspace?.id, onDeleted);

  return (
    <>
      <AutomationList
        groups={automationGroups(listed, order)}
        finished={finishedAutomations(listed)}
        workspace={workspace}
        managers={managers}
        now={now}
        narrow={narrow}
        onOpen={onOpen}
        onToggle={(automation, enabled) => toggle(automation.id, enabled)}
        onTakeOver={(automation) =>
          change({ automationId: automation.id, change: { takeOver: true } })
        }
        onDelete={deletion.ask}
      />
      <ConfirmDialog
        open
        confirm={deletion.confirm}
        question={automationDeleteQuestion(deletion.asked?.name)}
      />
    </>
  );
}

function ListPage({
  tasks,
  automations,
  room,
  phoneStart,
}: {
  tasks: TasksControl;
  automations: ReturnType<typeof useAutomations>;
  room: ShellRoom;
  phoneStart: React.ReactNode;
}): React.JSX.Element {
  const door = useAutomationsDoor(tasks);
  const workspace = tasks.workspace;
  const workspacesRead = useWorkspacesRead();
  const { read, reload } = automations;
  const listed = read !== undefined && "automations" in read ? read.automations : [];

  const { value: order, choose: onOrder } = useAccountChoice(
    VIEW_CHOICE_KEY.AUTOMATIONS_ORDER,
    null,
    DEFAULT_AUTOMATIONS_ORDER,
    useAppStateSlice(selectFixtureStaged) === true,
    useKeptLeaving(KEPT_ORDER),
  );

  const { managers = NO_MANAGERS } = useWorkspaceManagers(
    workspace?.id,
    tasks.signedIn,
    tasks.agentsCarried,
  );

  const workspacesUnread = workspace === undefined && workspacesRead.failed;

  return (
    <ReplayUnmask>
      <CollectionPage
        frame={PAGE_FRAME.TOOLBAR}
        label="Automations"
        toolbar={
          <AutomationsHead
            tasks={tasks}
            room={room}
            phoneStart={phoneStart}
            ordering={{ order, onOrder }}
          />
        }
        filters={<AutomationsTabs tasks={tasks} />}
        intro={<PageIntro intro={INTRO.AUTOMATIONS} />}
        state={listState(workspacesUnread, read)}
        loadingLabel={READING_AUTOMATIONS}
        skeleton={<AutomationListSkeleton narrow={room === SHELL_ROOM.NARROW} />}
        error={
          workspacesUnread ? (
            <ErrorState
              failure={unreadShown(FAILURE_SURFACE.WORKSPACES_READ)}
              onRetry={workspacesRead.onRetry}
              placement={ERROR_STATE_PLACEMENT.CENTERED}
            >
              {WORKSPACES_UNREAD_LINE}
            </ErrorState>
          ) : (
            <ErrorState
              failure={unreadShown(FAILURE_SURFACE.AUTOMATIONS_READ)}
              onRetry={reload}
              placement={ERROR_STATE_PLACEMENT.CENTERED}
            >
              {UNREAD_LINE}
            </ErrorState>
          )
        }
      >
        {listed.length === 0 ? (
          <div className="automations-empty flex min-h-0 flex-1 flex-col before:flex-2 before:content-[''] after:flex-3 after:content-[''] [&>.ui-empty-state]:flex-none">
            <EmptyState icon={<ZapIcon />}>No automations yet.</EmptyState>
            <SuggestedAutomations tasks={tasks} listed={listed} />
          </div>
        ) : null}
        <AutomationRows
          listed={listed}
          order={order}
          workspace={workspace}
          managers={managers}
          narrow={room === SHELL_ROOM.NARROW}
          automations={automations}
          onOpen={(automation) =>
            door.open({ kind: AUTOMATIONS_PAGE.EDIT, automationId: automation.id })
          }
          onDeleted={(automationId) =>
            door.open({ kind: AUTOMATIONS_PAGE.LIST, deleted: automationId })
          }
        />
        {listed.length === 0 ? null : <SuggestedAutomations tasks={tasks} listed={listed} />}
      </CollectionPage>
    </ReplayUnmask>
  );
}

type AutomationsTabKind = typeof AUTOMATIONS_PAGE.LIST | typeof AUTOMATIONS_PAGE.RUNS;

function AutomationsTabs({
  tasks,
  children,
}: {
  tasks: TasksControl;
  children?: React.ReactNode;
}): React.JSX.Element {
  const door = useAutomationsDoor(tasks);
  const standing = useAutomationsPlace();
  const { read } = useWorkspaceRuns(tasks.workspace?.id);

  const tab =
    standing.place.kind === AUTOMATIONS_PAGE.RUNS ? AUTOMATIONS_PAGE.RUNS : AUTOMATIONS_PAGE.LIST;

  const tabs = [
    { value: AUTOMATIONS_PAGE.LIST, label: AUTOMATIONS },
    {
      value: AUTOMATIONS_PAGE.RUNS,
      label: AUTOMATIONS_TAB_WORDS[AUTOMATIONS_TAB.RUNS],
      count: runsCount(runningRuns(read), STATUS_TONE.WORKING),
    },
  ] as const;

  return (
    <Inline gap={GAP.SECTION}>
      <ChoiceBar<AutomationsTabKind>
        label={AUTOMATIONS_TABS_HEARD.TABS}
        items={tabs}
        value={tab}
        look={CHOICE_BAR_LOOK.SEGMENTED}
        onChange={(kind) => door.open({ kind })}
      />
      {children}
    </Inline>
  );
}

function runsState(workspacesUnread: boolean, read: WorkspaceRunsRead): CollectionState {
  if (workspacesUnread) return COLLECTION_STATE.ERROR;

  if (read === undefined) return COLLECTION_STATE.LOADING;

  return "failed" in read ? COLLECTION_STATE.ERROR : COLLECTION_STATE.READY;
}

function RunsPage({
  tasks,
  automations,
  room,
  phoneStart,
}: {
  tasks: TasksControl;
  automations: ReturnType<typeof useAutomations>;
  room: ShellRoom;
  phoneStart: React.ReactNode;
}): React.JSX.Element {
  const collections = useTaskListCollections();
  const door = useAutomationsDoor(tasks);
  const now = useMinute();
  const workspace = tasks.workspace;
  const { read, reload } = useWorkspaceRuns(workspace?.id);
  const older = useWorkspaceOlderRuns(workspace?.id, read);
  const workspacesRead = useWorkspacesRead();
  const [shown, setShown] = useState<RunsShown>(RUNS_SHOWN.ALL);

  const listed =
    automations.read !== undefined && "automations" in automations.read
      ? automations.read.automations
      : [];

  const mine = (automationId: string) =>
    listed.find((automation) => automation.id === automationId)?.mine !== false;

  const workspacesUnread = workspace === undefined && workspacesRead.failed;
  const runs = read !== undefined && "runs" in read ? read.runs : NO_RUNS;

  const newAbove = useMemo(
    () => ({ keys: shownRuns(runs, shown).map((run) => run.id), narrowing: shown }),
    [runs, shown],
  );

  return (
    <ReplayUnmask>
      <CollectionPage
        frame={PAGE_FRAME.TOOLBAR}
        newAbove={newAbove}
        label={AUTOMATIONS}
        toolbar={<AutomationsHead tasks={tasks} room={room} phoneStart={phoneStart} />}
        filters={
          <AutomationsTabs tasks={tasks}>
            <ChoiceBar<RunsShown>
              label={AUTOMATIONS_TABS_HEARD.RUNS_SHOWN}
              items={runsShownChoices(read !== undefined && "runs" in read ? read.runs : [])}
              value={shown}
              look={CHOICE_BAR_LOOK.SEGMENTED}
              onChange={setShown}
            />
          </AutomationsTabs>
        }
        state={runsState(workspacesUnread, read)}
        loadingLabel={READING_RUNS}
        skeleton={<RunsSkeleton />}
        error={
          workspacesUnread ? (
            <ErrorState
              failure={unreadShown(FAILURE_SURFACE.WORKSPACES_READ)}
              onRetry={workspacesRead.onRetry}
              placement={ERROR_STATE_PLACEMENT.CENTERED}
            >
              {WORKSPACES_UNREAD_LINE}
            </ErrorState>
          ) : (
            <ErrorState
              failure={unreadShown(FAILURE_SURFACE.AUTOMATION_RUNS_READ)}
              onRetry={reload}
              placement={ERROR_STATE_PLACEMENT.CENTERED}
            >
              {RUNS_UNREAD_LINE}
            </ErrorState>
          )
        }
      >
        {read !== undefined && "runs" in read ? (
          <WorkspaceRuns
            runs={read.runs}
            older={older}
            shown={shown}
            mine={mine}
            now={now}
            onOpenAgent={(agentId) => openRunAgent(tasks, collections, agentId)}
            onOpenAutomation={(automationId) =>
              door.open({ kind: AUTOMATIONS_PAGE.EDIT, automationId })
            }
          />
        ) : null}
      </CollectionPage>
    </ReplayUnmask>
  );
}

const AUTOMATIONS_PLACE = "Automations";
const AUTOMATIONS_PLACE_NAME = "automations";

function backBar(onBack: () => void, phone: boolean): ToolbarProps {
  const back = (
    <BackButton label={AUTOMATIONS_PLACE} place={AUTOMATIONS_PLACE_NAME} onBack={onBack} />
  );

  if (phone) return phoneBar({ place: "automation", start: back, end: null });

  return { lead: back, start: TOOLBAR_INSET.COLUMN };
}

function AutomationAbsentPage({
  onBack,
  phone,
  children,
}: {
  onBack: () => void;
  phone: boolean;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <ReplayUnmask>
      <DetailPage
        frame={PAGE_FRAME.TOOLBAR}
        label="Automation"
        toolbar={<Toolbar {...backBar(onBack, phone)} />}
      >
        {children}
      </DetailPage>
    </ReplayUnmask>
  );
}

function UnreadPage({
  line,
  onBack,
  onRetry,
  phone,
}: {
  line: string;
  onBack: () => void;
  onRetry: () => void;
  phone: boolean;
}): React.JSX.Element {
  return (
    <AutomationAbsentPage onBack={onBack} phone={phone}>
      <ErrorState
        failure={unreadShown(FAILURE_SURFACE.AUTOMATION_READ)}
        onRetry={onRetry}
        placement={ERROR_STATE_PLACEMENT.CENTERED}
      >
        {line}
      </ErrorState>
    </AutomationAbsentPage>
  );
}

function GonePage({ onBack, phone }: { onBack: () => void; phone: boolean }): React.JSX.Element {
  return (
    <ReplayUnmask>
      <NotFound replayUnmasked thing={NOT_FOUND_THING.AUTOMATION} bar={backBar(onBack, phone)} />
    </ReplayUnmask>
  );
}

function ReadingPage({
  onBack,
  room,
  offersOwner,
}: {
  onBack: () => void;
  room: ShellRoom;
  offersOwner: boolean;
}): React.JSX.Element {
  return <AutomationPageSkeleton room={room} offersOwner={offersOwner} onBack={onBack} />;
}

export function AutomationsPage({
  tasks,
  room,
  phoneStart = null,
}: {
  tasks: TasksControl;
  room: ShellRoom;
  phoneStart?: React.ReactNode;
}): React.JSX.Element {
  return (
    <LinkWorkspaceProvider value={tasks.workspace?.slug ?? tasks.workspace?.id}>
      <MemberDirectory workspace={tasks.workspace} readerId={tasks.me}>
        <AutomationsPages tasks={tasks} room={room} phoneStart={phoneStart} />
      </MemberDirectory>
    </LinkWorkspaceProvider>
  );
}

const SENTRY_UNREAD: SentryOffer = {
  read: undefined,
  failed: false,
  onRetry: () => undefined,
  installing: false,
  refusal: undefined,
  onInstall: () => undefined,
};

function useWorkspaceSentry(workspaceId: string | undefined): SentryOffer {
  const installSentry = useMutation(actMutation(ACT_KIND.WORKSPACE_SENTRY_INSTALL));
  const integrations = useQuery(workspaceIntegrationsQuery(workspaceId));
  const { mutate: retryIntegrations } = useMutation(workspaceIntegrationsRetryMutation());
  const read = integrations.data?.sentry;
  const failed = read === undefined && integrations.isError;
  const installing = installSentry.isPending;
  const refusal = installSentry.error?.message;

  const retry = () => {
    if (workspaceId !== undefined) retryIntegrations({ workspaceId });
  };

  const onInstall = () => {
    if (installing || workspaceId === undefined) return;
    installSentry.mutate({ workspaceId });
  };

  return { read, failed, onRetry: retry, installing, refusal, onInstall };
}

function useWorkspaceSlackBot(workspaceId: string): boolean | undefined {
  const slack = useQuery(workspaceIntegrationsQuery(workspaceId)).data?.slack;

  return slack === undefined ? undefined : slack.team !== undefined;
}

function WorkspaceEditor({
  workspaceId,
  editor,
}: {
  workspaceId: string;
  editor: (sentry: SentryOffer, slackBot: boolean | undefined) => React.JSX.Element;
}): React.JSX.Element {
  return editor(useWorkspaceSentry(workspaceId), useWorkspaceSlackBot(workspaceId));
}

function AutomationsPages({
  tasks,
  room,
  phoneStart,
}: {
  tasks: TasksControl;
  room: ShellRoom;
  phoneStart: React.ReactNode;
}): React.JSX.Element {
  const collections = useTaskListCollections();
  const door = useAutomationsDoor(tasks);
  const standing = useAutomationsPlace();
  const workspace = tasks.workspace;
  const automations = useAutomations(workspace?.id);
  const workspacesRead = useWorkspacesRead();
  const offered = useOfferedPresets(workspace?.id);
  const [made, setMade] = useState<string | undefined>(undefined);

  const [newTarget, setNewTarget] = useState<string | undefined>(
    standing.place.kind === AUTOMATIONS_PAGE.NEW ? standing.place.target : undefined,
  );

  const back = door.back;
  const crumbBack = room === SHELL_ROOM.NARROW ? door.back : () => door.open();
  const { place } = standing;

  if (place.kind === AUTOMATIONS_PAGE.LIST) {
    return <ListPage tasks={tasks} automations={automations} room={room} phoneStart={phoneStart} />;
  }

  if (place.kind === AUTOMATIONS_PAGE.RUNS) {
    return <RunsPage tasks={tasks} automations={automations} room={room} phoneStart={phoneStart} />;
  }

  const { read, reload } = automations;

  if (workspace === undefined && workspacesRead.failed) {
    return (
      <UnreadPage
        line={WORKSPACES_UNREAD_LINE}
        onBack={back}
        onRetry={workspacesRead.onRetry}
        phone={room === SHELL_ROOM.NARROW}
      />
    );
  }

  if (read !== undefined && "failure" in read) {
    return (
      <UnreadPage
        line={UNREAD_LINE}
        onBack={back}
        onRetry={reload}
        phone={room === SHELL_ROOM.NARROW}
      />
    );
  }

  const listedAutomations = read === undefined ? [] : read.automations;

  const opened =
    place.kind === AUTOMATIONS_PAGE.EDIT
      ? listedAutomations.find((automation) => automation.id === place.automationId)
      : undefined;

  const offersOwner = workspace !== undefined && tasks.workspaces[0]?.id !== workspace.id;

  if (place.kind === AUTOMATIONS_PAGE.EDIT && opened === undefined) {
    return read === undefined ? (
      <ReadingPage onBack={crumbBack} room={room} offersOwner={offersOwner} />
    ) : (
      <GonePage onBack={back} phone={room === SHELL_ROOM.NARROW} />
    );
  }

  const editing = opened === undefined || opened.id === made ? AUTOMATIONS_PAGE.NEW : opened.id;

  const preset =
    place.kind === AUTOMATIONS_PAGE.NEW &&
    place.preset !== undefined &&
    offered.includes(place.preset)
      ? place.preset
      : undefined;

  const asked = place.kind === AUTOMATIONS_PAGE.NEW ? place.target : newTarget;

  if (asked !== newTarget) setNewTarget(asked);
  const target = editing === AUTOMATIONS_PAGE.NEW ? asked : undefined;

  const editor = (sentry: SentryOffer, slackBot: boolean | undefined) => (
    <Fragment key={target}>
      <AutomationEditor
        key={editing}
        automation={opened}
        preset={preset}
        target={target}
        workspace={workspace}
        offersOwner={offersOwner}
        repositories={tasks.newTask.repositoriesIn(workspace?.id)}
        writes={automations}
        onBack={crumbBack}
        onOpenAgent={(agentId) => openRunAgent(tasks, collections, agentId)}
        linked={place.kind === AUTOMATIONS_PAGE.EDIT ? place : undefined}
        placeLeave={tasks.placeLeave}
        room={room}
        runsShown={standing.runs}
        onRuns={tasks.onAutomationRuns}
        sentry={sentry}
        slackBot={slackBot}
        onDeleted={(automationId) =>
          door.open({ kind: AUTOMATIONS_PAGE.LIST, deleted: automationId })
        }
        onCreated={(automationId) => {
          setMade(automationId);
          door.open({ kind: AUTOMATIONS_PAGE.EDIT, automationId, created: true });
        }}
      />
    </Fragment>
  );

  return (
    <Fragment key={workspace?.id}>
      {workspace === undefined ? (
        editor(SENTRY_UNREAD, undefined)
      ) : (
        <WorkspaceEditor workspaceId={workspace.id} editor={editor} />
      )}
    </Fragment>
  );
}
