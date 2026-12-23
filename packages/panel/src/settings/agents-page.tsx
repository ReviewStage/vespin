import { DEFAULT_SAVE_FAILED_NOTE } from "@repo/features/agent-refusal-words";
import { CONTEXT_WINDOW } from "@repo/features/agent-wire";
import { remedyLabel } from "@repo/features/failure-remedy";
import {
  choiceAtModel,
  choiceOn,
  contextWindowsOf,
  effortLabel,
  effortsOf,
  FAST_WORD,
  SPEED_LABEL,
  SPEED_WORD,
  windowOf,
  withoutPersistent,
} from "@repo/features/model-effort";
import {
  choiceModelId,
  fastRestingNote,
  MODELS_NO_MATCH,
  MODELS_SEARCH_PROMPT,
  offeredModels,
  readModelChoice,
  speedsOf,
} from "@repo/features/model-search";
import {
  type CatalogModel,
  MODEL_PROVIDER,
  MODEL_SPEED,
  type ModelChoice,
  type ModelProvider,
} from "@repo/features/models-wire";
import type { ProviderKeyStatus, ProviderKeySummary } from "@repo/features/provider-key-wire";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { loadingWords, SIGNED_OUT_WORDS } from "@repo/features/words";
import { ACT_KIND } from "@repo/host/acts";
import {
  APP_SETTING_DEFAULTS,
  APP_SETTING_ID,
  APP_SETTING_SCHEMA,
  type AppSettingField,
  isPermissionMode,
  isWorkingStyle,
  SETTINGS_PAGE as SCHEMA_SETTINGS_PAGE,
  SETTING_SECTION,
  type SettingsRowsInput,
  settingLabel,
  WORKING_STYLE,
  type WorkingStyle,
} from "@repo/settings";
import { SETTINGS_SEARCH_ROW, searchAnchorProps } from "@repo/settings/settings-anchors";
import {
  AutonomousStyleIcon,
  BalancedStyleIcon,
  CHOICE_BAR_LOOK,
  CheckWithMeIcon,
  ChoiceBar,
  HarnessMark,
  SavedTick,
  SETTINGS_SECTION_FRAME,
  SETTINGS_SKELETON_CONTROL,
  SettingsLine,
  SettingsRow,
  type SettingsRowSkeletonLayout,
  SettingsRowsSkeleton,
  SettingsSection,
  TEXT_BUTTON_TONE,
  TEXT_LINK_LOOK,
  TextButton,
  TextLink,
} from "@repo/ui";
import { type UseMutationResult, useMutation } from "@tanstack/react-query";
import { useCallback, useMemo, useState } from "react";
import { useAgentDefault, useOfferedModels } from "../account-choices.js";
import { actMutation } from "../act-mutations.js";
import { refusalShown } from "../failure-report.js";
import { modelsRetryMutation } from "../live-reads.js";
import { OPEN_SETTINGS_LABEL } from "../open-settings.js";
import { MODE_GLYPH } from "../tasks/agent-approvals.js";
import {
  FAST_ACCESS_URL,
  longWindowNote,
  modelConnectFailure,
  modelLabel,
  unrunnableChoice,
  windowLabel,
} from "../tasks/agent-model.js";
import { modelRows, modelsNote } from "../tasks/model-menu.js";
import { useRepositoryRemedy } from "../tasks/repository-remedy.js";
import { useOpenLink } from "../tasks/use-open-link.js";
import { AgentAuthSection } from "./agent-auth-section.js";
import { ReadFailed } from "./marks.js";
import { PickerRow } from "./picker-row.js";
import { type RowWrite, rowWrite, useSettingRowWrite } from "./row-write.js";
import { SchemaSettingRows } from "./schema-rows.js";
import { SECTION, settingsSectionHead } from "./settings-sections.js";
import { SwitchRow } from "./switch-row.js";
import { VoiceSection } from "./voice-section.js";

const PAGE_LINE = {
  FAILED: "Couldn't load the default.",
  SIGNED_OUT: SIGNED_OUT_WORDS,
  WRITE_FAILED: DEFAULT_SAVE_FAILED_NOTE,
} as const;

const DEFAULT_SKELETON: readonly SettingsRowSkeletonLayout[] = [
  { described: true, controls: [SETTINGS_SKELETON_CONTROL.SELECT] },
  { described: true, controls: [SETTINGS_SKELETON_CONTROL.SWITCH] },
  { described: false, controls: [SETTINGS_SKELETON_CONTROL.CHOICE] },
];

const FAST_ACCESS_WORD = "Request access";

const PROVIDERS_CAPTION = "Plans and API keys are used in the order listed.";

const MANAGERS_PICK_MODEL_LABEL =
  settingLabel("managersPickModel") ?? "Let Managers pick another model";

function choiceRefused<Answer extends object>(answer: Answer): string | undefined {
  return "failure" in answer ? PAGE_LINE.WRITE_FAILED : undefined;
}

function choiceWrite<Answer extends object>(
  mutation: UseMutationResult<Answer, Error, ModelChoice>,
): RowWrite<ModelChoice> {
  return rowWrite(mutation, {
    ask: (choice: ModelChoice) => choice,
    refused: choiceRefused,
    drawn: (choice) => choice,
  });
}

function DefaultRows({
  choice,
  models,
  ownKeys,
  modelsRetrying,
  onRetryModels,
  view,
}: {
  choice: ModelChoice;
  models: readonly CatalogModel[] | undefined;
  ownKeys: ReadonlyMap<ModelProvider, ProviderKeyStatus>;
  modelsRetrying: boolean;
  onRetryModels: () => void;
  view: SettingsRowsInput | undefined;
}): React.JSX.Element {
  const modelWrite = choiceWrite(useMutation(actMutation(ACT_KIND.AGENTS_DEFAULT_WRITE)));
  const effortWrite = choiceWrite(useMutation(actMutation(ACT_KIND.AGENTS_DEFAULT_WRITE)));
  const speedWrite = choiceWrite(useMutation(actMutation(ACT_KIND.AGENTS_DEFAULT_WRITE)));
  const contextWrite = choiceWrite(useMutation(actMutation(ACT_KIND.AGENTS_DEFAULT_WRITE)));

  const fastMutation = useMutation(actMutation(ACT_KIND.AGENTS_DEFAULT_WRITE));

  const managersPickWrite = useSettingRowWrite(
    "managersPickModel",
    (enabled: boolean) => enabled,
    (value) => value === true,
  );

  const listed = models?.find((model) => model.id === choice.model);
  const remedy = useRepositoryRemedy();
  const unrunnable = models === undefined ? undefined : unrunnableChoice(models, choice);

  const note =
    unrunnable === undefined ? undefined : (
      <>
        {unrunnable.text}{" "}
        <TextButton tone={TEXT_BUTTON_TONE.ACCENT} onClick={() => remedy(unrunnable)?.()}>
          {remedyLabel(unrunnable) ?? OPEN_SETTINGS_LABEL}
        </TextButton>
      </>
    );

  const offered = models === undefined ? [] : effortsOf(models, choice.model);
  const efforts = offered.length === 0 ? [choice.effort] : offered;
  const read = readModelChoice(models ?? [], choice.model);
  const base = offeredModels(models ?? []).find((each) => each.model.id === read.base);

  const fastNote =
    base === undefined ? undefined : fastRestingNote(base.model.id, base, models ?? []);

  const fastAskable = base?.model.fastNotEnabled === true && ownKeys.has(MODEL_PROVIDER.ANTHROPIC);
  const openLink = useOpenLink();
  const windows = contextWindowsOf(models ?? [], choice.model);
  const window = windowOf(models ?? [], choice);

  const choiceAt = (modelId: string): ModelChoice =>
    choiceAtModel(models ?? [], modelId, choice) ?? choice;

  const fastWrite = rowWrite(fastMutation, {
    ask: (fast: boolean) =>
      base === undefined
        ? choice
        : choiceAt(choiceModelId(base, fast ? MODEL_SPEED.FAST : MODEL_SPEED.STANDARD)),
    refused: choiceRefused,
    drawn: (asked) => readModelChoice(models ?? [], asked.model).speed === MODEL_SPEED.FAST,
  });

  return (
    <>
      <PickerRow
        replayUnmasked
        label="Model"
        labelReplayUnmasked
        detail={note}
        saves={modelWrite.savedAt}
        error={refusalShown(modelWrite.refusal, FAILURE_SURFACE.SETTING_WRITE)}
        value={read.base}
        valueLabel={modelLabel(read.base, models)}
        valueIcon={listed !== undefined ? <HarnessMark provider={listed.provider} /> : null}
        rows={models === undefined ? [] : modelRows(models, choice, false)}
        placeholder={MODELS_SEARCH_PROMPT}
        noMatch={MODELS_NO_MATCH}
        note={modelsNote(models, !modelsRetrying, onRetryModels)}
        anchor={SETTINGS_SEARCH_ROW.AGENT_MODEL}
        onPick={(id) => {
          const picked = offeredModels(models ?? []).find((each) => each.model.id === id);

          if (picked === undefined) return;
          const missing = modelConnectFailure(picked.model);

          if (missing !== undefined) return remedy(missing)?.();
          modelWrite.run(choiceAt(choiceModelId(picked, read.speed)));
        }}
      />
      {view === undefined ? null : (
        <SwitchRow
          anchor={APP_SETTING_ID.MANAGERS_PICK_MODEL}
          label={MANAGERS_PICK_MODEL_LABEL}
          labelReplayUnmasked
          checked={view.settings.managersPickModel ?? APP_SETTING_DEFAULTS.managersPickModel}
          write={managersPickWrite}
        />
      )}
      {base?.ultrafast !== undefined ? (
        <SettingsRow
          label={SPEED_LABEL}
          adornment={<SavedTick saves={speedWrite.savedAt} />}
          error={refusalShown(speedWrite.refusal, FAILURE_SURFACE.SETTING_WRITE)}
        >
          {() => (
            <ChoiceBar
              label={SPEED_LABEL}
              items={speedsOf(base).map((speed) => ({ value: speed, label: SPEED_WORD[speed] }))}
              value={read.speed}
              look={CHOICE_BAR_LOOK.SEGMENTED}
              {...searchAnchorProps(SETTINGS_SEARCH_ROW.AGENT_FAST)}
              onChange={(speed) => {
                const missing = modelConnectFailure(base.model);

                if (missing !== undefined) return remedy(missing)?.();
                speedWrite.run(choiceAt(choiceModelId(base, speed)));
              }}
            />
          )}
        </SettingsRow>
      ) : (
        <SwitchRow
          label={FAST_WORD}
          labelReplayUnmasked
          detail={
            fastNote === undefined ? undefined : (
              <>
                {`${fastNote}.`}
                {fastAskable ? (
                  <>
                    {" "}
                    <TextLink
                      look={TEXT_LINK_LOOK.UNDERLINED}
                      href={FAST_ACCESS_URL}
                      onClick={(event) => {
                        event.preventDefault();
                        openLink(FAST_ACCESS_URL);
                      }}
                    >
                      {FAST_ACCESS_WORD}
                    </TextLink>
                  </>
                ) : null}
              </>
            )
          }
          checked={read.speed === MODEL_SPEED.FAST}
          anchor={SETTINGS_SEARCH_ROW.AGENT_FAST}
          disabled={base?.fast === undefined}
          write={{
            ...fastWrite,
            run: (fast) => {
              if (base === undefined) return;
              const missing = modelConnectFailure(base.model);

              if (missing !== undefined) return remedy(missing)?.();
              fastWrite.run(fast);
            },
          }}
        />
      )}
      <SettingsRow
        label="Effort"
        adornment={<SavedTick saves={effortWrite.savedAt} />}
        error={refusalShown(effortWrite.refusal, FAILURE_SURFACE.SETTING_WRITE)}
      >
        {() => (
          <ChoiceBar
            label="Effort"
            items={efforts.map((effort) => ({ value: effort, label: effortLabel(effort) }))}
            value={choice.effort}
            look={CHOICE_BAR_LOOK.SEGMENTED}
            {...searchAnchorProps(SETTINGS_SEARCH_ROW.AGENT_EFFORT)}
            onChange={(effort) => effortWrite.run({ ...choice, effort })}
          />
        )}
      </SettingsRow>
      {windows === undefined ? null : (
        <SettingsRow
          label="Context"
          adornment={<SavedTick saves={contextWrite.savedAt} />}
          description={longWindowNote(windows)}
          error={refusalShown(contextWrite.refusal, FAILURE_SURFACE.SETTING_WRITE)}
        >
          {() => (
            <ChoiceBar
              label="Context"
              items={[
                { value: CONTEXT_WINDOW.STANDARD, label: windowLabel(windows.standardTokens) },
                { value: CONTEXT_WINDOW.LONG, label: windowLabel(windows.longTokens) },
              ]}
              value={window}
              look={CHOICE_BAR_LOOK.SEGMENTED}
              onChange={(each) => contextWrite.run(choiceOn(models ?? [], choice, each))}
            />
          )}
        </SettingsRow>
      )}
    </>
  );
}

const WORKING_STYLE_GLYPH = {
  [WORKING_STYLE.CHECK_WITH_ME]: CheckWithMeIcon,
  [WORKING_STYLE.BALANCED]: BalancedStyleIcon,
  [WORKING_STYLE.AUTONOMOUS]: AutonomousStyleIcon,
} as const satisfies Record<WorkingStyle, () => React.JSX.Element>;

function workingStyleGlyph(field: AppSettingField, token: string): React.ReactNode {
  if (field !== APP_SETTING_SCHEMA.workingStyle.field || !isWorkingStyle(token)) {
    return undefined;
  }

  const Glyph = WORKING_STYLE_GLYPH[token];

  return <Glyph />;
}

function modeGlyph(field: AppSettingField, token: string): React.ReactNode {
  if (field !== APP_SETTING_SCHEMA.agentPermissionMode.field || !isPermissionMode(token)) {
    return undefined;
  }

  const Glyph = MODE_GLYPH[token];

  return <Glyph />;
}

function AgentsSection({
  signedIn,
  ownKeys,
  view,
}: {
  signedIn: boolean;
  view: SettingsRowsInput | undefined;
  ownKeys: ReadonlyMap<ModelProvider, ProviderKeyStatus> | undefined;
}): React.JSX.Element {
  const drawn = useAgentDefault();
  const offered = useOfferedModels(signedIn);
  const listed = offered.data?.models;

  const models = useMemo(
    () => (listed === undefined ? undefined : withoutPersistent(listed)),
    [listed],
  );

  const modelsFailed = offered.isError;
  const { mutate: retryModels, isPending: modelsRetrying } = useMutation(modelsRetryMutation());
  const onRetryModels = useCallback(() => retryModels(), [retryModels]);

  return (
    <SettingsSection {...settingsSectionHead(SECTION.AGENT_PREFERENCES)}>
      {!signedIn ? (
        <SettingsLine>{PAGE_LINE.SIGNED_OUT}</SettingsLine>
      ) : drawn.choice !== undefined && (models !== undefined || modelsFailed) ? (
        <DefaultRows
          choice={drawn.choice}
          models={models}
          ownKeys={ownKeys ?? new Map()}
          modelsRetrying={modelsRetrying}
          onRetryModels={onRetryModels}
          view={view}
        />
      ) : drawn.failed ? (
        <ReadFailed
          line={PAGE_LINE.FAILED}
          surface={FAILURE_SURFACE.AGENT_DEFAULTS_READ}
          error={drawn.error}
          onRetry={() => void drawn.retry()}
        />
      ) : (
        <SettingsRowsSkeleton label={loadingWords("your default")} rows={DEFAULT_SKELETON} />
      )}
      {signedIn && view !== undefined ? (
        <SchemaSettingRows
          page={SCHEMA_SETTINGS_PAGE.AGENTS}
          section={SETTING_SECTION.AGENT_PREFERENCES}
          view={view}
          icons={modeGlyph}
        />
      ) : null}
    </SettingsSection>
  );
}

function ManagersSection({ view }: { view: SettingsRowsInput }): React.JSX.Element {
  return (
    <SettingsSection {...settingsSectionHead(SECTION.MANAGERS)}>
      <SchemaSettingRows
        page={SCHEMA_SETTINGS_PAGE.AGENTS}
        section={SETTING_SECTION.MANAGERS}
        view={view}
        icons={workingStyleGlyph}
      />
    </SettingsSection>
  );
}

export function AgentsPage({
  signedIn,
  view,
}: {
  signedIn: boolean;
  view?: SettingsRowsInput | undefined;
}): React.JSX.Element {
  const [ownKeys, setOwnKeys] = useState<ReadonlyMap<ModelProvider, ProviderKeyStatus>>();

  const onKeys = useCallback((keys: readonly ProviderKeySummary[]) => {
    setOwnKeys(new Map(keys.map((key) => [key.provider, key.status])));
  }, []);

  return (
    <>
      <AgentsSection signedIn={signedIn} ownKeys={ownKeys} view={view} />
      <SettingsSection
        {...settingsSectionHead(SECTION.PROVIDERS)}
        caption={PROVIDERS_CAPTION}
        frame={SETTINGS_SECTION_FRAME.NONE}
      >
        <AgentAuthSection signedIn={signedIn} onKeys={onKeys} />
      </SettingsSection>
      {signedIn && view !== undefined ? <VoiceSection view={view} /> : null}
      {signedIn && view !== undefined ? <ManagersSection view={view} /> : null}
    </>
  );
}
