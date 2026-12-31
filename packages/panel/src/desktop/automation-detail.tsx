import {
  automationNextRuns,
  automationTriggerText,
  NEXT_RUNS_SHOWN,
  RECENT_RUNS,
} from "@repo/features/automation-list-model";
import type { AutomationSummary } from "@repo/features/automation-wire";
import {
  AUTOMATION_PHONE_WORDS,
  automationNextText,
  automationOwnerLine,
  automationWhereWords,
  READING_AUTOMATIONS,
} from "@repo/features/automation-words";
import { LINK_DESTINATION } from "@repo/features/link-grammar";
import { markdownPlainText } from "@repo/features/markdown-plain-text";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { scheduledText } from "@repo/features/time-format";
import type { Workspace } from "@repo/features/workspace-wire";
import {
  CARD_PRESS_CORNER,
  CardPress,
  ConfirmDialog,
  ERROR_STATE_PLACEMENT,
  ErrorState,
  GAP,
  IconButton,
  Inline,
  List,
  SETTINGS_ROW_CONTROLS,
  SETTINGS_SECTION_FRAME,
  SETTINGS_SKELETON_CONTROL,
  SettingsEmpty,
  SettingsLinkRow,
  SettingsRow,
  SettingsRowMark,
  SettingsRowsSkeleton,
  SettingsSection,
  SKELETON_KIND,
  Skeleton,
  Tooltip,
  useMinute,
} from "@repo/ui";
import { PencilIcon, PlayIcon } from "@repo/ui/icons";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import { ACTOR_SIZE, ActorMark, actorMarkWidth, automationActor } from "../actor-ref.js";
import { useLinkItems } from "../copy-link-item.js";
import { unreadShown } from "../failure-report.js";
import { FiringGlyph } from "../firing-glyph.js";
import {
  AutomationForm,
  AutomationPageFrame,
  AutomationSetup,
  AutomationSwitch,
  AutomationsBack,
  automationActionGroups,
} from "./automation-editor.js";
import { useRunNow, useTakeOver } from "./automation-list-row.js";
import { CREATOR, RunRow, RunsSkeleton } from "./automation-runs-panel.js";
import { automationDeleteQuestion } from "./automation-words.js";
import { PhoneHead, PlaceMore, phoneFindGroups } from "./phone-head.js";
import { useAutomationRuns } from "./use-automation-runs.js";
import { useAutomationChange, useAutomationDeletion } from "./use-automations.js";

const THING = "Automation";

const PLACE = "automation";

const TITLE_WIDTH = "160px";

export function AutomationDetail({
  automation,
  workspace,
  shown,
  onBack,
  onEdit,
  onAllRuns,
  onOpenAgent,
  onDeleted,
}: {
  automation: AutomationSummary;
  workspace: Workspace | undefined;
  shown: boolean;
  onBack: () => void;
  onEdit: () => void;
  onAllRuns: () => void;
  onOpenAgent: (agentId: string) => void;
  onDeleted: (automationId: string) => void;
}): React.JSX.Element {
  const now = useMinute();
  const change = useAutomationChange();
  const runNow = useRunNow(automation.id);
  const deletion = useAutomationDeletion(automation.id, onDeleted);
  const links = useLinkItems()({ kind: LINK_DESTINATION.AUTOMATION, automationId: automation.id });

  const takeOver = useTakeOver(automation, workspace, () =>
    change({ automationId: automation.id, change: { takeOver: true } }),
  );

  const nextRuns = automationNextRuns(automation, now, NEXT_RUNS_SHOWN);

  const switchLine = automation.enabled ? automationNextText(automation, now) : undefined;

  return (
    <AutomationPageFrame
      subject={automation.id}
      title={
        <Inline gap={GAP.CONTROL} wrap={false}>
          <ActorMark actor={automationActor(automation)} size={ACTOR_SIZE.PAGE} />
          <ReplayPrivate>{automation.name}</ReplayPrivate>
        </Inline>
      }
      toolbar={(pickUp) => (
        <PhoneHead
          place={PLACE}
          start={<AutomationsBack onBack={onBack} />}
          pickUp={{ ...pickUp, name: automation.name }}
          end={
            <>
              <Tooltip label={AUTOMATION_PHONE_WORDS.EDIT} fixedCopy>
                <IconButton
                  icon={<PencilIcon />}
                  label={AUTOMATION_PHONE_WORDS.EDIT}
                  onClick={onEdit}
                />
              </Tooltip>
              <PlaceMore
                thing={THING}
                shown={shown}
                groups={() => [
                  ...phoneFindGroups(),
                  ...automationActionGroups({
                    links,
                    runNow: undefined,
                    takeOver,
                    onDelete: deletion.ask,
                  }),
                ]}
              />
            </>
          }
        />
      )}
      setup={
        <AutomationSetup>
          <AutomationForm>
            <SettingsSection>
              <SettingsRow
                label={AUTOMATION_PHONE_WORDS.ON}
                description={switchLine}
                controls={SETTINGS_ROW_CONTROLS.BESIDE}
              >
                {() => (
                  <AutomationSwitch
                    automation={automation}
                    write={(enabled) =>
                      change({ automationId: automation.id, change: { enabled } })
                    }
                  />
                )}
              </SettingsRow>
              <SettingsRow
                label={AUTOMATION_PHONE_WORDS.RUN_NOW}
                leading={
                  <SettingsRowMark>
                    <PlayIcon />
                  </SettingsRowMark>
                }
                press={({ labelId }) => (
                  <CardPress
                    labelledBy={labelId}
                    corner={CARD_PRESS_CORNER.WITHIN}
                    disabled={runNow.running}
                    onPress={runNow.run}
                  >
                    {null}
                  </CardPress>
                )}
              />
            </SettingsSection>
            <SettingsSection title={AUTOMATION_PHONE_WORDS.TRIGGER}>
              <SettingsRow
                label={
                  <span className="whitespace-normal">
                    <ReplayPrivate>
                      {automationTriggerText(
                        automation.trigger,
                        automation.repositories ?? [],
                        now,
                      )}
                    </ReplayPrivate>
                  </span>
                }
                description={
                  <ReplayPrivate>{automationOwnerLine(automation, workspace?.name)}</ReplayPrivate>
                }
                leading={
                  <SettingsRowMark>
                    <FiringGlyph of={automation.trigger} />
                  </SettingsRowMark>
                }
              />
              {nextRuns.length === 0 ? null : (
                <SettingsRow
                  label={AUTOMATION_PHONE_WORDS.NEXT_RUNS}
                  description={nextRuns.map((at) => scheduledText(at, now)).join(", ")}
                />
              )}
            </SettingsSection>
            <SettingsSection title={AUTOMATION_PHONE_WORDS.PROMPT}>
              <SettingsRow
                label={
                  <span className="font-text whitespace-pre-wrap wrap-anywhere">
                    <ReplayPrivate>{markdownPlainText(automation.action.prompt)}</ReplayPrivate>
                  </span>
                }
                description={<ReplayPrivate>{automationWhereWords(automation)}</ReplayPrivate>}
              />
            </SettingsSection>
            <RecentRuns
              automation={automation}
              now={now}
              onAllRuns={onAllRuns}
              onOpenAgent={onOpenAgent}
            />
          </AutomationForm>
        </AutomationSetup>
      }
      beside={null}
    >
      <ConfirmDialog open confirm={deletion} question={automationDeleteQuestion(automation.name)} />
    </AutomationPageFrame>
  );
}

function RecentRuns({
  automation,
  now,
  onAllRuns,
  onOpenAgent,
}: {
  automation: AutomationSummary;
  now: number;
  onAllRuns: () => void;
  onOpenAgent: (agentId: string) => void;
}): React.JSX.Element {
  const { read, reload } = useAutomationRuns(automation.id);

  return (
    <SettingsSection title={AUTOMATION_PHONE_WORDS.RUNS} frame={SETTINGS_SECTION_FRAME.NONE}>
      {read === undefined ? (
        <RunsSkeleton />
      ) : "failed" in read ? (
        <ErrorState
          failure={unreadShown(FAILURE_SURFACE.AUTOMATION_RUNS_READ, {
            automationId: automation.id,
          })}
          onRetry={reload}
          placement={ERROR_STATE_PLACEMENT.ROWS}
        >
          {AUTOMATION_PHONE_WORDS.RUNS_FAILED}
        </ErrorState>
      ) : read.runs.length === 0 ? (
        <SettingsEmpty>{AUTOMATION_PHONE_WORDS.NO_RUNS}</SettingsEmpty>
      ) : (
        <>
          <List label={AUTOMATION_PHONE_WORDS.RUNS}>
            {read.runs.slice(0, RECENT_RUNS).map((run) => (
              <RunRow
                key={run.id}
                run={run}
                keyHolder={automation.mine === true ? undefined : CREATOR}
                automationId={read.starting?.has(run.id) === true ? undefined : automation.id}
                linked={false}
                now={now}
                onOpenAgent={onOpenAgent}
              />
            ))}
          </List>
          {read.runs.length > RECENT_RUNS ? (
            <SettingsLinkRow label={AUTOMATION_PHONE_WORDS.ALL_RUNS} onOpen={onAllRuns} />
          ) : null}
        </>
      )}
    </SettingsSection>
  );
}

const PLAIN_ROW = { described: false, controls: [] } as const;

const DESCRIBED_ROW = { described: true, controls: [] } as const;

const SWITCH_ROW = { described: true, controls: [SETTINGS_SKELETON_CONTROL.SWITCH] } as const;

export function AutomationDetailSkeleton({ onBack }: { onBack: () => void }): React.JSX.Element {
  return (
    <AutomationPageFrame
      title={
        <Inline gap={GAP.CONTROL}>
          <Skeleton kind={SKELETON_KIND.CIRCLE} width={actorMarkWidth(ACTOR_SIZE.PAGE)} />
          <Skeleton width={TITLE_WIDTH} />
        </Inline>
      }
      toolbar={(pickUp) => (
        <PhoneHead
          place={PLACE}
          start={<AutomationsBack onBack={onBack} />}
          pickUp={pickUp}
          end={null}
        />
      )}
      setup={
        <AutomationSetup>
          <AutomationForm>
            <SettingsSection>
              <SettingsRowsSkeleton label={READING_AUTOMATIONS} rows={[SWITCH_ROW, PLAIN_ROW]} />
            </SettingsSection>
            <SettingsSection title={AUTOMATION_PHONE_WORDS.TRIGGER}>
              <SettingsRowsSkeleton rows={[DESCRIBED_ROW]} />
            </SettingsSection>
            <SettingsSection title={AUTOMATION_PHONE_WORDS.PROMPT}>
              <SettingsRowsSkeleton rows={[DESCRIBED_ROW]} />
            </SettingsSection>
          </AutomationForm>
        </AutomationSetup>
      }
      beside={null}
    />
  );
}
