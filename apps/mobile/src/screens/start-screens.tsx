import { type AgentFork, FORK_WORDS, forkChoice } from "@repo/features/agent-fork-model";
import { runsGoal } from "@repo/features/agent-goal-model";
import { startRefusalWords } from "@repo/features/agent-refusal-words";
import { type AgentAttachment, hasWordsOrFiles } from "@repo/features/agent-wire";
import { PRODUCT_KEY_SURFACE } from "@repo/features/analytics";
import { FAILURE_REASON } from "@repo/features/failure-remedy";
import { harnessOfProvider } from "@repo/features/harness-spec";
import { iosAgentRoute, iosAppRouteOf } from "@repo/features/ios-app-links";
import { LINK_DESTINATION } from "@repo/features/link-grammar";
import { agentName, providerOf } from "@repo/features/model-label";
import { cardTitle } from "@repo/features/plain-words";
import { REPLY_BUTTON_ACTION } from "@repo/features/reply-button-wire";
import { SLASH_COMMAND } from "@repo/features/slash-command";
import { sentOf, suggestedChoice } from "@repo/features/suggestion-model";
import { TASK_STATUS_WORDS } from "@repo/features/task-standing-words";
import { TASK_STATUS, type TaskSummary } from "@repo/features/task-wire";
import type { VoiceCallInto } from "@repo/features/voice-call-session";
import {
  BAR_TITLE,
  BUZZ,
  buzz,
  Chip,
  type ComposerDictation,
  ConfirmAsk,
  DICTATION_PHASE,
  FieldChip,
  GLYPH,
  glyphSymbol,
  MENU_CHIP_LOOK,
  MenuChip,
  ModelChoicePopover,
  ModelChoiceSheet,
  type ModelChoices,
  type PickOption,
  runsOnGlyph,
  StartPage,
  TRY_AGAIN_WORDS,
  useColors,
  useWindowSizeClass,
  WINDOW_SIZE_CLASS,
} from "@repo/ui-native";
import { Stack, useNavigation, useRouter } from "expo-router";
import { useMemo, useState } from "react";
import { useShownAgent } from "../agents/use-agent.js";
import { type OpenedSuggestion, useSuggestionSender } from "../agents/use-suggestions.js";
import { useCloseSheet } from "../close-sheet.js";

import { useOnTab } from "../tab-route.js";
import { useHandedTask } from "../tasks/handed-task.js";
import { useTaskRow } from "../tasks/task-windows.js";
import {
  CLOUD,
  type ModelPick,
  runsOnOptions,
  type StartAnswer,
  useModelPick,
  useStartAgent,
  useStartFork,
} from "../tasks/use-start.js";
import { useAttachedPictures } from "../use-attached-pictures.js";
import { useComposerPills } from "../use-composer-pills.js";
import { useDictation } from "../use-dictation.js";
import { DISCARD_WORDS, type KeptWords, useKeptWords } from "../use-kept-words.js";
import { ranTypedCommand, type SkillCommands } from "../use-skill-offer.js";
import { useWrite } from "../use-write.js";
import { type NewAgentTalk, useNewAgentTalk } from "../voice-call.js";

const WORDS = {
  NEW_AGENT: "New agent",
  STARTS_ON: (task: string, status: string) => `Starts on ${task}, ${status}`,
  AGENT_PLACEHOLDER: "Ask to make changes",
  MODEL: "Model",
  EFFORT: "Effort",
  RUNS_ON: "Machine",
  PHOTOS: "Photos",
  CANCEL: "Cancel",
  START: "Start",
  TRY_AGAIN: TRY_AGAIN_WORDS,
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

const TEST_IDS = {
  NEW_AGENT: { WORDS: "new-agent-words", ATTACH: "new-agent-attach" },
} as const;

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

function useStartCommands(
  pick: ModelPick,
  onShown: (shown: boolean) => void,
  startsGoal: boolean,
): SkillCommands {
  const model = pick.models.length > 0;
  const shown = pick.shown?.model;

  const provider =
    (shown === undefined ? undefined : providerOf(shown)) ??
    pick.models.find((option) => option.id === pick.model)?.provider;

  const runtime = provider === undefined ? undefined : harnessOfProvider(provider);
  const goal = startsGoal && runsGoal(runtime);

  return useMemo(
    () => ({
      reach: { model, session: false, goal },
      onRun: (name) => {
        if (name === SLASH_COMMAND.MODEL) onShown(true);
      },
    }),
    [model, goal, onShown],
  );
}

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

function useClosingStart(
  kept: KeptWords,
  setNote: (note: string | undefined) => void,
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

          if (answer.agentId === undefined) return;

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

  const [modelsShown, setModelsShown] = useState(false);
  const [startAsk, setStartAsk] = useState(0);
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
  const closing = useClosingStart(kept, setNote);
  const starting = closing.starting;
  const commands = useStartCommands(pick, setModelsShown, fork === undefined);

  const pills = useComposerPills(
    { words: prompt, onWords: setPrompt, pictures },
    { workspaceId: startsOn?.workspaceId, taskId: startsOn?.id },
    { taskId },
    PRODUCT_KEY_SURFACE.NEW_AGENT,
    commands,
  );

  const startSuggested = async (
    suggestion: OpenedSuggestion["suggestion"],
    asked: string,
    files: readonly AgentAttachment[],
  ): Promise<StartAnswer> => {
    const sent = sentOf(suggestion, asked, files, pick.picked);

    const result = await sendSuggestion(
      { agentId: suggestion.agentId, buttonId: suggestion.buttonId, sent },
      (refused) => ({
        reason: FAILURE_REASON.OTHER,
        text: startRefusalWords(refused, startsOnId),
      }),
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
    if (ranTypedCommand(typed, commands)) return true;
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

    return closing.go(
      () => startSuggested(opened.suggestion, asked, pictures.files ?? []),
      pictures.refusal,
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
        pills={pills}
        onStart={start}
        startAsk={startAsk}
        chips={
          <>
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
