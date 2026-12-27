import { harnessNameOf } from "@repo/features/agent-runtime-models";
import { CONTEXT_WINDOW } from "@repo/features/agent-wire";
import { remedyLabel } from "@repo/features/failure-remedy";
import {
  choiceAtModel,
  choiceOn,
  contextWindowsOf,
  effortDescription,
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
  type ModelChoiceRead,
  modelSearchRows,
  type OfferedModel,
  offeredModels,
  readModelChoice,
  speedsOf,
} from "@repo/features/model-search";
import {
  type CatalogModel,
  MODEL_SPEED,
  type ModelChoice,
  type ModelSpeed,
  NO_EFFORT,
} from "@repo/features/models-wire";
import { ROW_SEARCH } from "@repo/features/search-score";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { loadingWords } from "@repo/features/words";
import {
  BUTTON_VARIANT,
  Button,
  ErrorState,
  type MenuLastLine,
  type MenuRow,
  Select,
  Spinner,
  Switch,
} from "@repo/ui";
import { useState } from "react";
import {
  ModelSelector,
  ModelSelectorControl,
  ModelSelectorFooter,
  ModelSelectorPayer,
} from "../ai-elements/model-selector.js";
import { unreadShown } from "../failure-report.js";
import { HarnessMark } from "../harness-mark.js";
import { OPEN_SETTINGS_LABEL } from "../open-settings.js";
import { type AgentModeControl, MODE_GROUP, modeOptions } from "./agent-approvals.js";
import {
  CONTEXT_WORD,
  type ConnectFailure,
  choiceWords,
  longWindowNote,
  MODELS_READ_FAILED,
  modelConnectFailure,
  modelConnectWords,
  unrunnableChoice,
  windowLabel,
} from "./agent-model.js";
import { useRepositoryRemedy } from "./repository-remedy.js";

const EFFORT_WORD = "Effort";

const MENU_NOTE = {
  NONE: "No models are offered right now.",
} as const;

export function modelRows(
  models: readonly CatalogModel[],
  chosen: ModelChoice | undefined,
  grouped: boolean,
): MenuRow[] {
  const read = chosen === undefined ? undefined : readModelChoice(models, chosen.model);

  return modelSearchRows(models, read?.base).map(({ model, label, terms, searchOnly }) => ({
    id: model.id,
    label,
    icon: <HarnessMark provider={model.provider} />,
    section: grouped ? harnessNameOf(model.provider) : undefined,
    terms,
    detail:
      chosen !== undefined && model.id === read?.base
        ? choiceWords(chosen, models).detail || undefined
        : undefined,
    searchOnly,
    end: modelConnectWords(model),
  }));
}

export function modelsNote(
  models: readonly CatalogModel[] | undefined,
  failed: boolean,
  onRetry: (() => void) | undefined,
): React.ReactNode {
  if (models === undefined) {
    return failed ? (
      <ErrorState failure={unreadShown(FAILURE_SURFACE.MODELS_READ)} onRetry={onRetry}>
        {MODELS_READ_FAILED}
      </ErrorState>
    ) : (
      <Spinner delay label={loadingWords("models")} />
    );
  }

  return models.length === 0 ? MENU_NOTE.NONE : undefined;
}

export function settledChoice(
  models: readonly CatalogModel[] | undefined,
  choice: ModelChoice | undefined,
): ModelChoice | undefined {
  if (models === undefined || choice === undefined) return undefined;

  return choiceAtModel(models, choice.model, choice);
}

interface ModelMenuProps {
  open: boolean;
  models: readonly CatalogModel[] | undefined;
  failed: boolean;
  onRetry: () => void;
  chosen: ModelChoice | undefined;
  onChoose: (next: ModelChoice) => void;
  onClose: () => void;
  grouped?: boolean | undefined;
  offersFast?: boolean | undefined;
  lastLine?: MenuLastLine | undefined;
  startsNew?: boolean | undefined;
  permissions?: AgentModeControl | undefined;
}

export function ModelMenu(props: ModelMenuProps): React.JSX.Element | null {
  const [standing, setStanding] = useState(props.open);

  if (props.open && !standing) setStanding(true);

  return standing ? <StandingMenu {...props} onClosed={() => setStanding(false)} /> : null;
}

function StandingMenu(props: ModelMenuProps & { onClosed: () => void }): React.JSX.Element {
  const { models, chosen, onChoose, onClose, permissions } = props;
  const remedy = useRepositoryRemedy();

  const read =
    models !== undefined && chosen !== undefined
      ? readModelChoice(models, chosen.model)
      : undefined;

  const unrunnable =
    props.startsNew === true && models !== undefined && chosen !== undefined
      ? unrunnableChoice(models, chosen)
      : undefined;

  const connect = (failure: ConnectFailure): void => {
    onClose();
    remedy(failure)?.();
  };

  const choiceAt = (modelId: string, wanted: string | undefined): ModelChoice | undefined =>
    models === undefined
      ? undefined
      : choiceAtModel(models, modelId, { effort: wanted, contextWindow: chosen?.contextWindow });

  const settle = (next: ModelChoice): void => {
    onClose();
    onChoose(next);
  };

  const lastLine = unrunnable === undefined ? props.lastLine : { words: unrunnable.text };

  const controls = [
    unrunnable === undefined ? null : (
      <Button
        key="connect"
        variant={BUTTON_VARIANT.OUTLINE}
        icon={<HarnessMark provider={unrunnable.provider} />}
        onClick={() => connect(unrunnable)}
      >
        {remedyLabel(unrunnable) ?? OPEN_SETTINGS_LABEL}
      </Button>
    ),
    models === undefined || chosen === undefined ? null : (
      <EffortControl key="effort" models={models} chosen={chosen} onChoose={settle} />
    ),
    models === undefined || chosen === undefined ? null : (
      <ContextControl key="context" models={models} chosen={chosen} onChoose={settle} />
    ),
    models === undefined ||
    chosen === undefined ||
    read === undefined ||
    props.offersFast === false ? null : (
      <SpeedControl
        key="speed"
        models={models}
        read={read}
        onSpeed={(offered, speed, closes) => {
          const missing = modelConnectFailure(offered.model);

          if (missing !== undefined) return connect(missing);
          const next = choiceAt(choiceModelId(offered, speed), chosen.effort);

          if (next === undefined) return;

          if (closes) onClose();
          onChoose(next);
        }}
      />
    ),
    permissions === undefined ? null : (
      <PermissionsControl key="permissions" control={permissions} onClose={onClose} />
    ),
  ];

  return (
    <ModelSelector
      open={props.open}
      onClose={onClose}
      onClosed={props.onClosed}
      label="Model"
      placeholder={MODELS_SEARCH_PROMPT}
      search={ROW_SEARCH}
      rows={models === undefined ? [] : modelRows(models, chosen, props.grouped === true)}
      value={read?.base}
      note={modelsNote(models, props.failed, props.onRetry)}
      noMatch={MODELS_NO_MATCH}
      onPick={(base) => {
        const picked = offeredModels(models ?? []).find((each) => each.model.id === base);

        if (picked === undefined) return;
        const missing = modelConnectFailure(picked.model);

        if (missing !== undefined) return connect(missing);

        const next = choiceAt(
          choiceModelId(picked, read?.speed ?? MODEL_SPEED.STANDARD),
          chosen?.effort,
        );

        if (next !== undefined) settle(next);
      }}
    >
      {controls.every((control) => control === null) ? null : (
        <ModelSelectorFooter>{controls}</ModelSelectorFooter>
      )}
      {lastLine === undefined ? null : <ModelSelectorPayer line={lastLine} />}
    </ModelSelector>
  );
}

interface ChoiceControlProps {
  models: readonly CatalogModel[];
  chosen: ModelChoice;
  onChoose: (next: ModelChoice) => void;
}

function EffortControl({ models, chosen, onChoose }: ChoiceControlProps): React.JSX.Element | null {
  const efforts = effortsOf(models, chosen.model);

  if (efforts.every((each) => each === NO_EFFORT)) return null;

  return (
    <ModelSelectorControl label={EFFORT_WORD}>
      <Select
        aria-label={EFFORT_WORD}
        size="sm"
        value={chosen.effort}
        options={efforts.map((each) => ({
          value: each,
          label: effortLabel(each),
          description: effortDescription(each),
        }))}
        onChange={(effort) => onChoose({ ...chosen, effort })}
      />
    </ModelSelectorControl>
  );
}

function ContextControl({
  models,
  chosen,
  onChoose,
}: ChoiceControlProps): React.JSX.Element | null {
  const windows = contextWindowsOf(models, chosen.model);

  if (windows === undefined) return null;

  return (
    <ModelSelectorControl label={CONTEXT_WORD}>
      <Select
        aria-label={CONTEXT_WORD}
        size="sm"
        value={
          windowOf(models, chosen) === CONTEXT_WINDOW.STANDARD
            ? CONTEXT_WINDOW.STANDARD
            : CONTEXT_WINDOW.LONG
        }
        options={[
          { value: CONTEXT_WINDOW.STANDARD, label: windowLabel(windows.standardTokens) },
          {
            value: CONTEXT_WINDOW.LONG,
            label: windowLabel(windows.longTokens),
            description: longWindowNote(windows),
          },
        ]}
        onChange={(picked) =>
          onChoose(
            choiceOn(
              models,
              chosen,
              picked === CONTEXT_WINDOW.STANDARD ? CONTEXT_WINDOW.STANDARD : undefined,
            ),
          )
        }
      />
    </ModelSelectorControl>
  );
}

function SpeedControl({
  models,
  read,
  onSpeed,
}: {
  models: readonly CatalogModel[];
  read: ModelChoiceRead;
  onSpeed: (offered: OfferedModel, speed: ModelSpeed, closes: boolean) => void;
}): React.JSX.Element {
  const offered = offeredModels(models).find((each) => each.model.id === read.base);

  if (offered?.ultrafast !== undefined) {
    return (
      <ModelSelectorControl label={SPEED_LABEL}>
        <Select
          aria-label={SPEED_LABEL}
          size="sm"
          value={read.speed}
          options={speedsOf(offered).map((speed) => ({ value: speed, label: SPEED_WORD[speed] }))}
          onChange={(picked) => {
            const speed = speedsOf(offered).find((each) => each === picked);

            if (speed !== undefined) onSpeed(offered, speed, true);
          }}
        />
      </ModelSelectorControl>
    );
  }

  return (
    <ModelSelectorControl label={FAST_WORD}>
      <Switch
        label={FAST_WORD}
        checked={read.speed === MODEL_SPEED.FAST}
        locked={fastRestingNote(read.base, offered, models)}
        onChange={(fast) => {
          if (offered !== undefined)
            onSpeed(offered, fast ? MODEL_SPEED.FAST : MODEL_SPEED.STANDARD, false);
        }}
      />
    </ModelSelectorControl>
  );
}

function PermissionsControl({
  control,
  onClose,
}: {
  control: AgentModeControl;
  onClose: () => void;
}): React.JSX.Element {
  return (
    <ModelSelectorControl label={MODE_GROUP}>
      <Select
        aria-label={MODE_GROUP}
        size="sm"
        value={control.mode}
        options={modeOptions(control)}
        onChange={(picked) => {
          const mode = control.modes.find((each) => each === picked);

          if (mode === undefined) return;
          onClose();
          control.choose(mode);
        }}
      />
    </ModelSelectorControl>
  );
}
