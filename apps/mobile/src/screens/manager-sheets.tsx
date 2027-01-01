import { AGENT_BOUNDS, AGENT_KIND, type ListedAgent } from "@repo/features/agent-wire";
import { CLOUD_ENVIRONMENT_HEAD } from "@repo/features/cloud-environment-words";
import { FEATURE_FLAG } from "@repo/features/feature-flags";
import { IOS_TAB, iosAgentRoute, iosRouteOnTab } from "@repo/features/ios-app-links";
import type { ManagerFace } from "@repo/features/manager-face";
import {
  MANAGER_CONNECTIONS_WORDS,
  MANAGER_MEMBERS_WORDS,
  MANAGER_SHARING_WORDS,
  managerEveryoneWords,
  managerSharedToggled,
} from "@repo/features/manager-members-view";
import { MANAGER_USAGE_WORDS } from "@repo/features/manager-usage-view";
import { agentName, providerOf } from "@repo/features/model-label";
import type { ManagerProposal } from "@repo/features/setup-proposal-wire";
import { SHOWN_AGENT } from "@repo/features/shown-agent-read";
import { FOLLOWING_WORDS } from "@repo/features/task-followers-model";
import {
  ACT_UNREACHED_WORDS,
  FIELD_WORDS,
  loadingWords,
  readFailedWords,
} from "@repo/features/words";
import { isChiefOfStaff } from "@repo/features/workspace-managers-model";
import type { Workspace } from "@repo/features/workspace-wire";
import { PERMISSION_MODE_WORDS } from "@repo/settings";
import {
  Avatar,
  CHOICE_MARK,
  FailedReadRow,
  FOOTER_TONE,
  GLYPH,
  ListSection,
  LoadingRow,
  MARK_SIZE,
  ManagerFaceRow,
  MenuPickRow,
  MenuRow,
  type ModelOption,
  PickRows,
  PUSH_ROW_GOES,
  PushRow,
  ROW_GROUND,
  SCREEN_GROUND,
  Screen,
  SettingsForm,
  TRY_AGAIN_WORDS,
  useAsyncAction,
  useColors,
  useManagerFaceDraft,
  useMinute,
  ValueRow,
  WORDS_LOOK,
  WordsField,
  WorkspaceTile,
} from "@repo/ui-native";

import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { useToneMemory } from "../agents/emoji-tones.js";
import { FaceSheet } from "../agents/face-sheet.js";
import { useHandedAgent } from "../agents/handed-agent.js";
import { ManagerBackgroundSection } from "../agents/manager-background-section.js";
import { MANAGER_SETTINGS_FOCUS } from "../agents/manager-menu.js";
import {
  ModelPlanSection,
  menuModelOptions,
  useFreshKeys,
  useOpenPlansAndKeys,
} from "../agents/model-plan.js";
import { personalNameChange, personalNameOf } from "../agents/personal-name.js";
import { useRecentFaces } from "../agents/recent-faces.js";
import {
  useAgentInstructions,
  useAgentRepositories,
  useAgentTranscript,
  useShownAgentRead,
} from "../agents/use-agent.js";
import { useAgentActions } from "../agents/use-agent-actions.js";
import { useManagerMode } from "../agents/use-agent-mode.js";
import { useAgentModelPick } from "../agents/use-agent-model.js";
import { type ModelPaying, useStartPaying } from "../agents/use-agent-usage.js";
import { useManagerUsage } from "../agents/use-manager-usage.js";
import { useCreateManager } from "../agents/use-managers.js";
import { useCloseSheet } from "../close-sheet.js";
import { useFeatureFlag } from "../early-access.js";
import { useWorkspaces } from "../host/use-app-state.js";
import { type Proposed, useProposedManager } from "../inbox/proposal-edit-route.js";
import { useHeldMembers, useListedMembers, useMemberPictures } from "../member-pictures.js";
import { SheetBar } from "../sheet-bar.js";
import { useAgentRow } from "../tasks/task-windows.js";
import { useTasksWorkspace } from "../tasks/tasks-workspace.js";
import { CLOUD, runsOnOptions, runsOnPicked, useModelPick } from "../tasks/use-start.js";
import { useWorkspaceMark } from "../workspace-switcher.js";
import { ManagerSlackAppSection } from "./manager-slack-app-section.js";

const WORDS = {
  NEW_MANAGER: "New manager",
  SETTINGS: "Manager settings",
  TITLE: "Title",
  TITLE_PLACEHOLDER: "Release captain",
  PERSONAL_NAME: "Name",
  FACE: "Face",
  FACE_UNPICKED: "Picked for you",
  FACE_PICKED_FOR_YOU: "One no other Manager here wears is picked for you, unless you choose one.",
  REPOSITORIES: "Repositories",
  MACHINE: "Machine",
  MODEL: "Model",
  EFFORT: "Effort",
  CREATE: "Create",
  CREATING: "Creating",
  DONE: "Done",
  FIXED_AFTER_CREATE: "Fixed once the Manager is made.",
  CLOUD: "Cloud",
  INSTRUCTIONS: "Instructions",
  INSTRUCTIONS_LINE: "What it follows on every turn, from its next one on.",
  INSTRUCTIONS_PLACEHOLDER: "What it owns, how it works, who to ask…",
  PROPOSED_INSTRUCTIONS: "It starts with the instructions proposed for it.",
} as const;

const EVERYONE = "everyone";

const REPOSITORIES_ROUTE = "/manager-settings/repositories";

const FACE_ROUTE = "/manager-settings/face";

const SHARING_ROUTE = "/manager-settings/sharing";

const CONNECTIONS_ROUTE = "/manager-settings/connections";

const ENVIRONMENT_ROUTE = "/manager-settings/environment";

const REPOSITORIES_ROW_ID = "manager-repositories";

const TITLE_FIELD_ID = "manager-title";

const PERSONAL_NAME_FIELD_ID = "manager-personal-name";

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

function PersonalNameSection({
  words,
  onWords,
}: {
  readonly words: string;
  readonly onWords: (words: string) => void;
}) {
  const named = useFeatureFlag(FEATURE_FLAG.MANAGER_PERSONAL_NAME);

  if (!named) return null;

  return (
    <ListSection title={WORDS.PERSONAL_NAME}>
      <WordsField
        look={WORDS_LOOK.LINE}
        label={WORDS.PERSONAL_NAME}
        placeholder={FIELD_WORDS.OPTIONAL}
        words={words}
        onWords={onWords}
        maxLength={AGENT_BOUNDS.MAX_TITLE_CHARS}
        testId={PERSONAL_NAME_FIELD_ID}
      />
    </ListSection>
  );
}

function AccessSection({
  value,
  onChange,
  workspace,
}: {
  readonly value: readonly string[] | undefined;
  readonly onChange: (next: readonly string[] | undefined) => void;
  readonly workspace: Workspace;
}) {
  const members = useListedMembers(workspace.id);
  const held = useHeldMembers(workspace.id);
  const pictureOf = useMemberPictures(workspace.id);
  const markOf = useWorkspaceMark();
  const reader = members.filter(({ you }) => you).map(({ userId }) => userId);

  const pick = (id: string) => {
    if (id !== EVERYONE) onChange(managerSharedToggled(value, id));
    else onChange(value === undefined ? [] : undefined);
  };

  return (
    <ListSection title={MANAGER_SHARING_WORDS.ACCESS}>
      <PickRows
        options={[
          {
            id: EVERYONE,
            label: managerEveryoneWords(workspace.name),
            mark: <WorkspaceTile workspace={markOf(workspace)} size={MARK_SIZE.FACE} />,
          },
          ...members.map(({ userId, name, you }) => ({
            id: userId,
            label: name,
            hint: you ? FOLLOWING_WORDS.YOU : undefined,
            mark: (
              <Avatar name={name} id={userId} picture={pictureOf(userId)} size={MARK_SIZE.FACE} />
            ),
            disabled: you,
          })),
        ]}
        picked={value === undefined ? [EVERYONE] : [...reader, ...value]}
        onPick={pick}
      />
      {held.members !== undefined ? null : held.failed ? (
        <FailedReadRow
          label={MANAGER_MEMBERS_WORDS.UNREAD}
          act={TRY_AGAIN_WORDS}
          onPress={held.retry}
        />
      ) : (
        <LoadingRow words={MANAGER_MEMBERS_WORDS.READING} ground={ROW_GROUND.RAISED} />
      )}
    </ListSection>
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
  const workspaces = useWorkspaces();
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

  const [runsOn, setRunsOn] = useState(asked === undefined ? CLOUD : runsOnPicked(asked.runsOn));

  const model = useModelPick(
    workspace?.id,
    runsOn,
    asked === undefined ? undefined : { model: asked.model, effort: asked.effort },
  );

  const create = useCreateManager(workspace?.id, (agentId) =>
    router.push(iosRouteOnTab(iosAgentRoute(agentId), IOS_TAB.AGENTS)),
  );

  const making = useAsyncAction(() => ACT_UNREACHED_WORDS);
  const [name, setName] = useState(asked?.name ?? "");
  const [personalName, setPersonalName] = useState(asked?.personalName ?? "");
  const [face, setFace] = useState<ManagerFace | undefined>(asked?.face);
  const [facePicking, setFacePicking] = useState(false);
  const [privateTo, setPrivateTo] = useState<readonly string[] | undefined>(asked?.privateTo);

  const choice = model.shown;
  const connect = useOpenPlansAndKeys();

  const paying = useStartPaying(
    workspace?.id,
    choice === undefined ? undefined : providerOf(choice.model),
    model.device,
    AGENT_KIND.MANAGER,
  );

  useFreshKeys(true);

  const trimmed = name.trim();

  const ready = trimmed !== "" && choice !== undefined;

  const changed = () => making.clear();

  const make = () => {
    if (!ready || choice === undefined) return;

    void making.run(() =>
      create({
        name: trimmed,
        personalName: personalNameOf(personalName),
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
            title={WORDS.TITLE}
            footer={
              making.refusal ??
              (asked?.instructions === undefined ? undefined : WORDS.PROPOSED_INSTRUCTIONS)
            }
            footerTone={making.refusal === undefined ? undefined : FOOTER_TONE.FAILURE}
          >
            <WordsField
              look={WORDS_LOOK.LINE}
              placeholder={WORDS.TITLE_PLACEHOLDER}
              initialWords={asked?.name}
              onWords={(words) => {
                setName(words);
                changed();
              }}
              autoFocus={asked === undefined}
              testId={TITLE_FIELD_ID}
            />
          </ListSection>
          <PersonalNameSection
            words={personalName}
            onWords={(words) => {
              setPersonalName(words);
              changed();
            }}
          />
          <ListSection footer={face === undefined ? WORDS.FACE_PICKED_FOR_YOU : undefined}>
            <FaceRow face={face} onPress={() => setFacePicking(true)} />
          </ListSection>
          {workspace === undefined ? null : (
            <AccessSection
              value={privateTo}
              onChange={(next) => {
                setPrivateTo(next);
                changed();
              }}
              workspace={workspace}
            />
          )}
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
                <ModelMenuRow
                  models={model.models}
                  model={model.model}
                  paying={paying}
                  onModel={(picked) => {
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
          <ModelPlanSection paying={paying} models={model.models} onConnect={connect} />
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

function ModelMenuRow({
  models,
  model,
  paying,
  onModel,
  disabled = false,
}: {
  readonly models: readonly ModelOption[];
  readonly model: string | undefined;
  readonly paying: ModelPaying;
  readonly onModel: (model: string) => void;
  readonly disabled?: boolean | undefined;
}) {
  const now = useMinute();

  return (
    <MenuPickRow
      label={WORDS.MODEL}
      options={menuModelOptions(models, paying, now)}
      picked={model}
      onPick={onModel}
      disabled={disabled}
    />
  );
}

function UsageSection({
  agent,
  settled,
}: {
  readonly agent: ListedAgent;
  readonly settled: boolean;
}) {
  const usage = useManagerUsage(agent);

  return (
    <ListSection
      footer={usage.note ?? usage.line}
      footerTone={usage.note === undefined ? undefined : FOOTER_TONE.FAILURE}
    >
      {usage.canChange ? (
        <MenuPickRow
          key={usage.refusals}
          label={MANAGER_USAGE_WORDS.LABEL}
          options={usage.options}
          picked={usage.picked}
          onPick={usage.pick}
          disabled={!settled}
        />
      ) : (
        <ValueRow label={MANAGER_USAGE_WORDS.LABEL} value={usage.pickedLabel} />
      )}
    </ListSection>
  );
}

export function ManagerSettingsScreen() {
  const connect = useOpenPlansAndKeys();
  const { agent: agentId = "", focus } = useLocalSearchParams<{ agent: string; focus?: string }>();
  const toInstructions = focus === MANAGER_SETTINGS_FOCUS.INSTRUCTIONS;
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
  useFreshKeys(model.paying.own);
  const permissions = useManagerMode(agentId, agent);
  const instructions = useAgentInstructions(agentId);
  const [name, setName] = useState<string | undefined>(undefined);
  const [personalName, setPersonalName] = useState<string | undefined>(undefined);
  const [instructing, setInstructing] = useState<string | undefined>(undefined);
  const router = useRouter();
  const named = agent === undefined ? "" : agentName(agent);
  const typed = (name ?? named).trim();
  const kept = instructions.instructions;
  const instructed = instructing?.trim();

  const done = () => {
    actions.leaving();

    if (typed !== "" && typed !== named) actions.rename(typed);
    const renamed = personalNameChange(personalName, agent?.personalName);

    if (renamed !== undefined) actions.changePersonalName(renamed);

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
        <SettingsForm
          opensOn={
            toInstructions
              ? { row: INSTRUCTIONS_FIELD_ID, ready: agent !== undefined && kept !== undefined }
              : undefined
          }
        >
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
              <ListSection title={WORDS.TITLE}>
                <WordsField
                  look={WORDS_LOOK.LINE}
                  placeholder={WORDS.TITLE_PLACEHOLDER}
                  initialWords={named}
                  words={name}
                  onWords={setName}
                  testId={TITLE_FIELD_ID}
                />
              </ListSection>
              <PersonalNameSection
                words={personalName ?? agent.personalName ?? ""}
                onWords={setPersonalName}
              />
              <ListSection footer={actions.note} footerTone={FOOTER_TONE.FAILURE}>
                <FaceRow
                  face={agent.face}
                  onPress={() => router.push({ pathname: FACE_ROUTE, params: { agent: agentId } })}
                  disabled={!settled}
                />
              </ListSection>
              <ManagerBackgroundSection agent={agent} settled={settled} />
              <ListSection title={WORDS.MODEL} footer={model.note} footerTone={FOOTER_TONE.FAILURE}>
                <ModelMenuRow
                  models={model.models}
                  model={model.model}
                  paying={model.paying}
                  onModel={model.pickModel}
                  disabled={!settled || model.loading}
                />
                <MenuPickRow
                  label={WORDS.EFFORT}
                  options={model.efforts}
                  picked={model.effort}
                  onPick={model.pickEffort}
                  disabled={!settled || model.loading}
                />
              </ListSection>
              <ModelPlanSection paying={model.paying} models={model.models} onConnect={connect} />
              {permissions === undefined ? null : (
                <ListSection footer={permissions.note} footerTone={FOOTER_TONE.FAILURE}>
                  <MenuPickRow
                    key={permissions.refusals}
                    label={PERMISSION_MODE_WORDS.GROUP}
                    options={permissions.modes}
                    picked={permissions.mode}
                    onPick={permissions.choose}
                    disabled={!settled}
                  />
                </ListSection>
              )}
              <UsageSection agent={agent} settled={settled} />
              <ListSection title={WORDS.INSTRUCTIONS} footer={WORDS.INSTRUCTIONS_LINE}>
                {kept !== undefined ? (
                  <WordsField
                    placeholder={WORDS.INSTRUCTIONS_PLACEHOLDER}
                    label={WORDS.INSTRUCTIONS}
                    initialWords={kept}
                    words={instructing}
                    onWords={setInstructing}
                    maxLength={AGENT_BOUNDS.MAX_INSTRUCTIONS_CHARS}
                    autoFocus={toInstructions}
                    rowId={INSTRUCTIONS_FIELD_ID}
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
                {repositories.failed ? (
                  <FailedReadRow
                    label={readFailedWords("the repositories")}
                    act={TRY_AGAIN_WORDS}
                    onPress={repositories.retry}
                  />
                ) : (
                  <RepositoriesRow agentId={agentId} repositories={repositories.repositories} />
                )}
                <ValueRow label={WORDS.MACHINE} value={agent.mac?.name ?? WORDS.CLOUD} />
              </ListSection>
              {agent.workspaceId === undefined ? null : (
                <ManagerSlackAppSection workspaceId={agent.workspaceId} agentId={agent.id} />
              )}
              {isChiefOfStaff(agent) ? null : (
                <ListSection>
                  <PushRow
                    label={MANAGER_SHARING_WORDS.HEAD}
                    symbol={GLYPH.PEOPLE}
                    goes={PUSH_ROW_GOES.PAGE}
                    onPress={() =>
                      router.push({ pathname: SHARING_ROUTE, params: { agent: agentId } })
                    }
                  />
                  <PushRow
                    label={MANAGER_CONNECTIONS_WORDS.HEAD}
                    symbol={GLYPH.PLUG}
                    goes={PUSH_ROW_GOES.PAGE}
                    onPress={() =>
                      router.push({ pathname: CONNECTIONS_ROUTE, params: { agent: agentId } })
                    }
                  />
                  <PushRow
                    label={CLOUD_ENVIRONMENT_HEAD.PAGE}
                    symbol={GLYPH.ENVIRONMENT}
                    goes={PUSH_ROW_GOES.PAGE}
                    onPress={() =>
                      router.push({ pathname: ENVIRONMENT_ROUTE, params: { agent: agentId } })
                    }
                  />
                </ListSection>
              )}
            </>
          )}
        </SettingsForm>
      </Screen>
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
  const toneMemory = useToneMemory();

  const draft = useManagerFaceDraft({
    face: agent?.face,
    recent,
    toneMemory,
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
          disabled: agent === undefined,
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
  const { repositories } = useAgentRepositories(agentId, agent?.repository);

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
