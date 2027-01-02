import { harnessNameOf } from "@repo/features/agent-runtime-models";
import { CONTEXT_WINDOW } from "@repo/features/agent-wire";
import { remedyLabel } from "@repo/features/failure-remedy";
import {
  CONTEXT_WORD,
  choiceAtModel,
  choiceOn,
  contextWindowsOf,
  effortDescription,
  effortLabel,
  effortsOf,
  FAST_WORD,
  longWindowNote,
  SPEED_LABEL,
  SPEED_WORD,
  windowLabel,
  windowOf,
} from "@repo/features/model-effort";
import {
  choiceModelId,
  MODELS_NO_MATCH,
  MODELS_SEARCH_PROMPT,
  MORE_MODELS_LABEL,
  type ModelChoiceRead,
  modelSearchRows,
  moreModels,
  offeredModels,
  readModelChoice,
  speedsOf,
  unlistedModel,
} from "@repo/features/model-search";
import {
  type CatalogModel,
  MODEL_SPEED,
  type ModelChoice,
  type ModelProvider,
  type ModelSpeed,
  NO_EFFORT,
} from "@repo/features/models-wire";
import { ROW_SEARCH } from "@repo/features/search-score";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { loadingWords } from "@repo/features/words";
import { HELD_STANDING } from "@repo/host/held-read";
import { useRead } from "@repo/host/react";
import { PERMISSION_MODE_LABEL } from "@repo/settings";
import {
  ErrorState,
  type FootRow,
  type MenuLastLine,
  type MenuRow,
  type PopoverAlign,
  SearchableMenu,
  Spinner,
} from "@repo/ui";
import { PlusIcon } from "@repo/ui/icons";
import { useDisclosure } from "@repo/ui/use-disclosure";
import { useId, useRef, useState } from "react";
import { useOfferedModelsQuery } from "../account-choices.js";
import { readFailedShown } from "../failure-report.js";
import { HarnessMark } from "../harness-mark.js";
import { OPEN_SETTINGS_LABEL } from "../open-settings.js";
import {
  type AgentModeControl,
  MODE_GLYPH,
  MODE_GROUP,
  MODE_QUESTION,
  modeMenuRows,
} from "./agent-approvals.js";
import {
  type ConnectFailure,
  choiceWords,
  MODELS_READ_FAILED,
  modelConnectFailure,
  modelConnectWords,
  unrunnableChoice,
} from "./agent-model.js";
import { FallbackDot } from "./model-label.js";
import { useRepositoryRemedy } from "./repository-remedy.js";

const MENU_NOTE = {
  NONE: "No models are offered right now.",
} as const;

const MORE_ROW_ID = "more-models";

const FOOT_ROW = {
  EFFORT: "effort",
  CONTEXT: "context",
  FAST: "fast",
  SPEED: "speed",
  CONNECT: "connect",
  PERMISSIONS: "permissions",
} as const;

function FallbackNote({ words }: { words: string }): React.JSX.Element {
  return (
    <span className="flex gap-ui-6">
      <span className="flex h-lh flex-none items-center">
        <FallbackDot />
      </span>
      <span>{words}</span>
    </span>
  );
}

export interface ModelMenuFallback {
  readonly saved: ModelChoice;
  readonly note: string;
}

function unlistedRow(
  models: readonly CatalogModel[],
  grouped: boolean,
  { saved, note }: ModelMenuFallback,
): readonly MenuRow[] {
  const unlisted = unlistedModel(models, saved.model);

  if (unlisted === undefined) return [];
  const { id, label, provider } = unlisted;

  return [
    {
      id,
      label,
      icon: provider === undefined ? undefined : <HarnessMark provider={provider} />,
      section: grouped && provider !== undefined ? harnessNameOf(provider) : undefined,
      terms: provider === undefined ? [] : [provider],
      detail: <FallbackNote words={note} />,
      detailUnder: true,
      end: choiceWords(saved, models).detail || undefined,
    },
  ];
}

export function modelRows(
  models: readonly CatalogModel[],
  chosen: ModelChoice | undefined,
  grouped: boolean,
  fallback?: ModelMenuFallback | undefined,
): MenuRow[] {
  const read = chosen === undefined ? undefined : readModelChoice(models, chosen.model);

  const rows = modelSearchRows(models, read?.base).map(({ model, label, terms, searchOnly }) => {
    const detail =
      chosen !== undefined && model.id === read?.base
        ? choiceWords(chosen, models).detail || undefined
        : undefined;

    const connect = modelConnectWords(model);
    const noted = fallback !== undefined && model.id === read?.base;

    return {
      id: model.id,
      provider: model.provider,
      label,
      icon: <HarnessMark provider={model.provider} />,
      section: grouped ? harnessNameOf(model.provider) : undefined,
      terms,
      searchOnly,
      ...(noted
        ? {
            detail: <FallbackNote words={fallback.note} />,
            detailUnder: true,
            end: connect ?? detail,
          }
        : { detail, end: connect }),
    };
  });

  return [
    ...(fallback === undefined ? [] : unlistedRow(models, grouped, fallback)),
    ...rows,
    ...moreModelsRow(rows),
  ];
}

function moreModelsRow(
  rows: readonly (MenuRow & { readonly provider: ModelProvider })[],
): readonly MenuRow[] {
  const providers = moreModels(rows).map(({ provider, models }) => ({
    id: `${MORE_ROW_ID}/${provider}`,
    label: harnessNameOf(provider),
    icon: <HarnessMark provider={provider} />,
    end: String(models.length),
    page: {
      label: harnessNameOf(provider),
      placeholder: MODELS_SEARCH_PROMPT,
      rows: models.map((row) => ({ ...row, section: undefined, searchOnly: false })),
    },
  }));

  const [first, ...others] = providers;

  if (first === undefined) return [];

  return [
    {
      id: MORE_ROW_ID,
      label: MORE_MODELS_LABEL,
      icon: <PlusIcon />,
      ruled: true,
      page: others.length === 0 ? first.page : { label: MORE_MODELS_LABEL, rows: providers },
    },
  ];
}

export function ModelsUnread({
  children,
  onRetry,
}: {
  children: React.ReactNode;
  onRetry: (() => void) | undefined;
}): React.JSX.Element {
  const held = useRead(useOfferedModelsQuery());
  const [lastFailed, setLastFailed] = useState(held);

  if (held.standing === HELD_STANDING.NEVER_FAILED && held !== lastFailed) setLastFailed(held);
  const cause = lastFailed.standing === HELD_STANDING.NEVER_FAILED ? lastFailed.cause : undefined;

  return (
    <ErrorState failure={readFailedShown(FAILURE_SURFACE.MODELS_READ, cause)} onRetry={onRetry}>
      {children}
    </ErrorState>
  );
}

export function modelsNote(
  models: readonly CatalogModel[] | undefined,
  failed: boolean,
  onRetry: (() => void) | undefined,
): React.ReactNode {
  if (models === undefined) {
    return failed ? (
      <ModelsUnread onRetry={onRetry}>{MODELS_READ_FAILED}</ModelsUnread>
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

interface DrawnModelMenu {
  readonly id: string;
  readonly leaving: boolean;
  readonly ref: (element: HTMLElement | null) => void;
  readonly onClose: () => void;
  readonly onLeave: (left: EventTarget | null) => void;
}

export function useModelMenu<Root extends HTMLElement>() {
  const [open, setOpen] = useState(false);
  const { mounted, leaving, ref } = useDisclosure(open);
  const id = useId();
  const root = useRef<Root>(null);
  const focusOnClose = useRef<HTMLButtonElement>(null);

  const drawn: DrawnModelMenu | undefined = mounted
    ? {
        id,
        leaving,
        ref,
        onClose: () => {
          setOpen(false);
          focusOnClose.current?.focus();
        },
        onLeave: (left) => {
          if (!(left instanceof Node && root.current?.contains(left))) setOpen(false);
        },
      }
    : undefined;

  const trigger = {
    "aria-haspopup": "dialog" as const,
    "aria-expanded": open,
    "aria-controls": open ? id : undefined,
    onClick: () => setOpen(!open),
  };

  return { open, setOpen, root, focusOnClose, trigger, drawn };
}

export function ModelMenu(props: {
  id: string;
  align: PopoverAlign;
  models: readonly CatalogModel[] | undefined;
  failed: boolean;
  onRetry: () => void;
  chosen: ModelChoice | undefined;
  onChoose: (next: ModelChoice) => void;
  onClose: () => void;
  onLeave: (left: EventTarget | null) => void;
  grouped?: boolean | undefined;
  offersFast?: boolean | undefined;
  lastLine?: MenuLastLine | undefined;
  fallback?: ModelMenuFallback | undefined;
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
    models !== undefined && chosen !== undefined ? effortsOf(models, chosen.model) : [];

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
    if (props.offersFast === false || offered === undefined) return [];

    if (offered.ultrafast !== undefined) {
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

    if (offered.fast === undefined) return [];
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
      search={ROW_SEARCH}
      replayUnmasked
      id={props.id}
      label="Model"
      placeholder={MODELS_SEARCH_PROMPT}
      align={props.align}
      rows={
        models === undefined
          ? []
          : modelRows(models, chosen, props.grouped === true, props.fallback)
      }
      value={read?.base ?? props.fallback?.saved.model}
      note={modelsNote(models, props.failed === true, props.onRetry)}
      noMatch={MODELS_NO_MATCH}
      onPick={(base) => {
        const picked = offeredModels(models ?? []).find((each) => each.model.id === base);

        if (picked === undefined)
          return base === props.fallback?.saved.model ? onClose() : undefined;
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
