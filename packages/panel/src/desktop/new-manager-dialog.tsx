import { managerCreateRefusalWords, startFailureWords } from "@repo/features/agent-refusal-words";
import { AGENT_CALL_FAILURE, type AgentCallFailure } from "@repo/features/agent-view";
import { AGENT_BOUNDS, type AgentRuntime } from "@repo/features/agent-wire";
import type { ManagerFace } from "@repo/features/manager-face";
import {
  EVERYONE_ACCESS,
  type ManagerAccess,
  managerAccessAsked,
  managerAccessSent,
  managerMemberRefusedNote,
} from "@repo/features/manager-members-view";
import {
  MANAGER_TEMPLATE_DRAFT,
  MANAGER_TEMPLATES,
  type ManagerTemplate,
} from "@repo/features/manager-templates";
import type { ManagerCreateRequest } from "@repo/features/manager-wire";
import {
  type CatalogModel,
  type MacOffer,
  type ModelChoice,
  macsIn,
} from "@repo/features/models-wire";
import type { ManagerProposal } from "@repo/features/setup-proposal-wire";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import type { TaskRunsOnRequest } from "@repo/features/task-wire";
import { loadingWords, readFailedWords } from "@repo/features/words";
import type { Workspace } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import { selectAccountId } from "@repo/host/app-state-reads";
import {
  CHIP_LOOK,
  CHIP_WIDTH,
  CHOICE_DENSITY,
  CHOICE_LOOK,
  ChoiceList,
  type ChoiceOption,
  DIALOG_SIZE,
  DIALOG_TONE,
  DISCLOSURE_BODY,
  Dialog,
  DialogActions,
  DialogColumns,
  Disclosure,
  DisclosureBody,
  DisclosureSummary,
  ErrorState,
  FormField,
  ICON_PICKER_HEIGHT,
  Spinner,
  STATUS_TONE,
  Stack,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
  TextField,
  useConfirmDialog,
} from "@repo/ui";
import {
  MANAGER_FACE_SIZE,
  ManagerFace as ManagerFaceMark,
  ManagerFaceNewSeat,
} from "@repo/ui/manager-face";
import { ACTION_RESULT_STATUS, type ActionResult } from "@repo/wire";
import { useMutation } from "@tanstack/react-query";
import { useMemo, useRef, useState } from "react";
import { useAgentDefault } from "../account-choices.js";
import { toastFailure, unreachedAs } from "../act.js";
import { actMutation } from "../act-mutations.js";
import { refusedWith, useConfirmAct } from "../confirm-act.js";
import { inviteFromDemo, useInDemo } from "../demo-invite.js";
import { confirmFailure, unreadShown } from "../failure-report.js";
import { PromptEditor } from "../prompt-editor.js";
import { modelsRunOn } from "../tasks/agent-model.js";
import { AgentModelChip } from "../tasks/agent-model-chip.js";
import {
  NewTaskRunsOnChip,
  newTaskRunsOn,
  useDevicesRead,
  useNewTaskRunsOn,
} from "../tasks/runs-on.js";
import { useNewTaskShown } from "../tasks/use-new-task.js";
import type { TasksControl } from "../tasks/use-tasks-tab.js";
import { useToast } from "../toast.js";
import { useAppStateSlice } from "../use-app-state.js";
import { ManagerAccessField } from "./manager-access-field.js";
import { RecentManagerFacePicker } from "./manager-face-recent.js";
import { memberUnreached } from "./manager-members.js";
import { managerAsked, managerLetGo, managerMade } from "./pending-managers.js";
import { type FormDialog, useFormDialog } from "./use-form-dialog.js";

export const NEW_MANAGER = "New Manager";

const NO_DEVICES: readonly never[] = [];

const NAME_ASKED = "Name the Manager.";

const EDIT_AGAIN = "Edit";

function createFailureWords(failure: AgentCallFailure): string {
  return managerCreateRefusalWords(failure) ?? startFailureWords(failure);
}

function sameRunsOn(one: TaskRunsOnRequest, other: TaskRunsOnRequest): boolean {
  return (
    one.machine === other.machine &&
    ("deviceId" in one ? one.deviceId : undefined) ===
      ("deviceId" in other ? other.deviceId : undefined)
  );
}

function refused(reason: string): ActionResult {
  return { status: ACTION_RESULT_STATUS.REJECTED, reason };
}

const CARD_WORDS = {
  title: NEW_MANAGER,
  subtitle: "Start from scratch or a template. Everything stays editable in its settings.",
  verb: "Create",
  running: "Creating Manager",
} as const;

const NAME_WORDS = {
  LABEL: "Name",
  PLACEHOLDER: "Name your Manager",
  ASKED: "Give it a name to create it.",
} as const;

const INSTRUCTIONS_WORDS = {
  LABEL: "Instructions",
  PLACEHOLDER: "What it owns, how it works, who to ask…",
} as const;

const INSTRUCTIONS_ROWS = 4;

const START_WORDS = {
  LEGEND: "Start from",
  SCRATCH: "Start from scratch",
} as const;

const ADVANCED = "Advanced";

const SCRATCH = "scratch";

type StartFrom = typeof SCRATCH | ManagerTemplate;

const START_OPTIONS: readonly ChoiceOption<StartFrom>[] = [
  {
    value: SCRATCH,
    label: START_WORDS.SCRATCH,
    mark: <ManagerFaceNewSeat size={MANAGER_FACE_SIZE.MESSAGE} />,
  },
  ...MANAGER_TEMPLATES.map((template) => {
    const draft = MANAGER_TEMPLATE_DRAFT[template];

    return {
      value: template,
      label: draft.name,
      mark: <ManagerFaceMark face={draft.face} size={MANAGER_FACE_SIZE.MESSAGE} />,
      below: (
        <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
          {draft.charter}
        </Text>
      ),
    };
  }),
];

interface ManagerSent {
  readonly request: ManagerCreateRequest;
  readonly access: ManagerAccess;
  readonly choice: ModelChoice;
  readonly from: StartFrom;
}

interface ManagerCardModel {
  readonly choice: ModelChoice | undefined;
  readonly choose: (next: ModelChoice) => void;
  readonly runtime: AgentRuntime | undefined;
  readonly models: readonly CatalogModel[] | undefined;
  readonly modelsFailed: boolean;
  readonly readModels: () => void;
  readonly defaultRead?:
    | { readonly failed: boolean; readonly retry: () => Promise<void> }
    | undefined;
}

interface ManagerCardMachine {
  readonly devices: readonly MacOffer[];
  readonly device: MacOffer | undefined;
  readonly onChoose: (deviceId: string | undefined) => void;
}

function ManagerModelField({ model }: { model: ManagerCardModel }): React.JSX.Element {
  const { choice, defaultRead } = model;

  return (
    <FormField label="Model">
      {() =>
        choice !== undefined ? (
          <AgentModelChip
            model={{ choice, note: undefined, choose: model.choose, runtime: model.runtime }}
            models={model.models}
            modelsFailed={model.modelsFailed}
            readModels={model.readModels}
            usage={undefined}
            look={CHIP_LOOK.FIELD}
            width={CHIP_WIDTH.FIELD}
            startsNew
          />
        ) : defaultRead?.failed === true ? (
          <ErrorState
            failure={unreadShown(FAILURE_SURFACE.AGENT_DEFAULTS_READ)}
            onRetry={() => void defaultRead.retry()}
          >
            {readFailedWords("your default model")}
          </ErrorState>
        ) : (
          <Spinner delay label={loadingWords("your default model")} />
        )
      }
    </FormField>
  );
}

function ManagerAdvanced({
  form,
  machine,
  model,
}: {
  form: FormDialog;
  machine: ManagerCardMachine;
  model: ManagerCardModel;
}): React.JSX.Element {
  const modelUnread = model.choice === undefined && model.defaultRead?.failed === true;

  return (
    <Disclosure key={String(modelUnread)} defaultOpen={modelUnread}>
      <DisclosureSummary>{ADVANCED}</DisclosureSummary>
      <DisclosureBody inset={DISCLOSURE_BODY.FLUSH}>
        <Stack>
          <FormField label="Machine">
            {() => (
              <NewTaskRunsOnChip
                devices={machine.devices}
                device={machine.device}
                disabled={form.settling}
                narrow={false}
                look={CHIP_LOOK.FIELD}
                width={CHIP_WIDTH.FIELD}
                onChoose={machine.onChoose}
              />
            )}
          </FormField>
          <ManagerModelField model={model} />
        </Stack>
      </DisclosureBody>
    </Disclosure>
  );
}

function ManagerCard({
  form,
  start,
  field,
  name,
  instructions,
  access,
  workspace,
  face,
  machine,
  model,
}: {
  form: FormDialog;
  start: { readonly from: StartFrom; readonly pick: (next: StartFrom) => void };
  field: React.RefObject<HTMLInputElement | null>;
  name: { readonly value: string; readonly onChange: (next: string) => void };
  instructions: { readonly value: string; readonly onChange: (next: string) => void };
  access: {
    readonly value: ManagerAccess;
    readonly onChange: (next: ManagerAccess) => void;
  };
  workspace: Workspace | undefined;
  face: {
    readonly value: ManagerFace | undefined;
    readonly onChange: (next: ManagerFace) => void;
  };
  machine: ManagerCardMachine;
  model: ManagerCardModel;
}): React.JSX.Element {
  const words = CARD_WORDS;

  return (
    <Dialog
      open={form.open}
      title={words.title}
      subtitle={words.subtitle}
      size={DIALOG_SIZE.SPLIT}
      busy={form.settling}
      refused={form.refusal !== undefined}
      initialFocus={field}
      onDismiss={form.dismiss}
      actions={
        <DialogActions
          onCancel={form.dismiss}
          act={{
            verb: words.verb,
            tone: DIALOG_TONE.PRIMARY,
            running: words.running,
            ...form.act,
          }}
        />
      }
    >
      <DialogColumns
        start={
          <ChoiceList<StartFrom>
            legend={START_WORDS.LEGEND}
            look={CHOICE_LOOK.ROWS}
            density={CHOICE_DENSITY.COMPACT}
            value={[start.from]}
            options={START_OPTIONS}
            disabled={form.settling}
            onChange={([next]) => start.pick(next ?? SCRATCH)}
          />
        }
        end={
          <>
            <FormField
              label={NAME_WORDS.LABEL}
              description={name.value.trim() === "" ? NAME_WORDS.ASKED : undefined}
              error={form.refusal}
            >
              {(control) => (
                <TextField
                  ref={field}
                  field={control}
                  spellCheck={false}
                  placeholder={NAME_WORDS.PLACEHOLDER}
                  counter
                  maxLength={AGENT_BOUNDS.MAX_TITLE_CHARS}
                  value={name.value}
                  disabled={form.settling}
                  onEnter={form.submit}
                  onChange={name.onChange}
                />
              )}
            </FormField>
            {workspace === undefined ? null : (
              <ManagerAccessField
                access={access.value}
                onChange={access.onChange}
                workspace={workspace}
              />
            )}
            <FormField label="Face">
              {() => (
                <RecentManagerFacePicker
                  key={start.from}
                  face={face.value}
                  height={ICON_PICKER_HEIGHT.HUG}
                  onChange={face.onChange}
                />
              )}
            </FormField>
            <FormField label={INSTRUCTIONS_WORDS.LABEL}>
              {(control) => (
                <PromptEditor
                  field={control}
                  label={INSTRUCTIONS_WORDS.LABEL}
                  value={instructions.value}
                  disabled={form.settling}
                  placeholder={INSTRUCTIONS_WORDS.PLACEHOLDER}
                  maxLength={AGENT_BOUNDS.MAX_INSTRUCTIONS_CHARS}
                  rows={INSTRUCTIONS_ROWS}
                  onChange={instructions.onChange}
                />
              )}
            </FormField>
            <ManagerAdvanced form={form} machine={machine} model={model} />
          </>
        }
      />
    </Dialog>
  );
}

interface ManagerProposalEdit {
  readonly subject: string;
  readonly request: ManagerProposal["request"];
}

export interface NewManagerAsk {
  readonly ask: (proposed?: ManagerProposalEdit) => void;
  readonly dialog: React.JSX.Element;
}

export function useNewManagerDialog({
  tasks,
  onOpen,
}: {
  tasks: Pick<TasksControl, "newTask" | "workspace" | "workspaces" | "signedIn">;
  onOpen: (agentId: string, home: string) => void;
}): NewManagerAsk {
  const { newTask } = tasks;
  const demo = useInDemo();

  const homeOf = (id: string) => {
    const made = tasks.workspaces.find((each) => each.id === id);

    return made?.slug ?? id;
  };

  const [sentIn, setSentIn] = useState<string | undefined>(undefined);
  const workspaceId = sentIn ?? tasks.workspace?.id;
  const [name, setName] = useState("");
  const [picked, setPicked] = useState<ModelChoice | undefined>(undefined);
  const [face, setFace] = useState<ManagerFace | undefined>(undefined);
  const [instructions, setInstructions] = useState("");
  const [access, setAccess] = useState(EVERYONE_ACCESS);
  const [from, setFrom] = useState<StartFrom>(SCRATCH);

  const field = useRef<HTMLInputElement | null>(null);
  const key = useRef<string>(crypto.randomUUID());
  const proposal = useRef<string | undefined>(undefined);
  const sentOn = useRef<TaskRunsOnRequest | undefined>(undefined);

  const drawnDefault = useAgentDefault();
  const choice = picked ?? drawnDefault.choice;

  const devices = useMemo(
    () => macsIn(newTask.devices ?? NO_DEVICES, newTask.teammateMacs, workspaceId),
    [newTask.devices, newTask.teammateMacs, workspaceId],
  );

  const runsOnPick = useNewTaskRunsOn(devices);
  const { device, choose: chooseDevice } = runsOnPick;
  const [openedOn, setOpenedOn] = useState<number | undefined>(undefined);
  const { modelsRead } = useNewTaskShown();
  const devicesRead = useDevicesRead(modelsRead, runsOnPick.onDevice, openedOn);
  const devicesUnread = devicesRead.unread || runsOnPick.unread;
  const toast = useToast();

  const models = useMemo(() => modelsRunOn(newTask.models, device), [newTask.models, device]);

  const editAgain = (sent: ManagerSent) => {
    const { request } = sent;

    key.current = request.idempotencyKey;
    proposal.current = request.proposal;
    sentOn.current = request.runsOn;
    setSentIn(request.workspaceId);
    setName(request.name);
    setFace(request.face);
    setInstructions(request.instructions ?? "");
    setAccess(sent.access);
    setPicked(sent.choice);
    setFrom(sent.from);
    confirm.ask();
  };

  const accountId = useAppStateSlice(selectAccountId);
  const { mutateAsync: createManager } = useMutation(actMutation(ACT_KIND.AGENTS_CREATE_MANAGER));

  const { mutateAsync: addMember } = useMutation(actMutation(ACT_KIND.AGENTS_ADD_MEMBER));

  const addNamed = async (agentId: string, people: readonly string[]) => {
    for (const userId of people) {
      const answer = await addMember({ agentId, userId }).catch(memberUnreached);

      if ("failure" in answer) {
        toastFailure({
          words: managerMemberRefusedNote(answer.failure),
          surface: FAILURE_SURFACE.MANAGER_CREATE,
          cause: answer,
          about: { agentId },
        });
      }
    }
  };

  const createAtOnce = (sent: ManagerSent) => {
    const { request } = sent;
    const { idempotencyKey } = request;

    managerAsked({
      key: idempotencyKey,
      accountId,
      workspaceId: request.workspaceId,
      name: request.name,
      face: request.face,
      model: request.model,
      effort: request.effort,
      at: Date.now(),
    });
    void createManager(request)
      .catch(unreachedAs(AGENT_CALL_FAILURE.UNANSWERED))
      .then((answer) => {
        if ("agent" in answer) {
          managerMade(idempotencyKey, answer.agent.id);
          void addNamed(answer.agent.id, managerAccessSent(sent.access).addAfter);
          onOpen(answer.agent.id, homeOf(request.workspaceId));

          return;
        }

        managerLetGo(idempotencyKey);
        toast({
          words: createFailureWords(answer.failure),
          tone: STATUS_TONE.DANGER,
          failure: { surface: FAILURE_SURFACE.MANAGER_CREATE, cause: answer },
          action: {
            label: EDIT_AGAIN,
            onPress: () => editAgain(sent),
          },
          persists: true,
        });
      });
  };

  const creating = useMutation({
    mutationKey: [ACT_KIND.AGENTS_CREATE_MANAGER, workspaceId],
    mutationFn: async (): Promise<ActionResult> => {
      const trimmed = name.trim();

      if (trimmed === "") return refused(NAME_ASKED);

      if (workspaceId === undefined || choice === undefined) {
        return refused(createFailureWords(AGENT_CALL_FAILURE.UNANSWERED));
      }

      const runsOn = newTaskRunsOn(device);

      if (sentOn.current !== undefined && !sameRunsOn(sentOn.current, runsOn)) {
        key.current = crypto.randomUUID();
      }

      sentOn.current = runsOn;

      const request = {
        idempotencyKey: key.current,
        workspaceId,
        name: trimmed,
        runsOn,
        model: choice.model,
        effort: choice.effort,
        ...(face === undefined ? undefined : { face }),
        ...(instructions.trim() === "" ? undefined : { instructions: instructions.trim() }),
        ...managerAccessSent(access).create,
        ...(proposal.current === undefined ? undefined : { proposal: proposal.current }),
      };

      createAtOnce({ request, access, choice, from });

      return { status: ACTION_RESULT_STATUS.ACCEPTED };
    },
  });

  const confirmAct = useConfirmAct(creating, {
    send: () => creating.mutateAsync(),
    failed: refusedWith,
  });

  const confirm = useConfirmDialog(confirmAct, confirmFailure(FAILURE_SURFACE.MANAGER_CREATE), {
    subject: tasks.signedIn,
  });

  const valid =
    name.trim() !== "" && choice !== undefined && workspaceId !== undefined && !devicesUnread;

  const form = useFormDialog(confirm, valid);

  const changed = () => {
    key.current = crypto.randomUUID();
    sentOn.current = undefined;

    if (confirm.rejection !== undefined) confirm.ask();
  };

  const fill = (next: StartFrom) => {
    const draft = next === SCRATCH ? undefined : MANAGER_TEMPLATE_DRAFT[next];

    setFrom(next);
    setName(draft?.name ?? "");
    setFace(draft?.face);
    setInstructions(draft?.instructions ?? "");
    changed();
  };

  const dialog = (
    <ManagerCard
      form={form}
      start={{ from, pick: fill }}
      field={field}
      name={{
        value: name,
        onChange: (next) => {
          setName(next);
          changed();
        },
      }}
      instructions={{
        value: instructions,
        onChange: (next) => {
          setInstructions(next);
          changed();
        },
      }}
      access={{
        value: access,
        onChange: (next) => {
          if (form.settling) return;
          setAccess(next);
          changed();
        },
      }}
      workspace={tasks.workspaces.find((each) => each.id === workspaceId)}
      face={{
        value: face,
        onChange: (next) => {
          if (form.settling) return;
          setFace(next);
          changed();
        },
      }}
      machine={{
        devices,
        device,
        onChoose: (deviceId) => {
          chooseDevice(deviceId);
          changed();
        },
      }}
      model={{
        choice,
        choose: (next) => {
          setPicked(next);
          changed();
        },
        runtime: undefined,
        models,
        modelsFailed: newTask.modelsFailed,
        readModels: newTask.readModels,
        defaultRead: drawnDefault,
      }}
    />
  );

  return {
    ask: (proposed) => {
      if (demo) {
        inviteFromDemo();

        return;
      }

      const request = proposed?.request;

      key.current = crypto.randomUUID();
      proposal.current = proposed?.subject;
      sentOn.current = undefined;
      setSentIn(undefined);
      setOpenedOn(modelsRead.generation);
      setName(request?.name ?? "");
      setPicked(
        request === undefined ? undefined : { model: request.model, effort: request.effort },
      );
      setFace(request?.face);
      setInstructions(request?.instructions ?? "");
      setAccess(managerAccessAsked(request?.privateTo));
      setFrom(SCRATCH);
      newTask.readModels();
      confirm.ask();
    },
    dialog,
  };
}
