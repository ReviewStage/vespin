import { signedInAccountId } from "@repo/credentials/snapshot";
import { teammateStarter } from "@repo/features/agent-starter";
import { AGENT_BOUNDS, type AgentPage, type AgentSummary } from "@repo/features/agent-wire";
import { DEFAULT_AUTOMATIONS_ORDER } from "@repo/features/automation-list-model";
import { AUTOMATION_TARGET, type AutomationSummary } from "@repo/features/automation-wire";
import { READING_AUTOMATIONS } from "@repo/features/automation-words";
import { ENTITY_KIND } from "@repo/features/entity-kind";
import type { FailureFacts } from "@repo/features/failure-facts";
import { MANAGER_FACE_FAILED, type ManagerFace } from "@repo/features/manager-face";
import { MEMORY_SCOPE } from "@repo/features/memory-settings-words";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import { EXPERIMENT } from "@repo/settings";
import {
  BUTTON_VARIANT,
  Button,
  CHIP_LOOK,
  CHIP_WIDTH,
  EmptyState,
  ErrorState,
  RenamableName,
  SavedTick,
  SETTINGS_ROW_LEAD,
  SETTINGS_SECTION_FRAME,
  SettingsDialog,
  type SettingsDialogSection,
  SettingsRow,
  SettingsSection,
  Spinner,
  TextArea,
} from "@repo/ui";
import { GLYPH, PlusIcon } from "@repo/ui/icons";
import { ReplayMask } from "@repo/ui/session-replay-marks";
import { useInlineRename } from "@repo/ui/use-inline-rename";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { useAutomationsOpen } from "../automations-route.js";
import { EntityGlyph } from "../entities/entity-glyph.js";
import { readFailedShown, refusedShown, unreadShown } from "../failure-report.js";
import { shownAgentQuery, shownAgentRetryMutation, useHeld } from "../live-reads.js";
import { renameWrite } from "../rename-write.js";
import { replayMaskedError } from "../settings/marks.js";
import { MemorySection } from "../settings/memory-page.js";
import { usePhoneRoom } from "../stage-room.js";
import { type AgentBox, useAgentBox } from "../tasks/agent-box.js";
import { RENAME_FAILED } from "../tasks/agent-model.js";
import { AgentModelChip } from "../tasks/agent-model-chip.js";
import { agentPageFailure, agentPageQueryOptions } from "../tasks/agent-reads.js";
import { AUTOMATIONS_PAGE, type AutomationsPlace } from "../tasks/automations-place.js";
import type { AgentsControl } from "../tasks/use-agents.js";
import { selectAccount, selectWorkspaces, useAppStateSlice } from "../use-app-state.js";
import { useWorkspaceExperiment } from "../workspace-experiments.js";
import type { MenuAction } from "./action-menu.js";
import { AutomationRows } from "./automations-page.js";
import { RecentManagerFaceWell } from "./manager-face-recent.js";
import { ManagerPeopleSection } from "./manager-people-section.js";
import { useAutomations } from "./use-automations.js";

const SECTION = {
  GENERAL: "general",
  PEOPLE: "people",
  AUTOMATIONS: "automations",
  MEMORY: "memory",
} as const;

type Section = (typeof SECTION)[keyof typeof SECTION];

const SECTIONS: readonly SettingsDialogSection<Section>[] = [
  { id: SECTION.GENERAL, title: "General", icon: <GLYPH.SETTINGS /> },
  { id: SECTION.PEOPLE, title: "People", icon: <EntityGlyph kind={ENTITY_KIND.PERSON} /> },
  {
    id: SECTION.AUTOMATIONS,
    title: "Automations",
    icon: <EntityGlyph kind={ENTITY_KIND.AUTOMATIONS} />,
  },
  { id: SECTION.MEMORY, title: "Memory", icon: <GLYPH.MEMORY /> },
];

const UNNAMED = "Manager settings";

const WORDS = {
  NAME: "Manager name",
  MACHINE: "Machine",
  MODEL: "Model",
  INSTRUCTIONS: "Instructions",
  INSTRUCTIONS_LINE: "What it follows on every turn, from its next one on.",
  INSTRUCTIONS_PLACEHOLDER: "What it owns, how it works, who to ask…",
  INSTRUCTIONS_FAILED: "The instructions were not saved.",
  INSTRUCTIONS_UNCONFIRMED:
    "The latest instructions could not be read, so these can't be edited yet.",
  ARCHIVE: "Archive",
  ARCHIVE_LINE: "It stops and leaves the sidebar. Unarchive brings it back.",
  READING: "Reading",
  UNARCHIVE: "Unarchive",
  UNARCHIVE_LINE: "It comes back to the sidebar.",
  DELETE: "Delete",
  DELETE_ROW: "Permanently delete",
  DELETE_LINE: "It and its conversation go for good.",
  AIMED: "Sent to this Manager",
  AIMED_CAPTION: "Every run of these is sent to it as a message, whoever made them.",
  ADD_AUTOMATION: "Add automation",
  NO_AUTOMATIONS: "No automations send it work yet.",
  AUTOMATIONS_UNREAD: "The automations could not be read.",
  MANAGER_UNREAD: "This Manager could not be read.",
  RUNS_ON_YOURS: "Runs on your subscriptions.",
  RUNS_ON_PREFIX: "Runs on ",
  RUNS_ON_SUFFIX: "'s subscriptions.",
  STARTS_ON_YOURS: " Agents it starts for you run on yours.",
} as const;

export type ManagerSettingsSubject = AgentSummary & {
  readonly workspaceId?: string | undefined;
};

type SettingsManager = ManagerSettingsSubject & {
  readonly workspaceId: string | undefined;
  readonly instructions: string | undefined;
  /** Whether the instructions drawn are a copy kept from an earlier launch the service has not yet answered over, which draw but take no edit, since a draft typed over them would replace a teammate's later save whole. */
  readonly instructionsKept: boolean;
  /** Where the read that would confirm the kept instructions failed: what failed beneath it and how to ask it again, offered beside them; none while it stands or answered. */
  readonly instructionsUnconfirmed:
    | { readonly cause: FailureFacts | undefined; readonly retry: () => void }
    | undefined;
};

type ManagerSettingsDoors = AgentsControl;

export interface ManagerSettingsActs {
  readonly renamable: boolean;
  readonly archive: MenuAction | undefined;
  readonly archiving: boolean;
  readonly deletion: MenuAction | undefined;
}

export interface ManagerSettingsAsk {
  readonly ask: () => void;
  readonly dialog: React.JSX.Element;
}

function renamedTo(typed: string | undefined, standing: string): string | undefined {
  const name = typed?.trim();

  return name === undefined || name === "" || name === standing ? undefined : name;
}

function IdentityRow({
  agent,
  agents,
  renamable,
}: {
  agent: SettingsManager;
  agents: Pick<AgentsControl, "rename" | "onFace">;
  renamable: boolean;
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
        <ReplayMask>
          <RenamableName
            value={rename.asked ?? name}
            label={WORDS.NAME}
            editing={rename.editing}
            onBegin={renamable ? rename.begin : undefined}
            onEnd={({ value }) => rename.end(renamedTo(value, name))}
          />
        </ReplayMask>
      }
      editing={rename.editing}
      error={replayMaskedError(
        refusedShown(refusal, FAILURE_SURFACE.MANAGER_SETTINGS, { agentId: agent.id }),
      )}
    />
  );
}

function PayerLine({
  agent,
  me,
}: {
  agent: SettingsManager;
  me: string | undefined;
}): React.JSX.Element {
  const owner = teammateStarter(agent.startedBy, me);

  if (owner === undefined) return <>{WORDS.RUNS_ON_YOURS}</>;

  return (
    <>
      {WORDS.RUNS_ON_PREFIX}
      <ReplayMask>{owner}</ReplayMask>
      {WORDS.RUNS_ON_SUFFIX}
      {WORDS.STARTS_ON_YOURS}
    </>
  );
}

function ModelRow({
  agent,
  me,
  box,
}: {
  agent: SettingsManager;
  me: string | undefined;
  box: AgentBox;
}): React.JSX.Element {
  const { model } = box;
  const agentId = agent.id;

  return (
    <SettingsRow
      label={WORDS.MODEL}
      description={<PayerLine agent={agent} me={me} />}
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
            permissions={box.mode}
            look={CHIP_LOOK.FIELD}
            width={CHIP_WIDTH.FIELD}
          />
        )
      }
    </SettingsRow>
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
}): React.JSX.Element | null {
  const [typed, setTyped] = useState<string | undefined>(undefined);
  const [saved, setSaved] = useState<string | undefined>(undefined);
  const [saves, setSaves] = useState(0);
  const [refused, setRefused] = useState(false);
  const sending = useRef<string | undefined>(undefined);

  if (agent.instructions === undefined) return null;
  const standing = saved ?? agent.instructions;

  const save = () => {
    const next = typed?.trim();

    if (next === undefined || next === (sending.current ?? standing)) {
      setTyped(undefined);

      return;
    }

    sending.current = next;
    setRefused(false);
    void agents.onInstructions(agent.id, next).then((answer) => {
      if (sending.current !== next) return;
      sending.current = undefined;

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
        <>
          <ReplayMask>
            <TextArea
              label={WORDS.INSTRUCTIONS}
              describedBy={control["aria-describedby"]}
              invalid={control["aria-invalid"]}
              value={typed ?? standing}
              onChange={setTyped}
              onBlur={save}
              readOnly={agent.instructionsKept}
              placeholder={WORDS.INSTRUCTIONS_PLACEHOLDER}
              maxLength={AGENT_BOUNDS.MAX_INSTRUCTIONS_CHARS}
              rows={4}
              grow
            />
          </ReplayMask>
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
        </>
      )}
    />
  );
}

function GeneralSection({
  agent,
  agents,
  acts,
  onClose,
  onInstructionsSaved,
}: {
  agent: SettingsManager;
  agents: ManagerSettingsDoors;
  acts: ManagerSettingsActs;
  onClose: () => void;
  onInstructionsSaved: () => void;
}): React.JSX.Element {
  const archived = agent.archivedAt !== undefined;
  const box = useAgentBox({ agentId: agent.id, agent, agents });
  const { archive, deletion } = acts;

  return (
    <>
      <SettingsSection>
        <IdentityRow agent={agent} agents={agents} renamable={acts.renamable} />
        <SettingsRow label={WORDS.MACHINE}>{() => box.place(false)}</SettingsRow>
        <ModelRow agent={agent} me={agents.me} box={box} />
        <InstructionsRow agent={agent} agents={agents} onSaved={onInstructionsSaved} />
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
  const automations = useAutomations(agent.workspaceId);
  const phone = usePhoneRoom();
  const { onOpen } = useAutomationsOpen();
  const workspaces = useAppStateSlice(selectWorkspaces);
  const workspace = workspaces?.find((each) => each.id === agent.workspaceId);
  const { read, reload } = automations;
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
            <EmptyState icon={<EntityGlyph kind={ENTITY_KIND.AUTOMATIONS} />}>
              {WORDS.NO_AUTOMATIONS}
            </EmptyState>
          ) : null}
          <AutomationRows
            listed={aimed}
            order={DEFAULT_AUTOMATIONS_ORDER}
            workspace={workspace}
            narrow={phone}
            automations={automations}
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

/** The Manager's page as its Settings reads it: its agent where read, whether the read failed and why, and how to ask it again. */
interface ManagerPage {
  readonly agent: AgentPage | undefined;
  /** Whether the agent drawn is a copy kept from an earlier launch, which the one-shot read of its page has not yet confirmed. */
  readonly kept: boolean;
  /** Whether the one-shot read that would confirm a kept copy failed, so a Try again stands beside it. */
  readonly confirmFailed: boolean;
  readonly failed: boolean;
  readonly cause: FailureFacts | undefined;
  readonly retry: () => void;
}

/**
 * The Manager's page, read while `reading` on the one-shot read of its page,
 * as before. Under Instant surfaces in its workspace, the shown agent's held
 * read, kept across a launch, stands beside it, so its instructions draw at
 * once, but `kept` until the one-shot read answers. Note that the held read
 * alone never confirms them, since a model chosen meanwhile lays the kept
 * page back as answered and drops the ask that was out (`choiceShown`), so a
 * draft typed over it would replace a teammate's later save whole.
 */
function useManagerPage(agentId: string, reading: boolean, instant: boolean): ManagerPage {
  const read = useQuery({ ...agentPageQueryOptions(agentId), enabled: reading });
  const held = useHeld(shownAgentQuery(reading && instant ? agentId : undefined));
  const { mutate: retryHeld } = useMutation(shownAgentRetryMutation());
  const answer = read.data;
  const answered = answer === undefined || "failure" in answer ? undefined : answer.agent;
  const readFailed = read.isError || (answer !== undefined && "failure" in answer);

  if (instant && answered === undefined) {
    const standing = heldValue(held);
    const heldFailed = held.standing === HELD_STANDING.NEVER_FAILED;

    return {
      agent: standing,
      kept: standing !== undefined,
      confirmFailed: standing !== undefined && readFailed,
      failed: standing === undefined && (heldFailed || readFailed),
      cause: heldFailed && standing === undefined ? held.cause : agentPageFailure(read),
      retry: () => {
        retryHeld({ agentId });
        void read.refetch();
      },
    };
  }

  return {
    agent: answered,
    kept: false,
    confirmFailed: false,
    failed: readFailed,
    cause: agentPageFailure(read),
    retry: () => {
      if (instant) retryHeld({ agentId });
      void read.refetch();
    },
  };
}

export function useManagerSettingsDialog(
  agent: ManagerSettingsSubject,
  agents: ManagerSettingsDoors,
  acts: ManagerSettingsActs,
  shown: boolean,
): ManagerSettingsAsk {
  const [open, setOpen] = useState(false);
  const [section, setSection] = useState<Section>(SECTION.GENERAL);
  const close = () => setOpen(false);

  const instant = useWorkspaceExperiment(agent.workspaceId, EXPERIMENT.INSTANT_SURFACES);
  const page = useManagerPage(agent.id, open && shown, instant);
  const workspaceId = agent.workspaceId ?? page.agent?.workspaceId;
  const unread = workspaceId === undefined && page.failed;

  const instructions = page.agent === undefined ? undefined : (page.agent.instructions ?? "");

  const manager: SettingsManager = {
    ...agent,
    workspaceId,
    instructions,
    instructionsKept: page.kept,
    instructionsUnconfirmed: page.confirmFailed
      ? { cause: page.cause, retry: page.retry }
      : undefined,
  };

  const dialog = (
    <SettingsDialog
      open={open && shown}
      title={agent.title ?? UNNAMED}
      titleReplayMasked={agent.title !== undefined}
      sections={SECTIONS}
      current={section}
      onChoose={setSection}
      onDismiss={close}
    >
      {section !== SECTION.GENERAL && unread ? (
        <ErrorState
          failure={readFailedShown(FAILURE_SURFACE.AGENTS_READ, page.cause)}
          onRetry={page.retry}
        >
          {WORDS.MANAGER_UNREAD}
        </ErrorState>
      ) : null}
      {section === SECTION.GENERAL ? (
        <GeneralSection
          agent={manager}
          agents={agents}
          acts={acts}
          onClose={close}
          onInstructionsSaved={page.retry}
        />
      ) : null}
      {section === SECTION.PEOPLE && !unread ? (
        <ManagerPeopleSection agentId={agent.id} workspaceId={workspaceId} />
      ) : null}
      {section === SECTION.AUTOMATIONS && !unread ? (
        <AutomationsSection agent={manager} onClose={close} />
      ) : null}
      {section === SECTION.MEMORY && !unread ? <MemoryOfManager agent={manager} /> : null}
    </SettingsDialog>
  );

  return {
    ask: () => {
      setSection(SECTION.GENERAL);
      agents.readModels();
      setOpen(true);
    },
    dialog,
  };
}
