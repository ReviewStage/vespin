import { switchedOffWords } from "@repo/features/agent-servers-model";
import {
  type AutomationDraft,
  automationDraft,
  changeOf,
  createRequestOf,
  DRAFT_FIELD,
  type DraftDefaults,
  type DraftProblems,
  defaultTargetForTrigger,
  draftDailyRuns,
  draftNextRuns,
  draftProblems,
  draftTriggerChoice,
  filterAdmitted,
  filterValuesOf,
  type GitHubTriggerSettings,
  integrationFiltersOf,
  onceDateOf,
  onceDateText,
  presetDraft,
  proposedCreateRequestOf,
  proposedDraft,
  repositoryHeld,
  SCHEDULE_KIND,
  type ScheduleDraft,
  sameDraft,
  scheduleOf,
  TRIGGER_CHOICE,
  triggerChoiceMark,
  withGithubEvent,
  withIntegrationEvent,
  withIntegrationFilters,
  withRepository,
  withScheduleKind,
  withTriggerChoice,
} from "@repo/features/automation-draft-model";
import {
  AUTOMATION_EDITOR_SECTION,
  AUTOMATION_EDITOR_WORDS,
  AUTOMATION_RUNNERS,
  AUTOMATION_TRIGGERS,
  automationPromptPlaceholder,
  GITHUB_EVENTS,
  GITHUB_SENDERS,
  GITHUB_SWITCH_WORDS,
  HOURLY_MINUTES,
  hourlyLabel,
  LINEAR_EVENTS,
  LINEAR_WORDS,
  NEW_SECRET_REFUSAL_WORDS,
  nextRunWords,
  PULL_REQUEST_EVENTS,
  PULL_REQUEST_MOMENTS,
  RUNS_AGENT_WORDS,
  SCHEDULE_KINDS,
  SENTRY_EVENTS,
  SENTRY_LEVELS,
  SENTRY_WORDS,
  SLACK_EVENTS,
  SLACK_WORDS,
  WEBHOOK_WORDS,
  WEEKDAYS,
  zoneLabel,
} from "@repo/features/automation-editor-words";
import { type AutomationPresetName, automationPreset } from "@repo/features/automation-presets";
import { readSchedule, SCHEDULE_REFUSAL } from "@repo/features/automation-schedule";
import {
  AUTOMATION_CALL_FAILURE,
  type AutomationChangeParams,
  type AutomationCreateParams,
  type AutomationView,
} from "@repo/features/automation-view";

import {
  AUTOMATION_SCOPE,
  AUTOMATION_TARGET,
  AUTOMATION_TRIGGER,
  type AutomationScope,
  type AutomationSummary,
  type AutomationTargetKind,
  GITHUB_TRIGGER_EVENT,
  type GitHubTriggerEvent,
  type IntegrationTriggerFilters,
} from "@repo/features/automation-wire";
import {
  AUTOMATION_RUN_REFUSAL_WORDS,
  AUTOMATION_SAVE_REFUSAL_WORDS,
  automationOwnerName,
  automationToggleRefusal,
} from "@repo/features/automation-words";
import { clockOfWords, readerZone } from "@repo/features/date-mention";
import { INTEGRATION_NAME, integrationConnectionOf } from "@repo/features/integration-wire";
import type { WorkspaceLinear } from "@repo/features/linear-install-wire";
import { LINK_DESTINATION } from "@repo/features/link-grammar";
import type { ModelChoice } from "@repo/features/models-wire";
import type { WorkspaceSentry } from "@repo/features/sentry-install-wire";
import { FAILURE_CONDITION, FAILURE_SURFACE } from "@repo/features/shown-failure";
import { clockText, dateOfText, dayAndTimeText, timeZoneNames } from "@repo/features/time-format";
import {
  INTEGRATION_TRIGGER_FILTER,
  TRIGGER_PROVIDER,
  triggerEventFilters,
} from "@repo/features/trigger-catalog";
import {
  andList,
  IRREVERSIBLE_WORDS,
  loadingWords,
  MCP_SERVER_LABEL,
  readFailedWords,
} from "@repo/features/words";
import { linearReachable } from "@repo/features/workspace-integrations-live";
import { isChiefOfStaff, isManager, managersFirst } from "@repo/features/workspace-managers-model";
import { managesWorkspace } from "@repo/features/workspace-role";
import type { Workspace } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import { APP_COMMAND } from "@repo/settings/shortcuts";
import {
  BackButton,
  BUTTON_VARIANT,
  Button,
  CHIP_LOOK,
  CHIP_WIDTH,
  CHOICE_BAR_LOOK,
  CHOICE_LOOK,
  CHOICE_SELECT,
  Chip,
  ChipName,
  ChoiceBar,
  ChoiceList,
  CONFIRM_LOSS,
  ConfirmDialog,
  CopyField,
  cssCustomProperties,
  DetailPage,
  ErrorState,
  Fill,
  FiringGlyph,
  FoldingButton,
  GAP,
  IconButton,
  Inline,
  MENU_ITEM_MARK,
  MoreButton,
  matchingRows,
  moreLabel,
  NO_CONTEXT_MENU,
  PAGE_FRAME,
  POPOVER_ALIGN,
  Reveal,
  RevealChoice,
  SETTINGS_SECTION_FRAME,
  SETTINGS_SKELETON_CONTROL,
  SettingsControlSkeleton,
  SettingsRow,
  type SettingsRowSkeletonLayout,
  SettingsRowsFold,
  SettingsRowsSkeleton,
  SettingsRowValue,
  SettingsSection,
  SidePanelIcon,
  SKELETON_KIND,
  Skeleton,
  SkeletonRegion,
  Spinner,
  STATUS_TONE,
  Switch,
  TEXT_ELEMENT,
  TEXT_FIELD_FONT,
  TEXT_FIELD_SIZE,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
  TextField,
  Toolbar,
  type ToolbarPickUp,
  Tooltip,
  useConfirmDialog,
  useMenu,
  useMinute,
} from "@repo/ui";
import { ACTOR_KIND, ACTOR_STATE, type Actor } from "@repo/ui/actor-model";
import { confirmAsked, neverBusyAct } from "@repo/ui/confirm-state";
import { GLYPH } from "@repo/ui/icons";
import { inputProblem, UNREPORTED } from "@repo/ui/reported-failure";
import { ReplayMask, ReplayPrivate, ReplayUnmask } from "@repo/ui/session-replay-marks";
import { rejectionWords, useAsyncAction } from "@repo/ui/use-async-action";
import { useDisclosure } from "@repo/ui/use-disclosure";
import { ACTION_RESULT_STATUS, type ActionResult } from "@repo/wire";
import { useMutation } from "@tanstack/react-query";
import { Predicate, Result } from "effect";
import { HistoryIcon, PlayIcon, SaveIcon, ZapIcon } from "lucide-react";
import {
  type ReactNode,
  type Ref,
  type RefObject,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { actMutation } from "../act-mutations.js";
import { ACTOR_SIZE, ActorMark, ActorRef, actorMarkWidth, automationActor } from "../actor-ref.js";
import { useAppCommand } from "../app-commands.js";
import { useScreenRef, useScreenSplit } from "../column-split.js";
import { useConfirmAct } from "../confirm-act.js";
import { copyThroughShell } from "../copy-feedback.js";
import { useLinkItems } from "../copy-link-item.js";
import { confirmFailure, failureShown, unreadShown } from "../failure-report.js";
import { useCreator } from "../member-directory.js";
import type { LeaveAsk, PlaceLeave } from "../places/place-leave.js";
import type { ProposedAutomation } from "../proposal-edit.js";
import { Picker, PickerRow } from "../settings/picker-row.js";
import { SelectRow } from "../settings/select-row.js";
import { SwitchRow } from "../settings/switch-row.js";
import { hiddenColumns, SHELL_ROOM, type ShellRoom } from "../shell-room.js";
import { agentMenuRow, useAgentRowPlace } from "../tasks/agent-menu-row.js";
import { agentName } from "../tasks/agent-model.js";
import { AgentModelChip } from "../tasks/agent-model-chip.js";
import type { MentionableAgent } from "../tasks/mention-picker.js";
import { ModelMenu } from "../tasks/model-menu.js";
import { CHIP_PLACE, RepositoryChip, type RepositoryChooser } from "../tasks/repository-chip.js";
import { OwnServersRow } from "../tasks/servers-row.js";
import { mentionableAgent } from "../tasks/task-mentions.js";
import { useKnownNames } from "../tasks/use-known-names.js";
import { useListedAgent } from "../tasks/use-workspace-agents.js";
import { useToast } from "../toast.js";
import { ActionMenu, type MenuAction } from "./action-menu.js";
import { OWNER_MARK_SIZE, OwnerMark } from "./automation-owner.js";
import { AutomationPrompt } from "./automation-prompt.js";
import { AutomationRunsPanel, AutomationRunsScreen } from "./automation-runs-panel.js";
import { automationDeleteQuestion } from "./automation-words.js";
import { useRunsPanel } from "./folded-groups.js";
import { type NarrowColumns, useNarrowFocus } from "./narrow-focus.js";
import { PhoneHead, phoneFindGroups } from "./phone-head.js";
import { type RunsRead, useAutomationRuns } from "./use-automation-runs.js";
import {
  type AutomationWriteAnswer,
  useAutomationDeletion,
  WEBHOOK_SECRET_MUTATION,
} from "./use-automations.js";
import { type RunChoices, useRunChoices } from "./use-run-choices.js";
import { WebhookCurlRow, WebhookTestRow } from "./webhook-tools.js";

const AUTOMATION_FIELD = "automation-field w-automation-field max-w-full";

export interface SentryOffer {
  readonly read: WorkspaceSentry | undefined;
  readonly failed: boolean;
  readonly onRetry: () => void;
  readonly installing: boolean;
  readonly refusal: string | undefined;
  readonly onInstall: () => void;
}

function sentryWithheld(
  sentry: SentryOffer,
  automation: AutomationSummary | undefined,
  draft: AutomationDraft,
): boolean {
  const saved = automation?.trigger;

  return (
    sentry.read?.configured === false &&
    draftTriggerChoice(draft) === TRIGGER_CHOICE.SENTRY &&
    !(saved?.kind === AUTOMATION_TRIGGER.INTEGRATION && saved.provider === TRIGGER_PROVIDER.SENTRY)
  );
}

function linearWithheld(
  linear: WorkspaceLinear | undefined,
  automation: AutomationSummary | undefined,
  draft: AutomationDraft,
): boolean {
  const saved = automation?.trigger;

  return (
    linear !== undefined &&
    !linearReachable(linear) &&
    draftTriggerChoice(draft) === TRIGGER_CHOICE.LINEAR &&
    !(saved?.kind === AUTOMATION_TRIGGER.INTEGRATION && saved.provider === TRIGGER_PROVIDER.LINEAR)
  );
}

const NOT_SET_UP_HERE = "Not set up on this deployment yet";

const SENTRY_WITHHELD = SENTRY_WORDS.WITHHELD;

const SENTRY_UNREAD = readFailedWords("the workspace's Sentry");

const SLACK_UNREAD = readFailedWords("the workspace's Slack bot");

export interface AutomationWrites {
  create(params: AutomationCreateParams): Promise<AutomationWriteAnswer>;
  change(params: AutomationChangeParams): Promise<AutomationWriteAnswer>;
  toggle(automationId: string, enabled: boolean): Promise<AutomationWriteAnswer>;
}

const TIME_ZONES = timeZoneNames();

const NO_MATCH = {
  DAYS: "No days match",
  TIMES: "No times match",
} as const;

const ACCEPTED: ActionResult = { status: ACTION_RESULT_STATUS.ACCEPTED };

export function AutomationSwitch({
  automation,
  write,
}: {
  automation: AutomationSummary;
  write: (enabled: boolean) => Promise<AutomationWriteAnswer>;
}): React.JSX.Element {
  const turn = useAutomationTurn(automation, write);

  return (
    <Switch
      checked={automation.enabled}
      label={automation.enabled ? `Turn off ${automation.name}` : `Turn on ${automation.name}`}
      onChange={turn}
      {...NO_CONTEXT_MENU}
    />
  );
}

export function useAutomationTurn(
  automation: AutomationSummary,
  write: (enabled: boolean) => Promise<AutomationWriteAnswer>,
): (enabled: boolean) => void {
  const toast = useToast();

  return (enabled: boolean) => {
    write(enabled).then((answer) => {
      const reason = automationToggleRefusal(answer, enabled);

      if (reason !== undefined) {
        toast({
          words: reason,
          replayUnmasked: true,
          tone: STATUS_TONE.DANGER,
          failure: {
            surface: FAILURE_SURFACE.AUTOMATION_TOGGLE,
            cause: answer,
            about: { automationId: automation.id },
          },
        });
      }
    });
  };
}

const UNREADABLE_TIME = "Write the time as 2:00 AM.";

const UNREADABLE_DATE = "Write the date as Nov 27.";

function ClockField({
  hour,
  minute,
  inputRef,
  describedBy,
  invalid,
  onClock,
  onUnreadable,
}: {
  hour: number;
  minute: number;
  inputRef: RefObject<HTMLInputElement | null>;
  describedBy: string | undefined;
  invalid: boolean | undefined;
  onClock: (clock: { readonly hour: number; readonly minute: number }) => void;
  onUnreadable: (unreadable: boolean) => void;
}): React.JSX.Element {
  const [typed, setTyped] = useState<string | undefined>(undefined);
  const unreadable = typed !== undefined && clockOfWords(typed) === undefined;
  useEffect(() => {
    onUnreadable(unreadable);

    return () => onUnreadable(false);
  }, [unreadable, onUnreadable]);

  return (
    <TextField
      ref={inputRef}
      label="Time"
      describedBy={describedBy}
      invalid={invalid === true || unreadable}
      value={typed ?? clockText(hour, minute)}
      onEscape={() => inputRef.current?.blur()}
      onChange={(text) => {
        setTyped(text);
        const clock = clockOfWords(text);

        if (clock !== undefined) onClock(clock);
      }}
      onBlur={() => setTyped(unreadable ? typed : undefined)}
    />
  );
}

function DateField({
  date,
  timezone,
  inputRef,
  describedBy,
  invalid,
  onDate,
  onUnreadable,
}: {
  date: string;
  timezone: string;
  inputRef: RefObject<HTMLInputElement | null>;
  describedBy: string | undefined;
  invalid: boolean | undefined;
  onDate: (date: string) => void;
  onUnreadable: (unreadable: boolean) => void;
}): React.JSX.Element {
  const [typed, setTyped] = useState<string | undefined>(undefined);
  const now = useMinute();

  const unreadable =
    typed !== undefined && onceDateOf(typed, new Date(now), timezone) === undefined;

  useEffect(() => {
    onUnreadable(unreadable);

    return () => onUnreadable(false);
  }, [unreadable, onUnreadable]);

  return (
    <TextField
      ref={inputRef}
      label="Date"
      describedBy={describedBy}
      invalid={invalid === true || unreadable}
      value={typed ?? onceDateText(date)}
      onEscape={() => inputRef.current?.blur()}
      onChange={(text) => {
        setTyped(text);
        const day = onceDateOf(text, new Date(), timezone);

        if (day !== undefined) onDate(day);
      }}
      onBlur={() => setTyped(unreadable ? typed : undefined)}
    />
  );
}

function OwnerRow({
  owner,
  owners,
  mine,
  workspace,
  onOwner,
}: {
  owner: AutomationScope;
  owners: readonly { value: AutomationScope; label: string }[];
  mine: boolean;
  workspace: Workspace | undefined;
  onOwner: (owner: AutomationScope) => void;
}): React.JSX.Element {
  const parse = optionValue(owners);

  return (
    <PickerRow
      width={CHIP_WIDTH.MIN_FIELD}
      label="Owner"
      labelReplayUnmasked
      detail={
        <ReplayUnmask>
          {owner === AUTOMATION_SCOPE.WORKSPACE ? (
            <>
              Everyone in <ReplayMask>{workspace?.name ?? "the workspace"}</ReplayMask> can see,
              run, and change it.
            </>
          ) : (
            AUTOMATION_EDITOR_WORDS.PERSONAL_OWNER_DETAIL
          )}
        </ReplayUnmask>
      }
      value={owner}
      valueLabel={automationOwnerName(owner, workspace?.name, mine)}
      replayUnmasked
      valueIcon={
        <OwnerMark owner={owner} workspace={workspace} mine={mine} size={OWNER_MARK_SIZE.INLINE} />
      }
      rows={owners.map((each) => ({
        id: each.value,
        label: each.label,
        replayMasked: each.value === AUTOMATION_SCOPE.WORKSPACE,
        icon: (
          <OwnerMark
            owner={each.value}
            workspace={workspace}
            mine={mine}
            size={OWNER_MARK_SIZE.ROW}
          />
        ),
      }))}
      noMatch="No owners match"
      onPick={(id) => {
        const picked = parse(id);

        if (picked !== undefined) onOwner(picked);
      }}
    />
  );
}

function MakerRow({ maker, at }: { maker: Actor; at: number }): React.JSX.Element | null {
  const now = useMinute();

  if (maker.kind === ACTOR_KIND.SOMEONE) return null;
  const who = maker.kind === ACTOR_KIND.PERSON && maker.you ? "you" : "this member";

  return (
    <SettingsRow
      label={<ReplayUnmask>Created by</ReplayUnmask>}
      description={
        <ReplayUnmask>
          Runs as {who}. Created {dateOfText(at, now)}.
        </ReplayUnmask>
      }
    >
      {() => (
        <SettingsRowValue>
          <ActorRef actor={maker} />
        </SettingsRowValue>
      )}
    </SettingsRow>
  );
}

function switchedOffName(connection: string): string {
  const account = integrationConnectionOf(connection);

  if (account === undefined) return connection;
  const name = INTEGRATION_NAME[account.provider];

  return account.place === 1 ? name : `${name} (account ${account.place})`;
}

function ServersRow({
  mine,
  maker,
  workspaceId,
  disabled,
  onSwitch,
}: {
  mine: boolean;
  maker: Actor;
  workspaceId: string | undefined;
  disabled: readonly string[];
  onSwitch: (disabled: readonly string[]) => void;
}): React.JSX.Element {
  if (!mine) {
    const named = maker.kind !== ACTOR_KIND.SOMEONE;
    const name = named ? <ActorRef actor={maker} sentence /> : "its creator";
    const theirs = named ? <ActorRef actor={maker} sentence possessive /> : "its creator's";

    return (
      <SettingsRow
        label={<ReplayUnmask>{MCP_SERVER_LABEL.many}</ReplayUnmask>}
        description={
          <ReplayUnmask>
            Runs use <ReplayMask>{theirs}</ReplayMask> connections, which only{" "}
            <ReplayMask>{name}</ReplayMask> can list here.
          </ReplayUnmask>
        }
      >
        {() => (
          <SettingsRowValue>{switchedOffWords(disabled.map(switchedOffName))}</SettingsRowValue>
        )}
      </SettingsRow>
    );
  }

  return (
    <OwnServersRow
      workspaceId={workspaceId}
      disabled={disabled}
      onSwitch={onSwitch}
      readFailure={FAILURE_SURFACE.AUTOMATION_INTEGRATIONS_READ}
    />
  );
}

function optionValue<Value extends string>(
  options: readonly { value: Value; label: string }[],
): (raw: string) => Value | undefined {
  return (raw) => options.find((option) => option.value === raw)?.value;
}

function nextRunsText(draft: AutomationDraft, now: Date): string | undefined {
  const [next] = draftNextRuns(draft, now, 1);

  return next === undefined
    ? undefined
    : nextRunWords(dayAndTimeText(next), draftDailyRuns(draft, now));
}

const scheduleKindOf = optionValue(SCHEDULE_KINDS);

const SCHEDULE_FIELD = {
  CRON: "cron",
  CLOCK: "clock",
} as const;

function ScheduleRows({
  draft,
  problem,
  onSchedule,
  onTimezone,
  onUnreadable,
}: {
  draft: AutomationDraft;
  problem: string | undefined;
  onSchedule: (schedule: ScheduleDraft) => void;
  onTimezone: (timezone: string) => void;
  onUnreadable: (words: string | undefined) => void;
}): React.JSX.Element {
  const now = new Date(useMinute());
  const cron = useRef<HTMLInputElement>(null);
  const day = useRef<HTMLInputElement>(null);
  const time = useRef<HTMLInputElement>(null);
  const { schedule, timezone } = draft;
  const zones = TIME_ZONES.includes(timezone) ? TIME_ZONES : [timezone, ...TIME_ZONES];
  const once = schedule.kind === SCHEDULE_KIND.ONCE;
  const [unreadableDate, setUnreadableDate] = useState(false);
  const [unreadableTime, setUnreadableTime] = useState(false);

  const unreadable = unreadableDate
    ? UNREADABLE_DATE
    : unreadableTime
      ? UNREADABLE_TIME
      : undefined;

  useEffect(() => {
    onUnreadable(unreadable);

    return () => onUnreadable(undefined);
  }, [unreadable, onUnreadable]);

  const read = problem === undefined ? undefined : readSchedule(scheduleOf(draft), now);

  const zoneRefused =
    read !== undefined && Result.isFailure(read) && read.failure === SCHEDULE_REFUSAL.TIMEZONE;

  return (
    <>
      <SelectRow
        width={CHIP_WIDTH.MIN_FIELD}
        label="Runs"
        labelReplayUnmasked
        detail={nextRunsText(draft, now)}
        value={schedule.kind}
        options={SCHEDULE_KINDS}
        parse={scheduleKindOf}
        onChange={(kind) => onSchedule(withScheduleKind(draft, kind, new Date()))}
      />
      <RevealChoice
        value={schedule.kind === SCHEDULE_KIND.CUSTOM ? SCHEDULE_FIELD.CRON : SCHEDULE_FIELD.CLOCK}
      >
        {(field) =>
          field === SCHEDULE_FIELD.CRON ? (
            <SettingsRow
              label={<ReplayUnmask>Cron</ReplayUnmask>}
              error={zoneRefused ? undefined : inputProblem(problem)}
            >
              {(control) => (
                <span className={AUTOMATION_FIELD}>
                  <TextField
                    ref={cron}
                    label="Cron"
                    describedBy={control["aria-describedby"]}
                    invalid={control["aria-invalid"]}
                    font={TEXT_FIELD_FONT.MONO}
                    autoCorrect={false}
                    spellCheck={false}
                    value={schedule.cron}
                    onEscape={() => cron.current?.blur()}
                    onChange={(text) => onSchedule({ ...schedule, cron: text })}
                  />
                </span>
              )}
            </SettingsRow>
          ) : (
            <SettingsRow
              label={
                <ReplayUnmask>
                  {once
                    ? "Date and time"
                    : schedule.kind === SCHEDULE_KIND.WEEKLY
                      ? "Day and time"
                      : "Time"}
                </ReplayUnmask>
              }
              error={zoneRefused ? undefined : inputProblem(problem)}
            >
              {(control) => (
                <>
                  {schedule.kind === SCHEDULE_KIND.WEEKLY ? (
                    <Picker
                      width={CHIP_WIDTH.MIN_FIELD}
                      label="Day"
                      replayUnmasked
                      value={String(schedule.weekday)}
                      valueLabel={WEEKDAYS[schedule.weekday] ?? WEEKDAYS[0]}
                      rows={WEEKDAYS.map((day, weekday) => ({ id: String(weekday), label: day }))}
                      noMatch={NO_MATCH.DAYS}
                      onPick={(id) => onSchedule({ ...schedule, weekday: Number(id) })}
                    />
                  ) : null}
                  {once ? (
                    <span className={AUTOMATION_FIELD}>
                      <DateField
                        inputRef={day}
                        date={schedule.date}
                        timezone={timezone}
                        describedBy={control["aria-describedby"]}
                        invalid={control["aria-invalid"]}
                        onDate={(date) => onSchedule({ ...schedule, date })}
                        onUnreadable={setUnreadableDate}
                      />
                    </span>
                  ) : null}
                  {schedule.kind === SCHEDULE_KIND.HOURLY ? (
                    <Picker
                      width={CHIP_WIDTH.MIN_FIELD}
                      label="Minutes past the hour"
                      replayUnmasked
                      value={String(schedule.minute)}
                      valueLabel={hourlyLabel(schedule.minute)}
                      rows={HOURLY_MINUTES.map((minute) => ({
                        id: String(minute),
                        label: hourlyLabel(minute),
                      }))}
                      noMatch={NO_MATCH.TIMES}
                      onPick={(id) => onSchedule({ ...schedule, minute: Number(id) })}
                    />
                  ) : (
                    <span
                      className={`${AUTOMATION_FIELD} automation-time-field [[data-ui-profile=web]_&]:w-automation-time`}
                    >
                      <ClockField
                        inputRef={time}
                        hour={schedule.hour}
                        minute={schedule.minute}
                        describedBy={control["aria-describedby"]}
                        invalid={control["aria-invalid"]}
                        onClock={(clock) => onSchedule({ ...schedule, ...clock })}
                        onUnreadable={setUnreadableTime}
                      />
                    </span>
                  )}
                </>
              )}
            </SettingsRow>
          )
        }
      </RevealChoice>
      <PickerRow
        width={CHIP_WIDTH.MIN_FIELD}
        label={AUTOMATION_EDITOR_WORDS.TIME_ZONE}
        labelReplayUnmasked
        value={timezone}
        valueLabel={zoneLabel(timezone)}
        rows={zones.map((zone) => ({ id: zone, label: zoneLabel(zone) }))}
        placeholder={AUTOMATION_EDITOR_WORDS.SEARCH_ZONES}
        noMatch={AUTOMATION_EDITOR_WORDS.NO_ZONES}
        error={zoneRefused ? inputProblem(problem) : undefined}
        onPick={onTimezone}
      />
    </>
  );
}

const PROMPT_ROWS = 5;

const SCHEDULED_ROWS = {
  [AUTOMATION_EDITOR_SECTION.WHEN]: [
    { described: false, controls: [SETTINGS_SKELETON_CONTROL.SELECT] },
    { described: true, controls: [SETTINGS_SKELETON_CONTROL.SELECT] },
    { described: false, controls: [SETTINGS_SKELETON_CONTROL.SELECT] },
    { described: false, controls: [SETTINGS_SKELETON_CONTROL.SELECT] },
  ],
  [AUTOMATION_EDITOR_SECTION.WHO_RUNS_IT]: [
    { described: true, controls: [SETTINGS_SKELETON_CONTROL.CHOICE] },
    { described: true, controls: [SETTINGS_SKELETON_CONTROL.SELECT] },
  ],
  [AUTOMATION_EDITOR_SECTION.DELIVERY_AND_ADVANCED]: [
    { described: true, controls: [SETTINGS_SKELETON_CONTROL.MORE] },
  ],
} as const satisfies Record<string, readonly SettingsRowSkeletonLayout[]>;

const SKELETON_NAME = { TITLE: "160px" } as const;

const SKELETON_ACTS = { STATUS: "34px", RUN_NOW: "100px", SAVE: "56px" } as const;

const ICON_PRESS_WIDTH = "var(--ui-control-height)";

const READING_AUTOMATION = loadingWords("the automation");

const NEW_AUTOMATION = "New automation";

const AUTOMATIONS_PLACE = "Automations";

const UNTITLED_AUTOMATION = "Untitled automation";

function EditorTitle({
  automation,
  name,
  nameField,
  invalid,
  onName,
}: {
  automation: AutomationSummary | undefined;
  name: string;
  nameField: RefObject<HTMLInputElement | null>;
  invalid: boolean;
  onName: (name: string) => void;
}): React.JSX.Element {
  return (
    <Inline gap={GAP.CONTROL} wrap={false}>
      <ActorMark
        actor={
          automation === undefined
            ? { kind: ACTOR_KIND.AUTOMATION, name: NEW_AUTOMATION, state: ACTOR_STATE.REST }
            : automationActor(automation)
        }
        size={ACTOR_SIZE.PAGE}
      />
      <TextField
        ref={nameField}
        size={TEXT_FIELD_SIZE.TITLE}
        label="Automation name"
        placeholder={automation === undefined ? NEW_AUTOMATION : UNTITLED_AUTOMATION}
        invalid={invalid}
        value={name}
        onEscape={() => nameField.current?.blur()}
        onChange={onName}
      />
    </Inline>
  );
}

const ACTIONS_THING = "Automation";

export function runNowAction(running: boolean, onRunNow: () => void): MenuAction {
  return { label: "Run now", icon: <PlayIcon />, disabled: running, onSelect: onRunNow };
}

export function automationActionGroups({
  openManager,
  links,
  runNow,
  turn,
  takeOver,
  onDelete,
}: {
  openManager?: MenuAction | undefined;
  links: readonly MenuAction[];
  runNow: MenuAction | undefined;
  turn?: MenuAction | undefined;
  takeOver?: MenuAction | undefined;
  onDelete: () => void;
}): MenuAction[][] {
  return [
    openManager === undefined ? [] : [openManager],
    [...links],
    [runNow, turn].filter(Predicate.isNotUndefined),
    takeOver === undefined ? [] : [takeOver],
    [{ label: "Delete", icon: <GLYPH.DELETE />, onSelect: onDelete, danger: true }],
  ].filter((group) => group.length > 0);
}

function AutomationActions({
  automation,
  onDelete,
  running,
  onRunNow,
  lead,
  heading,
}: {
  automation: AutomationSummary | undefined;
  onDelete: () => void;
  running: boolean;
  onRunNow: () => void;
  lead?: readonly MenuAction[][];
  heading?: ReactNode;
}): React.JSX.Element {
  const menu = useMenu(true);
  const linkItemsOf = useLinkItems();

  const own =
    automation === undefined
      ? []
      : automationActionGroups({
          links: linkItemsOf({ kind: LINK_DESTINATION.AUTOMATION, automationId: automation.id }),
          runNow: lead === undefined ? undefined : runNowAction(running, onRunNow),
          onDelete,
        });

  return (
    <>
      <MoreButton thing={ACTIONS_THING} {...menu.trigger()} />
      {menu.drawn === undefined ? null : (
        <ActionMenu
          label={moreLabel(ACTIONS_THING)}
          replayUnmasked
          menu={menu.drawn}
          heading={heading}
          groups={[...(lead === undefined ? [] : [...lead, ...phoneFindGroups()]), ...own].filter(
            (group) => group.length > 0,
          )}
          onClose={menu.close}
        />
      )}
    </>
  );
}

function EditorToolbarFrame({
  pickUp,
  onBack,
  children,
}: {
  pickUp: ToolbarPickUp;
  onBack: () => void;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <div className="automation-toolbar flex-none @container/automation-toolbar">
      <Toolbar
        trail={[{ label: AUTOMATIONS_PLACE, icon: <ZapIcon />, onPress: onBack }]}
        pickUp={pickUp}
        actions={<ReplayUnmask>{children}</ReplayUnmask>}
      />
    </div>
  );
}

function EditorStatus({ children }: { children: ReactNode }): React.JSX.Element {
  return <span className="automation-editor-status whitespace-nowrap">{children}</span>;
}

interface RunsControl {
  readonly shown: boolean;
  readonly screen: string | undefined;
  readonly onPress: () => void;
}

const AUTOMATIONS_PLACE_NAME = "automations";

function AutomationsBack({ onBack }: { onBack: () => void }): React.JSX.Element {
  return <BackButton label={AUTOMATIONS_PLACE} place={AUTOMATIONS_PLACE_NAME} onBack={onBack} />;
}

const RUNS_LABEL = "Runs";

function EditorToolbar({
  automation,
  pickUp,
  dirty,
  saving,
  saveRefused,
  onBack,
  onSave,
  onToggle,
  onDelete,
  running,
  onRunNow,
  runs,
  narrow,
}: {
  automation: AutomationSummary | undefined;
  pickUp: ToolbarPickUp;
  dirty: boolean;
  saving: boolean;
  saveRefused: boolean;
  onBack: () => void;
  onSave: () => void;
  onToggle: (enabled: boolean) => Promise<AutomationWriteAnswer>;
  onDelete: () => void;
  running: boolean;
  onRunNow: () => void;
  runs: RunsControl;
  narrow: boolean;
}): React.JSX.Element {
  const runsLabel = runs.shown ? "Hide runs" : "Show runs";

  const status =
    automation === undefined
      ? "Not created yet"
      : saving
        ? "Saving"
        : dirty
          ? "Unsaved changes"
          : "Saved";

  if (narrow) {
    const lead: MenuAction[][] = [
      [
        {
          label: automation === undefined ? "Create" : "Save",
          icon: <SaveIcon />,
          disabled: saving || !(automation === undefined || dirty),
          onSelect: onSave,
        },
      ],
      automation === undefined
        ? []
        : [
            {
              label: automation.enabled ? "On" : "Off",
              detail: automation.name,
              replayMasked: true,
              checked: automation.enabled,
              mark: MENU_ITEM_MARK.SWITCH,
              onSelect: () => onToggle(!automation.enabled),
            },
          ],
      [{ label: RUNS_LABEL, icon: <HistoryIcon />, onSelect: runs.onPress }],
    ];

    return (
      <PhoneHead
        place="automation"
        start={<AutomationsBack onBack={onBack} />}
        pickUp={pickUp}
        end={
          <AutomationActions
            automation={automation}
            onDelete={onDelete}
            running={running}
            onRunNow={onRunNow}
            lead={lead.filter((group) => group.length > 0)}
            heading={<ReplayUnmask>{status}</ReplayUnmask>}
          />
        }
      />
    );
  }

  return (
    <EditorToolbarFrame pickUp={pickUp} onBack={onBack}>
      <EditorStatus>
        <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED} as={TEXT_ELEMENT.SPAN}>
          {status}
        </Text>
      </EditorStatus>
      {automation === undefined ? null : (
        <FoldingButton
          label="Run now"
          icon={<PlayIcon />}
          variant={BUTTON_VARIANT.OUTLINE}
          busy={running}
          busyLabel="Starting"
          onClick={onRunNow}
        />
      )}
      <Button
        variant={BUTTON_VARIANT.PRIMARY}
        busy={saving}
        busyLabel="Saving"
        succeeded={!saveRefused}
        disabled={!(automation === undefined || dirty)}
        onClick={onSave}
      >
        {automation === undefined ? "Create automation" : "Save"}
      </Button>
      {automation === undefined ? null : (
        <>
          <AutomationSwitch automation={automation} write={onToggle} />
          <AutomationActions
            automation={automation}
            onDelete={onDelete}
            running={running}
            onRunNow={onRunNow}
          />
        </>
      )}
      {runs.screen === undefined ? (
        <Tooltip label={runsLabel} command={APP_COMMAND.TOGGLE_SIDE_PANEL} fixedCopy>
          <IconButton
            icon={<SidePanelIcon />}
            label={runsLabel}
            aria-expanded={runs.shown}
            onClick={runs.onPress}
          />
        </Tooltip>
      ) : (
        <Tooltip label={RUNS_LABEL} fixedCopy>
          <IconButton
            icon={<HistoryIcon />}
            label={RUNS_LABEL}
            aria-controls={runs.screen}
            onClick={runs.onPress}
          />
        </Tooltip>
      )}
    </EditorToolbarFrame>
  );
}

function toggled<Value>(list: readonly Value[], value: Value, on: boolean): readonly Value[] {
  return on
    ? [...list.filter((each) => each !== value), value]
    : list.filter((each) => each !== value);
}

function GitHubSettingsRows({
  event,
  settings,
  onSettings,
}: {
  event: GitHubTriggerEvent;
  settings: GitHubTriggerSettings;
  onSettings: (settings: GitHubTriggerSettings) => void;
}): React.JSX.Element {
  return (
    <Reveal shown={event !== GITHUB_TRIGGER_EVENT.CHECK_FAILED}>
      {GITHUB_SENDERS.map((choice) => (
        <SwitchRow
          key={choice.value}
          label={choice.label}
          labelReplayUnmasked
          detail={
            choice.detail === undefined ? undefined : <ReplayUnmask>{choice.detail}</ReplayUnmask>
          }
          checked={settings.senders.includes(choice.value)}
          onChange={(on) =>
            onSettings({ ...settings, senders: toggled(settings.senders, choice.value, on) })
          }
        />
      ))}
      <Reveal shown={event === GITHUB_TRIGGER_EVENT.PULL_REQUEST_UPDATED}>
        {PULL_REQUEST_MOMENTS.map((choice) => (
          <SwitchRow
            key={choice.value}
            label={choice.label}
            labelReplayUnmasked
            detail={
              choice.detail === undefined ? undefined : <ReplayUnmask>{choice.detail}</ReplayUnmask>
            }
            checked={settings.moments.includes(choice.value)}
            onChange={(on) =>
              onSettings({ ...settings, moments: toggled(settings.moments, choice.value, on) })
            }
          />
        ))}
      </Reveal>
      <Reveal shown={PULL_REQUEST_EVENTS.has(event)}>
        <Reveal shown={event !== GITHUB_TRIGGER_EVENT.PULL_REQUEST_MERGED}>
          <SwitchRow
            label={GITHUB_SWITCH_WORDS.SKIP_DRAFTS}
            labelReplayUnmasked
            checked={!settings.drafts}
            onChange={(skip) => onSettings({ ...settings, drafts: !skip })}
          />
        </Reveal>
        <SwitchRow
          label={GITHUB_SWITCH_WORDS.INCLUDE_FORKS}
          labelReplayUnmasked
          detail={<ReplayUnmask>{GITHUB_SWITCH_WORDS.FORKS_DETAIL}</ReplayUnmask>}
          checked={settings.forks}
          onChange={(forks) => onSettings({ ...settings, forks })}
        />
      </Reveal>
      <Reveal shown={event === GITHUB_TRIGGER_EVENT.RELEASE_PUBLISHED}>
        <SwitchRow
          label={GITHUB_SWITCH_WORDS.INCLUDE_PRERELEASES}
          labelReplayUnmasked
          checked={settings.prereleases}
          onChange={(prereleases) => onSettings({ ...settings, prereleases })}
        />
      </Reveal>
    </Reveal>
  );
}

function FilterRow({
  label,
  detail,
  values,
  problem,
  onValues,
}: {
  label: string;
  detail: string;
  values: readonly string[];
  problem: string | undefined;
  onValues: (values: readonly string[]) => void;
}): React.JSX.Element {
  const field = useRef<HTMLInputElement>(null);
  const [text, setText] = useState(() => values.join(", "));

  return (
    <SettingsRow
      label={<ReplayUnmask>{label}</ReplayUnmask>}
      description={<ReplayUnmask>{detail}</ReplayUnmask>}
      error={inputProblem(problem)}
    >
      {(control) => (
        <span className={AUTOMATION_FIELD}>
          <TextField
            ref={field}
            label={label}
            describedBy={control["aria-describedby"]}
            invalid={control["aria-invalid"]}
            autoCorrect={false}
            spellCheck={false}
            placeholder="All"
            value={text}
            onEscape={() => field.current?.blur()}
            onChange={(typed) => {
              setText(typed);
              onValues(filterValuesOf(typed));
            }}
          />
        </span>
      )}
    </SettingsRow>
  );
}

const sentryEventOf = optionValue(SENTRY_EVENTS);

function SentryRows({
  draft,
  sentry,
  canInstall,
  withheld,
  problems,
  onDraft,
}: {
  draft: AutomationDraft;
  sentry: SentryOffer;
  canInstall: boolean;
  withheld: boolean;
  problems: DraftProblems;
  onDraft: (patch: Partial<AutomationDraft>) => void;
}): React.JSX.Element {
  if (withheld) {
    return (
      <SettingsRow
        label={<ReplayUnmask>Sentry isn't available</ReplayUnmask>}
        description={<ReplayUnmask>{SENTRY_WITHHELD}</ReplayUnmask>}
      >
        {() => null}
      </SettingsRow>
    );
  }

  if (sentry.read !== undefined && sentry.read.installations.length === 0) {
    return (
      <SettingsRow
        label={<ReplayUnmask>{SENTRY_WORDS.NOT_INSTALLED}</ReplayUnmask>}
        description={
          canInstall ? undefined : <ReplayUnmask>{SENTRY_WORDS.ASK_TO_INSTALL}</ReplayUnmask>
        }
        error={
          sentry.refusal === undefined
            ? undefined
            : {
                words: sentry.refusal,
                failure: failureShown({
                  surface: FAILURE_SURFACE.AUTOMATION_SENTRY_INSTALL,
                  cause: FAILURE_CONDITION.REFUSED,
                  refused: true,
                }),
              }
        }
      >
        {() =>
          canInstall ? (
            <ReplayUnmask>
              <Button
                variant={BUTTON_VARIANT.PRIMARY}
                busy={sentry.installing}
                busyLabel="Opening Sentry"
                onClick={sentry.onInstall}
              >
                {SENTRY_WORDS.INSTALL}
              </Button>
            </ReplayUnmask>
          ) : null
        }
      </SettingsRow>
    );
  }

  const trigger = draft.integrationTrigger;
  const filters = integrationFiltersOf(trigger);

  const filter = (next: IntegrationTriggerFilters) => onDraft(withIntegrationFilters(draft, next));

  return (
    <>
      {sentry.failed ? (
        <SettingsRow
          label={<ReplayUnmask>Sentry</ReplayUnmask>}
          below={() => (
            <ReplayUnmask>
              <ErrorState
                onRetry={sentry.onRetry}
                failure={unreadShown(FAILURE_SURFACE.AUTOMATION_SENTRY_READ)}
              >
                {SENTRY_UNREAD}
              </ErrorState>
            </ReplayUnmask>
          )}
        />
      ) : null}
      <SelectRow
        width={CHIP_WIDTH.MIN_FIELD}
        label="Event"
        labelReplayUnmasked
        detail={SENTRY_EVENTS.find((each) => each.value === trigger.event)?.detail}
        value={trigger.event}
        options={SENTRY_EVENTS}
        parse={sentryEventOf}
        onChange={(event) => onDraft(withIntegrationEvent(draft, event))}
      />
      <FilterRow
        label={SENTRY_WORDS.PROJECTS}
        detail={SENTRY_WORDS.PROJECTS_DETAIL}
        values={filters.project ?? []}
        problem={filterAdmitted(filters.project) ? undefined : problems[DRAFT_FIELD.FILTERS]}
        onValues={(project) => filter({ project })}
      />
      {triggerEventFilters(trigger.provider, trigger.event).includes(
        INTEGRATION_TRIGGER_FILTER.ENVIRONMENT,
      ) ? (
        <FilterRow
          label={SENTRY_WORDS.ENVIRONMENTS}
          detail={SENTRY_WORDS.ENVIRONMENTS_DETAIL}
          values={filters.environment ?? []}
          problem={filterAdmitted(filters.environment) ? undefined : problems[DRAFT_FIELD.FILTERS]}
          onValues={(environment) => filter({ environment })}
        />
      ) : null}
      <SettingsRow
        label={<ReplayUnmask>{SENTRY_WORDS.LEVELS}</ReplayUnmask>}
        description={<ReplayUnmask>{SENTRY_WORDS.LEVELS_DETAIL}</ReplayUnmask>}
        below={() => (
          <ReplayUnmask>
            <ChoiceList
              legend="Levels"
              select={CHOICE_SELECT.MANY}
              look={CHOICE_LOOK.PILL}
              options={SENTRY_LEVELS}
              value={filters.level ?? []}
              onChange={(level) => filter({ level })}
            />
          </ReplayUnmask>
        )}
      />
    </>
  );
}

const slackEventOf = optionValue(SLACK_EVENTS);

function SlackRows({
  draft,
  slackBot,
  workspaceId,
  canConnect,
  unread,
  problems,
  onDraft,
}: {
  draft: AutomationDraft;
  slackBot: boolean | undefined;
  workspaceId: string | undefined;
  canConnect: boolean;
  unread: (() => void) | undefined;
  problems: DraftProblems;
  onDraft: (patch: Partial<AutomationDraft>) => void;
}): React.JSX.Element {
  const install = useMutation(actMutation(ACT_KIND.WORKSPACE_SLACK_BOT_INSTALL));
  const trigger = draft.integrationTrigger;
  const channels = integrationFiltersOf(trigger).channel;
  const refusal = install.error?.message;

  const opening = useRef(false);

  const connect = () => {
    if (opening.current || workspaceId === undefined) return;
    opening.current = true;
    install.mutate(
      { workspaceId },
      {
        onSettled: () => {
          opening.current = false;
        },
      },
    );
  };

  return (
    <>
      {unread === undefined ? null : (
        <SettingsRow
          label={<ReplayUnmask>Slack</ReplayUnmask>}
          below={() => (
            <ReplayUnmask>
              <ErrorState
                onRetry={unread}
                failure={unreadShown(FAILURE_SURFACE.WORKSPACE_SLACK_BOT_READ)}
              >
                {SLACK_UNREAD}
              </ErrorState>
            </ReplayUnmask>
          )}
        />
      )}
      {slackBot !== false ? null : (
        <SettingsRow
          label={<ReplayUnmask>{SLACK_WORDS.NOT_CONNECTED}</ReplayUnmask>}
          description={<ReplayUnmask>{SLACK_WORDS.NOT_CONNECTED_DETAIL}</ReplayUnmask>}
          error={
            refusal === undefined
              ? undefined
              : {
                  words: refusal,
                  failure: failureShown({
                    surface: FAILURE_SURFACE.WORKSPACE_SLACK_BOT,
                    cause: FAILURE_CONDITION.REFUSED,
                    refused: true,
                  }),
                }
          }
        >
          {() =>
            canConnect ? (
              <ReplayUnmask>
                <Button
                  variant={BUTTON_VARIANT.PRIMARY}
                  busy={install.isPending}
                  busyLabel="Opening Slack"
                  disabled={workspaceId === undefined}
                  onClick={connect}
                >
                  {SLACK_WORDS.CONNECT}
                </Button>
              </ReplayUnmask>
            ) : null
          }
        </SettingsRow>
      )}
      <SelectRow
        width={CHIP_WIDTH.MIN_FIELD}
        label="Event"
        labelReplayUnmasked
        detail={SLACK_EVENTS.find((each) => each.value === trigger.event)?.detail}
        value={trigger.event}
        options={SLACK_EVENTS}
        parse={slackEventOf}
        onChange={(event) => onDraft(withIntegrationEvent(draft, event))}
      />
      <FilterRow
        label={SLACK_WORDS.CHANNELS}
        detail={SLACK_WORDS.CHANNELS_DETAIL}
        values={channels ?? []}
        problem={filterAdmitted(channels) ? undefined : problems[DRAFT_FIELD.FILTERS]}
        onValues={(channel) => onDraft(withIntegrationFilters(draft, { channel }))}
      />
    </>
  );
}

const linearEventOf = optionValue(LINEAR_EVENTS);

const LINEAR_UNREAD = readFailedWords("the workspace's Linear");

function LinearRows({
  draft,
  linear,
  workspaceId,
  canConnect,
  withheld,
  unread,
  problems,
  onDraft,
}: {
  draft: AutomationDraft;
  linear: WorkspaceLinear | undefined;
  workspaceId: string | undefined;
  canConnect: boolean;
  withheld: boolean;
  unread: (() => void) | undefined;
  problems: DraftProblems;
  onDraft: (patch: Partial<AutomationDraft>) => void;
}): React.JSX.Element {
  const install = useMutation(actMutation(ACT_KIND.WORKSPACE_LINEAR_INSTALL));
  const refusal = install.error?.message;
  const opening = useRef(false);

  if (withheld) {
    return (
      <SettingsRow
        label={<ReplayUnmask>Linear isn't available</ReplayUnmask>}
        description={<ReplayUnmask>{LINEAR_WORDS.WITHHELD}</ReplayUnmask>}
      >
        {() => null}
      </SettingsRow>
    );
  }

  const connect = () => {
    if (opening.current || workspaceId === undefined) return;
    opening.current = true;
    install.mutate(
      { workspaceId },
      {
        onSettled: () => {
          opening.current = false;
        },
      },
    );
  };

  const trigger = draft.integrationTrigger;
  const filters = integrationFiltersOf(trigger);
  const shown = triggerEventFilters(trigger.provider, trigger.event);

  const filter = (next: IntegrationTriggerFilters) => onDraft(withIntegrationFilters(draft, next));

  return (
    <>
      {unread === undefined ? null : (
        <SettingsRow
          label={<ReplayUnmask>Linear</ReplayUnmask>}
          below={() => (
            <ReplayUnmask>
              <ErrorState
                onRetry={unread}
                failure={unreadShown(FAILURE_SURFACE.WORKSPACE_LINEAR_READ)}
              >
                {LINEAR_UNREAD}
              </ErrorState>
            </ReplayUnmask>
          )}
        />
      )}
      {linear === undefined || linear.organizations.length > 0 ? null : (
        <SettingsRow
          label={<ReplayUnmask>{LINEAR_WORDS.NOT_CONNECTED}</ReplayUnmask>}
          description={<ReplayUnmask>{LINEAR_WORDS.NOT_CONNECTED_DETAIL}</ReplayUnmask>}
          error={
            refusal === undefined
              ? undefined
              : {
                  words: refusal,
                  failure: failureShown({
                    surface: FAILURE_SURFACE.WORKSPACE_LINEAR,
                    cause: FAILURE_CONDITION.REFUSED,
                    refused: true,
                  }),
                }
          }
        >
          {() =>
            canConnect && linear.configured ? (
              <ReplayUnmask>
                <Button
                  variant={BUTTON_VARIANT.PRIMARY}
                  busy={install.isPending}
                  busyLabel="Opening Linear"
                  disabled={workspaceId === undefined}
                  onClick={connect}
                >
                  {LINEAR_WORDS.CONNECT}
                </Button>
              </ReplayUnmask>
            ) : null
          }
        </SettingsRow>
      )}
      <SelectRow
        width={CHIP_WIDTH.MIN_FIELD}
        label="Event"
        labelReplayUnmasked
        detail={LINEAR_EVENTS.find((each) => each.value === trigger.event)?.detail}
        value={trigger.event}
        options={LINEAR_EVENTS}
        parse={linearEventOf}
        onChange={(event) => onDraft(withIntegrationEvent(draft, event))}
      />
      {shown.includes(INTEGRATION_TRIGGER_FILTER.TEAM) ? (
        <FilterRow
          label={LINEAR_WORDS.TEAMS}
          detail={LINEAR_WORDS.TEAMS_DETAIL}
          values={filters.team ?? []}
          problem={filterAdmitted(filters.team) ? undefined : problems[DRAFT_FIELD.FILTERS]}
          onValues={(team) => filter({ team })}
        />
      ) : null}
      {shown.includes(INTEGRATION_TRIGGER_FILTER.LABEL) ? (
        <FilterRow
          label={LINEAR_WORDS.LABELS}
          detail={LINEAR_WORDS.LABELS_DETAIL}
          values={filters.label ?? []}
          problem={filterAdmitted(filters.label) ? undefined : problems[DRAFT_FIELD.FILTERS]}
          onValues={(label) => filter({ label })}
        />
      ) : null}
      {shown.includes(INTEGRATION_TRIGGER_FILTER.STATUS) ? (
        <FilterRow
          label={LINEAR_WORDS.STATUSES}
          detail={LINEAR_WORDS.STATUSES_DETAIL}
          values={filters.status ?? []}
          problem={filterAdmitted(filters.status) ? undefined : problems[DRAFT_FIELD.FILTERS]}
          onValues={(status) => filter({ status })}
        />
      ) : null}
    </>
  );
}

function ShownSecretRow({
  secret,
  onDone,
}: {
  secret: string;
  onDone: () => void;
}): React.JSX.Element {
  return (
    <SettingsRow label={WEBHOOK_WORDS.SECRET} description={WEBHOOK_WORDS.SECRET_ONCE}>
      {() => (
        <>
          <CopyField label="Secret" value={secret} what="secret" copy={copyThroughShell} />
          <Button onClick={onDone}>Done</Button>
        </>
      )}
    </SettingsRow>
  );
}

function WebhookRows({
  automation,
  secret,
  runs,
  onSecret,
  onSendTest,
  onReplayRun,
}: {
  automation: AutomationSummary | undefined;
  secret: string | undefined;
  runs: RunsRead;
  onSecret: (secret: string | undefined) => void;
  onSendTest: (payload: string) => Promise<string | undefined>;
  onReplayRun: (runId: string) => Promise<string | undefined>;
}): React.JSX.Element {
  const minting = useMutation(WEBHOOK_SECRET_MUTATION);

  const rotationAct = useConfirmAct(minting, {
    send: () => {
      if (automation === undefined) return Promise.resolve();
      onSecret(undefined);

      return minting.mutateAsync(automation.id).then((answer) => {
        if (!("failure" in answer)) onSecret(answer.webhookSecret);
      });
    },
    answered: (answer): ActionResult =>
      "failure" in answer
        ? {
            status: ACTION_RESULT_STATUS.REJECTED,
            reason: NEW_SECRET_REFUSAL_WORDS[answer.failure],
          }
        : ACCEPTED,
  });

  const rotation = useConfirmDialog(
    { subject: automation !== undefined, surfaceOpen: true },
    rotationAct,
    confirmFailure(FAILURE_SURFACE.AUTOMATION_SECRET_ROTATE, { automationId: automation?.id }),
  );

  const url =
    automation?.trigger.kind === AUTOMATION_TRIGGER.WEBHOOK ? automation.webhookUrl : undefined;

  if (automation === undefined || url === undefined) {
    return (
      <SettingsRow
        label={<ReplayUnmask>{WEBHOOK_WORDS.ADDRESS}</ReplayUnmask>}
        description={<ReplayUnmask>{WEBHOOK_WORDS.SAVE_FIRST}</ReplayUnmask>}
      >
        {() => null}
      </SettingsRow>
    );
  }

  return (
    <>
      <SettingsRow
        label={<ReplayUnmask>{WEBHOOK_WORDS.ADDRESS}</ReplayUnmask>}
        description={
          <ReplayUnmask>
            POST with the secret as <code>Authorization: Bearer</code>. The body shows in the run's
            transcript, so keep secrets out of it.
          </ReplayUnmask>
        }
      >
        {() => (
          <>
            <CopyField
              label={WEBHOOK_WORDS.ADDRESS}
              value={url}
              what="URL"
              copy={copyThroughShell}
            />
          </>
        )}
      </SettingsRow>
      {secret === undefined ? (
        <SettingsRow label={<ReplayUnmask>Secret</ReplayUnmask>}>
          {() => (
            <ReplayUnmask>
              <Button variant={BUTTON_VARIANT.OUTLINE} onClick={rotation.ask}>
                {WEBHOOK_WORDS.NEW_SECRET}
              </Button>
            </ReplayUnmask>
          )}
        </SettingsRow>
      ) : (
        <ShownSecretRow key={secret} secret={secret} onDone={() => onSecret(undefined)} />
      )}
      <WebhookCurlRow url={url} secret={secret} />
      <WebhookTestRow
        automationId={automation.id}
        runs={runs}
        onSendTest={onSendTest}
        onReplayRun={onReplayRun}
      />
      <ConfirmDialog
        open
        confirm={rotation}
        question={{
          title: WEBHOOK_WORDS.NEW_SECRET_TITLE,
          body: WEBHOOK_WORDS.NEW_SECRET_BODY,
          verb: WEBHOOK_WORDS.NEW_SECRET_VERB,
          running: WEBHOOK_WORDS.NEW_SECRET_RUNNING,
          replayUnmasked: true,
          loss: CONFIRM_LOSS.IRREVERSIBLE,
        }}
      />
    </>
  );
}

function ModelPicker({
  models,
  modelsFailed,
  readModels,
  onChoose,
}: {
  models: RunChoices["models"];
  modelsFailed: boolean;
  readModels: () => void;
  onChoose: (choice: ModelChoice) => void;
}): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const drawn = useDisclosure(open);
  const menuId = useId();
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  const close = () => {
    setOpen(false);
    trigger.current?.focus();
  };

  return (
    <div className="automation-model-picker relative flex min-w-0" ref={root}>
      <Chip
        ref={trigger}
        look={CHIP_LOOK.FIELD}
        width={CHIP_WIDTH.MIN_FIELD}
        chevron
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen(!open)}
      >
        <ChipName>
          <ReplayUnmask>Choose a model</ReplayUnmask>
        </ChipName>
      </Chip>
      {drawn.mounted ? (
        <ModelMenu
          leaving={drawn.leaving}
          ref={drawn.ref}
          id={menuId}
          align={POPOVER_ALIGN.END}
          models={models}
          failed={modelsFailed}
          onRetry={readModels}
          chosen={undefined}
          onChoose={(choice) => {
            onChoose(choice);
            setOpen(false);
          }}
          onClose={close}
          onLeave={(left) => {
            if (!(left instanceof Node && root.current?.contains(left))) setOpen(false);
          }}
        />
      ) : null}
    </div>
  );
}

function ModelRow({
  draft,
  mine,
  choices,
  onDraft,
}: {
  draft: AutomationDraft;
  mine: boolean;
  choices: RunChoices;
  onDraft: (patch: Partial<AutomationDraft>) => void;
}): React.JSX.Element {
  const shown = draft.choice ?? choices.defaultChoice;

  const note =
    shown !== undefined
      ? undefined
      : choices.defaultFailed
        ? "It runs on your default model, which couldn't be loaded."
        : "Your default model.";

  return (
    <SettingsRow
      label={<ReplayUnmask>Model</ReplayUnmask>}
      description={note === undefined ? undefined : <ReplayUnmask>{note}</ReplayUnmask>}
    >
      {() =>
        shown !== undefined ? (
          <AgentModelChip
            model={{ choice: shown, note: undefined, choose: (choice) => onDraft({ choice }) }}
            models={choices.models}
            modelsFailed={choices.modelsFailed}
            readModels={choices.readModels}
            usage={undefined}
            look={CHIP_LOOK.FIELD}
            width={CHIP_WIDTH.MIN_FIELD}
            startsNew={mine}
          />
        ) : choices.defaultFailed ? (
          <ModelPicker
            models={choices.models}
            modelsFailed={choices.modelsFailed}
            readModels={choices.readModels}
            onChoose={(choice) => onDraft({ choice })}
          />
        ) : null
      }
    </SettingsRow>
  );
}

const KEPT_AGENT_LABEL = RUNS_AGENT_WORDS.NO_LONGER_LISTED;

const AGENTS_UNREAD = readFailedWords("the workspace's agents");
const AGENT_SEARCH_FAILED = "Couldn't search for agents.";

const AGENT_DETAIL = "Each run is sent to it as a message, on its own model.";

const FIRST_RUN_LABEL = RUNS_AGENT_WORDS.FIRST_RUN;
const FIRST_RUN_ROW = "first-run";

const FIRST_RUN_DETAIL = "Later runs are sent to it.";

function managerRowDetail(agent: MentionableAgent): string | undefined {
  if (agent.summary === undefined || !isManager(agent.summary)) return undefined;

  const role = isChiefOfStaff(agent.summary)
    ? AUTOMATION_EDITOR_WORDS.CHIEF_OF_STAFF_ROLE
    : AUTOMATION_EDITOR_WORDS.MANAGER_ROLE;

  return agent.archived === true ? `${role} · Archived` : role;
}

function AgentRow({
  draft,
  savedAgentId,
  choices,
  onPickAgent,
}: {
  draft: AutomationDraft;
  savedAgentId: string | null;
  choices: RunChoices;
  onPickAgent: (agentId: string | null) => void;
}): React.JSX.Element {
  const {
    agents,
    found,
    models,
    searched: words,
    searchAgents,
    searchFailed,
    retryAgents,
  } = choices;

  const [picked, setPicked] = useState<MentionableAgent | undefined>(undefined);
  const known = useKnownNames();
  const place = useAgentRowPlace();
  const savedAgent = useListedAgent(savedAgentId);
  const draftedAgent = useListedAgent(draft.agentId);
  const drawn = { ...place, models: models ?? place.models };
  const detail = draft.agentId === null ? FIRST_RUN_DETAIL : AGENT_DETAIL;

  if (agents !== undefined && "failed" in agents) {
    return (
      <SettingsRow
        label={<ReplayUnmask>{AUTOMATION_EDITOR_WORDS.MANAGER}</ReplayUnmask>}
        description={<ReplayUnmask>{detail}</ReplayUnmask>}
        below={() => (
          <ReplayUnmask>
            <ErrorState
              onRetry={retryAgents}
              failure={unreadShown(FAILURE_SURFACE.AUTOMATION_AGENTS_READ)}
            >
              {AGENTS_UNREAD}
            </ErrorState>
          </ReplayUnmask>
        )}
      />
    );
  }

  const offered = managersFirst(
    (agents?.agents ?? []).map((agent) => mentionableAgent(agent, known.tasks, drawn.models)),
    (agent) => agent.summary,
  );

  const searched = found?.map((agent) => mentionableAgent(agent, known.tasks, drawn.models));

  const managerRow = (agent: MentionableAgent) => {
    const row = agentMenuRow(agent, drawn);
    const roleDetail = managerRowDetail(agent);

    return {
      ...row,
      detail: roleDetail,
      section: AUTOMATION_EDITOR_WORDS.MANAGERS_SECTION,
      ...(roleDetail === undefined ? undefined : { terms: [row.label, roleDetail] }),
      replayMasked: true,
    };
  };

  const otherRow = (agent: MentionableAgent) => ({
    ...agentMenuRow(agent, drawn),
    section: AUTOMATION_EDITOR_WORDS.OTHER_AGENTS_SECTION,
    replayMasked: true,
  });

  const matched = new Set(
    matchingRows(
      offered.map((agent) =>
        agent.summary !== undefined && isManager(agent.summary)
          ? managerRow(agent)
          : otherRow(agent),
      ),
      words,
    ).map((row) => row.id),
  );

  const listed = managersFirst(
    words === ""
      ? offered
      : [
          ...offered.filter((agent) => matched.has(agent.id)),
          ...(searched ?? []).filter((agent) => !matched.has(agent.id)),
        ],
    (agent) => agent.summary,
  );

  const kept =
    savedAgentId !== null && !offered.some((agent) => agent.id === savedAgentId)
      ? savedAgentId
      : undefined;

  const keptAgent =
    kept === undefined || savedAgent === undefined
      ? undefined
      : mentionableAgent(savedAgent, known.tasks, drawn.models);

  const keptRow = keptAgent === undefined ? undefined : agentMenuRow(keptAgent, drawn);

  const chosen =
    offered.find((agent) => agent.id === draft.agentId) ??
    searched?.find((agent) => agent.id === draft.agentId) ??
    (picked?.id === draft.agentId ? picked : undefined) ??
    (keptAgent?.id === draft.agentId ? keptAgent : undefined) ??
    (draftedAgent === undefined
      ? undefined
      : mentionableAgent(draftedAgent, known.tasks, drawn.models));

  const chosenRow = chosen === undefined ? undefined : agentMenuRow(chosen, drawn);

  const managers = listed.filter(
    (agent) => agent.summary !== undefined && isManager(agent.summary),
  );

  const others = listed.filter((agent) => agent.summary === undefined || !isManager(agent.summary));

  const shownOthers =
    words !== ""
      ? others
      : managers.length === 0
        ? others
        : others.filter((agent) => agent.id === draft.agentId);

  const rows = [
    ...managers.map(managerRow),
    ...shownOthers.map(otherRow),
    ...(kept === undefined || words !== ""
      ? []
      : [
          keptRow === undefined
            ? {
                id: kept,
                label: KEPT_AGENT_LABEL,
                section: AUTOMATION_EDITOR_WORDS.OTHER_AGENTS_SECTION,
              }
            : {
                ...keptRow,
                section: AUTOMATION_EDITOR_WORDS.OTHER_AGENTS_SECTION,
                replayMasked: true,
              },
        ]),
    ...(words !== ""
      ? []
      : [
          {
            id: FIRST_RUN_ROW,
            label: FIRST_RUN_LABEL,
            section: AUTOMATION_EDITOR_WORDS.OTHER_AGENTS_SECTION,
          },
        ]),
  ];

  return (
    <PickerRow
      width={CHIP_WIDTH.MIN_FIELD}
      label={AUTOMATION_EDITOR_WORDS.MANAGER}
      labelReplayUnmasked
      detail={<ReplayUnmask>{detail}</ReplayUnmask>}
      replayUnmasked
      value={draft.agentId ?? FIRST_RUN_ROW}
      valueLabel={
        chosenRow !== undefined
          ? chosenRow.label
          : draft.agentId === null
            ? FIRST_RUN_LABEL
            : draft.agentId === kept
              ? KEPT_AGENT_LABEL
              : AUTOMATION_EDITOR_WORDS.CHOOSE_MANAGER
      }
      valueIcon={chosenRow?.icon}
      rows={rows}
      placeholder={AUTOMATION_EDITOR_WORDS.SEARCH_MANAGERS}
      note={
        words !== "" ? (
          searchFailed ? (
            <ErrorState
              onRetry={retryAgents}
              failure={unreadShown(FAILURE_SURFACE.AUTOMATION_AGENTS_SEARCH)}
            >
              {AGENT_SEARCH_FAILED}
            </ErrorState>
          ) : undefined
        ) : agents === undefined ? (
          <Spinner delay label={loadingWords("agents")} />
        ) : listed.length === 0 && kept === undefined ? (
          "No agents of this workspace work in it yet."
        ) : undefined
      }
      noMatch={AUTOMATION_EDITOR_WORDS.NO_MANAGERS}
      onOpen={() => searchAgents("")}
      onSearch={searchAgents}
      onPick={(id) => {
        const agentId = id === FIRST_RUN_ROW ? null : id;
        setPicked(listed.find((agent) => agent.id === agentId));
        onPickAgent(agentId);
      }}
    />
  );
}

function RepositoryRow({
  draft,
  taskBacked,
  problems,
  repositories,
  onDraft,
}: {
  draft: AutomationDraft;
  taskBacked: boolean;
  problems: DraftProblems;
  repositories: RepositoryChooser;
  onDraft: (patch: Partial<AutomationDraft>) => void;
}): React.JSX.Element {
  const also = draft.alsoRepositories.filter((repository) => repository !== draft.repository);

  return (
    <SettingsRow
      label={<ReplayUnmask>Repository</ReplayUnmask>}
      description={
        taskBacked ? (
          <ReplayUnmask>Its task's repository.</ReplayUnmask>
        ) : also.length === 0 ||
          (draft.repository === null &&
            draft.triggerKind !== AUTOMATION_TRIGGER.GITHUB) ? undefined : (
          <ReplayUnmask>
            Also works in <ReplayMask>{andList(also)}</ReplayMask>.
          </ReplayUnmask>
        )
      }
      error={inputProblem(problems[DRAFT_FIELD.REPOSITORY])}
    >
      {(control) =>
        taskBacked ? null : (
          <RepositoryChip
            key={repositories.scope}
            place={CHIP_PLACE.FIELD}
            width={CHIP_WIDTH.MIN_FIELD}
            describedBy={control["aria-describedby"]}
            invalid={control["aria-invalid"]}
            value={draft.repository}
            chooser={repositories}
            onChoose={(repository) => onDraft(withRepository(draft, repository))}
            onClear={
              draft.triggerKind === AUTOMATION_TRIGGER.GITHUB
                ? undefined
                : () => onDraft(withRepository(draft, null))
            }
          />
        )
      }
    </SettingsRow>
  );
}

function RunsGroup({
  draft,
  mine,
  maker,
  savedAgentId,
  workspace,
  problems,
  taskBacked,
  repositories,
  choices,
  onTarget,
  onPickAgent,
  onDraft,
}: {
  draft: AutomationDraft;
  mine: boolean;
  maker: Actor;
  savedAgentId: string | null;
  workspace: Workspace | undefined;
  problems: DraftProblems;
  taskBacked: boolean;
  repositories: RepositoryChooser;
  choices: RunChoices;
  onTarget: (target: AutomationTargetKind) => void;
  onPickAgent: (agentId: string | null) => void;
  onDraft: (patch: Partial<AutomationDraft>) => void;
}): React.JSX.Element {
  const runnerDetail = AUTOMATION_RUNNERS.find((each) => each.value === draft.target)?.detail;
  const needsRepository = draft.triggerKind === AUTOMATION_TRIGGER.GITHUB;

  return (
    <SettingsSection title={<ReplayUnmask>{AUTOMATION_EDITOR_SECTION.WHO_RUNS_IT}</ReplayUnmask>}>
      <SettingsRow
        label={<ReplayUnmask>{AUTOMATION_EDITOR_WORDS.RUNNER}</ReplayUnmask>}
        description={
          runnerDetail === undefined ? undefined : <ReplayUnmask>{runnerDetail}</ReplayUnmask>
        }
      >
        {() => (
          <ReplayUnmask>
            <ChoiceBar
              label={AUTOMATION_EDITOR_WORDS.RUNNER}
              look={CHOICE_BAR_LOOK.SEGMENTED}
              value={draft.target}
              items={AUTOMATION_RUNNERS.map((each) => ({ value: each.value, label: each.label }))}
              onChange={onTarget}
            />
          </ReplayUnmask>
        )}
      </SettingsRow>
      <RevealChoice value={draft.target}>
        {(target) =>
          target === AUTOMATION_TARGET.SAME_AGENT ? (
            <>
              {needsRepository ? (
                <RepositoryRow
                  draft={draft}
                  taskBacked={taskBacked}
                  problems={problems}
                  repositories={repositories}
                  onDraft={onDraft}
                />
              ) : null}
              <AgentRow
                draft={draft}
                savedAgentId={savedAgentId}
                choices={choices}
                onPickAgent={onPickAgent}
              />
            </>
          ) : (
            <>
              <RepositoryRow
                draft={draft}
                taskBacked={taskBacked}
                problems={problems}
                repositories={repositories}
                onDraft={onDraft}
              />
              <ModelRow draft={draft} mine={mine} choices={choices} onDraft={onDraft} />
              <ServersRow
                mine={mine}
                maker={maker}
                workspaceId={workspace?.id}
                disabled={draft.disabledServers}
                onSwitch={(disabledServers) => onDraft({ disabledServers })}
              />
            </>
          )
        }
      </RevealChoice>
    </SettingsSection>
  );
}

function DeliveryAndAdvancedSection({
  draft,
  automation,
  offersOwner,
  owners,
  mine,
  maker,
  workspace,
  onDraft,
}: {
  draft: AutomationDraft;
  automation: AutomationSummary | undefined;
  offersOwner: boolean;
  owners: readonly { value: AutomationScope; label: string }[];
  mine: boolean;
  maker: Actor;
  workspace: Workspace | undefined;
  onDraft: (patch: Partial<AutomationDraft>) => void;
}): React.JSX.Element | null {
  const startsNewAgent = draft.target === AUTOMATION_TARGET.NEW_AGENT;
  const hasAdvanced = offersOwner || startsNewAgent;

  if (!hasAdvanced) return null;

  const headLabel = offersOwner
    ? AUTOMATION_EDITOR_WORDS.SHARING_AND_ADVANCED
    : AUTOMATION_EDITOR_WORDS.ADVANCED;

  const ownerSummary =
    draft.owner === AUTOMATION_SCOPE.WORKSPACE ? (
      <ReplayMask>{workspace?.name ?? "Workspace"}</ReplayMask>
    ) : (
      automationOwnerName(AUTOMATION_SCOPE.PERSONAL, undefined, mine)
    );

  const archiveSummary = `${AUTOMATION_EDITOR_WORDS.AUTO_ARCHIVE_QUIET_RUNS}: ${
    draft.archiveSuccessful ? "On" : "Off"
  }`;

  const summaryDetail = (
    <ReplayUnmask>
      {offersOwner && startsNewAgent ? (
        <>
          {ownerSummary} · {archiveSummary}
        </>
      ) : offersOwner ? (
        ownerSummary
      ) : (
        archiveSummary
      )}
    </ReplayUnmask>
  );

  return (
    <SettingsSection
      title={<ReplayUnmask>{AUTOMATION_EDITOR_SECTION.DELIVERY_AND_ADVANCED}</ReplayUnmask>}
    >
      <SettingsRowsFold
        label={headLabel}
        head={(chevron) => (
          <SettingsRow
            label={<ReplayUnmask>{headLabel}</ReplayUnmask>}
            description={summaryDetail}
            end={() => chevron}
          />
        )}
        rows={
          <>
            {offersOwner ? (
              <>
                <OwnerRow
                  owner={draft.owner}
                  owners={owners}
                  mine={mine}
                  workspace={workspace}
                  onOwner={(owner) => onDraft({ owner })}
                />
                {automation === undefined ? null : (
                  <MakerRow maker={maker} at={automation.createdAt} />
                )}
              </>
            ) : null}
            {startsNewAgent ? (
              <SwitchRow
                label={AUTOMATION_EDITOR_WORDS.AUTO_ARCHIVE_QUIET_RUNS}
                labelReplayUnmasked
                detail={
                  <ReplayUnmask>
                    {AUTOMATION_EDITOR_WORDS.AUTO_ARCHIVE_QUIET_RUNS_DETAIL}
                  </ReplayUnmask>
                }
                checked={draft.archiveSuccessful}
                onChange={(archiveSuccessful) => onDraft({ archiveSuccessful })}
              />
            ) : null}
          </>
        }
      />
    </SettingsSection>
  );
}

const triggerChoiceOf = optionValue(AUTOMATION_TRIGGERS);

const githubEventOf = optionValue(GITHUB_EVENTS);

function EditorForm({
  draft,
  automation,
  problems,
  taskBacked,
  workspace,
  offersOwner,
  repositories,
  shownSecret,
  onSecret,
  runs,
  onSendTest,
  onReplayRun,
  savedAgentId,
  sentry,
  slackBot,
  linear,
  followRunnerDefault,
  onTarget,
  onPickAgent,
  onDraft,
  onUnreadable,
  onSave,
}: {
  draft: AutomationDraft;
  automation: AutomationSummary | undefined;
  problems: DraftProblems;
  taskBacked: boolean;
  workspace: Workspace | undefined;
  offersOwner: boolean;
  repositories: RepositoryChooser;
  shownSecret: string | undefined;
  onSecret: (secret: string | undefined) => void;
  runs: RunsRead;
  onSendTest: (payload: string) => Promise<string | undefined>;
  onReplayRun: (runId: string) => Promise<string | undefined>;
  savedAgentId: string | null;
  sentry: SentryOffer;
  slackBot: boolean | undefined;
  linear: WorkspaceLinear | undefined;
  followRunnerDefault: boolean;
  onTarget: (target: AutomationTargetKind) => void;
  onPickAgent: (agentId: string | null) => void;
  onDraft: (patch: Partial<AutomationDraft>) => void;
  onUnreadable: (words: string | undefined) => void;
  onSave: () => void;
}): React.JSX.Element {
  const choice = draftTriggerChoice(draft);
  const sameAgent = draft.target === AUTOMATION_TARGET.SAME_AGENT;
  const showsRepository = !sameAgent || draft.triggerKind === AUTOMATION_TRIGGER.GITHUB;

  const choices = useRunChoices({
    workspaceId: workspace?.id,
    repository: showsRepository ? draft.repository : null,
    wantsAgents: sameAgent,
  });

  const draftedAgent = useListedAgent(draft.agentId);

  const chosenAgent =
    draft.agentId === null
      ? undefined
      : ((choices.agents !== undefined && !("failed" in choices.agents)
          ? choices.agents.agents.find((agent) => agent.id === draft.agentId)
          : undefined) ??
        choices.found?.find((agent) => agent.id === draft.agentId) ??
        draftedAgent);

  const chosenManagerName =
    chosenAgent === undefined ? undefined : agentName(chosenAgent, choices.models);

  const promptPlaceholder = automationPromptPlaceholder(draft.target, chosenManagerName);

  const typeChoices = AUTOMATION_TRIGGERS.map((trigger) => ({
    ...trigger,
    icon: <FiringGlyph mark={triggerChoiceMark(trigger.value)} />,
  }));

  const sentryOffered =
    sentry.read?.configured === false &&
    choice !== TRIGGER_CHOICE.SENTRY &&
    !(
      automation?.trigger.kind === AUTOMATION_TRIGGER.INTEGRATION &&
      automation.trigger.provider === TRIGGER_PROVIDER.SENTRY
    )
      ? typeChoices.map((trigger) =>
          trigger.value === TRIGGER_CHOICE.SENTRY
            ? { ...trigger, disabled: NOT_SET_UP_HERE }
            : trigger,
        )
      : typeChoices;

  const triggers =
    linear !== undefined &&
    !linearReachable(linear) &&
    choice !== TRIGGER_CHOICE.LINEAR &&
    !(
      automation?.trigger.kind === AUTOMATION_TRIGGER.INTEGRATION &&
      automation.trigger.provider === TRIGGER_PROVIDER.LINEAR
    )
      ? sentryOffered.map((trigger) =>
          trigger.value === TRIGGER_CHOICE.LINEAR
            ? { ...trigger, disabled: NOT_SET_UP_HERE }
            : trigger,
        )
      : sentryOffered;

  const workspaceName = workspace?.name ?? "Workspace";
  const mine = automation === undefined || automation.mine === true;

  const maker = useCreator(
    automation?.creatorId === undefined ? {} : { ownerId: automation.creatorId },
  );

  const owners = [
    {
      value: AUTOMATION_SCOPE.PERSONAL,
      label: automationOwnerName(AUTOMATION_SCOPE.PERSONAL, undefined, mine),
    },
    { value: AUTOMATION_SCOPE.WORKSPACE, label: workspaceName },
  ] as const;

  return (
    <AutomationForm>
      <SettingsSection title={<ReplayUnmask>{AUTOMATION_EDITOR_SECTION.WHEN}</ReplayUnmask>}>
        <SelectRow
          width={CHIP_WIDTH.MIN_FIELD}
          label="Type"
          labelReplayUnmasked
          value={choice}
          options={triggers}
          parse={triggerChoiceOf}
          error={
            draft.triggerKind === AUTOMATION_TRIGGER.SCHEDULE
              ? undefined
              : inputProblem(problems[DRAFT_FIELD.SCHEDULE])
          }
          onChange={(picked) => onDraft(withTriggerChoice(draft, picked, followRunnerDefault))}
        />
        <RevealChoice value={choice}>
          {(kind) =>
            kind === AUTOMATION_TRIGGER.SCHEDULE ? (
              <ScheduleRows
                draft={draft}
                problem={problems[DRAFT_FIELD.SCHEDULE]}
                onSchedule={(schedule) => onDraft({ schedule })}
                onTimezone={(timezone) => onDraft({ timezone })}
                onUnreadable={onUnreadable}
              />
            ) : kind === AUTOMATION_TRIGGER.GITHUB ? (
              <>
                <SelectRow
                  width={CHIP_WIDTH.MIN_FIELD}
                  label="Event"
                  labelReplayUnmasked
                  value={draft.githubEvent}
                  options={GITHUB_EVENTS}
                  parse={githubEventOf}
                  onChange={(event) => onDraft(withGithubEvent(draft, event))}
                />
                <GitHubSettingsRows
                  event={draft.githubEvent}
                  settings={draft.githubSettings}
                  onSettings={(githubSettings) => onDraft({ githubSettings })}
                />
              </>
            ) : kind === TRIGGER_CHOICE.SLACK ? (
              <SlackRows
                draft={draft}
                slackBot={slackBot}
                workspaceId={workspace?.id}
                canConnect={workspace !== undefined && managesWorkspace(workspace)}
                unread={sentry.failed ? sentry.onRetry : undefined}
                problems={problems}
                onDraft={onDraft}
              />
            ) : kind === TRIGGER_CHOICE.LINEAR ? (
              <LinearRows
                draft={draft}
                linear={linear}
                workspaceId={workspace?.id}
                canConnect={workspace !== undefined && managesWorkspace(workspace)}
                withheld={linearWithheld(linear, automation, draft)}
                unread={sentry.failed ? sentry.onRetry : undefined}
                problems={problems}
                onDraft={onDraft}
              />
            ) : kind === TRIGGER_CHOICE.SENTRY ? (
              <SentryRows
                draft={draft}
                sentry={sentry}
                canInstall={workspace !== undefined && managesWorkspace(workspace)}
                withheld={sentryWithheld(sentry, automation, draft)}
                problems={problems}
                onDraft={onDraft}
              />
            ) : (
              <WebhookRows
                automation={automation}
                secret={shownSecret}
                runs={runs}
                onSecret={onSecret}
                onSendTest={onSendTest}
                onReplayRun={onReplayRun}
              />
            )
          }
        </RevealChoice>
      </SettingsSection>
      <RunsGroup
        draft={draft}
        mine={mine}
        maker={maker}
        savedAgentId={savedAgentId}
        workspace={workspace}
        problems={problems}
        taskBacked={taskBacked}
        repositories={repositories}
        choices={choices}
        onTarget={onTarget}
        onPickAgent={onPickAgent}
        onDraft={onDraft}
      />
      <SettingsSection
        title={<ReplayUnmask>{AUTOMATION_EDITOR_SECTION.PROMPT}</ReplayUnmask>}
        frame={SETTINGS_SECTION_FRAME.NONE}
      >
        <ReplayPrivate>
          <AutomationPrompt
            workspace={workspace}
            repository={draft.repository}
            disabledServers={draft.disabledServers}
            label="Prompt"
            placeholder={promptPlaceholder}
            rows={PROMPT_ROWS}
            value={draft.prompt}
            invalid={problems[DRAFT_FIELD.PROMPT] !== undefined}
            onChange={(text) => onDraft({ prompt: text })}
            onSave={onSave}
          />
        </ReplayPrivate>
        {problems[DRAFT_FIELD.PROMPT] === undefined ? null : (
          <ErrorState failure={UNREPORTED.INPUT}>
            <ReplayUnmask>{problems[DRAFT_FIELD.PROMPT]}</ReplayUnmask>
          </ErrorState>
        )}
      </SettingsSection>
      <DeliveryAndAdvancedSection
        draft={draft}
        automation={automation}
        offersOwner={offersOwner}
        owners={owners}
        mine={mine}
        maker={maker}
        workspace={workspace}
        onDraft={onDraft}
      />
    </AutomationForm>
  );
}

function AutomationPageFrame({
  screenRef,
  layoutRef,
  hidden,
  subject,
  title,
  toolbar,
  setup,
  beside,
  children,
}: {
  screenRef?: Ref<HTMLDivElement> | undefined;
  layoutRef?: RefObject<HTMLDivElement | null> | undefined;
  hidden?: boolean | undefined;
  subject?: string | undefined;
  title: ReactNode;
  toolbar: (pickUp: ToolbarPickUp) => ReactNode;
  setup: ReactNode;
  beside: ReactNode;
  children?: ReactNode;
}): React.JSX.Element {
  const [pickUp, setPickUp] = useState<ToolbarPickUp>({ name: "", shown: false });

  return (
    <Fill ref={screenRef} className="automations-view">
      <Fill className="automation-editor-screen [&[hidden]]:hidden" hidden={hidden}>
        {toolbar(pickUp)}
        <div ref={layoutRef} className="automation-editor-layout relative flex min-h-0 flex-1">
          <DetailPage frame={PAGE_FRAME.PAGE} title={title} onPickUp={setPickUp} subject={subject}>
            {setup}
          </DetailPage>
          {beside}
        </div>
      </Fill>
      {children}
    </Fill>
  );
}

function AutomationSetup({ children }: { children: ReactNode }): React.JSX.Element {
  return <div className="automation-editor flex flex-col gap-block-gap">{children}</div>;
}

function AutomationForm({ children }: { children: ReactNode }): React.JSX.Element {
  return (
    <div className="automation-form flex flex-col gap-page-section-gap [&_.settings-picker]:max-w-full">
      {children}
    </div>
  );
}

function PromptSkeleton(): React.JSX.Element {
  return (
    <div
      className="automation-prompt-skeleton"
      style={cssCustomProperties({ "--automation-prompt-rows": String(PROMPT_ROWS) })}
    >
      <Skeleton kind={SKELETON_KIND.BLOCK} />
    </div>
  );
}

function EditorSkeleton({ offersOwner }: { offersOwner: boolean }): React.JSX.Element {
  return (
    <SkeletonRegion label={READING_AUTOMATION}>
      <AutomationSetup>
        <Skeleton kind={SKELETON_KIND.CONTROL} />
        <AutomationForm>
          <SettingsSection title={<ReplayUnmask>{AUTOMATION_EDITOR_SECTION.WHEN}</ReplayUnmask>}>
            <SettingsRowsSkeleton rows={SCHEDULED_ROWS[AUTOMATION_EDITOR_SECTION.WHEN]} />
          </SettingsSection>
          <SettingsSection
            title={<ReplayUnmask>{AUTOMATION_EDITOR_SECTION.WHO_RUNS_IT}</ReplayUnmask>}
          >
            <SettingsRowsSkeleton rows={SCHEDULED_ROWS[AUTOMATION_EDITOR_SECTION.WHO_RUNS_IT]} />
          </SettingsSection>
          <SettingsSection
            title={<ReplayUnmask>{AUTOMATION_EDITOR_SECTION.PROMPT}</ReplayUnmask>}
            frame={SETTINGS_SECTION_FRAME.NONE}
          >
            <PromptSkeleton />
          </SettingsSection>
          {offersOwner ? (
            <SettingsSection
              title={<ReplayUnmask>{AUTOMATION_EDITOR_SECTION.DELIVERY_AND_ADVANCED}</ReplayUnmask>}
            >
              <SettingsRowsSkeleton
                rows={SCHEDULED_ROWS[AUTOMATION_EDITOR_SECTION.DELIVERY_AND_ADVANCED]}
              />
            </SettingsSection>
          ) : null}
        </AutomationForm>
      </AutomationSetup>
    </SkeletonRegion>
  );
}

function EditorActsSkeleton(): React.JSX.Element {
  return (
    <>
      <EditorStatus>
        <Text variant={TEXT_VARIANT.CAPTION} as={TEXT_ELEMENT.SPAN}>
          <Skeleton width={SKELETON_ACTS.STATUS} />
        </Text>
      </EditorStatus>
      <Skeleton kind={SKELETON_KIND.CONTROL} width={SKELETON_ACTS.RUN_NOW} />
      <Skeleton kind={SKELETON_KIND.CONTROL} width={SKELETON_ACTS.SAVE} />
      <SettingsControlSkeleton control={SETTINGS_SKELETON_CONTROL.SWITCH} />
      <Skeleton kind={SKELETON_KIND.CONTROL} width={ICON_PRESS_WIDTH} />
      <Skeleton kind={SKELETON_KIND.CONTROL} width={ICON_PRESS_WIDTH} />
    </>
  );
}

export function AutomationPageSkeleton({
  room,
  offersOwner,
  onBack,
}: {
  room: ShellRoom;
  offersOwner: boolean;
  onBack: () => void;
}): React.JSX.Element {
  const runsPanel = useRunsPanel();

  return (
    <AutomationPageFrame
      title={
        <Inline gap={GAP.CONTROL}>
          <Skeleton kind={SKELETON_KIND.CIRCLE} width={actorMarkWidth(ACTOR_SIZE.PAGE)} />
          <Skeleton width={SKELETON_NAME.TITLE} />
        </Inline>
      }
      toolbar={(pickUp) =>
        room === SHELL_ROOM.NARROW ? (
          <PhoneHead
            place="automation"
            start={<AutomationsBack onBack={onBack} />}
            pickUp={pickUp}
            end={null}
          />
        ) : (
          <EditorToolbarFrame pickUp={pickUp} onBack={onBack}>
            <EditorActsSkeleton />
          </EditorToolbarFrame>
        )
      }
      setup={<EditorSkeleton offersOwner={offersOwner} />}
      beside={
        room === SHELL_ROOM.NARROW ? null : (
          <AutomationRunsPanel
            panel={runsPanel}
            mine
            created
            automationId={undefined}
            runs={undefined}
            onRetry={() => undefined}
            onOpenAgent={() => undefined}
            onOpenSetup={() => undefined}
          />
        )
      }
    />
  );
}

const SETUP_COLUMN = ".ui-detail-page-main";

function EditorRefusal({
  refusal,
  automationId,
}: {
  refusal: string | undefined;
  automationId: string | undefined;
}): React.JSX.Element | null {
  if (refusal === undefined) return null;

  return (
    <ErrorState
      failure={failureShown({
        surface: FAILURE_SURFACE.AUTOMATION_SAVE,
        cause: FAILURE_CONDITION.REFUSED,
        about: { automationId },
        refused: true,
      })}
    >
      <ReplayUnmask>{refusal}</ReplayUnmask>
    </ErrorState>
  );
}

const EDITOR_SCREENS: NarrowColumns = {
  list: ":scope > .automation-editor-screen",
  item: ":scope > .automation-runs-screen",
};

export function AutomationEditor({
  automation,
  preset,
  target,
  proposed,
  workspace,
  offersOwner,
  repositories,
  writes,
  onBack,
  onCreated,
  onDeleted,
  onOpenAgent,
  linked,
  placeLeave,
  room,
  runsShown,
  onRuns,
  sentry,
  slackBot,
  linear,
}: {
  automation: AutomationSummary | undefined;
  preset?: AutomationPresetName | undefined;
  target?: string | undefined;
  proposed?: ProposedAutomation | undefined;
  workspace: Workspace | undefined;
  offersOwner: boolean;
  repositories: RepositoryChooser;
  writes: AutomationWrites;
  onBack: () => void;
  onCreated: (automationId: string) => void;
  onDeleted: (automationId: string) => void;
  onOpenAgent: (agentId: string) => void;
  linked?: { readonly runId?: string | undefined } | undefined;
  placeLeave: PlaceLeave;
  room: ShellRoom;
  runsShown: boolean;
  onRuns: (shown: boolean) => void;
  sentry: SentryOffer;
  slackBot: boolean | undefined;
  linear: WorkspaceLinear | undefined;
}): React.JSX.Element {
  const runs = useAutomationRuns(automation?.id, workspace?.id);
  const toast = useToast();
  const linkedRun = linked?.runId;

  const [defaults] = useState<DraftDefaults>(() => ({
    timezone: readerZone(),
    owner: AUTOMATION_SCOPE.PERSONAL,
  }));

  const [start] = useState(() => {
    if (automation !== undefined) return automationDraft(automation, defaults);

    if (proposed !== undefined) return proposedDraft(proposed.request, defaults);

    const blank = {
      ...automationDraft(undefined, defaults),
      repository: repositories.recent()[0] ?? null,
      target: defaultTargetForTrigger(TRIGGER_CHOICE.SCHEDULE),
    };

    if (target !== undefined) {
      return { ...blank, repository: null, target: AUTOMATION_TARGET.SAME_AGENT, agentId: target };
    }

    return preset === undefined ? blank : presetDraft(blank, automationPreset(preset), offersOwner);
  });

  const [draft, setDraft] = useState(start);

  const [runnerChosen, setRunnerChosen] = useState(
    automation !== undefined ||
      target !== undefined ||
      preset !== undefined ||
      proposed !== undefined,
  );

  const followRunnerDefault = automation === undefined && !runnerChosen;
  const [shownProblems, setShownProblems] = useState(false);
  const saving = useAsyncAction(rejectionWords);
  const starting = useAsyncAction(rejectionWords);
  const [shownSecret, setShownSecret] = useState<string | undefined>(undefined);
  const taskBacked = automation !== undefined && automation.taskId !== null;
  const change = automation === undefined ? undefined : changeOf(draft, automation, defaults);
  const saved = automation === undefined ? undefined : automationDraft(automation, defaults);
  const [unreadable, setUnreadable] = useState<string | undefined>(undefined);
  const dirty = saved === undefined || !sameDraft(draft, saved) || unreadable !== undefined;

  const savedAgentId =
    saved !== undefined && saved.repository === draft.repository ? saved.agentId : null;

  const written =
    automation === undefined ? unreadable !== undefined || !sameDraft(draft, start) : dirty;

  const narrow = room === SHELL_ROOM.NARROW;
  const split = useScreenSplit(room);
  const { single } = split;
  const runsAlone = single && runsShown;
  const hidden = hiddenColumns(split.columns, !runsAlone);
  const screen = useScreenRef(useNarrowFocus(split.columns, !runsAlone, EDITOR_SCREENS), split.ref);
  const runsScreen = useId();
  const runsPanel = useRunsPanel();
  const toggleRuns = single ? () => onRuns(!runsShown) : runsPanel.onToggle;
  const editorLayout = useRef<HTMLDivElement>(null);
  const nameField = useRef<HTMLInputElement>(null);
  useAppCommand(APP_COMMAND.TOGGLE_SIDE_PANEL, toggleRuns);
  const showRuns = useRef(runsPanel.onShow);
  showRuns.current = runsPanel.onShow;
  useEffect(() => {
    if (linked?.runId !== undefined) showRuns.current();
  }, [linked]);
  const now = useMinute();
  const drafted = draftProblems(draft, repositoryHeld(automation), new Date(now), saved);

  const problems: DraftProblems =
    unreadable !== undefined && drafted[DRAFT_FIELD.SCHEDULE] === undefined
      ? { ...drafted, [DRAFT_FIELD.SCHEDULE]: unreadable }
      : drafted;

  const editDraft = (patch: Partial<AutomationDraft>) => {
    setDraft((was) => ({ ...was, ...patch }));
    saving.clear();
    starting.clear();
  };

  const chooseTarget = (next: AutomationTargetKind) => {
    setRunnerChosen(true);
    editDraft({ target: next });
  };

  const pickAgent = (agentId: string | null) => {
    setRunnerChosen(true);
    editDraft({ agentId });
  };

  const landed = (answer: AutomationWriteAnswer): string | undefined => {
    if ("failure" in answer) return AUTOMATION_SAVE_REFUSAL_WORDS[answer.failure];
    setShownProblems(false);

    if (answer.automation.trigger.kind !== AUTOMATION_TRIGGER.WEBHOOK) setShownSecret(undefined);
    else if (answer.webhookSecret !== undefined) setShownSecret(answer.webhookSecret);

    if (automation === undefined) placeLeave.pass(() => onCreated(answer.automation.id));

    return undefined;
  };

  const save = () => {
    if (saving.running) return;

    if (sentryWithheld(sentry, automation, draft)) {
      saving.refuse(SENTRY_WITHHELD);

      return;
    }

    if (linearWithheld(linear, automation, draft)) {
      saving.refuse(LINEAR_WORDS.WITHHELD);

      return;
    }

    if (Object.keys(problems).length > 0) {
      setShownProblems(true);

      return;
    }

    if (workspace === undefined || (automation !== undefined && change === undefined)) return;
    void saving.run(() =>
      (automation === undefined
        ? writes.create(
            proposed === undefined
              ? {
                  ...createRequestOf(draft, workspace.id),
                  ...(preset === undefined ? undefined : { preset }),
                }
              : proposedCreateRequestOf(draft, workspace.id, proposed),
          )
        : writes.change({ automationId: automation.id, change: change ?? {} })
      ).then(landed),
    );
  };

  const runNow = () => {
    void starting.run(() =>
      runs
        .runNow()
        .then((answer) =>
          "failure" in answer ? AUTOMATION_RUN_REFUSAL_WORDS[answer.failure] : undefined,
        ),
    );
  };

  const sendTestPayload = (payload: string) =>
    runs
      .runNow({ payload })
      .then((answer) =>
        "failure" in answer ? AUTOMATION_RUN_REFUSAL_WORDS[answer.failure] : undefined,
      );

  const replayRun = (replayRunId: string) =>
    runs
      .runNow({ replayRunId })
      .then((answer) =>
        "failure" in answer ? AUTOMATION_RUN_REFUSAL_WORDS[answer.failure] : undefined,
      );

  const replayFromPanel =
    automation?.trigger.kind === AUTOMATION_TRIGGER.WEBHOOK
      ? (runId: string) => {
          void replayRun(runId).then((reason) => {
            if (reason !== undefined) {
              toast({
                words: reason,
                replayUnmasked: true,
                tone: STATUS_TONE.DANGER,
                failure: {
                  surface: FAILURE_SURFACE.AUTOMATION_RUN,
                  cause: FAILURE_CONDITION.REFUSED,
                  about: { automationId: automation.id },
                },
              });
            }
          });
        }
      : undefined;

  const leavingBy = useRef<{ readonly leave: () => void; readonly stay: () => void } | undefined>(
    undefined,
  );

  const leaving = useConfirmDialog(
    { subject: true, surfaceOpen: true },
    neverBusyAct(() => leavingBy.current?.leave()),
    confirmFailure(FAILURE_SURFACE.AUTOMATION_LEAVE),
  );

  const askLeave = useRef<LeaveAsk>(() => undefined);
  askLeave.current = (leave, stay) => {
    leavingBy.current = { leave, stay };
    leaving.ask();
  };

  useEffect(
    () => (written ? placeLeave.stand((leave, stay) => askLeave.current(leave, stay)) : undefined),
    [written, placeLeave],
  );
  const leaveAsked = confirmAsked(leaving.stage);
  useEffect(() => {
    if (leaveAsked) return;
    const by = leavingBy.current;
    leavingBy.current = undefined;
    by?.stay();
  }, [leaveAsked]);

  const toggle = (enabled: boolean) =>
    automation === undefined
      ? Promise.resolve<AutomationView>({ failure: AUTOMATION_CALL_FAILURE.NOT_FOUND })
      : writes.toggle(automation.id, enabled);

  const deletion = useAutomationDeletion(automation?.id, (automationId) =>
    placeLeave.pass(() => onDeleted(automationId)),
  );

  const openSetup = () => {
    const column = editorLayout.current?.querySelector<HTMLElement>(SETUP_COLUMN);

    if (single) onRuns(false);
    else if (column) {
      column.scrollTop = 0;
      column.focus({ preventScroll: true });
    }
  };

  const runsRead = {
    mine: automation === undefined || automation.mine === true,
    created: automation !== undefined,
    automationId: automation?.id,
    linkedRun,
    runs: runs.read,
    onOlder: runs.loadOlder,
    olderFailed: runs.olderFailed,
    onRetryOlder: runs.retryOlder,
    onRetry: runs.reload,
    onOpenAgent,
    onOpenSetup: openSetup,
    onReplay: replayFromPanel,
  };

  return (
    <AutomationPageFrame
      screenRef={screen}
      layoutRef={editorLayout}
      hidden={hidden.list}
      subject={automation?.id}
      title={
        <EditorTitle
          automation={automation}
          name={draft.name}
          nameField={nameField}
          invalid={shownProblems && problems[DRAFT_FIELD.NAME] !== undefined}
          onName={(name) => editDraft({ name })}
        />
      }
      toolbar={(pickUp) => (
        <EditorToolbar
          automation={automation}
          pickUp={{
            ...pickUp,
            name:
              draft.name.trim() ||
              (automation === undefined ? NEW_AUTOMATION : UNTITLED_AUTOMATION),
          }}
          dirty={dirty}
          saving={saving.running}
          saveRefused={saving.refusal !== undefined}
          onBack={onBack}
          onSave={save}
          onToggle={toggle}
          onDelete={deletion.ask}
          running={starting.running}
          onRunNow={runNow}
          runs={{
            shown: runsPanel.open,
            screen: single ? runsScreen : undefined,
            onPress: toggleRuns,
          }}
          narrow={narrow}
        />
      )}
      setup={
        <AutomationSetup>
          {shownProblems && problems[DRAFT_FIELD.NAME] !== undefined ? (
            <ErrorState failure={UNREPORTED.INPUT}>
              <ReplayUnmask>{problems[DRAFT_FIELD.NAME]}</ReplayUnmask>
            </ErrorState>
          ) : null}
          <EditorRefusal refusal={saving.refusal} automationId={automation?.id} />
          <EditorRefusal refusal={starting.refusal} automationId={automation?.id} />
          <EditorForm
            draft={draft}
            automation={automation}
            problems={shownProblems ? problems : {}}
            taskBacked={taskBacked}
            workspace={workspace}
            offersOwner={offersOwner}
            repositories={repositories}
            shownSecret={shownSecret}
            onSecret={setShownSecret}
            runs={runs.read}
            onSendTest={sendTestPayload}
            onReplayRun={replayRun}
            savedAgentId={savedAgentId}
            sentry={sentry}
            slackBot={slackBot}
            linear={linear}
            followRunnerDefault={followRunnerDefault}
            onTarget={chooseTarget}
            onPickAgent={pickAgent}
            onDraft={editDraft}
            onUnreadable={setUnreadable}
            onSave={save}
          />
        </AutomationSetup>
      }
      beside={single ? null : <AutomationRunsPanel panel={runsPanel} {...runsRead} />}
    >
      {single ? (
        <AutomationRunsScreen
          id={runsScreen}
          name={automation === undefined ? NEW_AUTOMATION : automation.name}
          hidden={hidden.item}
          onBack={() => onRuns(false)}
          {...runsRead}
        />
      ) : null}
      <ConfirmDialog
        open
        confirm={leaving}
        question={{
          title: "Leave with unsaved changes?",
          body: `Your changes to this automation are lost. ${IRREVERSIBLE_WORDS}`,
          verb: "Leave",
          running: "Leaving",
          replayUnmasked: true,
          loss: CONFIRM_LOSS.IRREVERSIBLE,
        }}
      />
      <ConfirmDialog
        open
        confirm={deletion}
        question={automationDeleteQuestion(automation?.name)}
      />
    </AutomationPageFrame>
  );
}
