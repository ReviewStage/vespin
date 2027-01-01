import { signedInAccountId } from "@repo/credentials/snapshot";
import {
  AGENT_BOUNDS,
  AGENT_CREDENTIAL_SOURCE,
  type AgentCredentialSource,
} from "@repo/features/agent-wire";
import { DEFAULT_AUTOMATIONS_ORDER } from "@repo/features/automation-list-model";
import { READING_AUTOMATIONS } from "@repo/features/automation-words";
import { ENTITY_KIND } from "@repo/features/entity-kind";
import type { FailureFacts } from "@repo/features/failure-facts";
import { FEATURE_FLAG } from "@repo/features/feature-flags";
import { MANAGER_FACE_FAILED, type ManagerFace } from "@repo/features/manager-face";
import { MANAGER_USAGE_WORDS, managerUsage } from "@repo/features/manager-usage-view";
import { MEMORY_SCOPE } from "@repo/features/memory-settings-words";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { loadingWords } from "@repo/features/words";
import { ACT_KIND } from "@repo/host/acts";
import { PERMISSION_MODE_HINT, PERMISSION_MODE_LABEL } from "@repo/settings";
import {
  ANNOUNCE,
  BUTTON_VARIANT,
  Button,
  CHIP_LOOK,
  CHIP_WIDTH,
  CHOICE_BAR_LOOK,
  ChoiceBar,
  EditActions,
  EmptyState,
  ErrorLine,
  ErrorState,
  GAP,
  Inline,
  JUSTIFY,
  RenamableName,
  SavedTick,
  SETTINGS_SECTION_FRAME,
  SettingsRow,
  SettingsSection,
  Spinner,
  Stack,
  TEXT_ELEMENT,
  TEXT_VARIANT,
  Text,
  TextField,
} from "@repo/ui";
import { GLYPH, PlusIcon } from "@repo/ui/icons";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import { useInlineRename } from "@repo/ui/use-inline-rename";
import { useMutation } from "@tanstack/react-query";
import { Store, useSelector } from "@tanstack/react-store";
import { type ReactNode, useRef, useState } from "react";
import type { ActVariables, AgentActAnswer } from "../act.js";
import { actMutation } from "../act-mutations.js";
import { useAutomationsOpen } from "../automations-route.js";
import { EntityGlyph } from "../entities/entity-glyph.js";
import { readFailedShown, refusedShown, unreadShown } from "../failure-report.js";
import { useFeatureFlag } from "../feature-flags.js";
import { PromptEditor } from "../prompt-editor.js";
import { renameWrite } from "../rename-write.js";
import { ManagerSlackAppRow } from "../settings/manager-slack-app-row.js";
import { replayMaskedError } from "../settings/marks.js";
import { MemorySection } from "../settings/memory-page.js";
import { SelectRow } from "../settings/select-row.js";
import { usePhoneRoom } from "../stage-room.js";
import { MODE_GLYPH, MODE_GROUP } from "../tasks/agent-approvals.js";
import { type AgentBox, useAgentBox } from "../tasks/agent-box.js";
import { RENAME_FAILED } from "../tasks/agent-model.js";
import { AgentModelChip } from "../tasks/agent-model-chip.js";
import { AUTOMATIONS_PAGE, type AutomationsPlace } from "../tasks/automations-place.js";
import type { AgentsControl } from "../tasks/use-agents.js";
import { selectAccount, selectWorkspaces, useAppStateSlice } from "../use-app-state.js";
import { AutomationRows } from "./automations-page.js";
import { ManagerBackgroundRow } from "./manager-background-row.js";
import { ManagerConnectionsSection } from "./manager-connections-section.js";
import { RecentManagerFaceWell } from "./manager-face-recent.js";
import type {
  ManagerSettingsActs,
  ManagerSettingsBodyProps,
  ManagerSettingsDoors,
  ManagerSettingsSubject,
} from "./manager-settings-dialog.js";
import { MANAGER_SETTINGS, MANAGER_SETTINGS_SECTION } from "./manager-settings-section.js";
import { ManagerSharingSection } from "./manager-sharing-section.js";
import { ManagerUsageSection } from "./manager-usage-section.js";
import { ManagerVariablesSection } from "./manager-variables-section.js";
import { useManagerAutomations } from "./use-automations.js";

const WORDS = {
  MANAGER_NAME: "Manager name",
  TITLE: "Title",
  NAME: "Name",
  ADD_NAME: "Add name",
  NAME_FAILED: "The name was not saved.",
  MACHINE: "Machine",
  MODEL: "Model",
  INSTRUCTIONS: "Instructions",
  INSTRUCTIONS_LINE: "What it follows on every turn, from its next one on.",
  INSTRUCTIONS_PLACEHOLDER: "What it owns, how it works, who to ask…",
  INSTRUCTIONS_FAILED: "The instructions were not saved.",
  INSTRUCTIONS_UNCONFIRMED: "Couldn't load the latest instructions, so these can't be edited yet.",
  INSTRUCTIONS_UNREAD: "Couldn't load the instructions.",
  CANCEL: "Cancel",
  ARCHIVE: "Archive",
  ARCHIVE_LINE: "It stops and leaves the sidebar. Unarchive brings it back.",
  READING: "Loading",
  UNARCHIVE: "Unarchive",
  UNARCHIVE_LINE: "It comes back to the sidebar.",
  DELETE: "Delete",
  DELETE_ROW: "Permanently delete",
  DELETE_LINE: "It and its conversation go for good.",
  AIMED: "Sent to this manager",
  AIMED_CAPTION: "Every run of these is sent to it as a message, whoever made them.",
  ADD_AUTOMATION: "Add automation",
  NO_AUTOMATIONS: "No automations send it work yet.",
  AUTOMATIONS_UNREAD: "Couldn't load the automations.",
  MANAGER_UNREAD: "Couldn't load this manager.",
} as const;

type SettingsManager = ManagerSettingsSubject & {
  readonly workspaceId: string | undefined;
  readonly readPrivate: boolean | undefined;
  readonly instructions: string | undefined;
  readonly instructionsKept: boolean;
  readonly instructionsUnread:
    | { readonly cause: FailureFacts | undefined; readonly retry: () => void }
    | undefined;
  readonly instructionsUnconfirmed:
    | { readonly cause: FailureFacts | undefined; readonly retry: () => void }
    | undefined;
};

function renamedTo(typed: string | undefined, standing: string): string | undefined {
  const name = typed?.trim();

  return name === undefined || name === "" || name === standing ? undefined : name;
}

type ManagerChange = ActVariables<typeof ACT_KIND.AGENTS_MANAGER_CHANGE>;

const PERSONAL_NAME_TERMS = {
  ask: (agentId: string, name: string): ManagerChange => ({
    agentId,
    personalName: name === "" ? null : name,
  }),
  asked: (change: ManagerChange) => ({
    subjectId: change.agentId,
    name: "personalName" in change ? (change.personalName ?? "") : "",
  }),
  refused: (answer: AgentActAnswer) => "failure" in answer,
};

const PROFILE_NAME = "flex w-full justify-center px-ui-32";

const PROFILE_REST = "flex min-w-0 max-w-full border border-solid border-transparent py-ui-4";

const PROFILE_FIELD =
  "w-full max-w-profile-name rounded-control border border-solid border-border-selected px-ui-12 py-ui-4 [&_input]:text-center";

const PROFILE_PENCIL =
  "absolute start-full top-1/2 ms-ui-8 flex -translate-y-1/2 text-muted-foreground [&_svg]:size-control-icon";

function ManagerProfile({
  agent,
  agents,
  personalNames,
}: {
  agent: SettingsManager;
  agents: Pick<AgentsControl, "rename" | "onFace">;
  personalNames: boolean;
}): React.JSX.Element {
  const name = (personalNames ? agent.personalName : agent.title) ?? "";
  const titling = useMutation(agents.rename.options);
  const naming = useMutation(actMutation(ACT_KIND.AGENTS_MANAGER_CHANGE));

  const rename = useInlineRename(
    agent.id,
    personalNames ? renameWrite(naming, PERSONAL_NAME_TERMS) : renameWrite(titling, agents.rename),
  );

  const shown = rename.asked ?? name;
  const [picking, setPicking] = useState(false);
  const [faceRefused, setFaceRefused] = useState(false);

  const pick = (face: ManagerFace) => {
    setFaceRefused(false);
    void agents.onFace(agent.id, face).then((answer) => setFaceRefused("failure" in answer));
  };

  const renameFailed = personalNames ? WORDS.NAME_FAILED : RENAME_FAILED;
  const refusal = rename.refused ? renameFailed : faceRefused ? MANAGER_FACE_FAILED : undefined;

  return (
    <div className="flex flex-col items-center gap-ui-8">
      <RecentManagerFaceWell
        face={agent.face}
        open={picking}
        onOpenChange={setPicking}
        onChange={pick}
      />
      <Text variant={TEXT_VARIANT.TITLE} as={TEXT_ELEMENT.DIV} className={PROFILE_NAME}>
        <ReplayPrivate>
          <div className={rename.editing ? PROFILE_FIELD : PROFILE_REST}>
            <RenamableName
              value={shown}
              label={personalNames ? WORDS.NAME : WORDS.MANAGER_NAME}
              clearable={personalNames}
              editing={rename.editing}
              maxLength={AGENT_BOUNDS.MAX_TITLE_CHARS}
              onBegin={rename.begin}
              onEnd={({ value }) => rename.end(personalNames ? value : renamedTo(value, name))}
            >
              <span className="relative min-w-0 break-words text-center">
                {personalNames && shown === "" ? (
                  <span className="text-muted-foreground">{WORDS.ADD_NAME}</span>
                ) : (
                  shown
                )}
                <span className={PROFILE_PENCIL} aria-hidden="true">
                  <GLYPH.RENAME />
                </span>
              </span>
            </RenamableName>
          </div>
        </ReplayPrivate>
      </Text>
      <ErrorLine
        level={ANNOUNCE.ALERT}
        error={replayMaskedError(
          refusedShown(refusal, FAILURE_SURFACE.MANAGER_SETTINGS, { agentId: agent.id }),
        )}
      />
    </div>
  );
}

function TitleRow({
  agent,
  agents,
}: {
  agent: SettingsManager;
  agents: Pick<AgentsControl, "rename">;
}): React.JSX.Element {
  const standing = agent.title ?? "";
  const { mutate } = useMutation(agents.rename.options);
  const [typed, setTyped] = useState<string | undefined>(undefined);
  const [saves, setSaves] = useState(0);
  const [refused, setRefused] = useState(false);
  const sending = useRef<string | undefined>(undefined);

  const type = (next: string | undefined) => {
    setTyped(next);
    setRefused(false);
  };

  const save = () => {
    if (typed === undefined) return;
    const next = renamedTo(typed, standing);

    if (next === undefined) {
      type(undefined);

      return;
    }

    if (next === sending.current) return;

    sending.current = next;
    setRefused(false);
    mutate(agents.rename.ask(agent.id, next), {
      onSettled: (answer, error) => {
        sending.current = undefined;

        if (answer === undefined || agents.rename.refused(answer)) {
          setRefused(true);
          agents.rename.onRefused?.(answer, error, { subjectId: agent.id, name: next });

          return;
        }

        setTyped((current) => (current?.trim() === next ? undefined : current));
        setSaves((count) => count + 1);
      },
    });
  };

  return (
    <SettingsRow
      label={WORDS.TITLE}
      adornment={<SavedTick saves={saves} />}
      error={refusedShown(refused ? RENAME_FAILED : undefined, FAILURE_SURFACE.MANAGER_SETTINGS, {
        agentId: agent.id,
      })}
    >
      {(control) => (
        <ReplayPrivate>
          <TextField
            label={WORDS.TITLE}
            describedBy={control["aria-describedby"]}
            invalid={control["aria-invalid"]}
            spellCheck={false}
            maxLength={AGENT_BOUNDS.MAX_TITLE_CHARS}
            value={typed ?? standing}
            onChange={type}
            onEnter={save}
            onBlur={save}
            onEscape={typed === undefined ? undefined : () => type(undefined)}
          />
        </ReplayPrivate>
      )}
    </SettingsRow>
  );
}

function UsageRow({
  agent,
  me,
  agents,
}: {
  agent: SettingsManager;
  me: string | undefined;
  agents: Pick<AgentsControl, "onCredentialSource">;
}): React.JSX.Element {
  const workspaces = useAppStateSlice(selectWorkspaces);
  const workspace = workspaces?.find((each) => each.id === agent.workspaceId);
  const [saves, setSaves] = useState(0);
  const [refused, setRefused] = useState(false);

  const { source, ownerLabel, ownerName, line, canChange } = managerUsage(agent, me, workspace);

  const choose = (next: AgentCredentialSource) => {
    if (!canChange || next === source) return;
    setRefused(false);
    void agents.onCredentialSource(agent.id, next).then((answer) => {
      if ("failure" in answer) setRefused(true);
      else setSaves((count) => count + 1);
    });
  };

  return (
    <SettingsRow
      label={MANAGER_USAGE_WORDS.LABEL}
      adornment={<SavedTick saves={saves} />}
      description={
        <>
          {line.before}
          {line.ownerName === undefined ? null : <ReplayPrivate>{line.ownerName}</ReplayPrivate>}
          {line.after}
        </>
      }
      error={refusedShown(
        refused ? MANAGER_USAGE_WORDS.FAILED : undefined,
        FAILURE_SURFACE.MANAGER_SETTINGS,
        { agentId: agent.id },
      )}
    >
      {() => (
        <ChoiceBar
          label={MANAGER_USAGE_WORDS.LABEL}
          items={[
            {
              value: AGENT_CREDENTIAL_SOURCE.OWNER,
              label: ownerLabel,
              replayMasked: ownerName !== undefined,
            },
            { value: AGENT_CREDENTIAL_SOURCE.WORKSPACE, label: MANAGER_USAGE_WORDS.WORKSPACE },
          ]}
          value={source}
          look={CHOICE_BAR_LOOK.SEGMENTED}
          disabled={!canChange}
          onChange={choose}
        />
      )}
    </SettingsRow>
  );
}

function ModelRow({ agent, box }: { agent: SettingsManager; box: AgentBox }): React.JSX.Element {
  const { model } = box;
  const agentId = agent.id;

  return (
    <SettingsRow
      label={WORDS.MODEL}
      error={refusedShown(model?.note, FAILURE_SURFACE.MANAGER_SETTINGS, { agentId })}
    >
      {() =>
        model === undefined ? null : (
          <AgentModelChip
            model={model}
            models={box.models}
            modelsFailed={box.modelsFailed}
            readModels={box.readModels}
            usage={undefined}
            owner={box.owner}
            look={CHIP_LOOK.FIELD}
            width={CHIP_WIDTH.FIELD}
          />
        )
      }
    </SettingsRow>
  );
}

function PermissionsRow({
  agent,
  box,
}: {
  agent: SettingsManager;
  box: AgentBox;
}): React.JSX.Element | null {
  const control = box.managerMode;

  if (control === undefined) return null;

  return (
    <SelectRow
      label={MODE_GROUP}
      value={control.mode}
      options={control.modes.map((mode) => {
        const Glyph = MODE_GLYPH[mode];

        return {
          value: mode,
          label: PERMISSION_MODE_LABEL[mode],
          icon: <Glyph />,
          hint: PERMISSION_MODE_HINT[mode],
        };
      })}
      parse={(token) => control.modes.find((mode) => mode === token)}
      error={refusedShown(control.note, FAILURE_SURFACE.MANAGER_SETTINGS, { agentId: agent.id })}
      onChange={control.choose}
    />
  );
}

function InstructionsRow({
  agent,
  agents,
  onSaved,
  keptDraft,
}: {
  agent: SettingsManager;
  agents: Pick<AgentsControl, "onInstructions">;
  onSaved: () => void;
  keptDraft: Store<string | undefined> | undefined;
}): React.JSX.Element {
  const [ownDraft] = useState(() => new Store<string | undefined>(undefined));
  const typing = keptDraft ?? ownDraft;
  const typed = useSelector(typing);
  const [saved, setSaved] = useState<string | undefined>(undefined);
  const [saves, setSaves] = useState(0);
  const [saving, setSaving] = useState(false);
  const [refused, setRefused] = useState(false);
  const sending = useRef<string | undefined>(undefined);

  if (agent.instructions === undefined) {
    const unread = agent.instructionsUnread;

    return (
      <SettingsRow
        label={WORDS.INSTRUCTIONS}
        description={WORDS.INSTRUCTIONS_LINE}
        below={() =>
          unread === undefined ? (
            <Spinner delay label={loadingWords("the instructions")} />
          ) : (
            <ErrorState
              failure={readFailedShown(FAILURE_SURFACE.AGENTS_READ, unread.cause)}
              onRetry={unread.retry}
            >
              {WORDS.INSTRUCTIONS_UNREAD}
            </ErrorState>
          )
        }
      />
    );
  }

  const standing = saved ?? agent.instructions;
  const draft = typed ?? standing;
  const dirty = !agent.instructionsKept && typed !== undefined && typed.trim() !== standing.trim();

  const cancel = () => {
    if (saving) return;
    typing.setState(() => undefined);
    setRefused(false);
  };

  const save = () => {
    if (!dirty || saving) return;
    const next = typed.trim();

    if (next === sending.current) return;

    sending.current = next;
    setSaving(true);
    setRefused(false);
    void agents.onInstructions(agent.id, next).then((answer) => {
      if (sending.current !== next) return;
      sending.current = undefined;
      setSaving(false);

      if ("failure" in answer) {
        setRefused(true);

        return;
      }

      setSaved(next);
      typing.setState((current) => (current?.trim() === next ? undefined : current));
      setSaves((count) => count + 1);
      onSaved();
    });
  };

  return (
    <SettingsRow
      label={WORDS.INSTRUCTIONS}
      description={WORDS.INSTRUCTIONS_LINE}
      adornment={<SavedTick saves={saves} />}
      error={refusedShown(
        refused ? WORDS.INSTRUCTIONS_FAILED : undefined,
        FAILURE_SURFACE.MANAGER_SETTINGS,
        { agentId: agent.id },
      )}
      below={(control) => (
        <Stack gap={GAP.CONTROL}>
          <PromptEditor
            label={WORDS.INSTRUCTIONS}
            describedBy={control["aria-describedby"]}
            invalid={control["aria-invalid"]}
            value={draft}
            onChange={(next) => {
              typing.setState(() => next);
              setRefused(false);
            }}
            onSave={save}
            readOnly={agent.instructionsKept}
            disabled={saving}
            placeholder={WORDS.INSTRUCTIONS_PLACEHOLDER}
            maxLength={AGENT_BOUNDS.MAX_INSTRUCTIONS_CHARS}
            rows={5}
          />
          {dirty || saving ? (
            <Inline justify={JUSTIFY.END}>
              <EditActions
                leave={WORDS.CANCEL}
                saving={saving}
                canSave={dirty}
                onLeave={cancel}
                onSave={save}
              />
            </Inline>
          ) : null}
          {agent.instructionsUnconfirmed === undefined ? null : (
            <ErrorState
              failure={readFailedShown(
                FAILURE_SURFACE.AGENTS_READ,
                agent.instructionsUnconfirmed.cause,
              )}
              onRetry={agent.instructionsUnconfirmed.retry}
            >
              {WORDS.INSTRUCTIONS_UNCONFIRMED}
            </ErrorState>
          )}
        </Stack>
      )}
    />
  );
}

function GeneralSection({
  agent,
  agents,
  acts,
  onClose,
  onReread,
  beneath,
  instructionsDraft,
}: {
  agent: SettingsManager;
  agents: ManagerSettingsDoors;
  acts: ManagerSettingsActs;
  onClose: () => void;
  onReread: () => void;
  beneath: ReactNode;
  instructionsDraft: Store<string | undefined> | undefined;
}): React.JSX.Element {
  const archived = agent.archivedAt !== undefined;
  const box = useAgentBox({ agentId: agent.id, agent, agents });
  const { archive, deletion } = acts;
  const personalNames = useFeatureFlag(FEATURE_FLAG.MANAGER_PERSONAL_NAME) === true;
  const backgrounds = useFeatureFlag(FEATURE_FLAG.MANAGER_CHAT_BACKGROUNDS) === true;

  return (
    <>
      <ManagerProfile agent={agent} agents={agents} personalNames={personalNames} />
      <SettingsSection>
        {personalNames ? <TitleRow agent={agent} agents={agents} /> : null}
        {backgrounds ? <ManagerBackgroundRow agent={agent} /> : null}
        <SettingsRow label={WORDS.MACHINE}>{() => box.place(false)}</SettingsRow>
        <ModelRow agent={agent} box={box} />
        <PermissionsRow agent={agent} box={box} />
        <UsageRow agent={agent} me={agents.me} agents={agents} />
        <InstructionsRow
          agent={agent}
          agents={agents}
          onSaved={onReread}
          keptDraft={instructionsDraft}
        />
        {agent.workspaceId === undefined ? null : (
          <ManagerSlackAppRow workspaceId={agent.workspaceId} agentId={agent.id} />
        )}
      </SettingsSection>
      {beneath}
      {archive === undefined && deletion === undefined ? null : (
        <SettingsSection>
          {archive === undefined ? null : (
            <SettingsRow
              label={archived ? WORDS.UNARCHIVE : WORDS.ARCHIVE}
              description={archived ? WORDS.UNARCHIVE_LINE : WORDS.ARCHIVE_LINE}
            >
              {() => (
                <Button
                  variant={BUTTON_VARIANT.OUTLINE}
                  busy={acts.archiving}
                  busyLabel={WORDS.READING}
                  onClick={() => {
                    onClose();
                    archive.onSelect();
                  }}
                >
                  {archived ? WORDS.UNARCHIVE : WORDS.ARCHIVE}
                </Button>
              )}
            </SettingsRow>
          )}
          {deletion === undefined ? null : (
            <SettingsRow label={WORDS.DELETE_ROW} description={WORDS.DELETE_LINE}>
              {() => (
                <Button variant={BUTTON_VARIANT.DANGER_OUTLINE} onClick={deletion.onSelect}>
                  {WORDS.DELETE}
                </Button>
              )}
            </SettingsRow>
          )}
        </SettingsSection>
      )}
    </>
  );
}

function AutomationsSection({
  agent,
  onClose,
}: {
  agent: SettingsManager;
  onClose: () => void;
}): React.JSX.Element {
  const { read, reload } = useManagerAutomations(agent.workspaceId, agent.id);
  const phone = usePhoneRoom();
  const { onOpen } = useAutomationsOpen();
  const workspaces = useAppStateSlice(selectWorkspaces);
  const workspace = workspaces?.find((each) => each.id === agent.workspaceId);

  const open = (place: AutomationsPlace) => {
    if (workspace === undefined) return;
    onClose();
    onOpen(place, workspace.slug ?? workspace.id);
  };

  const add = (
    <Button
      variant={BUTTON_VARIANT.OUTLINE}
      icon={<PlusIcon />}
      disabled={workspace === undefined}
      onClick={() => open({ kind: AUTOMATIONS_PAGE.NEW, target: agent.id })}
    >
      {WORDS.ADD_AUTOMATION}
    </Button>
  );

  return (
    <SettingsSection
      title={WORDS.AIMED}
      caption={WORDS.AIMED_CAPTION}
      action={add}
      frame={SETTINGS_SECTION_FRAME.NONE}
    >
      {read === undefined ? (
        <Spinner delay label={READING_AUTOMATIONS} />
      ) : "failure" in read ? (
        <ErrorState failure={unreadShown(FAILURE_SURFACE.AUTOMATIONS_READ)} onRetry={reload}>
          {WORDS.AUTOMATIONS_UNREAD}
        </ErrorState>
      ) : (
        <>
          {read.automations.length === 0 ? (
            <EmptyState icon={<EntityGlyph kind={ENTITY_KIND.AUTOMATIONS} />} framed>
              {WORDS.NO_AUTOMATIONS}
            </EmptyState>
          ) : null}
          <AutomationRows
            listed={read.automations}
            order={DEFAULT_AUTOMATIONS_ORDER}
            workspace={workspace}
            narrow={phone}
            onOpen={(automation) =>
              open({ kind: AUTOMATIONS_PAGE.EDIT, automationId: automation.id })
            }
            onDeleted={() => undefined}
          />
        </>
      )}
    </SettingsSection>
  );
}

function MemoryOfManager({ agent }: { agent: SettingsManager }): React.JSX.Element {
  const account = useAppStateSlice(selectAccount);
  const workspaces = useAppStateSlice(selectWorkspaces);
  const readerId = signedInAccountId(account);
  const workspace = workspaces?.find((each) => each.id === agent.workspaceId);

  return (
    <MemorySection
      signedIn={readerId !== undefined}
      scope={{ kind: MEMORY_SCOPE.MANAGER, managerId: agent.id }}
      workspace={workspace}
      readerId={readerId}
      workspacesFailed={false}
      onRetryWorkspaces={undefined}
    />
  );
}

function UsageOfManager({
  agent,
  onClose,
}: {
  agent: SettingsManager;
  onClose: () => void;
}): React.JSX.Element {
  const workspaces = useAppStateSlice(selectWorkspaces);
  const workspace = workspaces?.find((each) => each.id === agent.workspaceId);

  if (workspace === undefined) return <Spinner delay label={loadingWords("usage")} />;

  return <ManagerUsageSection workspace={workspace} manager={agent} onClose={onClose} />;
}

export function ManagerSettingsBody({
  agent,
  agents,
  acts,
  section,
  onClose,
  page,
  beneath,
  instructionsDraft,
}: ManagerSettingsBodyProps): React.JSX.Element {
  const workspaceId = agent.workspaceId ?? page.agent?.workspaceId;
  const unread = workspaceId === undefined && page.failed;

  const instructions = page.agent === undefined ? undefined : (page.agent.instructions ?? "");

  const manager: SettingsManager = {
    ...agent,
    workspaceId,
    readPrivate: page.agent === undefined ? undefined : page.agent.isPrivate === true,
    instructions,
    instructionsKept: page.kept,
    instructionsUnread:
      page.agent === undefined && page.failed
        ? { cause: page.cause, retry: page.retry }
        : undefined,
    instructionsUnconfirmed: page.confirmFailed
      ? { cause: page.cause, retry: page.retry }
      : undefined,
  };

  return (
    <>
      {section !== MANAGER_SETTINGS_SECTION.GENERAL && unread ? (
        <ErrorState
          failure={readFailedShown(FAILURE_SURFACE.AGENTS_READ, page.cause)}
          onRetry={page.retry}
        >
          {WORDS.MANAGER_UNREAD}
        </ErrorState>
      ) : null}
      {section === MANAGER_SETTINGS_SECTION.GENERAL ? (
        <GeneralSection
          agent={manager}
          agents={agents}
          acts={acts}
          onClose={onClose}
          onReread={page.retry}
          beneath={beneath}
          instructionsDraft={instructionsDraft}
        />
      ) : null}
      {section === MANAGER_SETTINGS_SECTION.SHARING && !unread ? (
        <ManagerSharingSection
          agent={manager}
          title={agent.title ?? MANAGER_SETTINGS}
          onReread={page.retry}
          onLeft={onClose}
        />
      ) : null}
      {section === MANAGER_SETTINGS_SECTION.AUTOMATIONS && !unread ? (
        <AutomationsSection agent={manager} onClose={onClose} />
      ) : null}
      {section === MANAGER_SETTINGS_SECTION.MEMORY && !unread ? (
        <MemoryOfManager agent={manager} />
      ) : null}
      {section === MANAGER_SETTINGS_SECTION.CONNECTIONS && !unread ? (
        <ManagerConnectionsSection agentId={agent.id} workspaceId={workspaceId} />
      ) : null}
      {section === MANAGER_SETTINGS_SECTION.CLOUD_ENVIRONMENT && !unread ? (
        <ManagerVariablesSection agentId={agent.id} workspaceId={workspaceId} />
      ) : null}
      {section === MANAGER_SETTINGS_SECTION.USAGE && !unread ? (
        <UsageOfManager agent={manager} onClose={onClose} />
      ) : null}
    </>
  );
}
