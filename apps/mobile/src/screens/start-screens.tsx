import { type AgentFork, FORK_WORDS, forkChoice } from "@repo/features/agent-fork-model";
import { runsGoal } from "@repo/features/agent-goal-model";
import { hasWordsOrFiles } from "@repo/features/agent-wire";
import { PRODUCT_KEY_SURFACE } from "@repo/features/analytics";
import { harnessOfProvider } from "@repo/features/harness-spec";
import { iosAgentRoute, iosAppRouteOf } from "@repo/features/ios-app-links";
import { LINK_DESTINATION } from "@repo/features/link-grammar";
import { agentName, providerOf } from "@repo/features/model-label";
import { cardTitle } from "@repo/features/plain-words";
import { SLASH_COMMAND } from "@repo/features/slash-command";
import type { TaskSummary } from "@repo/features/task-wire";
import type { VoiceCallInto } from "@repo/features/voice-call-session";
import {
  BAR_TITLE,
  BUZZ,
  buzz,
  Chip,
  type ComposerDictation,
  ConfirmAsk,
  ConversationStartPage,
  DICTATION_PHASE,
  GLYPH,
  type Glyph,
  MenuChip,
  ModelChoicePopover,
  ModelChoiceSheet,
  type ModelChoices,
  PATH_PART,
  type PickOption,
  runsOnGlyph,
  TRY_AGAIN_WORDS,
  useColors,
  useWindowSizeClass,
  WINDOW_SIZE_CLASS,
} from "@repo/ui-native";
import { Stack, useNavigation, useRouter } from "expo-router";
import { useMemo, useState } from "react";
import { useSheetPlan } from "../agents/model-plan.js";
import { useShownAgent } from "../agents/use-agent.js";
import { useStartPaying } from "../agents/use-agent-usage.js";
import { attachMenu } from "../attach-menu.js";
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
import { useFieldLetGo } from "../use-field-let-go.js";
import { DISCARD_WORDS, type KeptWords, useKeptWords } from "../use-kept-words.js";
import { ranTypedCommand, type SkillCommands } from "../use-skill-offer.js";
import { useWrite } from "../use-write.js";
import { type NewAgentTalk, useNewAgentTalk } from "../voice-call.js";

const WORDS = {
  NEW_AGENT: "New agent",
  AGENT_PLACEHOLDER: "Ask to make changes",
  MODEL: "Model",
  EFFORT: "Effort",
  RUNS_ON: "Machine",
  TRY_AGAIN: TRY_AGAIN_WORDS,
  FORK_OF: (agent: string | undefined, fork: AgentFork) => {
    const named = agent ?? AGENT_WORD;

    if (fork.messageId === undefined) return `${FORK_WORDS.CONTINUE_OF} ${named}`;
    const of = `${FORK_WORDS.OF} ${named}`;

    return fork.opening === "" ? of : `${of} ${FORK_WORDS.AT} “${fork.opening}”`;
  },
} as const;

const NO_FORK: AgentFork = { agentId: "", opening: "" };

const AGENT_WORD = "agent";

const TEST_IDS = {
  NEW_AGENT: { WORDS: "new-agent-words", ATTACH: "new-agent-attach", MACHINE: "new-agent-machine" },
} as const;

function dictationIdle(dictation: ComposerDictation | undefined): boolean {
  return dictation === undefined || dictation.phase === DICTATION_PHASE.IDLE;
}

function NewAgentBar({
  task,
  kept,
  talk,
}: {
  readonly task: Pick<TaskSummary, "name"> | undefined;
  readonly kept: KeptWords;
  readonly talk?: NewAgentTalk | undefined;
}) {
  const colors = useColors();
  const title = task === undefined ? WORDS.NEW_AGENT : [task.name, WORDS.NEW_AGENT].join(PATH_PART);

  const options = useMemo(
    () => ({ title, headerTitleStyle: { ...BAR_TITLE.PATH, color: colors.TEXT_MUTED } }),
    [title, colors],
  );

  return (
    <>
      <Stack.Screen options={options} />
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

  const harness =
    pick.models.find((option) => option.id === pick.model)?.provider ??
    (pick.model === undefined ? undefined : providerOf(pick.model));

  return <MenuChip label={model} harness={harness} onOpen={onOpen} />;
}

function useModelPopover(pick: ModelPick): boolean {
  return useWindowSizeClass() === WINDOW_SIZE_CLASS.REGULAR && pick.models.length > 0;
}

type SheetPlan = ReturnType<typeof useSheetPlan>;

function startModelChoices(
  pick: ModelPick,
  { standingOf }: Omit<SheetPlan, "onDismissed">,
): ModelChoices {
  return {
    standingOf,
    models: pick.models,
    model: pick.model,
    onModel: pick.pickModel,
    efforts: pick.efforts,
    effort: pick.shown?.effort,
    onEffort: pick.pickEffort,
    speed: pick.speed,
    context: pick.context,
  };
}

function StartModelSheet({
  pick,
  plan,
  presented,
  onDismiss,
}: {
  readonly pick: ModelPick;
  readonly plan: SheetPlan;
  readonly presented: boolean;
  readonly onDismiss: () => void;
}) {
  if (useModelPopover(pick)) return null;

  return (
    <ModelChoiceSheet
      presented={presented}
      onDismiss={onDismiss}
      onDismissed={plan.onDismissed}
      {...startModelChoices(pick, plan)}
    />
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
  plan,
  shown,
  onShown,
}: {
  readonly pick: ModelPick;
  readonly plan: SheetPlan;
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
      {...startModelChoices(pick, plan)}
    />
  );
}

function runsOnGlyphOf(pick: ModelPick, place: string): Glyph {
  return runsOnGlyph({
    cloud: place === CLOUD,
    platform: pick.devices.find((device) => device.deviceId === place)?.platform,
  });
}

function runsOnChoices(pick: ModelPick, runsOn: string, onRunsOn: (place: string) => void) {
  return runsOnOptions(pick.devices).map((option) => ({
    label: option.label,
    symbol: runsOnGlyphOf(pick, option.id),
    on: option.id === runsOn,
    onPress: () => onRunsOn(option.id),
  }));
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
  const choices = runsOnChoices(pick, runsOn, onRunsOn);

  return (
    <MenuChip
      label={choices.find((choice) => choice.on)?.label ?? WORDS.RUNS_ON}
      symbol={runsOnGlyphOf(pick, runsOn)}
      title={WORDS.RUNS_ON}
      choices={choices}
      testId={TEST_IDS.NEW_AGENT.MACHINE}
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
      buzz(BUZZ.ERROR);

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
  fork,
}: {
  readonly taskId: string;
  readonly fork?: AgentFork | undefined;
}) {
  const [prompt, setPrompt] = useState("");
  const dictated = useDictation(prompt, setPrompt);
  const [runsOn, setRunsOn] = useState(CLOUD);
  const source = useShownAgent(fork?.agentId ?? "");
  const handedTask = useHandedTask(taskId);
  const taskWorkspace = (useTaskRow(taskId) ?? handedTask)?.workspaceId;

  const startsAt = fork === undefined ? runsOn : (source?.mac?.deviceId ?? CLOUD);

  const pick = useModelPick(
    taskWorkspace,
    startsAt,
    source === undefined ? undefined : forkChoice(source),
  );

  const [modelsShown, setModelsShown] = useState(false);
  const provider = pick.shown === undefined ? undefined : providerOf(pick.shown.model);

  const plan = useSheetPlan({
    workspaceId: taskWorkspace,
    paying: useStartPaying(taskWorkspace, provider, pick.device),
    models: pick.models,
    shown: modelsShown,
    pops: useModelPopover(pick),
    dismiss: () => setModelsShown(false),
  });

  const startAgent = useStartAgent(taskId);
  const startFork = useStartFork(taskId, fork ?? NO_FORK);
  const startsOnRow = useTaskRow(taskId);
  const startsOn = startsOnRow ?? (handedTask?.id === taskId ? handedTask : undefined);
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

  useFieldLetGo(pills.field, modelsShown);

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

    if (starting || pictures.reading) return false;
    const asked = typed.trim();

    if (fork === undefined && !hasWordsOrFiles(asked, pictures.files)) return false;

    if (fork !== undefined) {
      return closing.go(
        () => startFork({ prompt: asked, attachments: pictures.files, picked: pick.picked }),
        pictures.refusal,
        asked,
      );
    }

    return closing.go(
      () => startAgent({ prompt: asked, attachments: pictures.files, picked: pick.picked, runsOn }),
      pictures.refusal,
      asked,
    );
  };

  const ready =
    (drafted || fork !== undefined) &&
    !starting &&
    !pictures.reading &&
    dictationIdle(dictated.dictation);

  return (
    <>
      <NewAgentBar task={startsOn} kept={kept} talk={fork === undefined ? talk : undefined} />
      <StartModelSheet
        pick={pick}
        plan={plan}
        presented={modelsShown}
        onDismiss={() => setModelsShown(false)}
      />
      <ConversationStartPage
        title={
          fork === undefined
            ? undefined
            : WORDS.FORK_OF(source === undefined ? undefined : agentName(source), fork)
        }
        words={{
          placeholder: WORDS.AGENT_PLACEHOLDER,
          words: prompt,
          onWords: setPrompt,
          onLongPaste: pictures.pasteText,
        }}
        onDropPictures={pictures.drop}
        notes={notesOf(dictated.note, note, pick.failed)}
        dictation={dictated.dictation}
        add={{
          menu: attachMenu(pictures.attach),
        }}
        onTalk={talk === undefined || fork !== undefined || starting ? undefined : talk.onTalk}
        testIds={{ field: TEST_IDS.NEW_AGENT.WORDS, add: TEST_IDS.NEW_AGENT.ATTACH }}
        pills={pills}
        ready={ready}
        onStart={start}
        trailing={
          <>
            {fork === undefined ? (
              <RunsOnChip pick={pick} runsOn={runsOn} onRunsOn={setRunsOn} />
            ) : null}
            <StartModelChip pick={pick} plan={plan} shown={modelsShown} onShown={setModelsShown} />
          </>
        }
      />
    </>
  );
}
