// start-screens.tsx -- the two pages that start work, each a sheet with Cancel and Start in its bar, its words on the page and its capsules docked on the keyboard (`StartPage`): New agent on a task, its words and pictures, with its model and effort and where it runs as capsules; and New task, Home's composer: the task described and its pictures, its relation to another task picked from the +, and its repository, section, model and effort, and where its agent runs as capsules.

import { type AgentFork, FORK_WORDS, forkChoice } from "@repo/features/agent-fork-model";
import { AGENT_BOUNDS, type AgentAttachment, hasWordsOrFiles } from "@repo/features/agent-wire";
import {
  automationAgentBrief,
  CREATE_WITH_AGENT_WORDS,
} from "@repo/features/automation-agent-brief";
import { FAILURE_REASON } from "@repo/features/failure-remedy";
import { wordsWithoutMarkers } from "@repo/features/file-marker";
import { iosAgentRoute, iosAppRouteOf } from "@repo/features/ios-app-links";
import { LINK_DESTINATION } from "@repo/features/link-grammar";
import { agentName } from "@repo/features/model-label";
import { cardTitle } from "@repo/features/plain-words";
import { REPLY_BUTTON_ACTION } from "@repo/features/reply-button-wire";
import { type SuggestionRefusal, sentOf, suggestedChoice } from "@repo/features/suggestion-model";
import { NO_REPOSITORY } from "@repo/features/task-list-model";
import { REMOVE_RELATION, TASK_RELATION_MENU } from "@repo/features/task-relation-model";
import type { TaskSection } from "@repo/features/task-section-wire";
import { TASK_CREATE_RELATION_WORDS, TASK_STATUS_WORDS } from "@repo/features/task-standing-words";
import {
  TASK_CREATE_RELATION_KIND,
  TASK_STATUS,
  type TaskCreateRelation,
  type TaskCreateRelationKind,
  type TaskSummary,
} from "@repo/features/task-wire";
import type { VoiceCallInto } from "@repo/features/voice-call-session";
import { selectWorkspaces } from "@repo/host/app-state-reads";
import { TASK_WINDOW } from "@repo/host/task-list-windows";
import {
  BAR_TITLE,
  type BarMenu,
  BUZZ,
  buzz,
  Chip,
  type ChipMenuGroup,
  type ComposerDictation,
  ConfirmAsk,
  DICTATION_PHASE,
  FieldChip,
  GLYPH,
  type Glyph,
  glyphSymbol,
  MENU_CHIP_LOOK,
  MenuChip,
  ModelChoicePopover,
  ModelChoiceSheet,
  type ModelChoices,
  type PickOption,
  runsOnGlyph,
  START_LAYOUT,
  StartPage,
  sectionChoice,
  sectionGlyph,
  taskChoice,
  useColors,
  useWindowSizeClass,
  WINDOW_SIZE_CLASS,
  wordsHandedBack,
} from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { Stack, useNavigation, useRouter } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { useShownAgent } from "../agents/use-agent.js";
import { type OpenedSuggestion, useSuggestionSender } from "../agents/use-suggestions.js";
import { useChosenWorkspace } from "../chosen-workspace.js";
import { useCloseSheet } from "../close-sheet.js";
import { appStateQuery } from "../host/app-state-query.js";

import {
  forgetNewTaskDraft,
  holdNewTaskPictures,
  newTaskPictures,
  savedNewTaskDraft,
  saveNewTaskDraft,
} from "../new-task-draft.js";
import { useOnTab } from "../tab-route.js";
import { useHandedTask } from "../tasks/handed-task.js";
import { useTaskRow, useTaskWindow } from "../tasks/task-windows.js";
import {
  CLOUD,
  inTree,
  type ModelPick,
  type RepositoryPick,
  runsOnOptions,
  type StartAnswer,
  startRefusalWords,
  useModelPick,
  useRepositoryPick,
  useRunsOnPick,
  useStartAgent,
  useStartFork,
  useStartTask,
} from "../tasks/use-start.js";
import { useTaskPlacing } from "../tasks/use-tasks.js";
import { type KeptPictures, useAttachedPictures } from "../use-attached-pictures.js";
import { useDictation } from "../use-dictation.js";
import { DISCARD_WORDS, type KeptWords, useKeptWords } from "../use-kept-words.js";
import { type MentionsOffered, useMentionOffer } from "../use-mention-offer.js";
import { usePillField } from "../use-pill-field.js";
import { type SkillsOffered, useSkillOffer } from "../use-skill-offer.js";
import { useWrite } from "../use-write.js";
import { type NewAgentTalk, useNewAgentTalk } from "../voice-call.js";

/** The panel's words for the sheets, their capsules, their menus, and their acts. */
const WORDS = {
  NEW_AGENT: "New agent",
  /** What VoiceOver hears for the task New agent starts on, which the capsule says with its ring and name alone. */
  STARTS_ON: (task: string, status: string) => `Starts on ${task}, ${status}`,
  NEW_TASK: "New task",
  AGENT_PLACEHOLDER: "Ask to make changes",
  TASK_PLACEHOLDER: "Describe the task",
  REPOSITORY: "Repository",
  MODEL: "Model",
  EFFORT: "Effort",
  RUNS_ON: "Machine",
  PHOTOS: "Photos",
  TASK_RELATION: TASK_RELATION_MENU,
  RELATION: "Relation",
  SWAP_TASK: "Swap task",
  REMOVE_RELATION,
  CANCEL: "Cancel",
  START: "Start",
  SECTION: "Section",
  NO_SECTION: "No section",
  NO_REPOSITORIES: "The workspace's GitHub reaches no repository yet.",
  TRY_AGAIN: "Try again",
  /** The line over a fork's draft, naming its source where it is known and quoting the message it forks at, as the panel's chip over the box does; a continue, which names no message, is "Continue of" its source. */
  FORK_OF: (agent: string | undefined, fork: AgentFork) => {
    const named = agent ?? AGENT_WORD;

    if (fork.messageId === undefined) return `${FORK_WORDS.CONTINUE_OF} ${named}`;
    const of = `${FORK_WORDS.OF} ${named}`;

    return fork.opening === "" ? of : `${of} ${FORK_WORDS.AT} “${fork.opening}”`;
  },
  /** The line over a suggestion's draft, naming the agent that suggested it where it is known, as the panel's chip over the box does. */
  SUGGESTED_BY: (agent: string | undefined, label: string) => {
    const by = agent === undefined ? "Suggested" : `Suggested by ${agent}`;

    return label === "" ? by : `${by}: “${label}”`;
  },
} as const;

/** A fork that names no agent, which New agent opened as no fork never sends. */
const NO_FORK: AgentFork = { agentId: "", opening: "" };

/** What a fork's source is named while it is read, as the panel names an agent of no name. */
const AGENT_WORD = "agent";

/** How a capsule joins what it says, as the panel's crumbs join theirs. */
const JOINED = " · ";

/** A suggestion's start refused, said as New agent's own Start says it. */
const START_REFUSAL: SuggestionRefusal = (refused) => ({
  reason: FAILURE_REASON.OTHER,
  text: startRefusalWords(refused),
});

/** The names each sheet's flow finds its words and its + by. */
const TEST_IDS = {
  NEW_AGENT: { WORDS: "new-agent-words", ATTACH: "new-agent-attach" },
  NEW_TASK: { WORDS: "new-task-words", ATTACH: "new-task-attach" },
} as const;

/** Where a closing start lands once it went: on its task's page, or on to the agent it started. */
const LANDING = {
  TASK: "task",
  AGENT: "agent",
} as const;

type Landing = (typeof LANDING)[keyof typeof LANDING];

/** Whether no dictation stands, so Start may take the words: one recording or being heard would be lost as the sheet closes on them. */
function dictationIdle(dictation: ComposerDictation | undefined): boolean {
  return dictation === undefined || dictation.phase === DICTATION_PHASE.IDLE;
}

/**
 * The page's bar, as Mail's compose stands its own: its name, the system's ✕
 * at its leading edge (Cancel to VoiceOver), and Start at its trailing edge,
 * filled in copper as the sheet's one act, dimmed while there is nothing to
 * start on (round 4's New task, Nov 30, 2026); and the ask the ✕ raises
 * while the page holds a draft, and the question Talk asks first while
 * another call stands. A page that keeps its draft, as New task does,
 * closes at once; one that keeps none asks Discard draft first
 * (`useKeptWords`).
 */
function SheetBar({
  title,
  kept,
  talk,
  start,
}: {
  readonly title: string;
  readonly kept: KeptWords;
  /** Talk where the page offers it, whose question stands here; none where it offers none. */
  readonly talk?: NewAgentTalk | undefined;
  /** Start: whether it may be pressed now, and what it does. */
  readonly start: { readonly ready: boolean; readonly onPress: () => void };
}) {
  const colors = useColors();
  const close = useCloseSheet(kept);

  // Note that the options are made once for their title and colors, because the stack sets a screen's options again whenever a new object comes, which a key typed would make.
  const options = useMemo(
    () => ({
      headerShown: true,
      title,
      headerTintColor: colors.TEXT,
      headerTitleStyle: { ...BAR_TITLE.SCREEN, color: colors.TEXT },
      headerShadowVisible: false,
      contentStyle: { backgroundColor: colors.GROUND },
    }),
    [title, colors],
  );

  return (
    <>
      {/* Note that the bar has no ground of its own, so the system draws its buttons in glass over the sheet's. */}
      <Stack.Screen options={options} />
      <Stack.Toolbar placement="left">
        {/* Note that the page closes with the system's ✕, as a new conversation's page does, its word kept for VoiceOver. */}
        <Stack.Toolbar.Button
          icon={glyphSymbol(GLYPH.CLOSE)}
          accessibilityLabel={WORDS.CANCEL}
          onPress={close}
        >
          {WORDS.CANCEL}
        </Stack.Toolbar.Button>
      </Stack.Toolbar>
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button
          variant="prominent"
          tintColor={colors.ACCENT}
          disabled={!start.ready}
          onPress={start.onPress}
        >
          {WORDS.START}
        </Stack.Toolbar.Button>
      </Stack.Toolbar>
      {talk === undefined ? null : <ConfirmAsk destructive {...talk.switching} />}
      <ConfirmAsk
        title={DISCARD_WORDS.QUESTION}
        act={DISCARD_WORDS.DISCARD}
        destructive
        presented={kept.asking}
        onAct={kept.discard}
        onDismiss={kept.stay}
      />
    </>
  );
}

/** A list's options as a capsule menu's choices, the one picked checked. */
function choicesOf(
  options: readonly PickOption[],
  picked: string | undefined,
  onPick: (id: string) => void,
): ChipMenuGroup["choices"] {
  return options.map((option) => {
    const press = { id: option.id, on: option.id === picked, onPress: () => onPick(option.id) };

    // Note that an option of an entity, such as a repository, leads with its own mark, as its rows draw it.
    return option.lead === undefined
      ? { label: option.label, ...press }
      : { label: option.label, mark: option.lead, ...press };
  });
}

/** What an option picked is called, where it is one of those offered. */
function labelOf(options: readonly PickOption[], picked: string | undefined): string | undefined {
  return options.find((option) => option.id === picked)?.label;
}

/** Each line under the words that has something to say: what a start said, then why a list could not be read. */
function notesOf(...lines: readonly (string | undefined)[]): readonly string[] {
  return lines.filter((line) => line !== undefined);
}

/**
 * The model an agent starts on, "Opus 5.5", in words alone with no harness
 * mark, as the desktop's model chip stands, its effort left to the sheet as
 * the agent page's chip leaves it: a
 * capsule that opens the model choices on a tap (`StartModelChip`); where
 * the models could not be read, Try again in its place, the reason said
 * under the words.
 */
function ModelChip({ pick, onOpen }: { readonly pick: ModelPick; readonly onOpen: () => void }) {
  if (pick.models.length === 0) {
    return pick.failed === undefined ? null : (
      <Chip label={WORDS.TRY_AGAIN} symbol={GLYPH.RETRY} onPress={pick.retry} />
    );
  }

  const model = labelOf(pick.models, pick.model) ?? WORDS.MODEL;

  return <MenuChip look={MENU_CHIP_LOOK.DOCK} label={model} onOpen={onOpen} />;
}

/** Whether a start's model choices pop over from its model capsule, as a regular window's pickers do, rather than rising as a sheet: where the window is regular and the capsule holds models rather than Try again. */
function useModelPopover(pick: ModelPick): boolean {
  return useWindowSizeClass() === WINDOW_SIZE_CLASS.REGULAR && pick.models.length > 0;
}

/**
 * The model choices a start offers, as the agent's page offers them: the
 * models under each harness's mark, the effort right under the model, and
 * its speeds where the model runs at more than one. It offers no permission mode,
 * since a start takes none and a new agent runs on the account's default.
 * A pick takes as it is pressed.
 */
function startModelChoices(pick: ModelPick): ModelChoices {
  return {
    models: pick.models,
    model: pick.model,
    onModel: pick.pickModel,
    efforts: pick.efforts,
    effort: pick.shown?.effort,
    onEffort: pick.pickEffort,
    speed: pick.speed,
  };
}

/** The model sheet a start opens from its model capsule in a compact window, Done closing it; none where the choices pop over from the capsule (`StartModelChip`). */
function StartModelSheet({
  pick,
  presented,
  onDismiss,
}: {
  readonly pick: ModelPick;
  readonly presented: boolean;
  readonly onDismiss: () => void;
}) {
  if (useModelPopover(pick)) return null;

  return (
    <ModelChoiceSheet presented={presented} onDismiss={onDismiss} {...startModelChoices(pick)} />
  );
}

/** A start's model capsule, the choices popping over from it in a regular window (`ModelChoicePopover`) and opening the sheet in a compact one. */
function StartModelChip({
  pick,
  shown,
  onShown,
}: {
  readonly pick: ModelPick;
  readonly shown: boolean;
  readonly onShown: (shown: boolean) => void;
}) {
  const chip = <ModelChip pick={pick} onOpen={() => onShown(true)} />;

  if (!useModelPopover(pick)) return chip;

  return (
    <ModelChoicePopover
      chip={chip}
      presented={shown}
      onDismiss={() => onShown(false)}
      {...startModelChoices(pick)}
    />
  );
}

/** Where the agent runs, Cloud or one of the account's devices, as a capsule; none where the account may run an agent on no device of its own. */
function RunsOnChip({
  pick,
  runsOn,
  onRunsOn,
}: {
  readonly pick: ModelPick;
  readonly runsOn: string;
  readonly onRunsOn: (place: string) => void;
}) {
  if (pick.devices.length === 0) return null;
  const options = runsOnOptions(pick.devices);

  // Note that each place leads with the panel's runs-on mark: the cloud's, or its device's by its platform.
  const glyphOf = (place: string) =>
    runsOnGlyph({
      cloud: place === CLOUD,
      platform: pick.devices.find((device) => device.deviceId === place)?.platform,
    });

  return (
    <MenuChip
      look={MENU_CHIP_LOOK.DOCK}
      label={labelOf(options, runsOn) ?? WORDS.RUNS_ON}
      symbol={glyphOf(runsOn)}
      menu={{
        groups: [
          {
            title: WORDS.RUNS_ON,
            choices: options.map((option) => ({
              label: option.label,
              symbol: glyphOf(option.id),
              on: option.id === runsOn,
              onPress: () => onRunsOn(option.id),
            })),
          },
        ],
      }}
    />
  );
}

/** What leads a repository's capsule, as the panel's repository chip leads: the picked repository's owner's picture, or the glyph standing for none. */
function repositoryLead(
  repository: string | undefined,
): { readonly repository: string } | { readonly symbol: Glyph } {
  return repository === undefined ? { symbol: GLYPH.NO_REPOSITORY } : { repository };
}

/**
 * The repository the task works in, as the panel's repository chip says it,
 * leading the capsules docked on the keyboard, as round 4's New task stands
 * it (Nov 30, 2026): a capsule whose menu checks it among those the
 * workspace's GitHub reaches; read-only where the task joins another's
 * tree, which holds that task's repository, or while the list is read and a
 * start already names one; and Try again where the list could not be read.
 */
function RepositoryChip({
  repository,
  tree,
}: {
  readonly repository: RepositoryPick;
  readonly tree: TaskSummary | undefined;
}) {
  if (tree !== undefined) {
    return (
      <MenuChip
        look={MENU_CHIP_LOOK.DOCK}
        label={tree.repository ?? NO_REPOSITORY}
        {...repositoryLead(tree.repository ?? undefined)}
      />
    );
  }

  if (repository.options.length > 0) {
    return (
      <MenuChip
        look={MENU_CHIP_LOOK.DOCK}
        // Note that the repository a start will name is said even where the list the phone kept doesn't hold it, as one picked or started in since.
        label={
          labelOf(repository.options, repository.picked) ?? repository.picked ?? WORDS.REPOSITORY
        }
        {...repositoryLead(repository.picked)}
        menu={{
          groups: [
            {
              title: WORDS.REPOSITORY,
              choices: choicesOf(repository.options, repository.picked, repository.pick),
            },
          ],
        }}
      />
    );
  }

  // Note that the repository a start still names, taken from the account's recent tasks, stands while the list is read or could not be, so it never starts in one the sheet did not show.
  return (
    <>
      {repository.picked === undefined ? null : (
        <MenuChip
          look={MENU_CHIP_LOOK.DOCK}
          label={repository.picked}
          {...repositoryLead(repository.picked)}
        />
      )}
      {repository.failed === undefined ? null : (
        <Chip label={WORDS.TRY_AGAIN} symbol={GLYPH.RETRY} onPress={repository.retry} />
      )}
    </>
  );
}

/**
 * The member's section the task is filed in once it starts, as the panel's
 * section header's + files it, docked among the capsules after the
 * repository: a capsule leading with the section's own glyph, whose menu
 * checks it among the member's sections of the workspace, with No section
 * over them; none where the member has no section there.
 */
function SectionChip({
  sections,
  section,
  onSection,
}: {
  readonly sections: readonly TaskSection[];
  readonly section: string | undefined;
  readonly onSection: (section: string | undefined) => void;
}) {
  if (sections.length === 0) return null;
  const filed = sections.find((each) => each.id === section);

  return (
    <MenuChip
      look={MENU_CHIP_LOOK.DOCK}
      label={filed?.title ?? WORDS.NO_SECTION}
      symbol={sectionGlyph(filed?.icon)}
      menu={{
        groups: [
          {
            title: WORDS.SECTION,
            choices: [
              {
                label: WORDS.NO_SECTION,
                symbol: GLYPH.REMOVE_FROM_SECTION,
                on: filed === undefined,
                onPress: () => onSection(undefined),
              },
              ...sections.map((each) =>
                sectionChoice(each.title, each.icon, {
                  id: each.id,
                  on: each.id === filed?.id,
                  onPress: () => onSection(each.id),
                }),
              ),
            ],
          },
        ],
      }}
    />
  );
}

type UseSheetStartResult = {
  readonly starting: boolean;
  readonly go: (
    start: () => Promise<StartAnswer>,
    refusal?: string | undefined,
    brief?: string | undefined,
    /** Talk's call, opened on the agent the start made once it lands; none for a start on words. */
    called?: ((into: VoiceCallInto) => void) | undefined,
  ) => boolean;
};

type Started = { answer?: StartAnswer };

/** A route in a navigator's state, as React Navigation hands it: its key, its params, and the navigator under it. */
type RouteNode = {
  readonly key?: string | undefined;
  readonly params?: object | undefined;
  readonly state?: NavigatorState | undefined;
};

/** A navigator's state, as React Navigation hands it. */
type NavigatorState = {
  readonly index?: number | undefined;
  readonly routes: readonly RouteNode[];
};

/** Where the reader stands: the focused route by its key, and its params as written, which a split view's pick moves. */
type Standing = { readonly key: string | undefined; readonly params: string | undefined };

/** The route focused inside `route`, as `getCurrentRoute` descends to it. */
function focusedIn(route: RouteNode | undefined): RouteNode | undefined {
  const state = route?.state;

  if (state === undefined) return route;

  return focusedIn(state.routes[state.index ?? state.routes.length - 1]);
}

/** A navigator, as React Navigation hands it, read only for its state and the navigator over it. */
type Navigator = {
  readonly getState: () => NavigatorState;
  readonly getParent: () => Navigator | undefined;
};

/**
 * The navigator a sheet was presented on: the first, from the sheet's own up,
 * with a route beneath its top. Note that it is found by walking up, because
 * a sheet may stand in a stack of its own, as New task's layout does.
 */
function presentingNavigator(own: Navigator): Navigator {
  const state = own.getState();
  const parent = own.getParent();

  return (state.index ?? 0) > 0 || parent === undefined ? own : presentingNavigator(parent);
}

/** Where the reader stands in a navigator, `back` routes below its top: the focused route there, by key and params. */
function standingIn(navigator: Navigator, back: number): Standing {
  const state = navigator.getState();
  const at = (state.index ?? state.routes.length - 1) - back;

  return standingOf(at < 0 ? undefined : focusedIn(state.routes[at]));
}

/** Where a route stands, by its key and its params, which React Navigation keeps serializable. */
function standingOf(route: RouteNode | undefined): Standing {
  return { key: route?.key, params: JSON.stringify(route?.params) };
}

/** Whether the reader stands where they stood: the same route, with the same row selected. */
function sameStanding(was: Standing, now: Standing): boolean {
  return was.key === now.key && was.params === now.params;
}

/**
 * Sends a start once, while none is out: on an agent started, the sheet
 * gives way to its page; on a task made whose agent was refused, to the task's page; on a refusal, the sheet stays
 * with its words and pictures, the refusal said under them. Pictures the
 * service would refuse hold a start that carries them, saying why, as the
 * agent's composer holds a send.
 */
function useSheetStart(
  kept: KeptWords,
  setNote: (note: string | undefined) => void,
): UseSheetStartResult {
  const router = useRouter();
  const onTab = useOnTab();
  const write = useWrite();
  const [starting, setStarting] = useState(false);

  const go = (
    start: () => Promise<StartAnswer>,
    refusal?: string | undefined,
    brief?: string | undefined,
  ): boolean => {
    if (starting) return false;

    if (refusal !== undefined) {
      setNote(refusal);
      buzz(BUZZ.WARNING);

      return false;
    }

    setStarting(true);
    setNote(undefined);
    const started: Started = {};
    // Note that a start refused says why in the sheet, under its words, rather than in the notice.
    write(
      () =>
        start().then((answer) => {
          started.answer = answer;

          return answer;
        }),
      {
        refused: (answer) => ("refused" in answer ? answer.refused : undefined),
        inPlace: setNote,
        went: BUZZ.SUCCESS,
      },
    )
      .then((went) => {
        const answer = started.answer;

        if (!went || answer === undefined || "refused" in answer) return;
        kept.release();
        router.dismiss();
        router.navigate(
          onTab(iosAppRouteOf({ kind: LINK_DESTINATION.TASK, taskId: answer.taskId })),
        );

        // Note that the agent's page is handed the title its brief reads as, which names it in the bar until the task list does, rather than a bare "Agent"; the title alone travels in the route, never the brief's whole words.
        const title = brief === undefined ? "" : cardTitle(brief);

        if (answer.agentId !== undefined) {
          router.push({
            pathname: onTab(iosAgentRoute(answer.agentId)),
            params: title === "" ? {} : { brief: title },
          });
        }
      })
      .finally(() => setStarting(false));

    return true;
  };

  return { starting, go };
}

/**
 * New task's and New agent's start, as the panel's sends it: the sheet
 * closes the moment Start is pressed, and the start goes on as a write,
 * opening the task's page once it lands, where its new agent stands among
 * its agents; New agent's then opens the new agent's page over it, titled
 * by its brief, as the panel's New agent lands on the agent it started. A start refused is said in the failure notice, whose Try again
 * sends the same start again. Note that this never makes a second task or
 * agent, because the task's id and its agent's key are minted once per sheet
 * (`useStartTask`, `useStartAgent`), and the service answers
 * a start it already made with the same one. Pictures the service would
 * refuse still hold the sheet, saying why under its words.
 */
function useClosingStart(
  kept: KeptWords,
  setNote: (note: string | undefined) => void,
  landing: Landing,
): UseSheetStartResult {
  const router = useRouter();
  const navigation: Navigator = useNavigation();
  const onTab = useOnTab();
  const write = useWrite();
  // Note that a start goes once, so a second press while the sheet slides away sends nothing.
  const [sent, setSent] = useState(false);

  const go = (
    start: () => Promise<StartAnswer>,
    refusal?: string | undefined,
    brief?: string | undefined,
    called?: ((into: VoiceCallInto) => void) | undefined,
  ): boolean => {
    if (sent) return false;

    if (refusal !== undefined) {
      setNote(refusal);
      buzz(BUZZ.WARNING);

      return false;
    }

    setSent(true);
    // Note that where the reader stands is kept as Start is pressed, in the navigator the sheet was presented on: the sheet, and the route it uncovers.
    const presenting = presentingNavigator(navigation);
    const sheet = standingIn(presenting, 0);
    const uncovered = standingIn(presenting, 1);
    kept.release();
    router.dismiss();
    const started: Started = {};

    void write(
      () =>
        start().then((answer) => {
          started.answer = answer;

          return answer;
        }),
      {
        refused: (answer) => ("refused" in answer ? answer.refused : undefined),
        retry: true,
        went: BUZZ.SUCCESS,
        // Note that the landing runs once the start went, on its first send or a Try again, so a start taken on Try again opens its task too.
        done: () => {
          const answer = started.answer;

          if (answer === undefined || "refused" in answer) return;

          // Note that Talk's call opens on the agent it started wherever the reader went meanwhile, since the call's way back reaches it from any screen.
          if (called !== undefined && answer.agentId !== undefined) {
            called({ agentId: answer.agentId, taskId: answer.taskId });
          }

          // Note that the task opens only while the reader stands where Start left them, on the same route with the same row selected, so a page they opened or a row they picked meanwhile stands.
          const now = standingIn(presenting, 0);

          if (!sameStanding(sheet, now) && !sameStanding(uncovered, now)) return;
          router.navigate(
            onTab(iosAppRouteOf({ kind: LINK_DESTINATION.TASK, taskId: answer.taskId })),
          );

          // Note that New task lands on the task's page alone, its new agent standing in its Agents section, while New agent and Talk go on to the agent it started, titled by its brief as the sheet's start names it, so Back returns to the task.
          if ((landing !== LANDING.AGENT && called === undefined) || answer.agentId === undefined) {
            return;
          }

          const title = brief === undefined ? "" : cardTitle(brief);
          router.push({
            pathname: onTab(iosAgentRoute(answer.agentId)),
            params: title === "" ? {} : { brief: title },
          });
        },
      },
    );

    return true;
  };

  return { starting: sent, go };
}

/** What an `@` offers, as the start page takes it; none while a `/` offers its skills, which stand in its place. */
function offeredMentions(offered: MentionsOffered | undefined, skills: SkillsOffered | undefined) {
  return skills !== undefined || offered === undefined
    ? undefined
    : { groups: offered.groups, empty: offered.empty, crumb: offered.crumb, onPick: offered.pick };
}

/** The skills a `/` offers, as the start page takes them. */
function offered(skills: SkillsOffered | undefined) {
  return skills === undefined
    ? undefined
    : { skills: skills.skills, empty: skills.empty, onPick: skills.pick };
}

/**
 * New agent on a task, as the panel's draft tab starts one: the task it
 * starts on, named over the words, what to ask of it and the pictures that
 * go with it, the model and effort it runs on, the
 * account's default until another is picked, and where it runs. Opened on a
 * suggestion (`opened`), it starts filled in with the suggestion's brief and
 * model under a line naming who suggested it, offers no Runs on, and its
 * Start goes through the suggestion, once, as the panel's draft sends one.
 * Opened as a fork of an agent at one of its messages (`fork`), it is the
 * panel's forked draft: headed by the source and the message's opening
 * words, on the source's model until another is picked, running where the
 * source runs, so it offers no Runs on and no Talk, and its Start goes with
 * the box empty, the new agent handed the transcript up to that message.
 * Opened as a continue (`fork` naming no message), it is the panel's
 * continued draft, headed "Continue of" its source, the new agent handed
 * the source's whole transcript.
 */
export function NewAgentScreen({
  taskId,
  opened,
  fork,
}: {
  readonly taskId: string;
  readonly opened?: OpenedSuggestion | undefined;
  readonly fork?: AgentFork | undefined;
}) {
  const action = opened?.view.action;
  const brief = action?.kind === REPLY_BUTTON_ACTION.START ? action.prompt : "";
  const [prompt, setPrompt] = useState(brief);
  const dictated = useDictation(prompt, setPrompt);
  const [runsOn, setRunsOn] = useState(CLOUD);
  const source = useShownAgent(fork?.agentId ?? "");
  // Note that the task the page handed the sheet stands until the sheet's own read holds it (`useHandTask`), so its models and mentions read its workspace on the first frame.
  const handedTask = useHandedTask(taskId);
  const taskWorkspace = (useTaskRow(taskId) ?? handedTask)?.workspaceId;

  const pick = useModelPick(
    taskWorkspace,
    action !== undefined
      ? suggestedChoice(action)
      : source === undefined
        ? undefined
        : forkChoice(source),
  );

  const [modelsShown, setModelsShown] = useState(false);
  // How many times Start in the bar was pressed, each press sending the field's words (`StartPage`'s `startAsk`).
  const [startAsk, setStartAsk] = useState(0);
  const startAgent = useStartAgent(taskId);
  const startFork = useStartFork(taskId, fork ?? NO_FORK);
  const sendSuggestion = useSuggestionSender();
  const suggester = useShownAgent(opened?.suggestion.agentId ?? "");
  // Note that a suggestion's agent starts on its suggester's task, as the service starts it, so Start waits until that task is read.
  const suggestedTask = suggester?.taskId;
  const placed = opened === undefined || suggestedTask !== undefined;
  // Note that the task it starts on is read by its id alone, so the page isn't drawn again as any other of the account's tasks moves while words are typed.
  const startsOnId = suggestedTask ?? taskId;
  const startsOnRow = useTaskRow(startsOnId);
  const startsOn = startsOnRow ?? (handedTask?.id === startsOnId ? handedTask : undefined);
  const [note, setNote] = useState<string | undefined>(undefined);
  const pictures = useAttachedPictures(setNote);
  const drafted = hasWordsOrFiles(prompt.trim(), pictures.files);
  const kept = useKeptWords(drafted);
  const sheet = useSheetStart(kept, setNote);
  const closing = useClosingStart(kept, setNote, LANDING.AGENT);
  const starting = sheet.starting || closing.starting;
  const skills = useSkillOffer(prompt, setPrompt, { taskId: taskId });

  // The field, which draws each mention and each picture attached as its pill.
  const pillField = usePillField(prompt, setPrompt, pictures);

  const mentions = useMentionOffer(
    { workspaceId: startsOn?.workspaceId, taskId: startsOn?.id },
    pillField.mentions,
  );

  // Note that a suggestion's start sends its own title and branch beside the words, files, and model the sheet holds.
  const startSuggested = async (
    suggestion: OpenedSuggestion["suggestion"],
    asked: string,
    files: readonly AgentAttachment[],
  ): Promise<StartAnswer> => {
    const sent = sentOf(suggestion, asked, files, pick.picked);

    const result = await sendSuggestion(
      { agentId: suggestion.agentId, buttonId: suggestion.buttonId, sent },
      START_REFUSAL,
    );

    return "reached" in result
      ? { agentId: result.reached, taskId: suggestedTask ?? taskId }
      : { refused: result.failure.text };
  };

  // Talk starts the agent blank on the sheet's chips and calls it once it lands; a suggestion's sheet offers none.
  const talk = useNewAgentTalk(
    () =>
      new Promise<VoiceCallInto | undefined>((called) =>
        closing.go(
          () =>
            startAgent({ prompt: undefined, attachments: undefined, picked: pick.picked, runsOn }),
          undefined,
          undefined,
          called,
        ),
      ),
  );

  /**
   * Starts on the words Start took out of the field, each mention already
   * its link in the field of pills. Note that New agent's own start closes
   * the sheet at once, as New task's does, while a suggestion's keeps it up
   * until the service answers, since it goes through the suggestion once,
   * as the panel's draft sends one, taking its words and pictures off the
   * sheet as it goes and laying them back where it was refused, so the sheet
   * stands with them.
   */
  const start = (typed: string): boolean => {
    const asked = typed.trim();

    // Note that the words are read again as Start took them, since a press landing as the last word was deleted takes an empty field, which only a fork may start on.
    if (fork === undefined && !hasWordsOrFiles(asked, pictures.files)) return false;

    if (fork !== undefined) {
      return closing.go(
        () => startFork({ prompt: asked, attachments: pictures.files, picked: pick.picked }),
        pictures.refusal,
        asked,
      );
    }

    if (opened === undefined) {
      return closing.go(
        () =>
          startAgent({ prompt: asked, attachments: pictures.files, picked: pick.picked, runsOn }),
        pictures.refusal,
        asked,
      );
    }

    if (sheet.starting) return false;

    // A picture past a bound holds the start back, saying why, before any picture is taken off the sheet.
    if (pictures.refusal !== undefined) {
      setNote(pictures.refusal);
      buzz(BUZZ.WARNING);

      return false;
    }

    const carried = pictures.take();

    return sheet.go(
      () =>
        startSuggested(
          opened.suggestion,
          asked,
          carried.map(({ file }) => file),
        ).then((answer) => {
          if ("refused" in answer) {
            setPrompt((now) => wordsHandedBack(typed, now));
            pictures.putBack(carried);
          }

          return answer;
        }),
      undefined,
      // Note that a suggestion's start is named by its own title where it has one, as the service names the agent.
      opened.suggestion.title ?? asked,
    );
  };

  // Note that a fork goes with the field empty, as the panel's forks alone.
  const ready =
    (drafted || fork !== undefined) &&
    placed &&
    !starting &&
    !pictures.reading &&
    dictationIdle(dictated.dictation);

  return (
    <>
      <SheetBar
        title={WORDS.NEW_AGENT}
        kept={kept}
        talk={opened === undefined && fork === undefined ? talk : undefined}
        start={{ ready, onPress: () => setStartAsk((asked) => asked + 1) }}
      />
      <StartModelSheet
        pick={pick}
        presented={modelsShown}
        onDismiss={() => setModelsShown(false)}
      />
      <StartPage
        title={
          fork !== undefined
            ? WORDS.FORK_OF(source === undefined ? undefined : agentName(source), fork)
            : opened === undefined
              ? undefined
              : WORDS.SUGGESTED_BY(
                  suggester === undefined ? undefined : agentName(suggester),
                  opened.suggestion.label,
                )
        }
        head={startsOn === undefined ? undefined : <StartsOnChip task={startsOn} />}
        words={{
          placeholder: WORDS.AGENT_PLACEHOLDER,
          words: prompt,
          onWords: setPrompt,
          onLongPaste: pictures.pasteText,
        }}
        skills={offered(skills)}
        mentions={offeredMentions(mentions, skills)}
        onDropPictures={pictures.drop}
        notes={notesOf(dictated.note, note, pick.failed)}
        dictation={dictated.dictation}
        add={{ onAdd: pictures.attach }}
        onTalk={
          talk === undefined ||
          opened !== undefined ||
          fork !== undefined ||
          !talk.ready ||
          starting
            ? undefined
            : talk.onTalk
        }
        testIds={{ field: TEST_IDS.NEW_AGENT.WORDS, add: TEST_IDS.NEW_AGENT.ATTACH }}
        pills={pillField.pills}
        onStart={start}
        startAsk={startAsk}
        chips={
          <>
            {/* Note that a suggestion's agent runs where the member's agents on the task run, so it offers no Runs on, as the panel's draft hides it. */}
            {/* Note that a fork runs where its source runs, as the panel's forked draft starts it unless another place is picked. */}
            {opened === undefined && fork === undefined ? (
              <RunsOnChip pick={pick} runsOn={runsOn} onRunsOn={setRunsOn} />
            ) : null}
            <StartModelChip pick={pick} shown={modelsShown} onShown={setModelsShown} />
          </>
        }
      />
    </>
  );
}

/**
 * The task New agent starts on, over its words as a capsule with the task's
 * ring and name. Note that the panel starts an agent from a draft tab on the
 * task's own page, which names the task, while this sheet covers that page,
 * so it says which task the agent works on; it takes no press, since an agent
 * starts only on the task it was opened from.
 */
function StartsOnChip({ task }: { readonly task: TaskSummary }) {
  const status = task.status ?? TASK_STATUS.TODO;

  return (
    <FieldChip
      label={task.name}
      status={status}
      heard={WORDS.STARTS_ON(task.name, TASK_STATUS_WORDS[status])}
    />
  );
}

/** What New task opens on in place of an empty sheet: a draft the share sheet kept. */
export interface NewTaskDraft {
  readonly prompt: string;
  /** The workspace it was kept for, where one was picked; the phone's own otherwise. */
  readonly workspaceId?: string | undefined;
  readonly repository?: string | undefined;
  /** The addresses of the JPEGs its pictures were kept in, in the App Group, which New task reads and deletes. */
  readonly pictures?: readonly string[] | undefined;
}

/** The kinds New task's relation offers, in the panel's order: a sub-task of another, or one waiting on or holding up another. */
const RELATION_ORDER: readonly TaskCreateRelationKind[] = [
  TASK_CREATE_RELATION_KIND.SUB_TASK_OF,
  TASK_CREATE_RELATION_KIND.BLOCKED_BY,
  TASK_CREATE_RELATION_KIND.BLOCKS,
];

/** Each kind's glyph, as the panel's relation menu leads it. */
function relationGlyph(kind: TaskCreateRelationKind): Glyph {
  switch (kind) {
    case TASK_CREATE_RELATION_KIND.SUB_TASK_OF:
      return GLYPH.PARENT_TASK;
    case TASK_CREATE_RELATION_KIND.PARENT_OF:
      return GLYPH.SUB_TASK;
    case TASK_CREATE_RELATION_KIND.BLOCKED_BY:
      return GLYPH.BLOCKED_BY;
    case TASK_CREATE_RELATION_KIND.BLOCKS:
      return GLYPH.BLOCKS;
  }
}

/** What New task's relation holds: the relation it starts in, where one is picked, the task it names, the tasks it may name, and its pickers. */
interface RelationPick {
  readonly relation: TaskCreateRelation | undefined;
  readonly task: TaskSummary | undefined;
  readonly tasks: readonly TaskSummary[];
  readonly pick: (relation: TaskCreateRelation) => void;
  readonly clear: () => void;
}

/** What a menu of tasks to relate to reads of the pick: the tasks it may name, the one named, and how to name one. */
type RelationChoices = Pick<RelationPick, "tasks" | "relation" | "pick">;

/** No parent named, the same array every render. */
const NO_PARENT: readonly string[] = [];

/**
 * The relation New task starts its task in: none until one is picked from
 * the +, its kind and its task together, or Sub-task of `parent` where a
 * task's New sub-task opened it; the tasks offered are the workspace's not
 * yet settled, and the parent whatever its status, standing as `parentRow`
 * holds it while the window is on its way.
 */
function useRelationPick(
  workspaceId: string | undefined,
  parent: string | undefined,
  parentRow: TaskSummary | undefined,
): RelationPick {
  const [relation, setRelation] = useState<TaskCreateRelation | undefined>(
    parent === undefined
      ? undefined
      : { kind: TASK_CREATE_RELATION_KIND.SUB_TASK_OF, taskId: parent },
  );

  // Note that only the workspace's tasks not yet settled, and the parent, are read, in the list's order, which is all the menu offers, so opening New task sorts none of the account's other tasks, and a change to one of them draws the page nothing again.
  const tasks = useTaskWindow(
    workspaceId === undefined
      ? undefined
      : {
          kind: TASK_WINDOW.UNSETTLED,
          workspaceId,
          ids: parent === undefined ? NO_PARENT : [parent],
        },
  );

  // Note that the parent stands as its row was handed while the window is on its way, so the chip names it on the sheet's first frame.
  const named =
    tasks.find((task) => task.id === relation?.taskId) ??
    (relation?.taskId === parent ? parentRow : undefined);

  return {
    relation,
    task: named,
    tasks,
    pick: setRelation,
    clear: () => setRelation(undefined),
  };
}

/** The tasks a kind may name, as a menu's choices, the one named checked. */
function taskChoices(
  pick: RelationChoices,
  kind: TaskCreateRelationKind,
): ChipMenuGroup["choices"] {
  return pick.tasks.map((task) =>
    taskChoice(task.name, task.status, {
      id: task.id,
      on: pick.relation?.kind === kind && pick.relation.taskId === task.id,
      onPress: () => pick.pick({ kind, taskId: task.id }),
    }),
  );
}

/** The + menu's Task relation, as the panel's + offers it: each kind, then the task it names; none while no task may be named. */
function relationMenu(pick: RelationChoices): BarMenu | undefined {
  if (pick.tasks.length === 0) return undefined;

  return {
    label: WORDS.TASK_RELATION,
    symbol: GLYPH.RELATIONS,
    choices: [],
    actions: [],
    submenus: RELATION_ORDER.map((kind) => ({
      label: TASK_CREATE_RELATION_WORDS[kind],
      symbol: relationGlyph(kind),
      choices: taskChoices(pick, kind),
      actions: [],
    })),
  };
}

/**
 * The relation picked, over the words as the panel docks it over its card,
 * "Blocked by · Audit invites": a capsule whose menu changes its kind,
 * swaps its task, or removes it; nothing while none is picked.
 */
function RelationChip({ pick }: { readonly pick: RelationPick }) {
  const { relation, task } = pick;

  if (relation === undefined) return null;
  const kind = TASK_CREATE_RELATION_WORDS[relation.kind];

  return (
    <MenuChip
      label={task === undefined ? kind : `${kind}${JOINED}${task.name}`}
      symbol={relationGlyph(relation.kind)}
      menu={{
        groups: [
          {
            title: WORDS.RELATION,
            choices: RELATION_ORDER.map((each) => ({
              label: TASK_CREATE_RELATION_WORDS[each],
              symbol: relationGlyph(each),
              on: each === relation.kind,
              onPress: () => pick.pick({ kind: each, taskId: relation.taskId }),
            })),
          },
        ],
        actions: [
          {
            label: WORDS.REMOVE_RELATION,
            symbol: GLYPH.REMOVE,
            destructive: true,
            onPress: pick.clear,
          },
        ],
        submenus: [
          {
            label: WORDS.SWAP_TASK,
            symbol: GLYPH.TASK,
            choices: taskChoices(pick, relation.kind),
            actions: [],
          },
        ],
      }}
    />
  );
}

/**
 * A task's start that, once the task is made, files it on top of one of the
 * member's sections of its workspace, as the panel's New task opened from a
 * section's + places the task it started (`placeInSection`), the section
 * it opened on picked until another is (`SectionChip`); the start alone
 * where none is picked, or the one picked is not the workspace's.
 */
function useStartedIn(
  start: ReturnType<typeof useStartTask>,
  workspaceId: string | undefined,
  opensIn: string | undefined,
): SectionStart {
  const placing = useTaskPlacing(workspaceId);
  const [picked, setPicked] = useState(opensIn);
  const placed = placing.sections.some((each) => each.id === picked) ? picked : undefined;

  const filing: ReturnType<typeof useStartTask> =
    placed === undefined
      ? start
      : (ask) =>
          start(ask).then((answer) => {
            // Note that a task started in another's tree stands under its parent there, so it is filed in no section, which would draw it apart from its tree.
            if ("taskId" in answer && !inTree(ask.relation)) {
              placing.placeStarted(answer.taskId, placed);
            }

            return answer;
          });

  return { start: filing, sections: placing.sections, section: placed, pick: setPicked };
}

/** New task's start filed in the member's section picked, the one it opened on until another is: the start, the sections it may be filed in, the one picked, and its picker. */
interface SectionStart {
  readonly start: ReturnType<typeof useStartTask>;
  readonly sections: readonly TaskSection[];
  readonly section: string | undefined;
  readonly pick: (section: string | undefined) => void;
}

/**
 * Keeps `words` back as `workspaceId`'s New task draft, without the
 * repository the service refused, where a start from the list the phone
 * kept was refused, so New task opens on them again for another repository;
 * nothing where a newer draft was saved since, which stands.
 */
function keptBackOnRefusal(workspaceId: string | undefined, words: string): void {
  if (workspaceId === undefined || savedNewTaskDraft(workspaceId) !== undefined) return;
  const kept = wordsWithoutMarkers(words).trim();

  if (kept !== "") saveNewTaskDraft(workspaceId, { words: kept });
}

/** New task's draft as it is kept: where its pictures are held, and what lets it go once the task starts. */
interface KeptNewTask {
  /** Where its pictures are held; none where no draft is kept. */
  readonly pictures: KeptPictures | undefined;
  readonly forget: () => void;
}

/** The words New task's field opens on: those saved for `workspaceId`, or none where it is not known yet or nothing was saved. */
function openingWords(workspaceId: string | undefined): string {
  return workspaceId === undefined ? "" : (savedNewTaskDraft(workspaceId)?.words ?? "");
}

/**
 * New task's draft kept in `workspaceId`, the workspace the task would start
 * in, as the panel keeps it (`composer-drafts.ts`): the words saved there
 * are the field's first state (`openingWords`), or fill the empty field once
 * that workspace is known where it was not as the sheet opened, such as a
 * sub-task's parent read after, the words typed are
 * kept as they change, with the repository `chosen` for them, and let go
 * once the field is emptied, and the pictures are held beside them. Note
 * that none is read or kept where `workspaceId` is undefined, such as
 * under a share draft, whose own words stand, or before a sub-task's
 * parent is read.
 */
function useKeptNewTask(
  workspaceId: string | undefined,
  prompt: string,
  setPrompt: (words: string) => void,
  chosen: string | undefined,
): KeptNewTask {
  // Note that a workspace known as the sheet opens was read into the field's first state, so only one known later fills it.
  const filled = useRef(workspaceId !== undefined);

  useEffect(() => {
    if (filled.current || workspaceId === undefined) return;
    filled.current = true;
    const saved = savedNewTaskDraft(workspaceId);

    if (saved !== undefined && prompt === "") setPrompt(saved.words);
  }, [workspaceId, prompt, setPrompt]);

  // Note that each file's marker is left out of the words kept, because the pictures it names outlast no relaunch, and the field places a held picture's marker again as it opens.
  const words = wordsWithoutMarkers(prompt).trim();
  // Note that what is kept starts as the draft saved, so the words the field opened on are not kept again and an empty field opening never lets go the draft it is about to be filled with, while a repository the sheet opened on apart from the saved one, as a repository header's + opens it, is kept at once.
  const stored = workspaceId === undefined ? undefined : savedNewTaskDraft(workspaceId);

  const kept = useRef(
    stored === undefined
      ? { words, repository: chosen }
      : { words: stored.words, repository: stored.repository },
  );

  useEffect(() => {
    if (workspaceId === undefined) return;

    if (words === kept.current.words && chosen === kept.current.repository) return;
    const was = kept.current.words;
    kept.current = { words, repository: chosen };

    // Note that a repository settling while the field is still empty, as the saved one does once the workspace is known, lets go no draft; only words emptied do.
    if (words === "") {
      if (was !== "") forgetNewTaskDraft(workspaceId);
    } else
      saveNewTaskDraft(
        workspaceId,
        chosen === undefined ? { words } : { words, repository: chosen },
      );
  }, [workspaceId, words, chosen]);

  return {
    pictures:
      workspaceId === undefined
        ? undefined
        : {
            held: newTaskPictures(workspaceId),
            keep: (pictures) => holdNewTaskPictures(workspaceId, pictures),
          },
    forget: () => {
      if (workspaceId === undefined) return;

      forgetNewTaskDraft(workspaceId);
      holdNewTaskPictures(workspaceId, []);
    },
  };
}

/**
 * New task, Home's composer as a page of its own: the task described and the
 * pictures that go with it, the task it is related to, picked from the +
 * and shown at the page's head once picked, and, as capsules docked on the
 * keyboard, the repository it works in, the newest one the account's tasks
 * were about until another is picked, the one a repository header's + opened it
 * on, or its parent's in another's tree, the member's section it is filed in,
 * the one a section's + opened it on until another is picked,
 * where its agent runs, and its agent's model and effort. Start, in the bar, makes the
 * task and starts its agent in one act, as Home does, in the workspace the
 * app works in, or the one a share draft it opens on was kept for. A task's New sub-task opens it as a sub-task of `parent`, in the
 * parent's workspace, which a task opened by a link may hold apart from the
 * one the app works in, since a tree stands in one.
 */
export function NewTaskScreen({
  parent,
  section,
  repository: opensIn,
  draft,
  forAutomation = false,
}: {
  readonly parent?: string | undefined;
  /** Whether the agent it starts makes an automation, as the Automations tab's Create with an agent opens it: its title and its field say so, its words are kept as no draft, and the agent is handed the fixed brief with the words fenced after it (`@repo/features/automation-agent-brief`). */
  readonly forAutomation?: boolean | undefined;
  /** The member's section the task is filed in once it starts, as the panel's section header's + files it. */
  readonly section?: string | undefined;
  /** The repository it opens on, chosen already, as the panel's repository header's + opens New task; a draft's own where it opens on one. */
  readonly repository?: string | undefined;
  readonly draft?: NewTaskDraft | undefined;
}) {
  const { data: workspaces = [] } = useQuery({ ...appStateQuery, select: selectWorkspaces });
  const chosen = useChosenWorkspace(workspaces).chosen;
  const own = workspaces.find(({ id }) => id === draft?.workspaceId) ?? chosen;
  // Note that a sub-task starts in its parent's workspace by the id its row holds, read before the workspace list may be, and holds its start until that row is read; the row is read by its id alone, and the parent the page handed the sheet stands for it until then (`useHandTask`).
  const handedParent = useHandedTask(parent);
  const parentRow = useTaskRow(parent) ?? handedParent;
  const parentIn = parentRow?.workspaceId;
  const workspaceId = parent === undefined ? own?.id : parentIn;
  const placed = workspaceId !== undefined || parent === undefined;
  // Note that Create with an agent keeps no draft, as the desktop keeps its words apart from New task's, so neither one's words open in the other.
  const keptIn = draft === undefined && !forAutomation ? workspaceId : undefined;
  // Note that the saved words are the field's first state, so the sheet rises on them rather than on the placeholder.
  const [prompt, setPrompt] = useState(() => draft?.prompt ?? openingWords(keptIn));
  const dictated = useDictation(prompt, setPrompt);
  // Note that a sub-task's repositories are its parent's workspace's alone, never the chosen one's, so none is offered until that workspace is read.
  const workspace = parent === undefined ? own : workspaces.find((each) => each.id === workspaceId);
  // Note that the repository a saved draft was picked in comes back with its words, giving way to one the press chose, as a repository header's + does, and to the default where the workspace no longer reaches it.
  const savedRepository = keptIn === undefined ? undefined : savedNewTaskDraft(keptIn)?.repository;
  const repository = useRepositoryPick(workspace, draft?.repository ?? opensIn ?? savedRepository);
  const relation = useRelationPick(workspaceId, parent, parentRow);
  const pick = useModelPick(workspaceId);
  const [runsOn, setRunsOn] = useRunsOnPick(pick.devices);
  const [modelsShown, setModelsShown] = useState(false);
  // How many times Start in the bar was pressed, each press sending the field's words (`StartPage`'s `startAsk`).
  const [startAsk, setStartAsk] = useState(0);
  const filed = useStartedIn(useStartTask(workspaceId), workspaceId, section);
  const startTask = filed.start;
  const [note, setNote] = useState<string | undefined>(undefined);

  const keeping = useKeptNewTask(keptIn, prompt, setPrompt, repository.chosen);

  const pictures = useAttachedPictures(setNote, draft?.pictures, undefined, keeping.pictures);
  // Note that a draft's pictures held before the workspace was known, as a sub-task's parent read after the sheet opened, are laid back once it is, ahead of any attached meanwhile, since the holder takes its keeper's pictures only as it opens.
  const keptAtOpen = useRef(keeping.pictures !== undefined);
  const restore = keeping.pictures;

  useEffect(() => {
    if (keptAtOpen.current || restore === undefined) return;
    keptAtOpen.current = true;

    if (restore.held.length > 0) pictures.putBack(restore.held);
  }, [restore, pictures]);
  // Note that a share draft's pictures are read as the sheet opens, and nothing starts until they are in, so its words never go without them.
  const drafted = hasWordsOrFiles(prompt.trim(), pictures.files) && !pictures.opening;
  // Note that a draft kept closes the sheet at once, as the panel's New task closes with no question; one kept nowhere asks first.
  const kept = useKeptWords(drafted && keeping.pictures === undefined);
  const closing = useClosingStart(kept, setNote, LANDING.TASK);
  const { starting } = closing;

  const place = { repository: repository.picked, relation: relation.relation };
  const tree = inTree(relation.relation) ? relation.task : undefined;
  // Note that a start naming a repository from the list the phone kept, before the service answered it this session, may be refused for one the member no longer reaches, so its words are kept back as the workspace's draft if it is (`keptBackOnRefusal`).
  const fromKept = tree === undefined && place.repository !== undefined && !repository.live;
  // Note that a `/` offers the skills, and an `@` the files, of the repository the task starts in, its tree's where it joins one, as the panel's New task reads them.
  const skillsRepository = tree === undefined ? repository.picked : (tree.repository ?? undefined);

  const skills = useSkillOffer(
    prompt,
    setPrompt,
    workspaceId === undefined
      ? undefined
      : skillsRepository === undefined
        ? { workspaceId }
        : { workspaceId, repository: skillsRepository },
  );

  // The field, which draws each mention and each picture attached as its pill.
  const pillField = usePillField(prompt, setPrompt, pictures);

  const mentions = useMentionOffer(
    { workspaceId, taskId: undefined, repository: skillsRepository },
    pillField.mentions,
  );

  const unreached =
    tree !== undefined
      ? undefined
      : (repository.failed ??
        (repository.live && repository.options.length === 0 ? WORDS.NO_REPOSITORIES : undefined));

  // Note that the relation picked, whose Swap task lists every open task, is drawn again only as the pick or the tasks change, never on a key typed; its acts set the pick, which never changes.
  const head = useMemo(
    () => <RelationChip pick={relation} />,
    [relation.relation, relation.task, relation.tasks],
  );

  // Note that the relation menu, a choice for each open task under each kind, is made again only as the tasks or the pick change, never on a key typed.
  const related = useMemo(
    () => relationMenu({ tasks: relation.tasks, relation: relation.relation, pick: relation.pick }),
    [relation.tasks, relation.relation, relation.pick],
  );

  // Starts on the words Start took out of the field, each mention already its link in the field of pills.
  const start = (typed: string): boolean => {
    const words = typed.trim();

    if (!hasWordsOrFiles(words, pictures.files) || pictures.opening) return false;
    const asked = forAutomation ? automationAgentBrief(words) : words;

    // Note that a request whose brief would pass an agent's first message's bound is refused here, as the desktop's card refuses it, rather than by the service.
    if (asked.length > AGENT_BOUNDS.MAX_MESSAGE_CHARS) {
      setNote(CREATE_WITH_AGENT_WORDS.TOO_LONG);

      return false;
    }

    // Note that a start a picture past its bound refuses keeps the draft, since the sheet stays with it.
    if (pictures.refusal === undefined) keeping.forget();

    return closing.go(
      () =>
        startTask({
          prompt: asked,
          attachments: pictures.files,
          picked: pick.picked,
          runsOn,
          ...place,
        }).then((answer) => {
          if (fromKept && "refused" in answer) keptBackOnRefusal(workspaceId, words);

          return answer;
        }),
      pictures.refusal,
      words,
    );
  };

  // Talk starts the task and its agent blank on the sheet's chips and calls the agent once it lands.
  const talk = useNewAgentTalk(
    () =>
      new Promise<VoiceCallInto | undefined>((called) =>
        closing.go(
          // Note that a task made whose agent was refused is said as a refusal, with Try again, since Talk has no agent to call without one.
          () =>
            startTask({
              prompt: undefined,
              attachments: undefined,
              picked: pick.picked,
              runsOn,
              ...place,
            }).then((answer) =>
              "taskId" in answer && answer.agentId === undefined && answer.note !== undefined
                ? { refused: answer.note }
                : answer,
            ),
          undefined,
          undefined,
          called,
        ),
      ),
  );

  // Note that an iPad's form sheet stands the page fitted at its top, its capsules under the words as Mail's compose stands its fields, rather than the words at the head of a tall sheet and the capsules on the keyboard at its foot. The layout is the window's as the sheet opens and holds for the sheet's life, as its presentation does, because a switch on a resize mounted the field anew, its caret sent to the end and its undo lost.
  const regular = useWindowSizeClass() === WINDOW_SIZE_CLASS.REGULAR;
  const [layout] = useState(() => (regular ? START_LAYOUT.FITTED : START_LAYOUT.DOCKED));

  // Note that a picture still being read holds Start, since the start would go without it.
  const ready =
    drafted && placed && !starting && !pictures.reading && dictationIdle(dictated.dictation);

  return (
    <>
      <SheetBar
        title={forAutomation ? CREATE_WITH_AGENT_WORDS.TITLE : WORDS.NEW_TASK}
        kept={kept}
        talk={forAutomation ? undefined : talk}
        start={{ ready, onPress: () => setStartAsk((asked) => asked + 1) }}
      />
      <StartModelSheet
        pick={pick}
        presented={modelsShown}
        onDismiss={() => setModelsShown(false)}
      />
      <StartPage
        layout={layout}
        head={head}
        words={{
          placeholder: forAutomation ? CREATE_WITH_AGENT_WORDS.PLACEHOLDER : WORDS.TASK_PLACEHOLDER,
          words: prompt,
          onWords: setPrompt,
          onLongPaste: pictures.pasteText,
        }}
        skills={offered(skills)}
        mentions={offeredMentions(mentions, skills)}
        onDropPictures={pictures.drop}
        notes={notesOf(dictated.note, note, unreached, pick.failed)}
        dictation={dictated.dictation}
        add={{
          menu: {
            actions: [{ label: WORDS.PHOTOS, symbol: GLYPH.ATTACH, onPress: pictures.attach }],
            submenus: related === undefined ? [] : [related],
          },
        }}
        onTalk={
          forAutomation ||
          talk === undefined ||
          pictures.opening ||
          !talk.ready ||
          !placed ||
          starting
            ? undefined
            : talk.onTalk
        }
        testIds={{ field: TEST_IDS.NEW_TASK.WORDS, add: TEST_IDS.NEW_TASK.ATTACH }}
        pills={pillField.pills}
        onStart={start}
        startAsk={startAsk}
        chips={
          <>
            <RepositoryChip repository={repository} tree={tree} />
            {/* Note that a sub-task stands under its parent in its tree rather than in a section of its own, so it offers none. */}
            {!inTree(relation.relation) ? (
              <SectionChip
                sections={filed.sections}
                section={filed.section}
                onSection={filed.pick}
              />
            ) : null}
            <RunsOnChip pick={pick} runsOn={runsOn} onRunsOn={setRunsOn} />
            <StartModelChip pick={pick} shown={modelsShown} onShown={setModelsShown} />
          </>
        }
      />
    </>
  );
}
