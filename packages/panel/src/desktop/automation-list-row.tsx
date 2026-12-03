import type { ListedAgent } from "@repo/features/agent-wire";
import {
  AUTOMATION_NEXT,
  AUTOMATION_RUN_STANDING,
  automationManager,
  automationNext,
  automationOwner,
  automationRanLine,
  automationRunStanding,
  automationTriggerText,
} from "@repo/features/automation-list-model";
import { AUTOMATION_CALL_FAILURE } from "@repo/features/automation-view";
import {
  AUTOMATION_SCOPE,
  type AutomationScope,
  type AutomationSummary,
} from "@repo/features/automation-wire";
import {
  AUTOMATION_PHONE_WORDS,
  AUTOMATION_RUN_REFUSAL_WORDS,
  AUTOMATION_TAKE_OVER_WORDS,
  automationLastRunWords,
  automationNextText,
  automationOwnerFor,
  automationOwnerName,
  automationPhoneLine,
} from "@repo/features/automation-words";
import { GLYPH_STATE, glyphStateWords } from "@repo/features/glyph-state";
import { LINK_DESTINATION } from "@repo/features/link-grammar";
import { agentName } from "@repo/features/model-label";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { WORKSPACE_ROLE, type Workspace } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import {
  ConfirmDialog,
  FailedMark,
  FiringGlyph,
  GAP,
  Inline,
  ListRow,
  OneLine,
  RowHint,
  RowHintOptions,
  STATUS_TONE,
  SwitchRoom,
  TIME_LOOK,
  Time,
  Tooltip,
  VisuallyHidden,
} from "@repo/ui";
import { ACTOR_KIND, actorName, SOMEONE_REASON } from "@repo/ui/actor-model";
import { GLYPH, PowerIcon, PowerOffIcon } from "@repo/ui/icons";
import { ReplayMask, ReplayUnmask } from "@repo/ui/session-replay-marks";
import { useMutation } from "@tanstack/react-query";
import { unreachedAs } from "../act.js";
import { actMutation } from "../act-mutations.js";
import { ACTOR_SIZE, ActorMark, AutomationCard, automationActor } from "../actor-ref.js";
import { useCoarsePointer } from "../coarse-pointer.js";
import { useLinkItems, useOpenInTab } from "../copy-link-item.js";
import { useCreator } from "../member-directory.js";
import { StateGlyph, stateEndMark } from "../state-glyph.js";
import { agentActor } from "../tasks/agent-model.js";
import { SendingAgent } from "../tasks/agent-ref.js";
import { useOpenPlace } from "../tasks/use-open-link.js";
import { useToast } from "../toast.js";
import { type MenuAction, rowMenu } from "./action-menu.js";
import {
  AutomationSwitch,
  automationActionGroups,
  runNowAction,
  useAutomationTurn,
} from "./automation-editor.js";
import { AutomationOwnerFrame, AutomationRowMeta } from "./automation-list-frame.js";
import { OWNER_MARK_SIZE, OwnerMark } from "./automation-owner.js";
import { STANDING_GLYPH } from "./automation-runs-panel.js";
import { automationDeleteQuestion } from "./automation-words.js";
import {
  type AutomationWriteAnswer,
  useAutomationChange,
  useAutomationDeletion,
} from "./use-automations.js";

/**
 * automation-list-row.tsx -- an automation's row, as every list of automations draws it: the Automations page, a Manager's settings, and a person's page.
 *
 * The row owns what it does, as root AGENTS.md's row rule asks: its on/off
 * switch, its muting while off, and its ⋯ (Open its Manager on a phone,
 * Copy link, Run now, Turn on or off on a phone, Take over where its maker
 * left, and Delete, asked first in the row's own confirm dialog). Wide, it
 * leads with the automation's mark, says what fires it or how its last run
 * went, and lays its Manager, its maker, and when it runs next in the
 * Automations page's columns; narrow, it leads with its trigger's glyph and
 * says its last run under it.
 */

const OPEN_MANAGER = "Open";

const RAN_WORD = "Ran";

const ROW_THING = "Automation";

/** Nothing heard of a deletion, where the list the row stands in leaves on its own. */
const IGNORE_DELETED = (): void => undefined;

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

/** What a row is handed: the automation and where it stands, and where a press on it goes. */
interface AutomationListRowProps {
  automation: AutomationSummary;
  workspace: Workspace | undefined;
  /** The workspace's Managers, to name the one an automation is aimed at; none drawn while it is undefined. */
  managers: readonly ListedAgent[] | undefined;
  now: number;
  onOpen: () => void;
}

/** What the row's own writes hand the layout it draws. */
interface AutomationRowWrites {
  onToggle: (enabled: boolean) => Promise<AutomationWriteAnswer>;
  onTakeOver: () => Promise<AutomationWriteAnswer>;
  onDelete: () => void;
}

type AutomationRowProps = AutomationListRowProps & AutomationRowWrites;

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

/**
 * One automation's row, wide or narrow, with its writes: Turn on and off and
 * Take over are asked of the service from here, and Delete asks first in the
 * row's own confirm dialog, `onDeleted` hearing which once it is taken.
 */
export function AutomationListRow({
  narrow,
  onDeleted = IGNORE_DELETED,
  ...row
}: AutomationListRowProps & {
  narrow: boolean;
  /** Hears an automation once its deletion is taken, as a page standing on it leaves. */
  onDeleted?: ((automationId: string) => void) | undefined;
}): React.JSX.Element {
  const { automation, workspace } = row;
  const change = useAutomationChange();
  const deletion = useAutomationDeletion(automation.id, workspace?.id, onDeleted);

  const writes: AutomationRowWrites = {
    onToggle: (enabled) => change({ automationId: automation.id, change: { enabled } }),
    onTakeOver: () => change({ automationId: automation.id, change: { takeOver: true } }),
    onDelete: deletion.ask,
  };

  return (
    <>
      {narrow ? (
        <PhoneAutomationRow {...row} {...writes} />
      ) : (
        <WideAutomationRow {...row} {...writes} />
      )}
      <ConfirmDialog open confirm={deletion} question={automationDeleteQuestion(automation.name)} />
    </>
  );
}
