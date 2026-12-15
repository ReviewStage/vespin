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
  PERSISTENT_EFFORT,
} from "@repo/features/models-wire";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { loadingWords } from "@repo/features/words";
import { PERMISSION_MODE_LABEL } from "@repo/settings";
import {
  ErrorState,
  type FootRow,
  HarnessMark,
  type MenuLastLine,
  type MenuRow,
  type PopoverAlign,
  type PopoverBounds,
  type PopoverWidth,
  SearchableMenu,
  Spinner,
} from "@repo/ui";
import { unreadShown } from "../failure-report.js";
import { OPEN_SETTINGS_LABEL } from "../open-settings.js";
import {
  type AgentModeControl,
  MODE_GLYPH,
  MODE_GROUP,
  MODE_QUESTION,
  modeMenuRows,
} from "./agent-approvals.js";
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

const MENU_NOTE = {
  NONE: "No models are offered right now.",
} as const;

const FOOT_ROW = {
  EFFORT: "effort",
  CONTEXT: "context",
  FAST: "fast",
  SPEED: "speed",
  CONNECT: "connect",
  PERMISSIONS: "permissions",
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

function effortsOffered(
  efforts: readonly string[],
  chosen: string | undefined,
  offersPersistent: boolean,
): readonly string[] {
  return offersPersistent || chosen === PERSISTENT_EFFORT.EFFORT
    ? efforts
    : efforts.filter((effort) => effort !== PERSISTENT_EFFORT.EFFORT);
}

export function settledChoice(
  models: readonly CatalogModel[] | undefined,
  choice: ModelChoice | undefined,
): ModelChoice | undefined {
  if (models === undefined || choice === undefined) return undefined;

  return choiceAtModel(models, choice.model, choice);
}

export function ModelMenu(props: {
  id: string;
  align: PopoverAlign;
  bounds?: PopoverBounds | undefined;
  width?: PopoverWidth | undefined;
  models: readonly CatalogModel[] | undefined;
  failed: boolean;
  onRetry: () => void;
  chosen: ModelChoice | undefined;
  onChoose: (next: ModelChoice) => void;
  onClose: () => void;
  onLeave: (left: EventTarget | null) => void;
  grouped?: boolean | undefined;
  offersFast?: boolean | undefined;
  offersPersistent?: boolean | undefined;
  lastLine?: MenuLastLine | undefined;
  startsNew?: boolean | undefined;
  permissions?: AgentModeControl | undefined;
  leaving?: boolean | undefined;
  ref?: ((element: HTMLElement | null) => void) | undefined;
}): React.JSX.Element {
  const { models, chosen, onChoose, onClose } = props;
  const remedy = useRepositoryRemedy();

  const read =
    models !== undefined && chosen !== undefined
      ? readModelChoice(models, chosen.model)
      : undefined;

  const offered =
    models !== undefined && read !== undefined
      ? offeredModels(models).find((each) => each.model.id === read.base)
      : undefined;

  const efforts =
    models !== undefined && chosen !== undefined
      ? effortsOffered(
          effortsOf(models, chosen.model),
          chosen.effort,
          props.offersPersistent === true,
        )
      : [];

  const windows =
    models !== undefined && chosen !== undefined
      ? contextWindowsOf(models, chosen.model)
      : undefined;

  const choiceAt = (modelId: string, wanted: string | undefined): ModelChoice | undefined =>
    models === undefined
      ? undefined
      : choiceAtModel(models, modelId, { effort: wanted, contextWindow: chosen?.contextWindow });

  const effortRow = (choice: ModelChoice): FootRow[] => {
    if (efforts.every((each) => each === NO_EFFORT)) return [];

    return [
      {
        id: FOOT_ROW.EFFORT,
        label: "Effort",
        detail: effortLabel(choice.effort),
        submenu: {
          label: "Effort",
          rows: efforts.map((each) => ({
            id: each,
            label: effortLabel(each),
            detail: effortDescription(each),
            detailUnder: true,
          })),
          value: choice.effort,
          onPick: (picked) => {
            onClose();
            onChoose({ ...choice, effort: picked });
          },
        },
      },
    ];
  };

  const contextRow = (choice: ModelChoice, offered: readonly CatalogModel[]): FootRow[] => {
    if (windows === undefined) return [];
    const standard = windowOf(offered, choice) === CONTEXT_WINDOW.STANDARD;

    return [
      {
        id: FOOT_ROW.CONTEXT,
        label: CONTEXT_WORD,
        detail: windowLabel(standard ? windows.standardTokens : windows.longTokens),
        submenu: {
          label: CONTEXT_WORD,
          rows: [
            { id: CONTEXT_WINDOW.STANDARD, label: windowLabel(windows.standardTokens) },
            { id: CONTEXT_WINDOW.LONG, label: windowLabel(windows.longTokens) },
          ],
          value: standard ? CONTEXT_WINDOW.STANDARD : CONTEXT_WINDOW.LONG,
          note: longWindowNote(windows),
          onPick: (picked) => {
            onClose();
            const window = picked === CONTEXT_WINDOW.STANDARD ? CONTEXT_WINDOW.STANDARD : undefined;
            onChoose(choiceOn(offered, choice, window));
          },
        },
      },
    ];
  };

  const chooseSpeed = (speed: ModelSpeed, effort: string): void => {
    if (offered === undefined) return;
    const missing = modelConnectFailure(offered.model);

    if (missing !== undefined) {
      connect(missing);

      return;
    }

    const next = choiceAt(choiceModelId(offered, speed), effort);

    if (next !== undefined) onChoose(next);
  };

  const speedRow = (read: ModelChoiceRead, chosen: ModelChoice): FootRow[] => {
    if (props.offersFast === false || models === undefined) return [];

    if (offered?.ultrafast !== undefined) {
      return [
        {
          id: FOOT_ROW.SPEED,
          label: SPEED_LABEL,
          detail: SPEED_WORD[read.speed],
          submenu: {
            label: SPEED_LABEL,
            rows: speedsOf(offered).map((speed) => ({ id: speed, label: SPEED_WORD[speed] })),
            value: read.speed,
            onPick: (picked) => {
              const speed = speedsOf(offered).find((each) => each === picked);

              if (speed === undefined) return;
              onClose();
              chooseSpeed(speed, chosen.effort);
            },
          },
        },
      ];
    }

    const fast = read.speed === MODEL_SPEED.FAST;

    return [
      {
        id: FOOT_ROW.FAST,
        label: FAST_WORD,
        toggle: {
          on: fast,
          onToggle: () =>
            chooseSpeed(fast ? MODEL_SPEED.STANDARD : MODEL_SPEED.FAST, chosen.effort),
        },
        disabled: fastRestingNote(read.base, offered, models),
      },
    ];
  };

  const permissionsRow = (): FootRow[] => {
    const control = props.permissions;

    if (control === undefined) return [];
    const Glyph = MODE_GLYPH[control.mode];

    return [
      {
        id: FOOT_ROW.PERMISSIONS,
        label: MODE_GROUP,
        icon: <Glyph />,
        detail: PERMISSION_MODE_LABEL[control.mode],
        submenu: {
          label: MODE_GROUP,
          heading: MODE_QUESTION,
          rows: modeMenuRows(control),
          value: control.mode,
          note: control.applies,
          onPick: (picked) => {
            const mode = control.modes.find((each) => each === picked);

            if (mode === undefined) return;
            onClose();
            control.choose(mode);
          },
        },
      },
    ];
  };

  const unrunnable =
    props.startsNew === true && models !== undefined && chosen !== undefined
      ? unrunnableChoice(models, chosen)
      : undefined;

  const connect = (failure: ConnectFailure): void => {
    onClose();
    remedy(failure)?.();
  };

  const connectRow = (): FootRow[] => {
    if (unrunnable === undefined) return [];

    return [
      {
        id: FOOT_ROW.CONNECT,
        label: remedyLabel(unrunnable) ?? OPEN_SETTINGS_LABEL,
        icon: <HarnessMark provider={unrunnable.provider} />,
        onPress: () => connect(unrunnable),
      },
    ];
  };

  const foot: FootRow[] | undefined =
    chosen === undefined || read === undefined || models === undefined
      ? props.permissions === undefined
        ? undefined
        : permissionsRow()
      : [
          ...connectRow(),
          ...effortRow(chosen),
          ...contextRow(chosen, models),
          ...speedRow(read, chosen),
          ...permissionsRow(),
        ];

  return (
    <SearchableMenu
      replayUnmasked
      id={props.id}
      label="Model"
      placeholder={MODELS_SEARCH_PROMPT}
      align={props.align}
      bounds={props.bounds}
      width={props.width}
      rows={models === undefined ? [] : modelRows(models, chosen, props.grouped === true)}
      value={read?.base}
      note={modelsNote(models, props.failed === true, props.onRetry)}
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

        if (next === undefined) return;
        onClose();
        onChoose(next);
      }}
      onClose={onClose}
      onLeave={props.onLeave}
      foot={foot}
      lastLine={unrunnable === undefined ? props.lastLine : { words: unrunnable.text }}
      leaving={props.leaving}
      ref={props.ref}
    />
  );
}
