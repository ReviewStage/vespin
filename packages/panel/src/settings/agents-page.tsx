import { DEFAULT_SAVE_FAILED_NOTE } from "@repo/features/agent-refusal-words";
import { modelsInWorkspace } from "@repo/features/agent-runtime-models";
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
} from "@repo/features/model-effort";
import {
  choiceModelId,
  fastRestingNote,
  MODELS_NO_MATCH,
  MODELS_SEARCH_PROMPT,
  modelSearchRows,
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
import { readingWords, SIGNED_OUT_WORDS } from "@repo/features/words";
import { ACT_KIND } from "@repo/host/acts";
import {
  APP_SETTING_SCHEMA,
  type AppSettingField,
  isPermissionMode,
  SETTINGS_PAGE as SCHEMA_SETTINGS_PAGE,
  SETTING_SECTION,
  type SettingsRowsInput,
} from "@repo/settings";
import { SETTINGS_SEARCH_ROW, searchAnchorProps } from "@repo/settings/settings-anchors";
import {
  CHOICE_BAR_LOOK,
  ChoiceBar,
  ErrorState,
  HarnessMark,
  SavedTick,
  SETTINGS_SKELETON_CONTROL,
  SettingsLine,
  SettingsRow,
  type SettingsRowSkeletonLayout,
  SettingsRowsSkeleton,
  SettingsSection,
  Spinner,
  TEXT_BUTTON_TONE,
  TEXT_LINK_LOOK,
  TextButton,
  TextLink,
} from "@repo/ui";
import { type UseMutationResult, useMutation } from "@tanstack/react-query";
import { useCallback, useMemo, useState } from "react";
import { useAgentDefault, useOfferedModels } from "../account-choices.js";
import { actMutation } from "../act-mutations.js";
import { refusalShown, unreadShown } from "../failure-report.js";
import { modelsRetryMutation } from "../live-reads.js";
import { OPEN_SETTINGS_LABEL } from "../open-settings.js";
import { MODE_GLYPH } from "../tasks/agent-approvals.js";
import {
  FAST_ACCESS_URL,
  longWindowNote,
  MODELS_READ_FAILED,
  modelConnectFailure,
  modelConnectWords,
  modelLabel,
  unrunnableChoice,
  windowLabel,
} from "../tasks/agent-model.js";
import { useRepositoryRemedy } from "../tasks/repository-remedy.js";
import { useOpenLink } from "../tasks/use-open-link.js";
import { AgentAuthSection } from "./agent-auth-section.js";
import { AlwaysAllowedSection } from "./always-allowed-section.js";
import { ReadFailed } from "./marks.js";
import { NewAgentServersRow } from "./new-agent-servers-row.js";
import { PickerRow } from "./picker-row.js";
import { type RowWrite, refusalToast, rowWrite } from "./row-write.js";
import { SchemaSettingRows } from "./schema-rows.js";
import { SECTION, settingsSectionHead } from "./settings-sections.js";
import { SwitchRow } from "./switch-row.js";
import { VoiceSection } from "./voice-section.js";

/**
 * agents-page.tsx -- Settings › Agents: the one model and effort every agent starts on.
 *
 * The page opens on one line of what it is for, then the harnesses' rows,
 * each saying how Claude Code or Codex is connected and opening the dialog
 * that connects it with a plan or an API key (`agent-auth-section.tsx`),
 * then this file's New agents section, then the page's schema rows. The
 * harnesses and the New agents section share the one read of the keys, so a
 * key saved or removed above is what the model row says at once. The default model's one value is the account's, kept
 * on the service beside the settings preferences and written by this page
 * alone; the page draws it, and the models, from what the host holds for
 * the account (`account-choices.ts`), and until the page writes it, the
 * fallback the models mark as paid for (`agentDefaultOf`), which the host
 * moves on its own as a key saved or removed moves the models. The model row is the same picker every settings row uses,
 * searched because the catalog is long: each base model under the mark
 * of the harness that runs it, the newest first within each provider, every fast
 * and Ultrafast version folded into its model, the chosen one checked; a model no
 * subscription or API key of the account's pays for says "Connect Claude" or
 * "Connect Codex" at its end, and its pick lands on that harness's row above
 * rather than keeping it, and a default that is such a model, as a stored
 * Claude default is once no Claude credential pays for it, says it cannot
 * run under the row, with the same press. Under it a Fast
 * switch runs the model's fast version, resting where the model has none
 * or the service withholds it because Anthropic never granted the key's
 * organization fast mode, saying which, and on the account's own key with
 * a link to ask Anthropic for it; for a model nothing pays for, its press
 * lands on that harness's row as the pick's does, and writes nothing;
 * the stored id is the catalog's own, the fast version's where the switch
 * is on. For a model with an Ultrafast version a Speed row stands in Fast's
 * place, a segmented control over the speeds the model offers, Standard,
 * Fast, and Ultrafast, storing that version's id. The effort row is a segmented control over the efforts the chosen
 * model lists, and for a model that offers two context windows a context
 * row is one over the two, the whole window the default, saying what it
 * costs past the standard one; a change of model keeps the standard window
 * where the next model offers two. A write is one ask of the service, which
 * the host draws over the account's preferences on the press, so the rows
 * stay live while it is out; the model, Effort, and Context rows each write through
 * a mutation of their own (`row-write.ts`), so each says its own refusal under it and ticks Saved
 * once its write lands. Fast is a `SwitchRow` like every other settings switch, so its
 * refusal is said in a toast as the switch flips back. With no account signed in
 * there is no default to show, and the page says so. Under the model's
 * rows, Default permissions, a schema row like every stored setting
 * (`APP_SETTING_SCHEMA.agentPermissionMode`), picks the mode a new Claude
 * Code agent starts on, each mode with its glyph and its hint under its
 * name, as the model menu offers a running agent's
 * (`agent-approvals.tsx`); it stands while the model's rows are read.
 * Last, MCP servers picks which of the account's connected servers a new
 * agent starts with (`new-agent-servers-row.tsx`), every one on until
 * switched off there.
 *
 * The group is `@repo/ui`'s `SettingsSection`, and Speed, Effort, and Context each
 * its `SettingsRow` holding the shared `ChoiceBar`, segmented.
 */

/** What the page says while it cannot read or write, and with no account. */
const PAGE_LINE = {
  FAILED: "The default could not be read.",
  SIGNED_OUT: SIGNED_OUT_WORDS,
  WRITE_FAILED: DEFAULT_SAVE_FAILED_NOTE,
} as const;

/**
 * The rows that stand in the New agents section's place while it is read:
 * the model's picker over its note, Fast's switch over its own, and effort's
 * segments, which every model draws; context's stands only for a model with a
 * long window, so none stands for it.
 */
const DEFAULT_SKELETON: readonly SettingsRowSkeletonLayout[] = [
  { described: true, controls: [SETTINGS_SKELETON_CONTROL.SELECT] },
  { described: true, controls: [SETTINGS_SKELETON_CONTROL.SWITCH] },
  { described: false, controls: [SETTINGS_SKELETON_CONTROL.CHOICE] },
];

/** The link under a resting Fast row that asks Anthropic for fast mode. */
const FAST_ACCESS_WORD = "Request access";

/** A default's write refused, in the page's words; one the service kept answers no failure. */
function choiceRefused<Answer extends object>(answer: Answer): string | undefined {
  return "failure" in answer ? PAGE_LINE.WRITE_FAILED : undefined;
}

/** A row's write of the default, as its mutation stands; the host draws the choice at once, as a row write is. */
function choiceWrite<Answer extends object>(
  mutation: UseMutationResult<Answer, Error, ModelChoice>,
): RowWrite<ModelChoice> {
  return rowWrite(mutation, {
    ask: (choice: ModelChoice) => choice,
    refused: choiceRefused,
    drawn: (choice) => choice,
  });
}

/** The page's rows, over the default as read: the model's picker and the effort's segments. */
function DefaultRows({
  choice,
  models,
  ownKeys,
  modelsRetrying,
  onRetryModels,
}: {
  choice: ModelChoice;
  /** The catalog, or nothing where it could not be read. */
  models: readonly CatalogModel[] | undefined;
  /** How each provider the account holds a key of its own for last answered it. */
  ownKeys: ReadonlyMap<ModelProvider, ProviderKeyStatus>;
  /** Whether a read of the catalog, asked for again after it failed, is out. */
  modelsRetrying: boolean;
  /** Reads the catalog again: the failure's Retry. */
  onRetryModels: () => void;
}): React.JSX.Element {
  // Fast's switch says its own refusal in a toast, and each of the others words its own under its row and ticks Saved when its write lands, each on a mutation of its own.
  const modelWrite = choiceWrite(useMutation(actMutation(ACT_KIND.AGENTS_DEFAULT_WRITE)));
  const effortWrite = choiceWrite(useMutation(actMutation(ACT_KIND.AGENTS_DEFAULT_WRITE)));
  const speedWrite = choiceWrite(useMutation(actMutation(ACT_KIND.AGENTS_DEFAULT_WRITE)));
  const contextWrite = choiceWrite(useMutation(actMutation(ACT_KIND.AGENTS_DEFAULT_WRITE)));

  const fastMutation = useMutation({
    ...actMutation(ACT_KIND.AGENTS_DEFAULT_WRITE),
    onSettled: refusalToast(choiceRefused),
  });

  const listed = models?.find((model) => model.id === choice.model);
  const remedy = useRepositoryRemedy();
  // A default nothing pays for says so under the model row, with the press that connects it.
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

  // The stored effort stands alone until the catalog is read, and where the catalog has
  // stopped offering the stored model, so the row never draws nothing.
  const offered = models === undefined ? [] : effortsOf(models, choice.model);
  const efforts = offered.length === 0 ? [choice.effort] : offered;
  const read = readModelChoice(models ?? [], choice.model);
  const base = offeredModels(models ?? []).find((each) => each.model.id === read.base);

  const fastNote =
    base === undefined ? undefined : fastRestingNote(base.model.id, base, models ?? []);

  // Only the account's own organization can ask for fast mode, so the link stands on its own key alone.
  const fastAskable = base?.model.fastNotEnabled === true && ownKeys.has(MODEL_PROVIDER.ANTHROPIC);
  const openLink = useOpenLink();
  const windows = contextWindowsOf(models ?? [], choice.model);
  const window = windowOf(models ?? [], choice);

  /** The choice at a catalog id, as every picker moves to one (`choiceAtModel`); the stored choice as it stands where the model lists no effort. */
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
        // Note that the models are the service's catalog, the app's own words.
        replayUnmasked
        label="Model"
        labelReplayUnmasked
        detail={note}
        saves={modelWrite.savedAt}
        error={refusalShown(modelWrite.refusal, FAILURE_SURFACE.SETTING_WRITE)}
        value={read.base}
        valueLabel={modelLabel(read.base, models)}
        valueIcon={listed !== undefined ? <HarnessMark provider={listed.provider} /> : null}
        rows={
          models === undefined
            ? []
            : modelSearchRows(models, read.base).map(({ model, label, terms, searchOnly }) => ({
                id: model.id,
                label,
                icon: <HarnessMark provider={model.provider} />,
                terms,
                searchOnly,
                end: modelConnectWords(model),
              }))
        }
        placeholder={MODELS_SEARCH_PROMPT}
        noMatch={MODELS_NO_MATCH}
        note={
          models === undefined ? (
            modelsRetrying ? (
              <Spinner delay label={readingWords("models")} />
            ) : (
              <ErrorState
                failure={unreadShown(FAILURE_SURFACE.MODELS_READ)}
                onRetry={onRetryModels}
              >
                {MODELS_READ_FAILED}
              </ErrorState>
            )
          ) : undefined
        }
        anchor={SETTINGS_SEARCH_ROW.AGENT_MODEL}
        onPick={(id) => {
          // The pick keeps the speed chosen where the model has a version at it, and drops to standard where it has none.
          const picked = offeredModels(models ?? []).find((each) => each.model.id === id);

          if (picked === undefined) return;
          // A model nothing pays for is never kept as the default: its pick goes to connect it.
          const missing = modelConnectFailure(picked.model);

          if (missing !== undefined) return remedy(missing)?.();
          modelWrite.run(choiceAt(choiceModelId(picked, read.speed)));
        }}
      />
      {/* Speed in Fast's place where the model has an Ultrafast version. */}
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
                // A model nothing pays for runs no faster: the press goes to connect it, as its pick does.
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
            // A model nothing pays for runs no faster: the press goes to connect it, as its pick does, and the switch stands.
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

/**
 * The New agents section: the model, Fast, effort, and context rows, or why
 * they cannot be drawn, over the default and the models the host holds for
 * the account (`account-choices.ts`), which a key saved or removed moves on
 * its own, since the host asks the models again as the keys move.
 */
/** The glyph a Default permissions option leads with; none for any other choice. */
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
  /** The settings as the window holds them, which Default permissions reads and writes; none before they are read. */
  view: SettingsRowsInput | undefined;
  /** How each provider the account holds a key of its own for last answered it, as the API keys group holds them; nothing until they are read. */
  ownKeys: ReadonlyMap<ModelProvider, ProviderKeyStatus> | undefined;
}): React.JSX.Element {
  const drawn = useAgentDefault();
  const offered = useOfferedModels(signedIn);
  // Note that the default is the account's, in every workspace, so Gemini's models, which only some workspaces run, are never offered for it.
  const read = offered.data?.models;

  const models = useMemo(
    () => (read === undefined ? undefined : modelsInWorkspace(read, false)),
    [read],
  );

  const modelsFailed = offered.isError;
  // Note that the catalog's Retry is out while its mutation is pending, which the menu says while it is.
  const { mutate: retryModels, isPending: modelsRetrying } = useMutation(modelsRetryMutation());
  const onRetryModels = useCallback(() => retryModels(), [retryModels]);

  return (
    <SettingsSection {...settingsSectionHead(SECTION.NEW_AGENTS)}>
      {!signedIn ? (
        <SettingsLine>{PAGE_LINE.SIGNED_OUT}</SettingsLine>
      ) : drawn.choice !== undefined && (models !== undefined || modelsFailed) ? (
        <DefaultRows
          choice={drawn.choice}
          models={models}
          ownKeys={ownKeys ?? new Map()}
          modelsRetrying={modelsRetrying}
          onRetryModels={onRetryModels}
        />
      ) : drawn.failed ? (
        <ReadFailed
          line={PAGE_LINE.FAILED}
          surface={FAILURE_SURFACE.AGENT_DEFAULTS_READ}
          error={drawn.error}
          onRetry={() => void drawn.retry()}
        />
      ) : (
        <SettingsRowsSkeleton label={readingWords("your default")} rows={DEFAULT_SKELETON} />
      )}
      {signedIn && view !== undefined ? (
        <SchemaSettingRows
          page={SCHEMA_SETTINGS_PAGE.AGENTS}
          section={SETTING_SECTION.NEW_AGENTS}
          view={view}
          icons={modeGlyph}
        />
      ) : null}
      {signedIn && view !== undefined ? <NewAgentServersRow view={view} /> : null}
    </SettingsSection>
  );
}

/**
 * The harnesses, the New agents section, and, once an account is signed
 * in, the commands its agents always run (`always-allowed-section.tsx`), over the keys the harnesses'
 * rows hold: Fast's link to ask Anthropic for fast mode stands on the account's
 * own key, so it reads them from the rows that change them rather than from
 * a read of its own that a save there would leave behind.
 */
export function AgentsPage({
  signedIn,
  view,
}: {
  signedIn: boolean;
  /** The settings as the window holds them; none before they are read. */
  view?: SettingsRowsInput | undefined;
}): React.JSX.Element {
  const [ownKeys, setOwnKeys] = useState<ReadonlyMap<ModelProvider, ProviderKeyStatus>>();

  const onKeys = useCallback((keys: readonly ProviderKeySummary[]) => {
    setOwnKeys(new Map(keys.map((key) => [key.provider, key.status])));
  }, []);

  return (
    <>
      <AgentAuthSection signedIn={signedIn} onKeys={onKeys} />
      {signedIn && view !== undefined ? <VoiceSection view={view} /> : null}
      <AgentsSection signedIn={signedIn} ownKeys={ownKeys} view={view} />
      {signedIn ? <AlwaysAllowedSection /> : null}
    </>
  );
}
