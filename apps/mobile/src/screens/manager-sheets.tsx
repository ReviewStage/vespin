import { IOS_TAB, iosAgentRoute, iosRouteOnTab } from "@repo/features/ios-app-links";
import type { ManagerFace } from "@repo/features/manager-face";
import { agentName } from "@repo/features/model-label";
import { SHOWN_AGENT } from "@repo/features/shown-agent-read";
import { NO_REPOSITORY } from "@repo/features/task-list-model";
import { ACT_UNREACHED_WORDS, readFailedWords, readingWords } from "@repo/features/words";
import {
  BAR_TITLE,
  CHOICE_MARK,
  FailedReadRow,
  FOOTER_TONE,
  GLYPH,
  glyphSymbol,
  ListSection,
  LoadingRow,
  ManagerFaceRow,
  MenuPickRow,
  MenuRow,
  PickRows,
  PUSH_ROW_GOES,
  PushRow,
  Screen,
  SettingsForm,
  TRY_AGAIN_WORDS,
  useAsyncAction,
  useColors,
  ValueRow,
  WORDS_LOOK,
  WordsField,
} from "@repo/ui-native";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { FaceSheet } from "../agents/face-ask.js";
import { useHandedAgent } from "../agents/handed-agent.js";
import {
  useAgentRepositories,
  useAgentTranscript,
  useFollowedAgent,
  useShownAgentRead,
} from "../agents/use-agent.js";
import { useAgentActions } from "../agents/use-agent-actions.js";
import { useAgentModelPick } from "../agents/use-agent-model.js";
import { useCreateManager } from "../agents/use-managers.js";
import { useCloseSheet, useCloseSheetThen } from "../close-sheet.js";
import { CLOUD, runsOnOptions, useModelPick, useRepositoryPick } from "../tasks/use-start.js";
import { useTasksWorkspace } from "../tasks/use-tasks.js";

const WORDS = {
  NEW_MANAGER: "New Manager",
  SETTINGS: "Manager settings",
  NAME: "Name",
  NAME_PLACEHOLDER: "Release captain",
  FACE: "Face",
  FACE_UNPICKED: "Picked for you",
  FACE_PICKED_FOR_YOU: "One no other Manager here wears is picked for you, unless you choose one.",
  REPOSITORIES: "Repositories",
  REPOSITORIES_HINT: "The first picked is its checkout. Pick none for a Manager in no repository.",
  MACHINE: "Machine",
  MODEL: "Model",
  EFFORT: "Effort",
  CREATE: "Create",
  CREATING: "Creating",
  DONE: "Done",
  CANCEL: "Cancel",
  FIXED_AFTER_CREATE: "Fixed once the Manager is made.",
  NO_REPOSITORIES: "This workspace reaches no repositories yet.",
  CLOUD: "Cloud",
} as const;

const NO_REPOSITORY_ID = "no-repository";
const NO_REPOSITORY_OPTION = { id: NO_REPOSITORY_ID, label: NO_REPOSITORY } as const;

const REPOSITORIES_ROUTE = "/manager-settings/repositories";

const REPOSITORIES_ROW_ID = "manager-repositories";

const NAME_FIELD_ID = "manager-name";

function SheetBar({
  title,
  act,
  onCancel,
}: {
  readonly title: string;
  readonly act: {
    readonly words: string;
    readonly disabled: boolean;
    readonly onPress: () => void;
  };
  readonly onCancel: () => void;
}) {
  const colors = useColors();

  return (
    <>
      <Stack.Screen
        options={{
          headerShown: true,
          title,
          headerTintColor: colors.TEXT,
          headerTitleStyle: { ...BAR_TITLE.SCREEN, color: colors.TEXT },
          headerShadowVisible: false,
          contentStyle: { backgroundColor: colors.GROUPED },
        }}
      />
      <Stack.Toolbar placement="left">
        <Stack.Toolbar.Button
          icon={glyphSymbol(GLYPH.CLOSE)}
          accessibilityLabel={WORDS.CANCEL}
          onPress={onCancel}
        >
          {WORDS.CANCEL}
        </Stack.Toolbar.Button>
      </Stack.Toolbar>
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button
          variant="prominent"
          tintColor={colors.ACCENT}
          disabled={act.disabled}
          onPress={act.onPress}
        >
          {act.words}
        </Stack.Toolbar.Button>
      </Stack.Toolbar>
    </>
  );
}

function PushedBar({ title }: { readonly title: string }) {
  const colors = useColors();

  return (
    <Stack.Screen
      options={{
        headerShown: true,
        title,
        headerTintColor: colors.TEXT,
        headerTitleStyle: { ...BAR_TITLE.SCREEN, color: colors.TEXT },
        headerShadowVisible: false,
        contentStyle: { backgroundColor: colors.GROUPED },
      }}
    />
  );
}

function RepositoriesRow({
  agentId,
  repositories,
}: {
  readonly agentId: string;
  readonly repositories: readonly string[];
}) {
  const router = useRouter();
  const [checkout, ...rest] = repositories;

  if (rest.length === 0) return <ValueRow label={WORDS.REPOSITORIES} value={checkout ?? "—"} />;

  return (
    <PushRow
      label={WORDS.REPOSITORIES}
      detail={`${checkout} +${rest.length}`}
      goes={PUSH_ROW_GOES.PAGE}
      onPress={() => router.push({ pathname: REPOSITORIES_ROUTE, params: { agent: agentId } })}
      testId={REPOSITORIES_ROW_ID}
    />
  );
}

const FACE_ROW_ID = "manager-face";

function FaceRow({
  face,
  onPress,
  disabled = false,
}: {
  readonly face: ManagerFace | undefined;
  readonly onPress: () => void;
  readonly disabled?: boolean | undefined;
}) {
  return (
    <ManagerFaceRow
      label={WORDS.FACE}
      face={face}
      unpicked={WORDS.FACE_UNPICKED}
      onPress={onPress}
      testId={FACE_ROW_ID}
      disabled={disabled}
    />
  );
}

export function NewManagerScreen() {
  const router = useRouter();
  const leave = useCloseSheet();
  const leaveThen = useCloseSheetThen();
  const workspace = useTasksWorkspace();
  const repositories = useRepositoryPick(workspace);
  const model = useModelPick(workspace?.id);

  const create = useCreateManager(workspace?.id, (agentId) =>
    router.push(iosRouteOnTab(iosAgentRoute(agentId), IOS_TAB.DMS)),
  );

  const making = useAsyncAction(() => ACT_UNREACHED_WORDS);
  const [name, setName] = useState("");
  const [picks, setPicks] = useState<readonly string[] | undefined>(undefined);
  const [runsOn, setRunsOn] = useState(CLOUD);
  const [face, setFace] = useState<ManagerFace | undefined>(undefined);
  const [facePicking, setFacePicking] = useState(false);

  const chosen = picks ?? (repositories.picked === undefined ? [] : [repositories.picked]);

  const choice = model.shown;
  const trimmed = name.trim();

  const ready =
    trimmed !== "" && (picks !== undefined || chosen.length > 0) && choice !== undefined;

  const changed = () => making.clear();

  const toggle = (repository: string) => {
    if (repository === NO_REPOSITORY_ID) setPicks([]);
    else
      setPicks(
        chosen.includes(repository)
          ? chosen.filter((each) => each !== repository)
          : [...chosen, repository],
      );
    changed();
  };

  const make = () => {
    if (!ready || choice === undefined) return;

    void making.run(() =>
      create({ name: trimmed, repositories: chosen, runsOn, choice, face }).then((made) => {
        if ("refused" in made) return made.refused;

        // Note that with Instant surfaces on, the sheet closes at once and the Manager stands in DMs as Starting while it goes.
        if ("pending" in made) {
          leave();

          return undefined;
        }

        leaveThen(() => router.push(iosRouteOnTab(iosAgentRoute(made.agentId), IOS_TAB.DMS)));

        return undefined;
      }),
    );
  };

  return (
    <>
      <SheetBar
        title={WORDS.NEW_MANAGER}
        act={{
          words: making.running ? WORDS.CREATING : WORDS.CREATE,
          disabled: !ready || making.running,
          onPress: make,
        }}
        onCancel={leave}
      />
      <Screen>
        <SettingsForm>
          <ListSection title={WORDS.NAME} footer={making.refusal} footerTone={FOOTER_TONE.FAILURE}>
            <WordsField
              look={WORDS_LOOK.LINE}
              placeholder={WORDS.NAME_PLACEHOLDER}
              onWords={(words) => {
                setName(words);
                changed();
              }}
              autoFocus
              testId={NAME_FIELD_ID}
            />
          </ListSection>
          <ListSection footer={face === undefined ? WORDS.FACE_PICKED_FOR_YOU : undefined}>
            <FaceRow face={face} onPress={() => setFacePicking(true)} />
          </ListSection>
          <ListSection
            title={WORDS.REPOSITORIES}
            footer={
              repositories.failed ??
              (repositories.live && repositories.options.length === 0
                ? WORDS.NO_REPOSITORIES
                : WORDS.REPOSITORIES_HINT)
            }
            footerTone={repositories.failed === undefined ? undefined : FOOTER_TONE.FAILURE}
          >
            {repositories.read || repositories.options.length > 0 ? null : repositories.failed ===
              undefined ? (
              <LoadingRow words={readingWords("the repositories")} />
            ) : (
              <FailedReadRow
                label={repositories.failed}
                act={TRY_AGAIN_WORDS}
                onPress={repositories.retry}
              />
            )}
            <PickRows
              options={[...repositories.options, NO_REPOSITORY_OPTION]}
              picked={chosen.length === 0 && picks !== undefined ? [NO_REPOSITORY_ID] : chosen}
              onPick={toggle}
            />
          </ListSection>
          <ListSection title={WORDS.MACHINE}>
            <MenuPickRow
              label={WORDS.MACHINE}
              options={runsOnOptions(model.devices)}
              picked={runsOn}
              onPick={(picked) => {
                setRunsOn(picked);
                changed();
              }}
            />
          </ListSection>
          <ListSection title={WORDS.MODEL} footer={model.failed} footerTone={FOOTER_TONE.FAILURE}>
            {choice === undefined ? (
              <LoadingRow words={readingWords("your default model")} />
            ) : (
              <>
                <MenuPickRow
                  label={WORDS.MODEL}
                  options={model.models}
                  picked={model.model}
                  onPick={(picked) => {
                    model.pickModel(picked);
                    changed();
                  }}
                />
                <MenuPickRow
                  label={WORDS.EFFORT}
                  options={model.efforts}
                  picked={choice.effort}
                  onPick={(picked) => {
                    model.pickEffort(picked);
                    changed();
                  }}
                />
              </>
            )}
          </ListSection>
        </SettingsForm>
      </Screen>
      <FaceSheet
        face={face}
        presented={facePicking}
        onDismiss={() => setFacePicking(false)}
        onPick={(picked) => {
          setFace(picked);
          changed();
        }}
      />
    </>
  );
}

export function ManagerSettingsScreen() {
  const { agent: agentId = "" } = useLocalSearchParams<{ agent: string }>();
  const leave = useCloseSheet();
  const read = useShownAgentRead(agentId);
  const { standing, retry } = read;
  const handed = useHandedAgent(agentId);
  const agent = read.agent ?? (read.settled ? undefined : handed);
  const settled = read.agent !== undefined;
  const repositories = useAgentRepositories(agentId, agent?.repository);
  const actions = useAgentActions(agentId, undefined);
  useAgentTranscript(agentId);
  const model = useAgentModelPick(agentId, agent);
  const [name, setName] = useState<string | undefined>(undefined);
  const [facePicking, setFacePicking] = useState(false);
  const named = agent === undefined ? "" : agentName(agent);
  const typed = (name ?? named).trim();

  // Note that the note is let go before the rename is sent, because closing waits on the focused field and a refusal landing meanwhile would go to a sheet about to close.
  const done = () => {
    actions.leaving();

    if (typed !== "" && typed !== named) actions.rename(typed);
    leave();
  };

  return (
    <>
      <SheetBar
        title={WORDS.SETTINGS}
        act={{ words: WORDS.DONE, disabled: !settled, onPress: done }}
        onCancel={leave}
      />
      <Screen>
        <SettingsForm>
          {agent === undefined ? (
            <ListSection>
              {standing === SHOWN_AGENT.UNREAD ? (
                <FailedReadRow
                  label={readFailedWords("the Manager")}
                  act={TRY_AGAIN_WORDS}
                  onPress={retry}
                />
              ) : (
                <LoadingRow words={readingWords("the Manager")} />
              )}
            </ListSection>
          ) : (
            <>
              <ListSection title={WORDS.NAME}>
                <WordsField
                  look={WORDS_LOOK.LINE}
                  placeholder={WORDS.NAME_PLACEHOLDER}
                  initialWords={named}
                  onWords={setName}
                  testId={NAME_FIELD_ID}
                />
              </ListSection>
              <ListSection footer={actions.note} footerTone={FOOTER_TONE.FAILURE}>
                <FaceRow
                  face={agent.face}
                  onPress={() => setFacePicking(true)}
                  disabled={!settled}
                />
              </ListSection>
              <ListSection title={WORDS.MODEL} footer={model.note} footerTone={FOOTER_TONE.FAILURE}>
                <MenuPickRow
                  label={WORDS.MODEL}
                  options={model.models}
                  picked={model.model}
                  onPick={model.pickModel}
                  disabled={!settled}
                />
                <MenuPickRow
                  label={WORDS.EFFORT}
                  options={model.efforts}
                  picked={model.effort}
                  onPick={model.pickEffort}
                  disabled={!settled}
                />
              </ListSection>
              <ListSection footer={WORDS.FIXED_AFTER_CREATE}>
                <RepositoriesRow agentId={agentId} repositories={repositories} />
                <ValueRow label={WORDS.MACHINE} value={agent.mac?.name ?? WORDS.CLOUD} />
              </ListSection>
            </>
          )}
        </SettingsForm>
      </Screen>
      <FaceSheet
        face={agent?.face}
        presented={facePicking}
        onDismiss={() => setFacePicking(false)}
        onPick={actions.changeFace}
      />
    </>
  );
}

export function ManagerRepositoriesScreen() {
  const { agent: agentId = "" } = useLocalSearchParams<{ agent: string }>();
  const agent = useFollowedAgent(agentId);
  const repositories = useAgentRepositories(agentId, agent?.repository);

  return (
    <>
      <PushedBar title={WORDS.REPOSITORIES} />
      <Screen>
        <SettingsForm>
          <ListSection footer={WORDS.FIXED_AFTER_CREATE}>
            {repositories.map((repository) => (
              <MenuRow
                key={repository}
                label={repository}
                symbol={GLYPH.REPOSITORY}
                lead={{ kind: CHOICE_MARK.REPOSITORY, repository, picture: undefined }}
                acts={[]}
              />
            ))}
          </ListSection>
        </SettingsForm>
      </Screen>
    </>
  );
}
