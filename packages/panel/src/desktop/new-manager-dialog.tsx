import { managerCreateRefusalWords, startFailureWords } from "@repo/features/agent-refusal-words";
import { AGENT_CALL_FAILURE, type AgentCallFailure } from "@repo/features/agent-view";
import { AGENT_BOUNDS, type AgentRuntime } from "@repo/features/agent-wire";
import type { ManagerFace } from "@repo/features/manager-face";
import {
  MANAGER_TEMPLATE_DRAFT,
  MANAGER_TEMPLATES,
  type ManagerTemplate,
} from "@repo/features/manager-templates";
import type { ManagerCreateRequest } from "@repo/features/manager-wire";
import type { CatalogModel, MacOffer, ModelChoice } from "@repo/features/models-wire";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import type { TaskRunsOnRequest } from "@repo/features/task-wire";
import { readFailedWords, readingWords } from "@repo/features/words";
import { ACT_KIND } from "@repo/host/acts";
import { EXPERIMENT } from "@repo/settings";
import {
  BUTTON_VARIANT,
  Button,
  CHIP_LOOK,
  CHIP_WIDTH,
  DIALOG_SIZE,
  DIALOG_TONE,
  DISCLOSURE_BODY,
  Dialog,
  DialogActions,
  Disclosure,
  DisclosureBody,
  DisclosureSummary,
  ErrorState,
  FormField,
  Inline,
  Spinner,
  STATUS_TONE,
  Stack,
  SUGGESTION_CARD_COLUMNS,
  SuggestionCard,
  SuggestionCardGrid,
  TEXT_BUTTON_TONE,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
  TextArea,
  TextButton,
  TextField,
  useConfirmDialog,
} from "@repo/ui";
import { MANAGER_FACE_SIZE, ManagerFace as ManagerFaceMark } from "@repo/ui/manager-face";
import { ReplayMask } from "@repo/ui/session-replay-marks";
import { ACTION_RESULT_STATUS, type ActionResult } from "@repo/wire";
import { useMutation } from "@tanstack/react-query";
import { useMemo, useRef, useState } from "react";
import { useAgentDefault } from "../account-choices.js";
import { askAct, unreachedAs } from "../act.js";
import { actMutation } from "../act-mutations.js";
import { refusedWith, useConfirmAct } from "../confirm-act.js";
import { confirmFailure, unreadShown } from "../failure-report.js";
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
import { useWorkspaceExperiment } from "../workspace-experiments.js";
import { RecentManagerFaceWell } from "./manager-face-recent.js";
import { managerAsked, managerLetGo, managerMade } from "./pending-managers.js";
import { type FormDialog, useFormDialog } from "./use-form-dialog.js";

export const NEW_MANAGER = "New Manager";

const NO_DEVICES: readonly never[] = [];

const NAME_ASKED = "Name the Manager.";

/** A refused create's toast action, which opens the form again as it was left. */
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
  verb: "Create Manager",
  running: "Creating Manager",
} as const;

const FACE_PICKED_FOR_YOU =
  "One no other Manager here wears is picked for you, unless you choose one.";

const INSTRUCTIONS_WORDS = {
  SUMMARY: "Instructions (optional)",
  LABEL: "Instructions",
  PLACEHOLDER: "What it owns, how it works, who to ask…",
} as const;

const TEMPLATE_WORDS = {
  SUBTITLE: "Start from a template, then make it yours. Everything stays editable.",
  OWN: "Create your own",
  CHANGE: "Change template",
  CHOOSE: "Choose a template",
  SCRATCH: "From scratch.",
} as const;

function fromTemplateWords(template: ManagerTemplate): string {
  return `From the ${MANAGER_TEMPLATE_DRAFT[template].name} template.`;
}

const MANAGER_STEP = {
  TEMPLATES: "templates",
  FORM: "form",
} as const;

type ManagerStep = (typeof MANAGER_STEP)[keyof typeof MANAGER_STEP];

interface ManagerCardStart {
  readonly step: ManagerStep;
  readonly template: ManagerTemplate | undefined;
  readonly pick: (template: ManagerTemplate) => void;
  readonly createOwn: () => void;
  readonly changeTemplate: () => void;
}

function ManagerTemplateGrid({
  pick,
}: {
  pick: (template: ManagerTemplate) => void;
}): React.JSX.Element {
  return (
    <SuggestionCardGrid columns={SUGGESTION_CARD_COLUMNS.THREE}>
      {MANAGER_TEMPLATES.map((template) => {
        const draft = MANAGER_TEMPLATE_DRAFT[template];

        return (
          <SuggestionCard
            key={template}
            glyph={<ManagerFaceMark face={draft.face} size={MANAGER_FACE_SIZE.MESSAGE} />}
            name={draft.name}
            detail={draft.charter}
            onPress={() => pick(template)}
          />
        );
      })}
    </SuggestionCardGrid>
  );
}

function ManagerTemplateLine({ start }: { start: ManagerCardStart }): React.JSX.Element {
  return (
    <Inline>
      <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
        {start.template === undefined ? TEMPLATE_WORDS.SCRATCH : fromTemplateWords(start.template)}
      </Text>
      <TextButton tone={TEXT_BUTTON_TONE.ACCENT} onClick={start.changeTemplate}>
        {start.template === undefined ? TEMPLATE_WORDS.CHOOSE : TEMPLATE_WORDS.CHANGE}
      </TextButton>
    </Inline>
  );
}

export interface ManagerCardModel {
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

function ManagerCard({
  form,
  start,
  field,
  name,
  face,
  machine,
  model,
  instructions,
}: {
  form: FormDialog;
  start: ManagerCardStart;
  field: React.RefObject<HTMLInputElement | null>;
  name: { readonly value: string; readonly onChange: (next: string) => void };
  face: {
    readonly value: ManagerFace | undefined;
    readonly onChange: (next: ManagerFace) => void;
  };
  machine: {
    readonly devices: readonly MacOffer[];
    readonly device: MacOffer | undefined;
    readonly onChoose: (deviceId: string | undefined) => void;
  };
  model: ManagerCardModel;
  instructions: { readonly value: string; readonly onChange: (next: string) => void };
}): React.JSX.Element {
  const words = CARD_WORDS;
  const [facePicking, setFacePicking] = useState(false);
  const { choice, defaultRead } = model;
  const picking = start.step === MANAGER_STEP.TEMPLATES;

  return (
    <Dialog
      open={form.open}
      title={words.title}
      subtitle={picking ? TEMPLATE_WORDS.SUBTITLE : undefined}
      size={picking ? DIALOG_SIZE.WIDE : DIALOG_SIZE.CONFIRM}
      replayUnmasked
      busy={form.settling}
      refused={form.refusal !== undefined}
      initialFocus={picking ? undefined : field}
      onDismiss={form.dismiss}
      actionsStart={
        picking ? (
          <Button variant={BUTTON_VARIANT.OUTLINE} onClick={start.createOwn}>
            {TEMPLATE_WORDS.OWN}
          </Button>
        ) : undefined
      }
      actions={
        picking ? (
          <DialogActions onCancel={form.dismiss} />
        ) : (
          <DialogActions
            onCancel={form.dismiss}
            act={{
              verb: words.verb,
              tone: DIALOG_TONE.PRIMARY,
              running: words.running,
              ...form.act,
            }}
          />
        )
      }
    >
      {picking ? (
        <ManagerTemplateGrid pick={start.pick} />
      ) : (
        <Stack>
          <ManagerTemplateLine start={start} />
          <FormField label="Name" error={form.refusal}>
            {(control) => (
              <TextField
                ref={field}
                field={control}
                spellCheck={false}
                placeholder="Release captain"
                maxLength={AGENT_BOUNDS.MAX_TITLE_CHARS}
                value={name.value}
                disabled={form.settling}
                onEnter={form.submit}
                onChange={name.onChange}
              />
            )}
          </FormField>
          <FormField
            label="Face"
            description={face.value === undefined ? FACE_PICKED_FOR_YOU : undefined}
          >
            {() => (
              <RecentManagerFaceWell
                face={face.value}
                open={facePicking}
                onOpenChange={setFacePicking}
                disabled={form.settling}
                onChange={face.onChange}
              />
            )}
          </FormField>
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
                <Spinner delay label={readingWords("your default model")} />
              )
            }
          </FormField>
          <Disclosure key={start.template} defaultOpen={start.template !== undefined}>
            <DisclosureSummary>{INSTRUCTIONS_WORDS.SUMMARY}</DisclosureSummary>
            <DisclosureBody inset={DISCLOSURE_BODY.FLUSH}>
              <ReplayMask>
                <TextArea
                  label={INSTRUCTIONS_WORDS.LABEL}
                  placeholder={INSTRUCTIONS_WORDS.PLACEHOLDER}
                  maxLength={AGENT_BOUNDS.MAX_INSTRUCTIONS_CHARS}
                  disabled={form.settling}
                  value={instructions.value}
                  onChange={instructions.onChange}
                  rows={4}
                  grow
                />
              </ReplayMask>
            </DisclosureBody>
          </Disclosure>
        </Stack>
      )}
    </Dialog>
  );
}

export interface NewManagerAsk {
  readonly ask: () => void;
  readonly dialog: React.JSX.Element;
}

export function useNewManagerDialog({
  tasks,
  onOpen,
}: {
  tasks: Pick<TasksControl, "newTask" | "workspace" | "workspaces" | "signedIn">;
  /** Opens the Manager made, under the workspace it was made in, by its slug or id. */
  onOpen: (agentId: string, home: string) => void;
}): NewManagerAsk {
  const { newTask } = tasks;

  // A workspace's step in an address, its slug where it has one, so a Manager made opens under the workspace it was made in.
  const homeOf = (id: string) => {
    const made = tasks.workspaces.find((each) => each.id === id);

    return made?.slug ?? id;
  };

  // The workspace a refused create went to, which its Edit reopens the form in, whatever workspace stands now; none for a form asked afresh.
  const [sentIn, setSentIn] = useState<string | undefined>(undefined);
  const workspaceId = sentIn ?? tasks.workspace?.id;
  const [name, setName] = useState("");
  const [picked, setPicked] = useState<ModelChoice | undefined>(undefined);
  const [face, setFace] = useState<ManagerFace | undefined>(undefined);
  const [instructions, setInstructions] = useState("");
  const [step, setStep] = useState<ManagerStep>(MANAGER_STEP.TEMPLATES);
  const [template, setTemplate] = useState<ManagerTemplate | undefined>(undefined);

  const field = useRef<HTMLInputElement | null>(null);
  const key = useRef<string>(crypto.randomUUID());
  const sentOn = useRef<TaskRunsOnRequest | undefined>(undefined);

  const drawnDefault = useAgentDefault();
  const choice = picked ?? drawnDefault.choice;
  const devices = newTask.devices ?? NO_DEVICES;
  const runsOnPick = useNewTaskRunsOn(devices);
  const { device, choose: chooseDevice } = runsOnPick;
  const [openedOn, setOpenedOn] = useState<number | undefined>(undefined);
  const { modelsRead } = useNewTaskShown();
  const devicesRead = useDevicesRead(modelsRead, runsOnPick.onDevice, openedOn);
  const devicesUnread = devicesRead.unread || runsOnPick.unread;
  const geminiOn = useWorkspaceExperiment(workspaceId, EXPERIMENT.GEMINI);
  const instant = useWorkspaceExperiment(workspaceId, EXPERIMENT.INSTANT_SURFACES);
  const toast = useToast();

  const models = useMemo(
    () => modelsRunOn(newTask.models, device, geminiOn),
    [newTask.models, device, geminiOn],
  );

  /**
   * Reopens the form as the refused create left it, whatever the dialog was
   * asked since, under the key it went under, so the same words sent again
   * land once where an answer was lost; a change to any field takes a key of
   * its own (`changed`).
   */
  const editAgain = (sent: ManagerCreateRequest, sentChoice: ModelChoice) => {
    key.current = sent.idempotencyKey;
    sentOn.current = sent.runsOn;
    setSentIn(sent.workspaceId);
    setName(sent.name);
    setFace(sent.face);
    setInstructions(sent.instructions ?? "");
    setPicked(sentChoice);
    setStep(MANAGER_STEP.FORM);
    confirm.ask();
  };

  const { mutateAsync: createManager } = useMutation(actMutation(ACT_KIND.AGENTS_CREATE_MANAGER));

  const createAtOnce = (request: ManagerCreateRequest, sentChoice: ModelChoice) => {
    const { idempotencyKey } = request;

    managerAsked({
      key: idempotencyKey,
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
            onPress: () => editAgain(request, sentChoice),
            replayUnmasked: true,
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
      };

      // Note that with Instant surfaces on, the dialog closes at once and the Manager stands in the sidebar as Starting until the service answers (`pending-managers.tsx`).
      if (instant) {
        createAtOnce(request, choice);

        return { status: ACTION_RESULT_STATUS.ACCEPTED };
      }

      const answer = await askAct(ACT_KIND.AGENTS_CREATE_MANAGER, request);

      if (!("agent" in answer)) return refused(createFailureWords(answer.failure));
      onOpen(answer.agent.id, homeOf(workspaceId));

      return { status: ACTION_RESULT_STATUS.ACCEPTED };
    },
  });

  const confirmAct = useConfirmAct(creating, {
    send: () => creating.mutateAsync(),
    answered: (answer: ActionResult) => answer,
    failed: refusedWith,
  });

  const confirm = useConfirmDialog(
    { subject: tasks.signedIn, surfaceOpen: true },
    confirmAct,
    confirmFailure(FAILURE_SURFACE.MANAGER_CREATE),
  );

  const valid =
    name.trim() !== "" && choice !== undefined && workspaceId !== undefined && !devicesUnread;

  const form = useFormDialog(confirm, valid);

  const changed = () => {
    key.current = crypto.randomUUID();
    sentOn.current = undefined;

    if (confirm.rejection !== undefined) confirm.ask();
  };

  const fill = (from: ManagerTemplate | undefined) => {
    const draft = from === undefined ? undefined : MANAGER_TEMPLATE_DRAFT[from];

    setTemplate(from);
    setName(draft?.name ?? "");
    setFace(draft?.face);
    setInstructions(draft?.instructions ?? "");
    setStep(MANAGER_STEP.FORM);
    changed();
  };

  const dialog = (
    <ManagerCard
      form={form}
      start={{
        step,
        template,
        pick: fill,
        createOwn: () => fill(undefined),
        // Note that the grid holds no act, so leaving the form while Create runs would drop the button whose landing closes the dialog.
        changeTemplate: () => {
          if (!form.settling) setStep(MANAGER_STEP.TEMPLATES);
        },
      }}
      field={field}
      name={{
        value: name,
        onChange: (next) => {
          setName(next);
          changed();
        },
      }}
      face={{
        value: face,
        onChange: (next) => {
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
      instructions={{
        value: instructions,
        onChange: (next) => {
          setInstructions(next);
          changed();
        },
      }}
    />
  );

  return {
    ask: () => {
      key.current = crypto.randomUUID();
      sentOn.current = undefined;
      setSentIn(undefined);
      setOpenedOn(modelsRead.generation);
      setName("");
      setPicked(undefined);
      setFace(undefined);
      setInstructions("");
      setStep(MANAGER_STEP.TEMPLATES);
      setTemplate(undefined);
      newTask.readModels();
      confirm.ask();
    },
    dialog,
  };
}
