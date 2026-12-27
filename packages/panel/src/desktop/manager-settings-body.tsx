import { signedInAccountId } from "@repo/credentials/snapshot";
import { firstNameOf } from "@repo/features/agent-starter";
import {
  AGENT_BOUNDS,
  AGENT_CREDENTIAL_SOURCE,
  type AgentCredentialSource,
} from "@repo/features/agent-wire";
import { DEFAULT_AUTOMATIONS_ORDER } from "@repo/features/automation-list-model";
import { AUTOMATION_TARGET, type AutomationSummary } from "@repo/features/automation-wire";
import { READING_AUTOMATIONS } from "@repo/features/automation-words";
import { ENTITY_KIND } from "@repo/features/entity-kind";
import type { FailureFacts } from "@repo/features/failure-facts";
import { MANAGER_FACE_FAILED, type ManagerFace } from "@repo/features/manager-face";
import { MEMORY_SCOPE } from "@repo/features/memory-settings-words";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { loadingWords } from "@repo/features/words";
import { managesWorkspace } from "@repo/features/workspace-role";
import { PERMISSION_MODE_HINT, PERMISSION_MODE_LABEL } from "@repo/settings";
import {
  BUTTON_VARIANT,
  Button,
  CHIP_LOOK,
  CHIP_WIDTH,
  CHOICE_BAR_LOOK,
  ChoiceBar,
  EditActions,
  EmptyState,
  ErrorState,
  GAP,
  Inline,
  JUSTIFY,
  RenamableName,
  SavedTick,
  SETTINGS_ROW_LEAD,
  SETTINGS_SECTION_FRAME,
  SettingsRow,
  SettingsSection,
  Spinner,
  Stack,
} from "@repo/ui";
import { PlusIcon } from "@repo/ui/icons";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import { useInlineRename } from "@repo/ui/use-inline-rename";
import { useMutation } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { useAutomationsOpen } from "../automations-route.js";
import { EntityGlyph } from "../entities/entity-glyph.js";
import { readFailedShown, refusedShown, unreadShown } from "../failure-report.js";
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
import { ManagerConnectionsSection } from "./manager-connections-section.js";
import { RecentManagerFaceWell } from "./manager-face-recent.js";
import type {
  ManagerSettingsActs,
  ManagerSettingsBodyProps,
  ManagerSettingsDoors,
  ManagerSettingsSubject,
} from "./manager-settings-dialog.js";
import { MANAGER_SETTINGS_SECTION, MANAGER_SETTINGS_UNNAMED } from "./manager-settings-section.js";
import { ManagerSharingSection } from "./manager-sharing-section.js";
import { ManagerVariablesSection } from "./manager-variables-section.js";
import { useAutomations } from "./use-automations.js";

const WORDS = {
  NAME: "Manager name",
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
  AIMED: "Sent to this Manager",
  AIMED_CAPTION: "Every run of these is sent to it as a message, whoever made them.",
  ADD_AUTOMATION: "Add automation",
  NO_AUTOMATIONS: "No automations send it work yet.",
  AUTOMATIONS_UNREAD: "Couldn't load the automations.",
  MANAGER_UNREAD: "Couldn't load this Manager.",
  USAGE: "Usage",
  USAGE_YOU: "You",
  USAGE_OWNER: "Owner",
  USAGE_WORKSPACE: "Workspace",
  USAGE_YOU_LINE: "Counts against your plans and keys.",
  USAGE_OWNER_LINE: "Counts against the owner's plans and keys.",
  USAGE_PREFIX: "Counts against ",
  USAGE_SUFFIX: "'s plans and keys.",
  USAGE_WORKSPACE_LINE: "Uses workspace API keys in Settings › Agents.",
  USAGE_FAILED: "The usage setting was not saved.",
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

function IdentityRow({
  agent,
  agents,
}: {
  agent: SettingsManager;
  agents: Pick<AgentsControl, "rename" | "onFace">;
}): React.JSX.Element {
  const name = agent.title ?? "";
  const renaming = useMutation(agents.rename.options);
  const rename = useInlineRename(agent.id, renameWrite(renaming, agents.rename));
  const [picking, setPicking] = useState(false);
  const [faceRefused, setFaceRefused] = useState(false);

  const pick = (face: ManagerFace) => {
    setFaceRefused(false);
    void agents.onFace(agent.id, face).then((answer) => setFaceRefused("failure" in answer));
  };

  const refusal = rename.refused ? RENAME_FAILED : faceRefused ? MANAGER_FACE_FAILED : undefined;

  return (
    <SettingsRow
      lead={SETTINGS_ROW_LEAD.FACE}
      leading={
        <RecentManagerFaceWell
          face={agent.face}
          open={picking}
          onOpenChange={setPicking}
          onChange={pick}
        />
      }
      label={
        <ReplayPrivate>
          <RenamableName
            value={rename.asked ?? name}
            label={WORDS.NAME}
            editing={rename.editing}
            onBegin={rename.begin}
            onEnd={({ value }) => rename.end(renamedTo(value, name))}
          />
        </ReplayPrivate>
      }
      editing={rename.editing}
      error={replayMaskedError(
        refusedShown(refusal, FAILURE_SURFACE.MANAGER_SETTINGS, { agentId: agent.id }),
      )}
    />
  );
}

function UsageLine({
  source,
  yours,
  owner,
}: {
  source: AgentCredentialSource;
  yours: boolean;
  owner: string | undefined;
}): React.JSX.Element {
  if (source === AGENT_CREDENTIAL_SOURCE.WORKSPACE) return <>{WORDS.USAGE_WORKSPACE_LINE}</>;

  if (yours) return <>{WORDS.USAGE_YOU_LINE}</>;

  if (owner === undefined) return <>{WORDS.USAGE_OWNER_LINE}</>;

  return (
    <>
      {WORDS.USAGE_PREFIX}
      <ReplayPrivate>{owner}</ReplayPrivate>
      {WORDS.USAGE_SUFFIX}
    </>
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

  const value = agent.credentialSource ?? AGENT_CREDENTIAL_SOURCE.OWNER;
  const yours = agent.startedBy === undefined || agent.startedBy.userId === me;
  const owner = yours ? undefined : firstNameOf(agent.startedBy?.name);
  const canChange = yours || (workspace !== undefined && managesWorkspace(workspace));

  const choose = (next: AgentCredentialSource) => {
    if (!canChange || next === value) return;
    setRefused(false);
    void agents.onCredentialSource(agent.id, next).then((answer) => {
      if ("failure" in answer) setRefused(true);
      else setSaves((count) => count + 1);
    });
  };

  return (
    <SettingsRow
      label={WORDS.USAGE}
      adornment={<SavedTick saves={saves} />}
      description={<UsageLine source={value} yours={yours} owner={owner} />}
      error={refusedShown(
        refused ? WORDS.USAGE_FAILED : undefined,
        FAILURE_SURFACE.MANAGER_SETTINGS,
        { agentId: agent.id },
      )}
    >
      {() => (
        <ChoiceBar
          label={WORDS.USAGE}
          items={[
            {
              value: AGENT_CREDENTIAL_SOURCE.OWNER,
              label: yours ? WORDS.USAGE_YOU : (owner ?? WORDS.USAGE_OWNER),
              replayMasked: owner !== undefined,
            },
            { value: AGENT_CREDENTIAL_SOURCE.WORKSPACE, label: WORDS.USAGE_WORKSPACE },
          ]}
          value={value}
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
}: {
  agent: SettingsManager;
  agents: Pick<AgentsControl, "onInstructions">;
  onSaved: () => void;
}): React.JSX.Element {
  const [typed, setTyped] = useState<string | undefined>(undefined);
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
    setTyped(undefined);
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
      setTyped((current) => (current?.trim() === next ? undefined : current));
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
              setTyped(next);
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
}: {
  agent: SettingsManager;
  agents: ManagerSettingsDoors;
  acts: ManagerSettingsActs;
  onClose: () => void;
  onReread: () => void;
}): React.JSX.Element {
  const archived = agent.archivedAt !== undefined;
  const box = useAgentBox({ agentId: agent.id, agent, agents });
  const { archive, deletion } = acts;

  return (
    <>
      <SettingsSection>
        <IdentityRow agent={agent} agents={agents} />
        <SettingsRow label={WORDS.MACHINE}>{() => box.place(false)}</SettingsRow>
        <ModelRow agent={agent} box={box} />
        <PermissionsRow agent={agent} box={box} />
        <UsageRow agent={agent} me={agents.me} agents={agents} />
        <InstructionsRow agent={agent} agents={agents} onSaved={onReread} />
        {agent.workspaceId === undefined ? null : (
          <ManagerSlackAppRow workspaceId={agent.workspaceId} agentId={agent.id} />
        )}
      </SettingsSection>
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

function aimedAt(automation: AutomationSummary, agentId: string): boolean {
  const { target } = automation;

  return target?.kind === AUTOMATION_TARGET.SAME_AGENT && target.agentId === agentId;
}

function AutomationsSection({
  agent,
  onClose,
}: {
  agent: SettingsManager;
  onClose: () => void;
}): React.JSX.Element {
  const { read, reload } = useAutomations(agent.workspaceId);
  const phone = usePhoneRoom();
  const { onOpen } = useAutomationsOpen();
  const workspaces = useAppStateSlice(selectWorkspaces);
  const workspace = workspaces?.find((each) => each.id === agent.workspaceId);
  const listed = read !== undefined && "automations" in read ? read.automations : [];
  const aimed = listed.filter((automation) => aimedAt(automation, agent.id));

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
          {aimed.length === 0 ? (
            <EmptyState icon={<EntityGlyph kind={ENTITY_KIND.AUTOMATIONS} />} framed>
              {WORDS.NO_AUTOMATIONS}
            </EmptyState>
          ) : null}
          <AutomationRows
            listed={aimed}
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

export function ManagerSettingsBody({
  agent,
  agents,
  acts,
  section,
  onClose,
  page,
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
        />
      ) : null}
      {section === MANAGER_SETTINGS_SECTION.SHARING && !unread ? (
        <ManagerSharingSection
          agent={manager}
          title={agent.title ?? MANAGER_SETTINGS_UNNAMED}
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
    </>
  );
}
