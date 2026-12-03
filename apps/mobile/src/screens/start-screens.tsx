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
import { MODELS_SEARCH_PROMPT } from "@repo/features/model-search";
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
  ModelChoicePage,
  ModelChoicePopover,
  ModelChoiceSheet,
  type ModelChoices,
  type PickOption,
  runsOnGlyph,
  SCREEN_GROUND,
  Screen,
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
import {
  MODEL_PAGE_ROUTE,
  useLendModelChoices,
  useLentModelChoices,
} from "../tasks/model-page-door.js";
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

const WORDS = {
  NEW_AGENT: "New agent",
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
  FORK_OF: (agent: string | undefined, fork: AgentFork) => {
    const named = agent ?? AGENT_WORD;

    if (fork.messageId === undefined) return `${FORK_WORDS.CONTINUE_OF} ${named}`;
    const of = `${FORK_WORDS.OF} ${named}`;

    return fork.opening === "" ? of : `${of} ${FORK_WORDS.AT} “${fork.opening}”`;
  },
  SUGGESTED_BY: (agent: string | undefined, label: string) => {
    const by = agent === undefined ? "Suggested" : `Suggested by ${agent}`;

    return label === "" ? by : `${by}: “${label}”`;
  },
} as const;

const NO_FORK: AgentFork = { agentId: "", opening: "" };

const AGENT_WORD = "agent";

const JOINED = " · ";

const START_REFUSAL: SuggestionRefusal = (refused) => ({
  reason: FAILURE_REASON.OTHER,
  text: startRefusalWords(refused),
});

const TEST_IDS = {
  NEW_AGENT: { WORDS: "new-agent-words", ATTACH: "new-agent-attach" },
  NEW_TASK: { WORDS: "new-task-words", ATTACH: "new-task-attach" },
} as const;

const LANDING = {
  TASK: "task",
  AGENT: "agent",
} as const;

type Landing = (typeof LANDING)[keyof typeof LANDING];

function dictationIdle(dictation: ComposerDictation | undefined): boolean {
  return dictation === undefined || dictation.phase === DICTATION_PHASE.IDLE;
}

function SheetBar({
  title,
  kept,
  talk,
  start,
}: {
  readonly title: string;
  readonly kept: KeptWords;
  readonly talk?: NewAgentTalk | undefined;
  readonly start: { readonly ready: boolean; readonly onPress: () => void };
}) {
  const colors = useColors();
  const close = useCloseSheet(kept);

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
      <Stack.Screen options={options} />
      <Stack.Toolbar placement="left">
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

function choicesOf(
  options: readonly PickOption[],
  picked: string | undefined,
  onPick: (id: string) => void,
): ChipMenuGroup["choices"] {
  return options.map((option) => {
    const press = { id: option.id, on: option.id === picked, onPress: () => onPick(option.id) };

    return option.lead === undefined
      ? { label: option.label, ...press }
      : { label: option.label, mark: option.lead, ...press };
  });
}

function labelOf(options: readonly PickOption[], picked: string | undefined): string | undefined {
  return options.find((option) => option.id === picked)?.label;
}

function notesOf(...lines: readonly (string | undefined)[]): readonly string[] {
  return lines.filter((line) => line !== undefined);
}

function ModelChip({ pick, onOpen }: { readonly pick: ModelPick; readonly onOpen: () => void }) {
  if (pick.models.length === 0) {
    return pick.failed === undefined ? null : (
      <Chip label={WORDS.TRY_AGAIN} symbol={GLYPH.RETRY} onPress={pick.retry} />
    );
  }

  const model = labelOf(pick.models, pick.model) ?? WORDS.MODEL;

  return <MenuChip look={MENU_CHIP_LOOK.DOCK} label={model} onOpen={onOpen} />;
}

function useModelPopover(pick: ModelPick): boolean {
  return useWindowSizeClass() === WINDOW_SIZE_CLASS.REGULAR && pick.models.length > 0;
}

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

function StartModelChip({
  pick,
  shown,
  onShown,
  onOpenPage,
}: {
  readonly pick: ModelPick;
  readonly shown: boolean;
  readonly onShown: (shown: boolean) => void;
  readonly onOpenPage?: (() => void) | undefined;
}) {
  const popover = useModelPopover(pick);
  const opened = popover || onOpenPage === undefined ? () => onShown(true) : onOpenPage;
  const chip = <ModelChip pick={pick} onOpen={opened} />;

  if (!popover) return chip;

  return (
    <ModelChoicePopover
      chip={chip}
      presented={shown}
      onDismiss={() => onShown(false)}
      {...startModelChoices(pick)}
    />
  );
}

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

function repositoryLead(
  repository: string | undefined,
): { readonly repository: string } | { readonly symbol: Glyph } {
  return repository === undefined ? { symbol: GLYPH.NO_REPOSITORY } : { repository };
}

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
    called?: ((into: VoiceCallInto) => void) | undefined,
  ) => boolean;
};

type Started = { answer?: StartAnswer };

type RouteNode = {
  readonly key?: string | undefined;
  readonly params?: object | undefined;
  readonly state?: NavigatorState | undefined;
};

type NavigatorState = {
  readonly index?: number | undefined;
  readonly routes: readonly RouteNode[];
};

type Standing = { readonly key: string | undefined; readonly params: string | undefined };

function focusedIn(route: RouteNode | undefined): RouteNode | undefined {
  const state = route?.state;

  if (state === undefined) return route;

  return focusedIn(state.routes[state.index ?? state.routes.length - 1]);
}

type Navigator = {
  readonly getState: () => NavigatorState;
  readonly getParent: () => Navigator | undefined;
};

function presentingNavigator(own: Navigator): Navigator {
  const state = own.getState();
  const parent = own.getParent();

  return (state.index ?? 0) > 0 || parent === undefined ? own : presentingNavigator(parent);
}

function standingIn(navigator: Navigator, back: number): Standing {
  const state = navigator.getState();
  const at = (state.index ?? state.routes.length - 1) - back;

  return standingOf(at < 0 ? undefined : focusedIn(state.routes[at]));
}

function standingOf(route: RouteNode | undefined): Standing {
  return { key: route?.key, params: JSON.stringify(route?.params) };
}

function sameStanding(was: Standing, now: Standing): boolean {
  return was.key === now.key && was.params === now.params;
}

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

function useClosingStart(
  kept: KeptWords,
  setNote: (note: string | undefined) => void,
  landing: Landing,
): UseSheetStartResult {
  const router = useRouter();
  const navigation: Navigator = useNavigation();
  const onTab = useOnTab();
  const write = useWrite();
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
        done: () => {
          const answer = started.answer;

          if (answer === undefined || "refused" in answer) return;

          if (called !== undefined && answer.agentId !== undefined) {
            called({ agentId: answer.agentId, taskId: answer.taskId });
          }

          const now = standingIn(presenting, 0);

          if (!sameStanding(sheet, now) && !sameStanding(uncovered, now)) return;
          router.navigate(
            onTab(iosAppRouteOf({ kind: LINK_DESTINATION.TASK, taskId: answer.taskId })),
          );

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

function offeredMentions(offered: MentionsOffered | undefined, skills: SkillsOffered | undefined) {
  return skills !== undefined || offered === undefined
    ? undefined
    : { groups: offered.groups, empty: offered.empty, crumb: offered.crumb, onPick: offered.pick };
}

function offered(skills: SkillsOffered | undefined) {
  return skills === undefined
    ? undefined
    : { skills: skills.skills, empty: skills.empty, onPick: skills.pick };
}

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

  const router = useRouter();
  useLendModelChoices(startModelChoices(pick));
  const [modelsShown, setModelsShown] = useState(false);
  const [startAsk, setStartAsk] = useState(0);
  // Whether Start was pressed and its read of the field has not yet settled, while the Model page stays shut.
  const [taking, setTaking] = useState(false);
  const startAgent = useStartAgent(taskId);
  const startFork = useStartFork(taskId, fork ?? NO_FORK);
  const sendSuggestion = useSuggestionSender();
  const suggester = useShownAgent(opened?.suggestion.agentId ?? "");
  const suggestedTask = suggester?.taskId;
  const placed = opened === undefined || suggestedTask !== undefined;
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

  const pillField = usePillField(prompt, setPrompt, pictures);

  const mentions = useMentionOffer(
    { workspaceId: startsOn?.workspaceId, taskId: startsOn?.id },
    pillField.mentions,
  );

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

  const start = (typed: string): boolean => {
    const asked = typed.trim();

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
      opened.suggestion.title ?? asked,
    );
  };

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
        start={{
          ready,
          onPress: () => {
            setTaking(true);
            setStartAsk((asked) => asked + 1);
          },
        }}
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
        onStartSettled={() => setTaking(false)}
        chips={
          <>
            {opened === undefined && fork === undefined ? (
              <RunsOnChip pick={pick} runsOn={runsOn} onRunsOn={setRunsOn} />
            ) : null}
            <StartModelChip
              pick={pick}
              shown={modelsShown}
              onShown={setModelsShown}
              onOpenPage={() => {
                // Note that the page doesn't open from Start's press until the start is over, while the field hands its words over as much as while the start is out, because the start's one dismiss would pop the page and leave New agent standing; a start refused opens it again.
                if (!taking && !starting) router.push(MODEL_PAGE_ROUTE);
              }}
            />
          </>
        }
      />
    </>
  );
}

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

export interface NewTaskDraft {
  readonly prompt: string;
  readonly workspaceId?: string | undefined;
  readonly repository?: string | undefined;
  readonly pictures?: readonly string[] | undefined;
}

const RELATION_ORDER: readonly TaskCreateRelationKind[] = [
  TASK_CREATE_RELATION_KIND.SUB_TASK_OF,
  TASK_CREATE_RELATION_KIND.BLOCKED_BY,
  TASK_CREATE_RELATION_KIND.BLOCKS,
];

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

interface RelationPick {
  readonly relation: TaskCreateRelation | undefined;
  readonly task: TaskSummary | undefined;
  readonly tasks: readonly TaskSummary[];
  readonly pick: (relation: TaskCreateRelation) => void;
  readonly clear: () => void;
}

type RelationChoices = Pick<RelationPick, "tasks" | "relation" | "pick">;

const NO_PARENT: readonly string[] = [];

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

  const tasks = useTaskWindow(
    workspaceId === undefined
      ? undefined
      : {
          kind: TASK_WINDOW.UNSETTLED,
          workspaceId,
          ids: parent === undefined ? NO_PARENT : [parent],
        },
  );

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
            if ("taskId" in answer && !inTree(ask.relation)) {
              placing.placeStarted(answer.taskId, placed);
            }

            return answer;
          });

  return { start: filing, sections: placing.sections, section: placed, pick: setPicked };
}

interface SectionStart {
  readonly start: ReturnType<typeof useStartTask>;
  readonly sections: readonly TaskSection[];
  readonly section: string | undefined;
  readonly pick: (section: string | undefined) => void;
}

interface KeptNewTask {
  readonly pictures: KeptPictures | undefined;
  readonly forget: () => void;
}

function openingWords(workspaceId: string | undefined): string {
  return workspaceId === undefined ? "" : (savedNewTaskDraft(workspaceId)?.words ?? "");
}

function useKeptNewTask(
  workspaceId: string | undefined,
  prompt: string,
  setPrompt: (words: string) => void,
  chosen: string | undefined,
): KeptNewTask {
  const filled = useRef(workspaceId !== undefined);

  useEffect(() => {
    if (filled.current || workspaceId === undefined) return;
    filled.current = true;
    const saved = savedNewTaskDraft(workspaceId);

    if (saved !== undefined && prompt === "") setPrompt(saved.words);
  }, [workspaceId, prompt, setPrompt]);

  const words = wordsWithoutMarkers(prompt).trim();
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

export function NewTaskScreen({
  parent,
  section,
  repository: opensIn,
  draft,
  forAutomation = false,
}: {
  readonly parent?: string | undefined;
  readonly forAutomation?: boolean | undefined;
  readonly section?: string | undefined;
  readonly repository?: string | undefined;
  readonly draft?: NewTaskDraft | undefined;
}) {
  const { data: workspaces = [] } = useQuery({ ...appStateQuery, select: selectWorkspaces });
  const chosen = useChosenWorkspace(workspaces).chosen;
  const own = workspaces.find(({ id }) => id === draft?.workspaceId) ?? chosen;
  const handedParent = useHandedTask(parent);
  const parentRow = useTaskRow(parent) ?? handedParent;
  const parentIn = parentRow?.workspaceId;
  const workspaceId = parent === undefined ? own?.id : parentIn;
  const placed = workspaceId !== undefined || parent === undefined;
  const keptIn = draft === undefined && !forAutomation ? workspaceId : undefined;
  const [prompt, setPrompt] = useState(() => draft?.prompt ?? openingWords(keptIn));
  const dictated = useDictation(prompt, setPrompt);
  const workspace = parent === undefined ? own : workspaces.find((each) => each.id === workspaceId);
  const savedRepository = keptIn === undefined ? undefined : savedNewTaskDraft(keptIn)?.repository;
  const repository = useRepositoryPick(workspace, draft?.repository ?? opensIn ?? savedRepository);
  const relation = useRelationPick(workspaceId, parent, parentRow);
  const pick = useModelPick(workspaceId);
  const [runsOn, setRunsOn] = useRunsOnPick(pick.devices);
  const [modelsShown, setModelsShown] = useState(false);
  const [startAsk, setStartAsk] = useState(0);
  const filed = useStartedIn(useStartTask(workspaceId), workspaceId, section);
  const startTask = filed.start;
  const [note, setNote] = useState<string | undefined>(undefined);

  const keeping = useKeptNewTask(keptIn, prompt, setPrompt, repository.chosen);

  const pictures = useAttachedPictures(setNote, draft?.pictures, undefined, keeping.pictures);
  const keptAtOpen = useRef(keeping.pictures !== undefined);
  const restore = keeping.pictures;

  useEffect(() => {
    if (keptAtOpen.current || restore === undefined) return;
    keptAtOpen.current = true;

    if (restore.held.length > 0) pictures.putBack(restore.held);
  }, [restore, pictures]);
  const drafted = hasWordsOrFiles(prompt.trim(), pictures.files) && !pictures.opening;
  const kept = useKeptWords(drafted && keeping.pictures === undefined);
  const { starting, go } = useClosingStart(kept, setNote, LANDING.TASK);

  const place = { repository: repository.picked, relation: relation.relation };
  const tree = inTree(relation.relation) ? relation.task : undefined;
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

  const head = useMemo(
    () => <RelationChip pick={relation} />,
    [relation.relation, relation.task, relation.tasks],
  );

  const related = useMemo(
    () => relationMenu({ tasks: relation.tasks, relation: relation.relation, pick: relation.pick }),
    [relation.tasks, relation.relation, relation.pick],
  );

  const start = (typed: string): boolean => {
    const words = typed.trim();

    if (!hasWordsOrFiles(words, pictures.files) || pictures.opening) return false;
    const asked = forAutomation ? automationAgentBrief(words) : words;

    if (asked.length > AGENT_BOUNDS.MAX_MESSAGE_CHARS) {
      setNote(CREATE_WITH_AGENT_WORDS.TOO_LONG);

      return false;
    }

    if (pictures.refusal === undefined) keeping.forget();

    return go(
      () =>
        startTask({
          prompt: asked,
          attachments: pictures.files,
          picked: pick.picked,
          runsOn,
          ...place,
        }),
      pictures.refusal,
      words,
    );
  };

  const talk = useNewAgentTalk(
    () =>
      new Promise<VoiceCallInto | undefined>((called) =>
        go(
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

  const regular = useWindowSizeClass() === WINDOW_SIZE_CLASS.REGULAR;
  const [layout] = useState(() => (regular ? START_LAYOUT.FITTED : START_LAYOUT.DOCKED));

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

const MODEL_PAGE_TITLE = "Model";

/**
 * New agent's model choices on a page pushed inside its own stack on an
 * iPhone, rather than the sheet New task opens: UIKit leaves New agent's
 * full-screen presentation accessibility-modal under a sheet, which hid the
 * sheet from the accessibility tree.
 */
export function StartModelScreen() {
  const choices = useLentModelChoices();
  const [query, setQuery] = useState("");

  return (
    <>
      <Stack.Screen options={{ headerShown: true, title: MODEL_PAGE_TITLE }}>
        <Stack.SearchBar
          placeholder={MODELS_SEARCH_PROMPT}
          onChangeText={(event) => setQuery(event.nativeEvent.text)}
          onCancelButtonPress={() => setQuery("")}
        />
      </Stack.Screen>
      <Screen ground={SCREEN_GROUND.GROUPED}>
        {choices === undefined ? null : <ModelChoicePage {...choices} query={query} />}
      </Screen>
    </>
  );
}
