import { managerCreateRefusalWords, startFailureWords } from "@repo/features/agent-refusal-words";
import { AGENT_CALL_FAILURE, type AgentCallFailure } from "@repo/features/agent-view";
import { AGENT_BOUNDS } from "@repo/features/agent-wire";
import { FEATURE_FLAG } from "@repo/features/feature-flags";
import type { ManagerFace } from "@repo/features/manager-face";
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
  DISCLOSURE_SUMMARY,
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
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import { ACTION_RESULT_STATUS, type ActionResult } from "@repo/wire";
import { useMutation } from "@tanstack/react-query";
import { useMemo, useRef, useState } from "react";
import { useAgentDefault } from "../account-choices.js";
import { unreachedAs } from "../act.js";
import { actMutation } from "../act-mutations.js";
import { refusedWith, useConfirmAct } from "../confirm-act.js";
import { inviteFromDemo, useInDemo } from "../demo-invite.js";
import { confirmFailure, unreadShown } from "../failure-report.js";
import { useFeatureFlag } from "../feature-flags.js";
import {
  MANAGER_FACE_SIZE,
  ManagerFace as ManagerFaceMark,
  ManagerFaceNewSeat,
} from "../manager-face/manager-face.js";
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
import { ManagerAccessField } from "./manager-access-field.js";
import { RecentManagerFacePicker } from "./manager-face-recent.js";
import { type FormDialog, useFormDialog } from "./use-form-dialog.js";

export const NEW_MANAGER = "New Manager";

const NO_DEVICES: readonly never[] = [];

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

const ONLY_NAME_WORDS = {
  LABEL: "Name",
  PLACEHOLDER: "Name your Manager",
} as const;

const TITLE_WORDS = {
  LABEL: "Title",
  PLACEHOLDER: "Release manager",
} as const;

const NAME_WORDS = {
  LABEL: "Name",
  PLACEHOLDER: "Alex",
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
  readonly choice: ModelChoice;
  readonly from: StartFrom;
}

interface ManagerOpening {
  readonly id: string;
  readonly openedOn: number;
  readonly request: Partial<ManagerCreateRequest> | undefined;
  readonly choice: ModelChoice | undefined;
  readonly from: StartFrom;
}

interface ManagerCardModel {
  readonly choice: ModelChoice | undefined;
  readonly choose: (next: ModelChoice) => void;
  readonly models: readonly CatalogModel[] | undefined;
  readonly modelsFailed: boolean;
  readonly readModels: () => void;
  readonly defaultRead: { readonly failed: boolean; readonly retry: () => Promise<void> };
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
            model={{ choice, note: undefined, choose: model.choose, runtime: undefined }}
            models={model.models}
            modelsFailed={model.modelsFailed}
            readModels={model.readModels}
            usage={undefined}
            look={CHIP_LOOK.FIELD}
            width={CHIP_WIDTH.FIELD}
            startsNew
          />
        ) : defaultRead.failed ? (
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
  const modelUnread = model.choice === undefined && model.defaultRead.failed;

  return (
    <Disclosure key={String(modelUnread)} defaultOpen={modelUnread}>
      <DisclosureSummary look={DISCLOSURE_SUMMARY.FIELD}>{ADVANCED}</DisclosureSummary>
      <DisclosureBody inset={DISCLOSURE_BODY.NONE}>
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
  personalName,
  instructions,
  privateTo,
  workspace,
  face,
  machine,
  model,
  onExited,
}: {
  form: FormDialog;
  start: { readonly from: StartFrom; readonly pick: (next: StartFrom) => void };
  field: React.RefObject<HTMLInputElement | null>;
  name: { readonly value: string; readonly onChange: (next: string) => void };
  personalName: { readonly value: string; readonly onChange: (next: string) => void } | undefined;
  instructions: { readonly value: string; readonly onChange: (next: string) => void };
  privateTo: {
    readonly value: readonly string[] | undefined;
    readonly onChange: (next: readonly string[] | undefined) => void;
  };
  workspace: Workspace | undefined;
  face: {
    readonly value: ManagerFace | undefined;
    readonly onChange: (next: ManagerFace) => void;
  };
  machine: ManagerCardMachine;
  model: ManagerCardModel;
  onExited: () => void;
}): React.JSX.Element {
  const nameWords = personalName === undefined ? ONLY_NAME_WORDS : TITLE_WORDS;

  return (
    <Dialog
      open={form.open}
      title={CARD_WORDS.title}
      subtitle={CARD_WORDS.subtitle}
      size={DIALOG_SIZE.SPLIT}
      busy={form.settling}
      refused={form.refusal !== undefined}
      initialFocus={field}
      onDismiss={form.dismiss}
      onExited={onExited}
      actions={
        <DialogActions
          onCancel={form.dismiss}
          act={{
            verb: CARD_WORDS.verb,
            tone: DIALOG_TONE.PRIMARY,
            running: CARD_WORDS.running,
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
            flush
            value={[start.from]}
            options={START_OPTIONS}
            disabled={form.settling}
            onChange={([next]) => start.pick(next ?? SCRATCH)}
          />
        }
        end={
          <>
            <FormField
              label={nameWords.LABEL}
              count={{ length: name.value.length, limit: AGENT_BOUNDS.MAX_TITLE_CHARS }}
              error={form.refusal}
            >
              {(control) => (
                <TextField
                  ref={field}
                  field={control}
                  spellCheck={false}
                  placeholder={nameWords.PLACEHOLDER}
                  maxLength={AGENT_BOUNDS.MAX_TITLE_CHARS}
                  value={name.value}
                  disabled={form.settling}
                  onEnter={form.submit}
                  onChange={name.onChange}
                />
              )}
            </FormField>
            {personalName === undefined ? null : (
              <FormField
                label={NAME_WORDS.LABEL}
                optional
                count={{ length: personalName.value.length, limit: AGENT_BOUNDS.MAX_TITLE_CHARS }}
              >
                {(control) => (
                  <ReplayPrivate>
                    <TextField
                      field={control}
                      spellCheck={false}
                      placeholder={NAME_WORDS.PLACEHOLDER}
                      maxLength={AGENT_BOUNDS.MAX_TITLE_CHARS}
                      value={personalName.value}
                      disabled={form.settling}
                      onEnter={form.submit}
                      onChange={personalName.onChange}
                    />
                  </ReplayPrivate>
                )}
              </FormField>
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
            {workspace === undefined ? null : (
              <ManagerAccessField
                value={privateTo.value}
                onChange={privateTo.onChange}
                workspace={workspace}
                disabled={form.settling}
              />
            )}
            <ManagerAdvanced form={form} machine={machine} model={model} />
          </>
        }
      />
    </Dialog>
  );
}

type NewManagerTasks = Pick<TasksControl, "newTask" | "workspace" | "workspaces" | "signedIn">;

function NewManagerForm({
  opening,
  tasks,
  onOpen,
  onEditAgain,
  onExited,
}: {
  opening: ManagerOpening;
  tasks: NewManagerTasks;
  onOpen: (agentId: string, home: string) => void;
  onEditAgain: (sent: ManagerSent) => void;
  onExited: () => void;
}): React.JSX.Element {
  const { request: draft, openedOn } = opening;
  const { newTask } = tasks;

  const homeOf = (id: string) => {
    const made = tasks.workspaces.find((each) => each.id === id);

    return made?.slug ?? id;
  };

  const workspaceId = draft?.workspaceId ?? tasks.workspace?.id;
  const [name, setName] = useState(draft?.name ?? "");
  const [personalName, setPersonalName] = useState(draft?.personalName ?? "");
  const personalNames = useFeatureFlag(FEATURE_FLAG.MANAGER_PERSONAL_NAME) === true;
  const [picked, setPicked] = useState(opening.choice);
  const [face, setFace] = useState(draft?.face);
  const [instructions, setInstructions] = useState(draft?.instructions ?? "");
  const [privateTo, setPrivateTo] = useState(draft?.privateTo);
  const [from, setFrom] = useState(opening.from);

  const field = useRef<HTMLInputElement | null>(null);
  const key = useRef<string>(draft?.idempotencyKey ?? crypto.randomUUID());
  const sentOn = useRef<TaskRunsOnRequest | undefined>(draft?.runsOn);

  const drawnDefault = useAgentDefault();
  const choice = picked ?? drawnDefault.choice;

  const devices = useMemo(
    () => macsIn(newTask.devices ?? NO_DEVICES, newTask.teammateMacs, workspaceId),
    [newTask.devices, newTask.teammateMacs, workspaceId],
  );

  const runsOnPick = useNewTaskRunsOn(devices);
  const { device, choose: chooseDevice } = runsOnPick;
  const { modelsRead } = useNewTaskShown();
  const devicesRead = useDevicesRead(modelsRead, runsOnPick.onDevice, openedOn);
  const devicesUnread = devicesRead.unread || runsOnPick.unread;
  const toast = useToast();

  const models = useMemo(() => modelsRunOn(newTask.models, device), [newTask.models, device]);

  const { mutateAsync: createManager } = useMutation(actMutation(ACT_KIND.AGENTS_CREATE_MANAGER));

  const createAtOnce = (sent: ManagerSent) => {
    const { request } = sent;

    void createManager(request)
      .catch(unreachedAs(AGENT_CALL_FAILURE.UNANSWERED))
      .then((answer) => {
        if ("agent" in answer) {
          onOpen(answer.agent.id, homeOf(request.workspaceId));

          return;
        }

        toast({
          words: createFailureWords(answer.failure),
          tone: STATUS_TONE.DANGER,
          failure: { surface: FAILURE_SURFACE.MANAGER_CREATE, cause: answer },
          action: {
            label: EDIT_AGAIN,
            onPress: () => onEditAgain(sent),
          },
          persists: true,
        });
      });
  };

  const creating = useMutation({
    mutationKey: [ACT_KIND.AGENTS_CREATE_MANAGER, workspaceId],
    mutationFn: async (): Promise<ActionResult> => {
      const trimmed = name.trim();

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
        ...(!personalNames || personalName.trim() === ""
          ? undefined
          : { personalName: personalName.trim() }),
        runsOn,
        model: choice.model,
        effort: choice.effort,
        ...(face === undefined ? undefined : { face }),
        ...(instructions.trim() === "" ? undefined : { instructions: instructions.trim() }),
        ...(privateTo === undefined ? undefined : { privateTo }),
        ...(draft?.proposal === undefined ? undefined : { proposal: draft.proposal }),
      };

      createAtOnce({ request, choice, from });

      return { status: ACTION_RESULT_STATUS.ACCEPTED };
    },
  });

  const confirmAct = useConfirmAct(creating, {
    send: () => creating.mutateAsync(),
    failed: refusedWith,
  });

  const confirm = useConfirmDialog(confirmAct, confirmFailure(FAILURE_SURFACE.MANAGER_CREATE), {
    subject: tasks.signedIn,
    askedFromStart: true,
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
    const template = next === SCRATCH ? undefined : MANAGER_TEMPLATE_DRAFT[next];

    setFrom(next);
    setName(template?.name ?? "");
    setFace(template?.face);
    setInstructions(template?.instructions ?? "");
    changed();
  };

  return (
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
      personalName={
        personalNames
          ? {
              value: personalName,
              onChange: (next) => {
                setPersonalName(next);
                changed();
              },
            }
          : undefined
      }
      instructions={{
        value: instructions,
        onChange: (next) => {
          setInstructions(next);
          changed();
        },
      }}
      privateTo={{
        value: privateTo,
        onChange: (next) => {
          setPrivateTo(next);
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
        models,
        modelsFailed: newTask.modelsFailed,
        readModels: newTask.readModels,
        defaultRead: drawnDefault,
      }}
      onExited={onExited}
    />
  );
}

interface ManagerProposalEdit {
  readonly subject: string;
  readonly request: ManagerProposal["request"];
}

export interface NewManagerAsk {
  readonly ask: (proposed?: ManagerProposalEdit) => void;
  readonly dialog: React.JSX.Element | null;
}

export function useNewManagerDialog({
  tasks,
  onOpen,
}: {
  tasks: NewManagerTasks;
  onOpen: (agentId: string, home: string) => void;
}): NewManagerAsk {
  const demo = useInDemo();
  const { modelsRead } = useNewTaskShown();
  const [opening, setOpening] = useState<ManagerOpening | undefined>(undefined);

  return {
    ask: (proposed) => {
      if (demo) {
        inviteFromDemo();

        return;
      }

      const request = proposed?.request;

      setOpening({
        id: crypto.randomUUID(),
        openedOn: modelsRead.generation,
        request: proposed === undefined ? undefined : { ...request, proposal: proposed.subject },
        choice:
          request === undefined ? undefined : { model: request.model, effort: request.effort },
        from: SCRATCH,
      });
      tasks.newTask.readModels();
    },
    dialog:
      opening === undefined ? null : (
        <NewManagerForm
          key={opening.id}
          opening={opening}
          tasks={tasks}
          onOpen={onOpen}
          onEditAgain={(sent) =>
            setOpening({ ...sent, id: crypto.randomUUID(), openedOn: opening.openedOn })
          }
          onExited={() => setOpening((now) => (now === opening ? undefined : now))}
        />
      ),
  };
}
