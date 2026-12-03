import { harnessNameOf } from "@repo/features/agent-runtime-models";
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
} from "@repo/features/models-wire";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { readingWords } from "@repo/features/words";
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

/**
 * model-menu.tsx -- the one menu that picks a coding agent's model and effort: the agent box's chip's and an automation's alike.
 *
 * The shared searchable menu over the base models the service offers,
 * the newest of each family until a search reaches the rest, under their
 * harness's mark, and under their harness's name too where the chip offers
 * more than one harness's (`grouped`), each fast and Ultrafast version folded into
 * its model, the choice standing checked with its effort, its speed, and the
 * standard window beside its name; a pick of a model keeps the effort it was
 * running or the model's first where it lacks that one, its version at the
 * speed chosen where the model has one, and the standard window where the
 * model offers two, and closes the menu. Pinned under the list stand up to
 * three rows: Effort, naming the effort chosen now and opening a submenu
 * of the ones the chosen model lists, only for a model that lists an effort
 * of its own; Context, only for a model that
 * offers two windows, naming the window chosen now and opening a submenu
 * of the two with what the whole one costs under them; each closes the menu
 * on a pick; and Fast, a switch to the model's fast version, muted where
 * the model has none or the service withholds it, saying which, which
 * leaves the menu open, or, for a model with an Ultrafast version, Speed in
 * its place, naming the speed chosen now and opening a submenu of the
 * speeds the model offers, Standard, Fast, and Ultrafast, which closes the
 * menu on a pick as Effort does. Last, on the chip of an agent whose
 * harness takes a mode, running or about to start, Permissions names the
 * agent's permission mode after its glyph and opens a submenu of the three
 * under the question they answer, each with its hint under its name, and
 * for a running agent a line under them saying a change reaches it from its
 * next turn (`agent-approvals.tsx`); it closes the menu on a pick. A
 * model whose provider no subscription or API key of the account's pays for
 * says "Connect Claude" or "Connect Codex" at its
 * row's end, and its pick, or Fast's press where it is the choice, closes
 * the menu and lands on that harness's row in Settings › Agents rather
 * than choosing it. On an automation's
 * menu, whose choice a new agent starts on and the reader's own
 * credentials pay for, a choice that is such a model, as a stored Claude
 * default is once no Claude credential pays for it, has a Connect row head the
 * pinned rows and the last line say why it cannot run, in the place a
 * running agent's says who pays; a running agent's
 * chip says nothing of it, since the catalog marks what the reader's
 * account lacks and the agent runs on what its starter's pays. The id a choice names is
 * the catalog's own, the fast or Ultrafast version's where that speed is chosen, so the service
 * checks it as it checks any. What the owner does with a choice is its
 * own: an automation starts on it, and the chip
 * changes its agent, and under the pinned rows says who pays for it.
 */

/** What the menu says in the list's place. */
const MENU_NOTE = {
  NONE: "No models are offered right now.",
} as const;

/** The rows pinned under the list. */
const FOOT_ROW = {
  EFFORT: "effort",
  CONTEXT: "context",
  FAST: "fast",
  SPEED: "speed",
  CONNECT: "connect",
  PERMISSIONS: "permissions",
} as const;

/**
 * The menu's rows: each base model under the mark of the harness that runs
 * it, found as every model picker finds it (`modelSearchRows`); the chosen
 * one says its effort, and its window where standard, after its name. A
 * model whose provider no credential of the account's pays for says what
 * connects it at its end, so a Start never fails late on it.
 */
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

/**
 * What stands in the list's place: the read's failure with its retry, a
 * spinner while it is read, or the no-models line; nothing once models are
 * listed. Every model picker draws it.
 */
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
      <Spinner delay label={readingWords("models")} />
    );
  }

  return models.length === 0 ? MENU_NOTE.NONE : undefined;
}

/**
 * A choice as the catalog offers it now: at its effort where the model
 * lists it, else the nearest the model lists (`effortFor`), and on the
 * standard window only where the model still offers two; nothing before
 * the catalog is read, or for a model the catalog no longer offers, which
 * the menu then draws unchecked and without its pinned rows.
 */
export function settledChoice(
  models: readonly CatalogModel[] | undefined,
  choice: ModelChoice | undefined,
): ModelChoice | undefined {
  if (models === undefined || choice === undefined) return undefined;

  return choiceAtModel(models, choice.model, choice);
}

export function ModelMenu(props: {
  /** The menu's id, which its trigger's `aria-controls` names. */
  id: string;
  /** The button's edge the menu hangs from. */
  align: PopoverAlign;
  /** What it keeps within: its marked room unless its owner asks for the window. */
  bounds?: PopoverBounds | undefined;
  /** How wide it stands: regular where none is named. */
  width?: PopoverWidth | undefined;
  /** The catalog as last read; nothing before the first read lands. */
  models: readonly CatalogModel[] | undefined;
  /** Whether the last read of the catalog did not land; the menu says so, with Retry, where there is no catalog to list. */
  failed: boolean;
  /** Reads the catalog again: Retry's press. */
  onRetry: () => void;
  /** The choice standing now, settled against the catalog (`settledChoice`). */
  chosen: ModelChoice | undefined;
  /** A choice made; the menu has already closed where the row closes it. */
  onChoose: (next: ModelChoice) => void;
  /** Closes the menu and hands focus back to its trigger: on Escape, and before a closing pick is handed on. */
  onClose: () => void;
  /** Focus left the menu for `left`; the owner closes unless that is still its own. */
  onLeave: (left: EventTarget | null) => void;
  /** Whether the models stand under their harness's name, as the chip of an agent that may move to another harness offers them. */
  grouped?: boolean | undefined;
  /** Whether the Fast switch is pinned under the list: not for an agent whose harness runs no fast version. */
  offersFast?: boolean | undefined;
  /** The muted last line under the pinned rows: who pays for the agent, on the chip's menu; nothing on an automation's, whose line says why its choice cannot run where it cannot. */
  lastLine?: MenuLastLine | undefined;
  /** Whether the choice is what a new agent would start on, on the reader's own credentials, so one nothing of theirs pays for says it cannot run: an automation's. */
  startsNew?: boolean | undefined;
  /** The agent's permission mode and its change, pinned as the last row, a running agent's or a new one's; none for an agent whose harness takes no mode, and on an automation's menu. */
  permissions?: AgentModeControl | undefined;
  /** The menu is on its way out (`SearchableMenu`'s). */
  leaving?: boolean | undefined;
  /** Hands the menu's element to the hold its owner draws it through its exit with. */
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

  /** The choice at a model, as every picker moves to one (`choiceAtModel`). */
  const choiceAt = (modelId: string, wanted: string | undefined): ModelChoice | undefined =>
    models === undefined
      ? undefined
      : choiceAtModel(models, modelId, { effort: wanted, contextWindow: chosen?.contextWindow });

  /** The Effort row, where the model lists an effort of its own: one that lists none (`NO_EFFORT`) has nothing to choose. */
  const effortRow = (choice: ModelChoice): FootRow[] => {
    if (efforts.every((each) => each === NO_EFFORT)) return [];

    return [
      {
        id: FOOT_ROW.EFFORT,
        label: "Effort",
        detail: effortLabel(choice.effort),
        submenu: {
          label: "Effort",
          rows: efforts.map((each) => ({ id: each, label: effortLabel(each) })),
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

  /** The choice at the chosen model's version at a speed, or the press that connects it where nothing pays for it, as its pick does. */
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

  /**
   * The Fast switch, where the menu offers one, or the Speed choice in its
   * place for a model with an Ultrafast version.
   */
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

  /** The Permissions row, naming the agent's mode and opening the three, each with its hint. */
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

  /** The press that lands on the harness's row in Settings, the menu closed first. */
  const connect = (failure: ConnectFailure): void => {
    onClose();
    remedy(failure)?.();
  };

  /** The Connect row that heads the pinned rows where the choice standing cannot run. */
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

  // Note that Permissions stands while the catalog is unread, failed, or no longer offers the choice, since the menu is the one place a mode is changed.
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
        // The pick keeps the speed chosen where the model has a version at it, and drops to standard where it has none.
        const picked = offeredModels(models ?? []).find((each) => each.model.id === base);

        if (picked === undefined) return;
        // A model nothing pays for is never chosen: its pick goes to connect it.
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
