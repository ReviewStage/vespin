// manager-sheets.tsx -- New Manager and a Manager's Settings, each a sheet of the desktop's one Manager card: its name, its face, its repositories, where it runs, and its model.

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

/** The sheets' words, as the desktop's Manager card says them (`new-manager-dialog.tsx`). */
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

/** The repository row New Manager lets every pick go by, standing under the list. */
const NO_REPOSITORY_ID = "no-repository";
const NO_REPOSITORY_OPTION = { id: NO_REPOSITORY_ID, label: NO_REPOSITORY } as const;

/** The page a Manager's repositories are listed on, pushed in its Settings sheet. */
const REPOSITORIES_ROUTE = "/manager-settings/repositories";

/** What a flow finds the Repositories row by once it names several, which only then takes a press. */
const REPOSITORIES_ROW_ID = "manager-repositories";

/** What a flow finds the name field by. */
const NAME_FIELD_ID = "manager-name";

/** The sheet's bar: its title, Cancel at its leading edge, and its act at its trailing one. */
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
      {/* Note that the bar has no ground of its own, so the system draws its buttons in glass over the sheet's. */}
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

/** The bar of a page pushed in the sheet: its title, the system's back chevron leading it, on the sheet's ground. */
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

/**
 * The Settings sheet's Repositories row, as the desktop's chip names them: the
 * one it works in, or "—" for none; or, for several, its checkout with the
 * rest counted after it ("acme/relay +2"), a press pushing the page that
 * lists them all (`ManagerRepositoriesScreen`).
 */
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

/** What a flow finds the Face row by. */
const FACE_ROW_ID = "manager-face";

/** The sheet's Face row, the panel's face well: the face standing, or that one is picked for you while none is, its press opening the face picker. */
function FaceRow({
  face,
  onPress,
  disabled = false,
}: {
  readonly face: ManagerFace | undefined;
  readonly onPress: () => void;
  /** Whether it stands dimmed and opens no picker, as Settings' does while only the handed Manager stands. */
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

/**
 * New Manager, as a sheet over the tabs, as the desktop's card makes one:
 * its name, kept as typed; the repositories it works in, none or more, the
 * first picked its checkout, starting on New task's own repository until a
 * pick, all let go for a Manager in none, as a task may start in none; where it runs, the cloud until a device is picked; its model and
 * effort, on the account's default until a pick; and its face, none until a
 * pick, so the service picks one no other Manager of the workspace wears,
 * as the desktop's card leaves it. Create, lit once a name and a repository or No repository stand,
 * makes it in the workspace the phone works in (`useCreateManager`) and,
 * once made, closes the sheet and opens the Manager's chat; a refusal says
 * why under the name and keeps the sheet, with what was picked kept for
 * another try.
 */
export function NewManagerScreen() {
  const router = useRouter();
  const leave = useCloseSheet();
  const leaveThen = useCloseSheetThen();
  const workspace = useTasksWorkspace();
  const repositories = useRepositoryPick(workspace);
  const model = useModelPick(workspace?.id);
  const create = useCreateManager(workspace?.id);
  const making = useAsyncAction(() => ACT_UNREACHED_WORDS);
  const [name, setName] = useState("");
  const [picks, setPicks] = useState<readonly string[] | undefined>(undefined);
  const [runsOn, setRunsOn] = useState(CLOUD);
  const [face, setFace] = useState<ManagerFace | undefined>(undefined);
  const [facePicking, setFacePicking] = useState(false);

  const chosen = picks ?? (repositories.picked === undefined ? [] : [repositories.picked]);

  const choice = model.shown;
  const trimmed = name.trim();

  // Note that a Manager in no repository is made only on No repository picked, never on a default that names none, as the desktop's card makes it.
  const ready =
    trimmed !== "" && (picks !== undefined || chosen.length > 0) && choice !== undefined;

  // A change lets the last refusal go, since it spoke of what was picked before.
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

        // Note that the Manager's chat opens once the sheet has gone, on DMs' stack, where Managers are listed, in every window, as a press on its row there opens it; on an iPad its list then stands beside it.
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
              (repositories.read && repositories.options.length === 0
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
            {/* Note that No repository stands under the list however its read went, so a workspace with no GitHub, or one whose read failed, still makes a Manager. */}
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

/**
 * A Manager's Settings, named by the route's `agent`, as a sheet over its
 * chat, as the desktop's Settings… opens the same card in its edit look:
 * its name, saved on Done where it changed (the agent's Rename); its model
 * and effort, each changed at once as picked, as the agent's model sheet
 * changes them, a refusal saying why under them; and its repositories and
 * where it runs, standing as it was made and saying so, since neither
 * changes after, several repositories named by the checkout and a count
 * whose press lists them all. Its face, picked from the same faces the desktop's card offers,
 * changes at once as picked (`AGENTS_FACE`), as its model does, the ring
 * moving once the change lands and a refusal saying why under it. The
 * Manager is read as its chat reads it (`useShownAgentRead`): from the list,
 * or by its own id where the list holds no row of it, so it reads only while
 * a read of it runs, and says it could not be read, with Try again, once
 * every read ended without it.
 */
export function ManagerSettingsScreen() {
  const { agent: agentId = "" } = useLocalSearchParams<{ agent: string }>();
  const leave = useCloseSheet();
  const read = useShownAgentRead(agentId);
  const { standing, retry } = read;
  // Note that the sheet draws the Manager the chat handed it only while its own read is on its way, so it never reads over a chat that already drew it, and a Manager deleted or refused since shows the read's failure, not the hand; what it changes waits for that read (`settled`), each control dimmed until then.
  const handed = useHandedAgent(agentId);
  const agent = read.agent ?? (read.settled ? undefined : handed);
  const settled = read.agent !== undefined;
  const repositories = useAgentRepositories(agentId, agent?.repository);
  const actions = useAgentActions(agentId, undefined);
  // Note that the transcript is followed while Settings stands, so the model's choices move as the Manager's goal does.
  useAgentTranscript(agentId);
  const model = useAgentModelPick(agentId, agent);
  const [name, setName] = useState<string | undefined>(undefined);
  const [facePicking, setFacePicking] = useState(false);
  const named = agent === undefined ? "" : agentName(agent);
  const typed = (name ?? named).trim();

  const done = () => {
    // Note that the name is sent only where it changed and still holds words, as the desktop's Save sends only what changed.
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

/**
 * Every repository a Manager works in, named by the route's `agent`, on a page
 * pushed in its Settings sheet, its checkout first, one to a row led by its
 * owner's picture, as the desktop's chip lists them on its card; the page scrolls as a form does, and
 * says under them that they stand as the Manager was made.
 */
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
