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
import { TRIGGER_PROVIDER, type TriggerProvider } from "@repo/features/trigger-catalog";
import { VIEW_CHOICE_KEY } from "@repo/features/view-choice-wire";
import { managesWorkspace } from "@repo/features/workspace-role";
import { WORKSPACE_ROLE, type Workspace } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import { EXPERIMENT, type Experiment, experimentOn, INTRO } from "@repo/settings";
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
import { useOpenPlace } from "../tasks/use-open-link.js";
import type { TasksControl } from "../tasks/use-tasks-tab.js";
import { useWorkspaceManagers } from "../tasks/workspace-managers.js";
import { useToast } from "../toast.js";
import { appStateQuery, selectFixtureStaged, useAppStateSlice } from "../use-app-state.js";
import { keptKey, useKeptLeaving } from "../use-kept.js";
import { useAccountChoice, useDeviceFold } from "../view-choices.js";
import { useExperimentsIn, useWorkspaceExperiment } from "../workspace-experiments.js";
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
import { useWorkspaceRuns, type WorkspaceRunsRead } from "./use-automation-runs.js";
import {
  type AutomationWriteAnswer,
  useAutomationDeletion,
  useAutomations,
} from "./use-automations.js";
import { resetViewAction, VIEW_OPTIONS, ViewOptions } from "./view-options.js";

/**
 * automations-page.tsx -- the window's Automations page: the listed workspace's automations, each with its owner beyond doubt, when it runs next, how its newest run went, and its switch.
 *
 * It stands in the task's place beside the sidebar, as the Inbox does, and
 * its sidebar row is marked while it does. Who owns an automation is the
 * one thing the list must never leave in doubt, so the workspace's
 * automations stand first and the account's personal ones after, under a
 * heading each where both stand, and every row names its owner besides, a
 * building for the workspace and a lock for Only you. A row's glyph wears
 * where its newest run stands, a failure keeps its mark at the row's end,
 * and an automation turned off reads "Off" where its next run would.
 * View options orders each owner's automations, by when each was made or
 * last changed, its name, its latest run, or its next, the newest made first until the
 * reader chooses, and keeps the choice on this Mac, as the Tasks page keeps
 * its view; the owners' groups and Finished stand whatever the order.
 * Under the list, or under the line saying there is none yet, stand the
 * suggested automations: a press opens a new automation's page filled in
 * from the suggestion's preset (`@repo/features/automation-presets`), to
 * look over and Create. A suggestion behind an experiment, as Memory digest
 * stands behind the workspace's Memory, is offered only while it is on, and
 * one the reader already made, or the workspace already holds, is offered
 * no more.
 * Beside New automation, Create with an agent opens New task's own card for
 * the agent that makes one: what to automate in the member's own words, the
 * repository and the model, then Start agent, a new task's agent handed the
 * brief to make it (`new-task-composer.tsx`).
 */

/** No Manager read yet, or none listed, the same array every render. */
const NO_MANAGERS: readonly ListedAgent[] = [];

/** No runs read yet, the same array every render. */
const NO_RUNS: readonly AutomationWorkspaceRun[] = [];

/** What a phone's row's menu says before its Manager's name, opening the Manager's page. */
const OPEN_MANAGER = "Open";

/** What a finished one-time automation's row says before when it ran. */
const RAN_WORD = "Ran";

/** What an automation's row is, which names its ⋯ and its menu. */
const ROW_THING = "Automation";

/** What the list is called, and a phone's way back from an automation's page names it. */
const AUTOMATIONS = "Automations";

/** What the list's acts are called, on their buttons and a phone's ⋯ alike. */
const NEW_AUTOMATION = "New automation";
const CREATE_WITH_AGENT = CREATE_WITH_AGENT_WORDS.TITLE;

/** What the list says where it could not be read. */
const UNREAD_LINE = "The automations could not be read.";

/** Which of the list's groups stand folded until the reader folds or opens one: Finished alone. */
const FOLDED_AT_FIRST: readonly AutomationListGroup[] = [AUTOMATION_LIST_GROUP.FINISHED];

/** Where this device keeps which of the list's groups stand folded. */
const KEPT_FOLDS = keptKey(
  "app.automationsFolded",
  Schema.fromJsonString(Schema.Array(Schema.Literals(Object.values(AUTOMATION_LIST_GROUP)))),
);

/** What the Runs tab says where its runs could not be read, and while they are first read. */
const RUNS_UNREAD_LINE = "The runs could not be read.";
const READING_RUNS = "Reading the runs…";

/** What the pages say where no workspace is listed because the workspaces could not be read. */
const WORKSPACES_UNREAD_LINE = "The workspaces could not be read.";

/** Why the bar's two acts are unavailable while no workspace is chosen. */
const NO_WORKSPACE_HINT = "Choose a workspace first";

/** Each order's glyph on View options' Order by, the Tasks page's own where it orders alike. */
const ORDER_ICON = {
  [AUTOMATIONS_ORDER.CREATED]: <CalendarPlusIcon />,
  [AUTOMATIONS_ORDER.UPDATED]: <ClockIcon />,
  [AUTOMATIONS_ORDER.NAME]: <ArrowDownAZIcon />,
  [AUTOMATIONS_ORDER.LAST_RUN]: <HistoryIcon />,
  [AUTOMATIONS_ORDER.NEXT_RUN]: <CalendarClockIcon />,
} as const satisfies Record<AutomationsOrder, React.JSX.Element>;

/** Where an earlier build kept the list's order on this Mac, moved up to the account once. */
const KEPT_ORDER = keptKey(
  "app.automationsOrder",
  Schema.fromJsonString(Schema.Literals(Object.values(AUTOMATIONS_ORDER))),
);

/** How the list is ordered, and the door that orders it another way: the List tab's own. */
interface AutomationsOrdering {
  readonly order: AutomationsOrder;
  readonly onOrder: (order: AutomationsOrder) => void;
}

/** View options' menu: Order by, its choice checked, and Reset view. */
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

/** Who owns an automation, as its row's column says it: the workspace's photo and its name, or the maker's picture and Only you, its name whole on hover where the column cuts it short. */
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

/**
 * Who made an automation, as its row's column says it: their face and their
 * name, or You, its owner and their whole name on hover where the column cuts
 * it short. One whose maker the members do not name says its owner instead
 * (`OwnerCell`), as the column did before it named makers.
 */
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

/** The Manager an automation's runs land on, as its row draws it: its face and its name, its whole name on hover where the column cuts it short. */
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

/**
 * Run now from a row of the list, dimmed while one is out: the run it makes
 * is pushed to the row as it lands, and a refusal is said in a toast, since
 * the row has no line of its own to say it in, as the editor does.
 */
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

/** The roles that take over an automation whose creator left the workspace. */
const TAKING_ROLES: ReadonlySet<string> = new Set([WORKSPACE_ROLE.OWNER, WORKSPACE_ROLE.ADMIN]);

/**
 * Take over from a row's menu, offered an owner or an admin of the
 * workspace where the automation's creator left it: the automation becomes
 * the reader's, off until they turn it on, and a refusal is said in a toast,
 * as Run now's is.
 */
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

/** What a row is handed, in either room. */
interface AutomationRowProps {
  automation: AutomationSummary;
  workspace: Workspace | undefined;
  /** The workspace's Managers, whose face and name a row draws where its runs land on one; none where the list names no Manager, as a Manager's own Settings lists its automations. */
  managers: readonly ListedAgent[] | undefined;
  now: number;
  onOpen: () => void;
  onToggle: (enabled: boolean) => Promise<AutomationWriteAnswer>;
  /** Makes it the reader's, where its creator left. */
  onTakeOver: () => Promise<AutomationWriteAnswer>;
  /** Asks whether to delete it. */
  onDelete: () => void;
}

/**
 * One automation's row: its tile, the glyph of what fires it wearing where its newest run
 * stands, its name over what fires it, the Manager its runs land on, who made it, when it runs next with a
 * failure's mark before it, and its switch, hanging the automation's card. The Manager, the maker, and the next run each keep a column of their
 * own, so they line up down the list whatever each row says. Everything but the switch is one press
 * that opens its page, as a sidebar task's row is, so the row opens wherever
 * it is pressed and the switch beside the press only switches. Its ⋯,
 * right-click, long press and menu key offer Copy link, then Delete in red,
 * which asks first, and
 * hands focus back to its press as the menu closes; a right-click on the switch is the switch's own and opens
 * nothing. A narrow room, a phone's, draws it as the iOS app's row
 * (`PhoneAutomationRow`).
 */
function AutomationRow({
  narrow,
  ...row
}: AutomationRowProps & { narrow: boolean }): React.JSX.Element {
  return narrow ? <PhoneAutomationRow {...row} /> : <WideAutomationRow {...row} />;
}

/** A wide room's row: its tile, its name over what fires it, its maker's and its next run's columns, and its switch. */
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

  // Note that the glyph is the row's decoration, so its working word is said in the row's words instead.
  const working = state === GLYPH_STATE.WORKING ? glyphStateWords(state, false) : undefined;
  // Note that a one-time automation that ran says what its run started in place of what fires it, since nothing will fire it again.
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
        // Note that the Manager's column presses to its page, so the columns stand beside the row's press, a press on them elsewhere still opening the automation.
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
        // Note that a one-time automation that ran offers no switch, since turning it on runs nothing, and keeps the switch's room so its columns stand over the others'.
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

/** A wide row's Manager column: the Manager's face and name, hanging its card and opening its page on a press, empty for one that hands its runs to none, and no column where the list names none. */
function managerColumn(
  automation: AutomationSummary,
  managers: readonly ListedAgent[] | undefined,
): React.ReactNode {
  if (managers === undefined) return undefined;
  const manager = automationManager(automation, managers);

  if (manager === undefined) return null;
  const name = agentName(manager);

  // Note that the Manager is named as an agent is wherever it speaks: its face, its card while the pointer rests on it, and its page on a press.
  return (
    <ReplayMask>
      <SendingAgent actor={agentActor(manager, name)} agentId={manager.id} />
    </ReplayMask>
  );
}

/** The mark a phone's row leads with: its newest run's while that works or failed, else the mark of what fires it (`FiringGlyph`). */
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

/**
 * A narrow room's row, a phone's, as the iOS app's list draws it: the mark of
 * what fires it, which its newest run's mark takes the place of while that
 * works or failed; its name; when it runs next and what fires it, or "Off"
 * and what fires it; the Manager its runs land on, where one is, and how its newest run went; and at its end when that run
 * fired and a chevron, faded while it is off. It draws no switch: its menu,
 * a long press or its ⋯, opens its Manager's page first where its runs land
 * on one, turns it on or off beside Run now, then Copy link, Take over where
 * it may, and Delete.
 */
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

  // Note that the Manager stands inside the row's press on a phone, so its page opens from the row's menu, as the iOS app's long press opens it.
  const openManager =
    manager === undefined || openPlace === undefined
      ? undefined
      : {
          label: `${OPEN_MANAGER} ${agentName(manager)}`,
          icon: (
            <ActorMark actor={agentActor(manager, agentName(manager))} size={ACTOR_SIZE.INLINE} />
          ),
          onSelect: () => openPlace({ kind: LINK_DESTINATION.AGENT, agentId: manager.id }),
          // Note that the Manager's name is a person's words, masked in a screen recording though the menu's own words are not.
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
        // Note that a run at work says so by its mark, so it is timed only once it settled.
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

/** What every row of the list is handed: the room it stands in, and the presses on it. */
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

/** One owner's rows. */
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

/**
 * The list, under the heads of its columns in a wide room: each owner's
 * automations, the workspace's first, then the one-time automations that
 * ran under Finished, as their history. Each group stands under the head the
 * sidebar's groups wear, led by its owner's picture, the workspace's tile or
 * the reader's own, and Finished by its glyph, and folds on a press, counting
 * its rows while folded, and at rest on a phone, as the sidebar's and the iOS
 * app's do. Which groups stand folded is kept on this device
 * (`useDeviceFold`), starting from the account's where it kept them
 * (`VIEW_CHOICE_KEY.AUTOMATIONS_FOLDED`), Finished folded until opened,
 * since nothing more of it is due; a fixture run folds and keeps nothing.
 */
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

  // Note that a press folds or opens the group as the folds stand as it is pressed, so a fold another device made since is kept.
  const fold = (group: AutomationListGroup) => ({
    folded: folds.value.includes(group),
    // Note that a press asks for the fold it saw undone, laid over the folds as they stand, so folds read after it was pressed never turn it back.
    onToggle: () => {
      const asked = !folds.value.includes(group);
      folds.change((standing) => automationFoldsWith(standing, group, asked));
    },
  });

  return (
    <>
      {/* Note that a list with no rows stands no heads, since they would head nothing under the line saying there are none yet. */}
      {shown.narrow || (groups.length === 0 && finished.length === 0) ? null : (
        <AutomationListHeads managers={shown.managers !== undefined} more={!coarse} />
      )}
      {groups.map((group) => {
        // Note that an owner or admin also reads teammates' personal automations, which stand in the reader's group, so the head is the reader's where any is theirs, while its name says Only you only where all are.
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

/** What the list's page shows: the workspaces or the list unread, the list still being read, or the list. */
function listState(
  workspacesUnread: boolean,
  read: ReturnType<typeof useAutomations>["read"],
): CollectionState {
  if (workspacesUnread) return COLLECTION_STATE.ERROR;

  if (read === undefined) return COLLECTION_STATE.LOADING;

  return "failure" in read ? COLLECTION_STATE.ERROR : COLLECTION_STATE.READY;
}

/**
 * The question a row's Delete asks, held for the list: which automation it
 * asks about, standing only while that one is still listed, so one deleted
 * elsewhere withdraws it, and the deletion itself, which the history hears
 * of (`onDeleted`) so it passes over the automation's page from then on.
 */
function useRowDeletion(
  listed: readonly AutomationSummary[],
  onDeleted: (automationId: string) => void,
) {
  const [asking, setAsking] = useState<AutomationSummary | undefined>(undefined);

  const asked =
    asking !== undefined && listed.some((each) => each.id === asking.id) ? asking : undefined;

  const confirm = useAutomationDeletion(asked?.id, onDeleted);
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

/** The Automations page's head on both its tabs: its title and its acts, New automation and Create with an agent, and on the List tab View options; on a phone, the place's own head. */
function AutomationsHead({
  tasks,
  room,
  phoneStart,
  ordering,
}: {
  tasks: TasksControl;
  room: ShellRoom;
  /** What leads a phone's head, the workspace's tile, as it leads every place's (`phone-account.tsx`). */
  phoneStart: React.ReactNode;
  /** How the List tab orders its automations, which View options offers; none on the Runs tab. */
  ordering?: AutomationsOrdering | undefined;
}): React.JSX.Element {
  const door = useAutomationsDoor(tasks);
  const optionsAsk = useMenuAsk();
  const workspace = tasks.workspace;
  const openNew = () => door.open({ kind: AUTOMATIONS_PAGE.NEW });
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
    // A phone heads the list as it heads every place (`phone-head.tsx`): the workspace's tile, the title centered, and a ⋯ holding New automation first.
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
                  disabled: workspace === undefined,
                  onSelect: tasks.newTask.onOpenForAutomation,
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
          disabled={workspace === undefined}
          focusableWhenDisabled
          onClick={tasks.newTask.onOpenForAutomation}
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

/**
 * The presets the list suggests, in its order, each by the glyph of what it
 * does, the experiment it stands behind, where it stands behind one, and the
 * integration whose events fire it, where one does. Note that one whose
 * experiment is off where the window works is suggested nowhere, and a new
 * page its address names opens blank.
 */
const SUGGESTIONS: readonly {
  readonly preset: AutomationPresetName;
  readonly glyph: React.ReactNode;
  readonly experiment?: Experiment;
  readonly integration?: TriggerProvider;
}[] = [
  {
    preset: AUTOMATION_PRESET.MEMORY_DIGEST,
    glyph: <GLYPH.MEMORY />,
    experiment: EXPERIMENT.MEMORY,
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

/** The presets suggested where the window works in `workspaceId`: each whose experiment is on there, or that has none. */
function useOfferedPresets(workspaceId: string | undefined): readonly AutomationPresetName[] {
  const experiments = useExperimentsIn(workspaceId);

  return SUGGESTIONS.flatMap(({ experiment, preset }) =>
    experiment === undefined || experimentOn(experiments, experiment) ? [preset] : [],
  );
}

/** How a suggestion stands: what it needs first, where it needs something, and whether the reader can only ask for it, so the card takes no press. */
interface SuggestionStanding {
  readonly needs?: SuggestionNeeds;
  readonly asks?: boolean;
}

/**
 * How a suggestion fired by Sentry stands while the workspace has none:
 * nothing to say once it has one, and none at all while the read is out or
 * failed, or where the deployment holds no Sentry integration, since none
 * could be connected. Otherwise its foot asks for one: Connect, which
 * starts the install in the browser, for an owner or an admin, who alone
 * install it; and for a member, whom to ask, the card taking no press.
 */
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

/**
 * The automations suggested under the list, or under the line saying there
 * is none yet, each a card whose press opens a new automation's page filled
 * in from its preset, to look over and Create; nothing where none is
 * offered. A preset is taken by an automation made from it, whatever its
 * name, that is the reader's own or the workspace's: a teammate's personal
 * one runs for that teammate alone, so the reader is still offered their
 * own, while one for the workspace serves everyone. One fired by Sentry
 * while the workspace has none asks for it at its foot (`sentryNeeds`), and
 * its press starts the install as well, so the page it opens turns into an
 * ordinary one as the install lands.
 */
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

/**
 * The automations `listed`, drawn as the list draws them: each owner's under
 * its heading, the finished ones folded last, in `order`, a row's press
 * opening the automation's page (`onOpen`), its switch, Take over and Delete
 * written through `automations`, and its Delete's question asked over the
 * rows, `onDeleted` hearing which went. The Automations page draws its list
 * with it, and a Manager's Settings the automations aimed at that Manager.
 */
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
  /** The workspace's Managers, which each row names where its runs land on one; none where the list names no Manager. */
  managers?: readonly ListedAgent[] | undefined;
  narrow: boolean;
  automations: Pick<ReturnType<typeof useAutomations>, "toggle" | "change">;
  onOpen: (automation: AutomationSummary) => void;
  onDeleted: (automationId: string) => void;
}): React.JSX.Element {
  const now = useMinute();
  const { toggle, change } = automations;
  const deletion = useRowDeletion(listed, onDeleted);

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

/** The list's page: the listed workspace's automations, a new one a press away, and the automations suggested under them. */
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

  const managersListed =
    useWorkspaceExperiment(workspace?.id, EXPERIMENT.MANAGERS) && tasks.signedIn;

  // Note that the column stands whether or not the Managers are read yet, so the rows do not move as they land.
  const { managers = NO_MANAGERS } = useWorkspaceManagers(
    workspace?.id,
    managersListed,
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

/**
 * The bar over both tabs that moves between them, Runs counting the runs
 * still working on either tab, and what narrows the tab standing beside it
 * a section's room away, so the two troughs never read as one bar.
 */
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

/** What the Runs tab shows: the workspaces or the runs unread, the runs still being read, or the runs. */
function runsState(workspacesUnread: boolean, read: WorkspaceRunsRead): CollectionState {
  if (workspacesUnread) return COLLECTION_STATE.ERROR;

  if (read === undefined) return COLLECTION_STATE.LOADING;

  return "failed" in read ? COLLECTION_STATE.ERROR : COLLECTION_STATE.READY;
}

/**
 * The Runs tab: every run of the listed workspace's automations, newest
 * first, narrowed by the bar beside the tabs, each opening its agent. A run
 * of the reader's own automation ran on their keys; any other's names its
 * creator's, as the automation's own runs say it.
 */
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
  const workspacesRead = useWorkspacesRead();
  const [shown, setShown] = useState<RunsShown>(RUNS_SHOWN.ALL);

  const listed =
    automations.read !== undefined && "automations" in automations.read
      ? automations.read.automations
      : [];

  // Note that an automation the list does not hold yet is taken for the reader's own, so no run names a creator it may not have.
  const mine = (automationId: string) =>
    listed.find((automation) => automation.id === automationId)?.mine !== false;

  const workspacesUnread = workspace === undefined && workspacesRead.failed;
  const runs = read !== undefined && "runs" in read ? read.runs : NO_RUNS;

  // Note that a run that starts stands at the top, so the page keeps a reader scrolled down where they read and says how many started (`newAbove`), a change of which runs it shows counting none.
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

/** What the way back to the list is called, and where it leads as its hint names it. */
const AUTOMATIONS_PLACE = "Automations";
const AUTOMATIONS_PLACE_NAME = "automations";

/** The bar of an automation's page that has no automation to show: its way back to the list, at the column's edge; on a phone, the back's glyph alone in its corner (`phone-head.tsx`). */
function backBar(onBack: () => void, phone: boolean): ToolbarProps {
  const back = (
    <BackButton label={AUTOMATIONS_PLACE} place={AUTOMATIONS_PLACE_NAME} onBack={onBack} />
  );

  if (phone) return phoneBar({ place: "automation", start: back, end: null });

  return { lead: back, start: TOOLBAR_INSET.COLUMN };
}

/** One automation's page that has no automation to show: its way back over `children`, which say why. */
function AutomationAbsentPage({
  onBack,
  phone,
  children,
}: {
  onBack: () => void;
  /** Whether a phone heads the page, its way back the glyph alone. */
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

/** One automation's page whose list, or the workspaces it is read in, could not be read: said so, with Retry, rather than called gone. */
function UnreadPage({
  line,
  onBack,
  onRetry,
  phone,
}: {
  line: string;
  onBack: () => void;
  onRetry: () => void;
  /** Whether a phone heads the page, its way back the glyph alone. */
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

/** One automation's page that names an automation the list does not hold: it was deleted, or is of a workspace the reader is not in, as a link may name. */
function GonePage({ onBack, phone }: { onBack: () => void; phone: boolean }): React.JSX.Element {
  return (
    <ReplayUnmask>
      <NotFound replayUnmasked thing={NOT_FOUND_THING.AUTOMATION} bar={backBar(onBack, phone)} />
    </ReplayUnmask>
  );
}

/** One automation's page opened before the list is first read: the editor's own frame as quiet blocks (`AutomationPageSkeleton`), and its way back. */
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

/**
 * The window's Automations pages, in the task's place: the list, or one
 * automation's editor, or a new one's. The list is read once for all of
 * them, so an automation opened from it opens as it was listed, and an
 * edit is in the list the moment it lands.
 */
export function AutomationsPage({
  tasks,
  room,
  phoneStart = null,
}: {
  tasks: TasksControl;
  /** The room the panel's stage gives, narrow where an automation's runs are a screen of their own. */
  room: ShellRoom;
  /** What leads a phone's head on the list and its Runs tab, the workspace's tile (`phone-account.tsx`); nothing where none is given. */
  phoneStart?: React.ReactNode;
}): React.JSX.Element {
  // Every Copy link on these pages is written under the listed workspace, whose automations they are, and their makers named by its members.
  return (
    <LinkWorkspaceProvider value={tasks.workspace?.slug ?? tasks.workspace?.id}>
      <MemberDirectory workspace={tasks.workspace} readerId={tasks.me}>
        <AutomationsPages tasks={tasks} room={room} phoneStart={phoneStart} />
      </MemberDirectory>
    </LinkWorkspaceProvider>
  );
}

/** The workspace's Sentry while no workspace is listed: unread, with nothing to install on. */
const SENTRY_UNREAD: SentryOffer = {
  read: undefined,
  failed: false,
  onRetry: () => undefined,
  installing: false,
  refusal: undefined,
  onInstall: () => undefined,
};

/**
 * A listed workspace's Sentry as its automations' editor and the list's
 * Sentry suggestion offer it: held by the host while either shows, followed
 * live on the service, so an install finished in the browser draws as it
 * lands, and installed in the browser, a refusal (only owners and admins
 * install) said at the editor's row; unread, with nothing to install on,
 * while no workspace is listed.
 */
function useWorkspaceSentry(workspaceId: string | undefined): SentryOffer {
  const installSentry = useMutation(actMutation(ACT_KIND.WORKSPACE_SENTRY_INSTALL));
  const integrations = useQuery(workspaceIntegrationsQuery(workspaceId));
  const { mutate: retryIntegrations } = useMutation(workspaceIntegrationsRetryMutation());
  // Note that a read that failed offers what one still out does, so a saved Sentry trigger stays editable; the editor says the failure above its rows.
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

/** Whether a listed workspace's Slack bot is connected, held as Sentry is; not while the read is out or failed. */
function useWorkspaceSlackBot(workspaceId: string): boolean {
  return useQuery(workspaceIntegrationsQuery(workspaceId)).data?.slack.team !== undefined;
}

/** The editor over a listed workspace, offered that workspace's Sentry and Slack bot. */
function WorkspaceEditor({
  workspaceId,
  editor,
}: {
  workspaceId: string;
  editor: (sentry: SentryOffer, slackBot: boolean) => React.JSX.Element;
}): React.JSX.Element {
  return editor(useWorkspaceSentry(workspaceId), useWorkspaceSlackBot(workspaceId));
}

/** The Automations pages themselves, under the workspace their links are written in. */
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
  // Note that no list is asked for while no workspace is listed, which is
  // while the workspaces are still read, so the pages stand as quiet blocks
  // until one is, rather than calling the list empty or an automation gone;
  // a workspaces read that did not land says so instead.
  const automations = useAutomations(workspace?.id);
  const workspacesRead = useWorkspacesRead();
  const offered = useOfferedPresets(workspace?.id);
  // The automation the new page made, whose page is that same editor still, so what was typed while it was made stands.
  const [made, setMade] = useState<string | undefined>(undefined);

  // The agent the last new page was opened for, as its address's `target` named it.
  const [newTarget, setNewTarget] = useState<string | undefined>(
    standing.place.kind === AUTOMATIONS_PAGE.NEW ? standing.place.target : undefined,
  );

  // Note that a phone's ‹ and a bar's ‹ are the window's Back (`door.back`), while a wide editor's crumb opens the list.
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

  // Note that the account's first workspace is its personal one, where everything is its own.
  const offersOwner = workspace !== undefined && tasks.workspaces[0]?.id !== workspace.id;

  if (place.kind === AUTOMATIONS_PAGE.EDIT && opened === undefined) {
    return read === undefined ? (
      <ReadingPage onBack={crumbBack} room={room} offersOwner={offersOwner} />
    ) : (
      <GonePage onBack={back} phone={room === SHELL_ROOM.NARROW} />
    );
  }

  const editing = opened === undefined || opened.id === made ? AUTOMATIONS_PAGE.NEW : opened.id;

  // A new page is filled in from the suggestion its address names only while that suggestion is offered.
  const preset =
    place.kind === AUTOMATIONS_PAGE.NEW &&
    place.preset !== undefined &&
    offered.includes(place.preset)
      ? place.preset
      : undefined;

  // The agent the new page standing was opened for, kept while the automation it made takes its place, so that page's draft stands.
  const asked = place.kind === AUTOMATIONS_PAGE.NEW ? place.target : newTarget;

  if (asked !== newTarget) setNewTarget(asked);
  const target = editing === AUTOMATIONS_PAGE.NEW ? asked : undefined;

  const editor = (sentry: SentryOffer, slackBot: boolean) => (
    // Keyed by the agent a new page is for, then by what it edits, so a new page opened for another agent starts its own draft.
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
    // Keyed by the workspace, then by what it edits, so another workspace's page or another automation's holds nothing of the last's draft.
    <Fragment key={workspace?.id}>
      {workspace === undefined ? (
        editor(SENTRY_UNREAD, false)
      ) : (
        <WorkspaceEditor workspaceId={workspace.id} editor={editor} />
      )}
    </Fragment>
  );
}
