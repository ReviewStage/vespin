import type { ListedAgent } from "@repo/features/agent-wire";
import {
  AUTOMATION_NEXT,
  AUTOMATION_RUN_STANDING,
  automationFinished,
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
import { scheduledText } from "@repo/features/time-format";
import { TIME_LOOK } from "@repo/features/time-look";
import { takesOverAutomation } from "@repo/features/workspace-role";
import type { Workspace } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import {
  ConfirmDialog,
  FailedMark,
  GAP,
  Inline,
  ListRow,
  OneLine,
  RowHint,
  RowHintOptions,
  SwitchRoom,
  Tooltip,
  VisuallyHidden,
} from "@repo/ui";
import { GLYPH, PowerIcon, PowerOffIcon } from "@repo/ui/icons";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import { useMutation } from "@tanstack/react-query";
import { toastFailure, unreachedAs } from "../act.js";
import { actMutation } from "../act-mutations.js";
import { ACTOR_KIND, actorName, SOMEONE_REASON } from "../actor-model.js";
import { ACTOR_SIZE, ActorMark, AutomationCard, automationActor } from "../actor-ref.js";
import { useCoarsePointer } from "../coarse-pointer.js";
import { useLinkItems, useOpenInTab } from "../copy-link-item.js";
import { FiringGlyph } from "../firing-glyph.js";
import { useCreator } from "../member-directory.js";
import { StateGlyph, stateEndMark } from "../state-glyph.js";
import { agentActor } from "../tasks/agent-model.js";
import { SendingAgent } from "../tasks/agent-ref.js";
import { useOpenPlace } from "../tasks/use-open-link.js";
import { Time } from "../time.js";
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

const OPEN_MANAGER = "Open";

const RAN_WORD = "Ran";

const ROW_THING = "Automation";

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
            {owner === AUTOMATION_SCOPE.WORKSPACE ? <ReplayPrivate>{name}</ReplayPrivate> : name}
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
            <ReplayPrivate>{name}</ReplayPrivate>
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
          <ReplayPrivate>{name}</ReplayPrivate>
        </OneLine>
      </span>
    </Tooltip>
  );
}

type UseRunNowResult = { readonly running: boolean; readonly run: () => void };

export function useRunNow(automationId: string): UseRunNowResult {
  const runAutomation = useMutation(actMutation(ACT_KIND.AUTOMATIONS_RUN));

  const run = () => {
    runAutomation
      .mutateAsync({ automationId, idempotencyKey: crypto.randomUUID() })
      .catch(unreachedAs(AUTOMATION_CALL_FAILURE.UNANSWERED))
      .then((answer) => {
        if ("failure" in answer) {
          toastFailure({
            words: AUTOMATION_RUN_REFUSAL_WORDS[answer.failure],
            surface: FAILURE_SURFACE.AUTOMATION_RUN,
            cause: answer,
            about: { automationId },
          });
        }
      });
  };

  return { running: runAutomation.isPending, run };
}

export function useTakeOver(
  automation: AutomationSummary,
  workspace: Workspace | undefined,
  onTakeOver: () => Promise<AutomationWriteAnswer>,
): MenuAction | undefined {
  const maker = useCreator(
    automation.creatorId === undefined ? {} : { ownerId: automation.creatorId },
  );

  const left = maker.kind === ACTOR_KIND.SOMEONE && maker.reason === SOMEONE_REASON.FORMER;

  if (!takesOverAutomation(left, workspace)) return undefined;

  return {
    label: AUTOMATION_TAKE_OVER_WORDS.ACT,
    icon: <GLYPH.PERSON />,
    onSelect: () => {
      void onTakeOver().then((answer) => {
        if ("failure" in answer) {
          toastFailure({
            words: AUTOMATION_TAKE_OVER_WORDS.REFUSED,
            surface: FAILURE_SURFACE.AUTOMATION_SAVE,
            cause: answer,
            about: { automationId: automation.id },
          });
        }
      });
    },
  };
}

interface AutomationListRowProps {
  automation: AutomationSummary;
  workspace: Workspace | undefined;
  managers: readonly ListedAgent[] | undefined;
  now: number;
  headed: boolean;
  onOpen: () => void;
}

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
  headed,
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
      ? automationTriggerText(automation.trigger, automation.repositories ?? [], now)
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
                    {RAN_WORD} <Time at={ran.firedAt} now={now} look={TIME_LOOK.PROVENANCE} hint />
                  </OneLine>
                ) : next.kind === AUTOMATION_NEXT.AT ? (
                  <OneLine
                    className="automation-row-when"
                    words={headed ? scheduledText(next.at, now) : nextWords}
                  >
                    {headed ? null : "Next: "}
                    <Time at={next.at} now={now} look={TIME_LOOK.SCHEDULED} hint />
                  </OneLine>
                ) : nextWords === undefined ? null : (
                  <OneLine className="automation-row-when" words={nextWords}>
                    {nextWords}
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
    <ReplayPrivate>
      <SendingAgent actor={agentActor(manager, name)} agentId={manager.id} />
    </ReplayPrivate>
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
  switches,
}: AutomationRowProps & { switches: boolean }): React.JSX.Element {
  const runNow = useRunNow(automation.id);
  const takeOver = useTakeOver(automation, workspace, onTakeOver);
  const turn = useAutomationTurn(automation, onToggle);
  const links = useLinkItems()({ kind: LINK_DESTINATION.AUTOMATION, automationId: automation.id });
  const coarse = useCoarsePointer();
  const run = automation.lastRun;
  const working = run !== null && automationRunStanding(run) === AUTOMATION_RUN_STANDING.WORKING;
  const manager = managers === undefined ? undefined : automationManager(automation, managers);
  const openPlace = useOpenPlace();
  const ranAt = run === null || working ? undefined : <Time at={run.firedAt} now={now} />;

  const lastRun =
    switches && ranAt !== undefined ? (
      <>
        {automationLastRunWords(automation)} · {ranAt}
      </>
    ) : (
      automationLastRunWords(automation)
    );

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
        descriptionWraps={switches}
        foot={
          manager === undefined ? (
            lastRun
          ) : (
            <Inline gap={GAP.TIGHT}>
              <ManagerMark manager={manager} />· {lastRun}
            </Inline>
          )
        }
        meta={switches ? undefined : ranAt}
        actions={
          switches && !automationFinished(automation) ? (
            <AutomationSwitch automation={automation} write={onToggle} />
          ) : undefined
        }
        chevron={!switches}
        hint={{ Hint: RowHint, label: automation.name }}
        onPress={onOpen}
        menu={rowMenu(
          ROW_THING,
          automationActionGroups({
            openManager,
            links,
            runNow: runNowAction(runNow.running, runNow.run),
            turn: switches
              ? undefined
              : {
                  label: automation.enabled
                    ? AUTOMATION_PHONE_WORDS.TURN_OFF
                    : AUTOMATION_PHONE_WORDS.TURN_ON,
                  icon: automation.enabled ? <PowerOffIcon /> : <PowerIcon />,
                  onSelect: () => turn(!automation.enabled),
                },
            takeOver,
            onDelete,
          }),
        )}
        more={!coarse}
      />
    </RowHintOptions>
  );
}

export function AutomationListRow({
  narrow,
  switches = false,
  onDeleted = IGNORE_DELETED,
  ...row
}: AutomationListRowProps & {
  narrow: boolean;
  switches?: boolean | undefined;
  onDeleted?: ((automationId: string) => void) | undefined;
}): React.JSX.Element {
  const { automation } = row;
  const change = useAutomationChange();
  const deletion = useAutomationDeletion(automation.id, onDeleted);

  const writes: AutomationRowWrites = {
    onToggle: (enabled) => change({ automationId: automation.id, change: { enabled } }),
    onTakeOver: () => change({ automationId: automation.id, change: { takeOver: true } }),
    onDelete: deletion.ask,
  };

  return (
    <>
      {narrow ? (
        <PhoneAutomationRow {...row} {...writes} switches={switches} />
      ) : (
        <WideAutomationRow {...row} {...writes} />
      )}
      <ConfirmDialog open confirm={deletion} question={automationDeleteQuestion(automation.name)} />
    </>
  );
}
