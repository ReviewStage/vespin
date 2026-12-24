import { AGENT_BOUNDS, type ListedAgent } from "@repo/features/agent-wire";
import { CLOUD_ENVIRONMENT_HEAD } from "@repo/features/cloud-environment-words";
import { IOS_TAB, iosAgentRoute, iosRouteOnTab } from "@repo/features/ios-app-links";
import type { ManagerFace } from "@repo/features/manager-face";
import {
  MANAGER_CONNECTIONS_WORDS,
  MANAGER_MEMBER_FAILURE,
  MANAGER_MEMBERS_WORDS,
  MANAGER_VISIBILITY_WORDS,
  managerMadePrivateLine,
  managerNotMadePrivateNote,
} from "@repo/features/manager-members-view";
import { agentName } from "@repo/features/model-label";
import type { ManagerProposal } from "@repo/features/setup-proposal-wire";
import { SHOWN_AGENT } from "@repo/features/shown-agent-read";
import { FOLLOWING_WORDS } from "@repo/features/task-followers-model";
import { NO_REPOSITORY } from "@repo/features/task-list-model";
import { ACT_UNREACHED_WORDS, loadingWords, readFailedWords } from "@repo/features/words";
import { isChiefOfStaff } from "@repo/features/workspace-managers-model";
import { managesWorkspace } from "@repo/features/workspace-role";
import type { Workspace } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import { selectWorkspaces } from "@repo/host/app-state-reads";
import {
  ActionRow,
  Avatar,
  BUZZ,
  CHOICE_MARK,
  ConfirmAsk,
  FailedReadRow,
  FOOTER_TONE,
  GLYPH,
  ListSection,
  LoadingRow,
  MARK_SIZE,
  ManagerFaceRow,
  MenuPickRow,
  MenuRow,
  PickRows,
  PUSH_ROW_GOES,
  PushRow,
  SCREEN_GROUND,
  Screen,
  SettingsForm,
  TRY_AGAIN_WORDS,
  useAsyncAction,
  useColors,
  useManagerFaceDraft,
  ValueRow,
  WORDS_LOOK,
  WordsField,
} from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { type ReactNode, useEffect, useState } from "react";
import { FaceSheet } from "../agents/face-ask.js";
import { useHandedAgent } from "../agents/handed-agent.js";
import { useRecentFaces } from "../agents/recent-faces.js";
import {
  useAgentInstructions,
  useAgentRepositories,
  useAgentTranscript,
  useShownAgentRead,
} from "../agents/use-agent.js";
import { useAgentActions } from "../agents/use-agent-actions.js";
import { useAgentModelPick } from "../agents/use-agent-model.js";
import { useManagerMembers } from "../agents/use-manager-members.js";
import { useCreateManager } from "../agents/use-managers.js";
import { useCloseSheet } from "../close-sheet.js";
import { appStateQuery } from "../host/app-state-query.js";
import { useHostActs } from "../host/host-provider.js";
import { type Proposed, useProposedManager } from "../inbox/proposal-edit-route.js";
import { useHeldMembers, useListedMembers, useMemberPictures } from "../member-pictures.js";
import { heldNote } from "../refusal-place.js";
import { SETTINGS_ROUTE } from "../settings-button.js";
import { SheetBar } from "../sheet-bar.js";
import { useAgentRow } from "../tasks/task-windows.js";
import { useTasksWorkspace } from "../tasks/tasks-workspace.js";
import {
  CLOUD,
  runsOnOptions,
  runsOnPicked,
  useModelPick,
  useRepositoryPick,
} from "../tasks/use-start.js";
import { useWrite } from "../use-write.js";
import { ManagerSlackAppSection } from "./manager-slack-app-section.js";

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
  FIXED_AFTER_CREATE: "Fixed once the Manager is made.",
  NO_REPOSITORIES: "This workspace reaches no repositories yet.",
  ASK_FOR_GITHUB:
    "This workspace reaches no repositories yet. Ask an owner or admin to connect GitHub or give it access to a repository.",
  SET_UP_GITHUB: "Set up GitHub",
  CLOUD: "Cloud",
  INSTRUCTIONS: "Instructions",
  INSTRUCTIONS_LINE: "What it follows on every turn, from its next one on.",
  INSTRUCTIONS_PLACEHOLDER: "What it owns, how it works, who to ask…",
  PROPOSED_INSTRUCTIONS: "It starts with the instructions proposed for it.",
} as const;

const VISIBILITY = { PUBLIC: "public", PRIVATE: "private" } as const;

const VISIBILITY_OPTIONS = [
  { id: VISIBILITY.PUBLIC, label: MANAGER_VISIBILITY_WORDS.PUBLIC },
  { id: VISIBILITY.PRIVATE, label: MANAGER_VISIBILITY_WORDS.PRIVATE, symbol: GLYPH.PRIVATE },
] as const;

const NO_REPOSITORY_ID = "no-repository";
const NO_REPOSITORY_OPTION = { id: NO_REPOSITORY_ID, label: NO_REPOSITORY } as const;

const REPOSITORIES_ROUTE = "/manager-settings/repositories";

const FACE_ROUTE = "/manager-settings/face";

const MEMBERS_ROUTE = "/manager-settings/members";

const CONNECTIONS_ROUTE = "/manager-settings/connections";

const ENVIRONMENT_ROUTE = "/manager-settings/environment";

const REPOSITORIES_ROW_ID = "manager-repositories";

const NAME_FIELD_ID = "manager-name";

const INSTRUCTIONS_FIELD_ID = "manager-instructions";

export function PushedBar({
  title,
  act,
}: {
  readonly title: string;
  readonly act?:
    | {
        readonly words: string;
        readonly disabled: boolean;
        readonly onPress: () => void;
      }
    | undefined;
}) {
  const colors = useColors();

  return (
    <>
      <Stack.Screen options={{ title }} />
      {act === undefined ? null : (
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
      )}
    </>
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

function VisibilitySections({
  value,
  onChange,
  workspaceId,
}: {
  readonly value: readonly string[] | undefined;
  readonly onChange: (next: readonly string[] | undefined) => void;
  readonly workspaceId: string | undefined;
}) {
  const members = useListedMembers(workspaceId);
  const held = useHeldMembers(workspaceId);
  const pictureOf = useMemberPictures(workspaceId);
  const reader = members.filter(({ you }) => you).map(({ userId }) => userId);

  return (
    <>
      <ListSection>
        <MenuPickRow
          label={MANAGER_VISIBILITY_WORDS.LABEL}
          options={VISIBILITY_OPTIONS}
          picked={value === undefined ? VISIBILITY.PUBLIC : VISIBILITY.PRIVATE}
          onPick={(picked) => onChange(picked === VISIBILITY.PRIVATE ? (value ?? []) : undefined)}
        />
      </ListSection>
      {value === undefined ? null : (
        <ListSection title={MANAGER_MEMBERS_WORDS.HEAD}>
          {held.members !== undefined ? (
            <PickRows
              options={members.map(({ userId, name, you }) => ({
                id: userId,
                label: name,
                hint: you ? FOLLOWING_WORDS.YOU : undefined,
                mark: (
                  <Avatar
                    name={name}
                    id={userId}
                    picture={pictureOf(userId)}
                    size={MARK_SIZE.FACE}
                  />
                ),
                disabled: you,
              }))}
              picked={[...reader, ...value]}
              onPick={(userId) =>
                onChange(
                  value.includes(userId)
                    ? value.filter((each) => each !== userId)
                    : [...value, userId],
                )
              }
            />
          ) : held.failed ? (
            <FailedReadRow
              label={MANAGER_MEMBERS_WORDS.UNREAD}
              act={TRY_AGAIN_WORDS}
              onPress={held.retry}
            />
          ) : (
            <LoadingRow words={MANAGER_MEMBERS_WORDS.READING} />
          )}
        </ListSection>
      )}
    </>
  );
}

export function NewManagerScreen() {
  const { proposal } = useLocalSearchParams<{ proposal?: string }>();
  const workspace = useTasksWorkspace();

  return proposal === undefined ? (
    <NewManagerForm key={workspace?.id} workspace={workspace} />
  ) : (
    <ProposedNewManager proposal={proposal} />
  );
}

function ProposedNewManager({ proposal }: { readonly proposal: string }) {
  const proposed = useProposedManager(proposal);
  const leave = useCloseSheet();
  const { data: workspaces = [] } = useQuery({ ...appStateQuery, select: selectWorkspaces });
  const workspace = workspaces.find((each) => each.id === proposed?.workspaceId);

  if (proposed === undefined || workspace === undefined) {
    return (
      <>
        <SheetBar
          title={WORDS.NEW_MANAGER}
          act={{ words: WORDS.CREATE, disabled: true, onPress: leave }}
          onCancel={leave}
        />
        <Screen>
          <SettingsForm>
            <ListSection>
              <LoadingRow words={loadingWords("the proposal")} />
            </ListSection>
          </SettingsForm>
        </Screen>
      </>
    );
  }

  return <NewManagerForm key={proposed.subject} workspace={workspace} proposed={proposed} />;
}

function NewManagerForm({
  workspace,
  proposed,
}: {
  readonly workspace: Workspace | undefined;
  readonly proposed?: Proposed<ManagerProposal> | undefined;
}) {
  const asked = proposed?.request;
  const router = useRouter();
  const leave = useCloseSheet();
  const repositories = useRepositoryPick(workspace);
  const manages = workspace !== undefined && managesWorkspace(workspace);

  const model = useModelPick(
    workspace?.id,
    asked === undefined ? undefined : { model: asked.model, effort: asked.effort },
  );

  const create = useCreateManager(workspace?.id, (agentId) =>
    router.push(iosRouteOnTab(iosAgentRoute(agentId), IOS_TAB.AGENTS)),
  );

  const making = useAsyncAction(() => ACT_UNREACHED_WORDS);
  const [name, setName] = useState(asked?.name ?? "");
  const [picks, setPicks] = useState(asked === undefined ? undefined : (asked.repositories ?? []));
  const [runsOn, setRunsOn] = useState(asked === undefined ? CLOUD : runsOnPicked(asked.runsOn));
  const [face, setFace] = useState<ManagerFace | undefined>(asked?.face);
  const [facePicking, setFacePicking] = useState(false);
  const [privateTo, setPrivateTo] = useState<readonly string[] | undefined>(asked?.privateTo);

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
      create({
        name: trimmed,
        repositories: chosen,
        runsOn,
        choice,
        face,
        instructions: asked?.instructions,
        proposal: proposed?.subject,
        privateTo,
      }).then((made) => {
        if ("refused" in made) return made.refused;

        leave();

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
          <ListSection
            title={WORDS.NAME}
            footer={
              making.refusal ??
              (asked?.instructions === undefined ? undefined : WORDS.PROPOSED_INSTRUCTIONS)
            }
            footerTone={making.refusal === undefined ? undefined : FOOTER_TONE.FAILURE}
          >
            <WordsField
              look={WORDS_LOOK.LINE}
              placeholder={WORDS.NAME_PLACEHOLDER}
              initialWords={asked?.name}
              onWords={(words) => {
                setName(words);
                changed();
              }}
              autoFocus={asked === undefined}
              testId={NAME_FIELD_ID}
            />
          </ListSection>
          <ListSection footer={face === undefined ? WORDS.FACE_PICKED_FOR_YOU : undefined}>
            <FaceRow face={face} onPress={() => setFacePicking(true)} />
          </ListSection>
          <VisibilitySections
            value={privateTo}
            onChange={(next) => {
              setPrivateTo(next);
              changed();
            }}
            workspaceId={workspace?.id}
          />
          <ListSection
            title={WORDS.REPOSITORIES}
            footer={
              repositories.failed ??
              (repositories.live && repositories.options.length === 0
                ? manages
                  ? WORDS.NO_REPOSITORIES
                  : WORDS.ASK_FOR_GITHUB
                : WORDS.REPOSITORIES_HINT)
            }
            footerTone={repositories.failed === undefined ? undefined : FOOTER_TONE.FAILURE}
          >
            {repositories.read || repositories.options.length > 0 ? null : repositories.failed ===
              undefined ? (
              <LoadingRow words={loadingWords("the repositories")} />
            ) : (
              <FailedReadRow
                label={repositories.failed}
                act={TRY_AGAIN_WORDS}
                onPress={repositories.retry}
              />
            )}
            {manages && repositories.live && repositories.options.length === 0 ? (
              <PushRow
                label={WORDS.SET_UP_GITHUB}
                goes={PUSH_ROW_GOES.PAGE}
                onPress={() => router.push(SETTINGS_ROUTE.GITHUB)}
              />
            ) : null}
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
              <LoadingRow words={loadingWords("your default model")} />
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

interface MakePrivate {
  readonly section: ReactNode;
  readonly ask: ReactNode;
}

function useMakePrivate(agent: ListedAgent | undefined): MakePrivate | undefined {
  const acts = useHostActs();
  const { members, people, readerId } = useManagerMembers(agent?.id ?? "");
  const [asking, setAsking] = useState(false);
  const [made, setMade] = useState(false);

  const [note, setNote] = useState<string | undefined>(undefined);
  const [heldOwnNote] = useState(() => heldNote(setNote));
  useEffect(() => {
    heldOwnNote.hold();

    return heldOwnNote.letGo;
  }, [heldOwnNote]);

  const write = useWrite();
  const making = useAsyncAction(() => ACT_UNREACHED_WORDS);

  if (
    agent === undefined ||
    made ||
    agent.isPrivate === true ||
    isChiefOfStaff(agent) ||
    members === undefined ||
    people === undefined
  )
    return undefined;

  const others = members
    .filter(({ userId }) => userId !== readerId)
    .map(
      ({ userId }) =>
        people.find((person) => person.userId === userId)?.name ?? MANAGER_MEMBERS_WORDS.MEMBER,
    );

  const make = () => {
    void making.run(() => {
      setNote(undefined);

      return write(() => acts[ACT_KIND.AGENTS_MAKE_PRIVATE]({ agentId: agent.id }), {
        refused: (answer) =>
          "failure" in answer ? managerNotMadePrivateNote(answer.failure) : undefined,
        unanswered: managerNotMadePrivateNote(MANAGER_MEMBER_FAILURE.UNANSWERED),
        went: BUZZ.SUCCESS,
        done: () => setMade(true),
        inPlace: heldOwnNote.inPlace,
      }).then(() => undefined);
    });
  };

  return {
    section: (
      <ListSection footer={note} footerTone={FOOTER_TONE.FAILURE}>
        <ValueRow label={MANAGER_VISIBILITY_WORDS.LABEL} value={MANAGER_VISIBILITY_WORDS.PUBLIC} />
        <ActionRow
          label={making.running ? MANAGER_VISIBILITY_WORDS.MAKING : MANAGER_VISIBILITY_WORDS.MAKE}
          disabled={making.running}
          onPress={() => setAsking(true)}
        />
      </ListSection>
    ),
    ask: (
      <ConfirmAsk
        title={`Make ${agentName(agent)} private?`}
        message={managerMadePrivateLine(others)}
        act={MANAGER_VISIBILITY_WORDS.MAKE}
        destructive
        presented={asking}
        onDismiss={() => setAsking(false)}
        onAct={make}
      />
    ),
  };
}

export function ManagerSettingsScreen() {
  const { agent: agentId = "" } = useLocalSearchParams<{ agent: string }>();
  const leave = useCloseSheet();
  const read = useShownAgentRead(agentId);
  const { standing, retry } = read;
  const handed = useHandedAgent(agentId);
  const agent = read.agent ?? (read.settled ? undefined : handed);
  const settled = read.agent !== undefined;
  const makePrivate = useMakePrivate(read.agent);
  const repositories = useAgentRepositories(agentId, agent?.repository);
  const actions = useAgentActions(agentId, undefined);
  useAgentTranscript(agentId);
  const model = useAgentModelPick(agentId, agent);
  const instructions = useAgentInstructions(agentId);
  const [name, setName] = useState<string | undefined>(undefined);
  const [instructing, setInstructing] = useState<string | undefined>(undefined);
  const router = useRouter();
  const named = agent === undefined ? "" : agentName(agent);
  const typed = (name ?? named).trim();
  const kept = instructions.instructions;
  const instructed = instructing?.trim();

  const done = () => {
    actions.leaving();

    if (typed !== "" && typed !== named) actions.rename(typed);

    if (kept !== undefined && instructed !== undefined && instructed !== kept.trim()) {
      actions.changeInstructions(instructed);
    }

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
                <LoadingRow words={loadingWords("the Manager")} />
              )}
            </ListSection>
          ) : (
            <>
              <ListSection title={WORDS.NAME}>
                <WordsField
                  look={WORDS_LOOK.LINE}
                  placeholder={WORDS.NAME_PLACEHOLDER}
                  initialWords={named}
                  words={name}
                  onWords={setName}
                  testId={NAME_FIELD_ID}
                />
              </ListSection>
              <ListSection footer={actions.note} footerTone={FOOTER_TONE.FAILURE}>
                <FaceRow
                  face={agent.face}
                  onPress={() => router.push({ pathname: FACE_ROUTE, params: { agent: agentId } })}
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
              <ListSection title={WORDS.INSTRUCTIONS} footer={WORDS.INSTRUCTIONS_LINE}>
                {kept !== undefined ? (
                  <WordsField
                    placeholder={WORDS.INSTRUCTIONS_PLACEHOLDER}
                    label={WORDS.INSTRUCTIONS}
                    initialWords={kept}
                    words={instructing}
                    onWords={setInstructing}
                    maxLength={AGENT_BOUNDS.MAX_INSTRUCTIONS_CHARS}
                    testId={INSTRUCTIONS_FIELD_ID}
                  />
                ) : instructions.failed ? (
                  <FailedReadRow
                    label={readFailedWords("the instructions")}
                    act={TRY_AGAIN_WORDS}
                    onPress={instructions.retry}
                  />
                ) : (
                  <LoadingRow words={loadingWords("the instructions")} />
                )}
              </ListSection>
              <ListSection footer={WORDS.FIXED_AFTER_CREATE}>
                <RepositoriesRow agentId={agentId} repositories={repositories} />
                <ValueRow label={WORDS.MACHINE} value={agent.mac?.name ?? WORDS.CLOUD} />
              </ListSection>
              {makePrivate?.section}
              {agent.workspaceId === undefined || isChiefOfStaff(agent) ? null : (
                <ManagerSlackAppSection workspaceId={agent.workspaceId} agentId={agent.id} />
              )}
              {isChiefOfStaff(agent) ? null : (
                <ListSection>
                  {agent.isPrivate === true ? (
                    <PushRow
                      label={MANAGER_MEMBERS_WORDS.HEAD}
                      symbol={GLYPH.PEOPLE}
                      goes={PUSH_ROW_GOES.PAGE}
                      onPress={() =>
                        router.push({ pathname: MEMBERS_ROUTE, params: { agent: agentId } })
                      }
                    />
                  ) : null}
                  <PushRow
                    label={MANAGER_CONNECTIONS_WORDS.HEAD}
                    symbol={GLYPH.PLUG}
                    goes={PUSH_ROW_GOES.PAGE}
                    onPress={() =>
                      router.push({ pathname: CONNECTIONS_ROUTE, params: { agent: agentId } })
                    }
                  />
                  {agent.isPrivate === true ? (
                    <PushRow
                      label={CLOUD_ENVIRONMENT_HEAD.PAGE}
                      symbol={GLYPH.ENVIRONMENT}
                      goes={PUSH_ROW_GOES.PAGE}
                      onPress={() =>
                        router.push({ pathname: ENVIRONMENT_ROUTE, params: { agent: agentId } })
                      }
                    />
                  ) : null}
                </ListSection>
              )}
            </>
          )}
        </SettingsForm>
      </Screen>
      {makePrivate?.ask}
    </>
  );
}

export function ManagerFaceScreen() {
  const { agent: agentId = "" } = useLocalSearchParams<{ agent: string }>();
  const router = useRouter();
  const read = useShownAgentRead(agentId);
  const handed = useHandedAgent(agentId);
  const agent = read.agent ?? (read.settled ? undefined : handed);
  const actions = useAgentActions(agentId, undefined);
  const { recent, keep } = useRecentFaces();

  const draft = useManagerFaceDraft({
    face: agent?.face,
    recent,
    presented: agent !== undefined,
    onDismiss: () => router.back(),
    onPick: (picked) => {
      keep(picked);
      actions.leaving();
      actions.changeFace(picked);
    },
  });

  return (
    <>
      <PushedBar
        title={draft.title}
        act={{
          words: WORDS.DONE,
          disabled: agent === undefined || !draft.canSave,
          onPress: draft.save,
        }}
      />
      <Screen ground={SCREEN_GROUND.GROUPED}>{draft.body}</Screen>
    </>
  );
}

export function ManagerRepositoriesScreen() {
  const { agent: agentId = "" } = useLocalSearchParams<{ agent: string }>();
  const agent = useAgentRow(agentId);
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
