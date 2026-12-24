import { startRefusalNote } from "@repo/features/agent-refusal-words";
import { AGENT_STATUS, type ListedAgent } from "@repo/features/agent-wire";
import { FAILURE_REASON, rejectedFailure } from "@repo/features/failure-remedy";
import { choiceRequest } from "@repo/features/model-effort";
import { type ModelChoice, macsIn, pickableMacs } from "@repo/features/models-wire";
import { MANAGER_WORDS } from "@repo/features/task-standing-words";
import { startFailureNote } from "@repo/features/tasks-model";
import {
  CHIP_LOOK,
  CHIP_WIDTH,
  DIALOG_SIZE,
  Dialog,
  type DialogHandle,
  type MenuRow,
  POPOVER_ALIGN,
  VisuallyHidden,
} from "@repo/ui";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import { useAsyncAction } from "@repo/ui/use-async-action";
import { ACTION_RESULT_STATUS } from "@repo/wire";
import { type RefObject, useId, useMemo, useRef, useState } from "react";
import { useAgentDefault } from "../account-choices.js";
import { EDITOR_ROOT_SELECTOR } from "../description-editor/contract.js";
import { Picker } from "../settings/picker-row.js";
import { usePhoneRoom } from "../stage-room.js";
import { useManagerRepository } from "../task-list-collections.js";
import { useDrawnThroughExit } from "../use-held-through-exit.js";
import { AgentComposer } from "./agent-composer.js";
import { modelsRunOn, unrunnableChoice } from "./agent-model.js";
import { useHandedWords } from "./box-words.js";
import { ConnectAgentBanner } from "./connect-agent-banner.js";
import { type HeldStart, managerAgentStart } from "./manager-agent-start.js";
import { MENTION_MENU_SIDE } from "./mention-picker.js";
import type { BoxHeld } from "./refused-send.js";
import { CHIP_PLACE, RepositoryChip } from "./repository-chip.js";
import { NewTaskRunsOnChip, newTaskRunsOn, useNewTaskRunsOn } from "./runs-on.js";
import { useTaskDeleteSend } from "./task-delete.js";
import { useRepositoriesIn } from "./task-repository-menus.js";
import { ManagerMark } from "./task-standing.js";
import type { ComposerNote } from "./use-agent-composer.js";
import type { AgentsControl } from "./use-agents.js";
import { useTaskStartMutation } from "./use-new-task.js";
import { useWorkspaceManagers } from "./workspace-managers.js";

export const MANAGER_AGENT_WORDS = {
  NEW: (manager: string) => `New agent in ${manager}`,
  PLACEHOLDER: (manager: string) => `Describe the work for ${manager}'s new agent`,
  CLOSE: "Close",
  SEARCH: "Search Managers",
  NO_MATCH: "No Managers match",
} as const;

export type ManagerOfAgent = Pick<ListedAgent, "id" | "face" | "workspaceId" | "repository">;

interface ManagerChoice {
  readonly id: string;
  readonly name: string;
  readonly face: ListedAgent["face"];
  readonly repository: string | null;
}

function managerChoices(
  listed: readonly ListedAgent[] | undefined,
  opened: ManagerOfAgent,
  openedName: string,
): readonly ManagerChoice[] {
  const choices = (listed ?? []).map(
    (agent): ManagerChoice => ({
      id: agent.id,
      name: agent.title ?? MANAGER_WORDS,
      face: agent.face,
      repository: agent.repository ?? null,
    }),
  );

  if (choices.some((choice) => choice.id === opened.id)) return choices;

  return [
    { id: opened.id, name: openedName, face: opened.face, repository: opened.repository },
    ...choices,
  ];
}

function managerRows(choices: readonly ManagerChoice[]): readonly MenuRow[] {
  return choices.map((choice) => ({
    id: choice.id,
    label: choice.name,
    icon: <ManagerMark face={choice.face} />,
    terms: [choice.name],
    replayMasked: true,
  }));
}

const NOTHING_TO_STOP = () => Promise.resolve(false);

const EMPTY_HELD: BoxHeld = { text: "", attachments: [] };

const CARD_SELECTOR = '[aria-modal="true"]';

function ManagerAgentCard({
  manager,
  name,
  agents,
  open,
  onClose,
  onExited,
}: {
  manager: ManagerOfAgent;
  name: string;
  agents: AgentsControl;
  open: boolean;
  onClose: () => void;
  onExited: () => void;
}): React.JSX.Element {
  const { workspaceId } = manager;
  const dialog = useRef<DialogHandle>(null);
  const body = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const phone = usePhoneRoom();
  const starting = useAsyncAction<ComposerNote>(rejectedFailure);
  const sendTaskStart = useTaskStartMutation();
  const deleteTask = useTaskDeleteSend();

  const [held, setHeld] = useState<BoxHeld>(EMPTY_HELD);
  const words = useHandedWords(held.text);
  const listed = useWorkspaceManagers(workspaceId, true, true).managers;
  const choices = useMemo(() => managerChoices(listed, manager, name), [listed, manager, name]);
  const [managerId, setManagerId] = useState(manager.id);

  const current = choices.find((choice) => choice.id === managerId) ?? {
    id: manager.id,
    name,
    face: manager.face,
    repository: manager.repository,
  };

  const usual = useManagerRepository(current.id, workspaceId, current.repository);
  const [chosen, setChosen] = useState<string | null | undefined>(undefined);
  const repository = chosen === undefined ? usual : chosen;
  const chooser = useRepositoriesIn()(workspaceId);

  const fallback = useAgentDefault().choice;
  const [picked, setPicked] = useState<ModelChoice | undefined>(undefined);
  const choice = picked ?? fallback;

  const machines = useMemo(
    () =>
      agents.macs === undefined
        ? []
        : pickableMacs(macsIn(agents.macs, agents.teammateMacs, workspaceId)),
    [agents.macs, agents.teammateMacs, workspaceId],
  );

  const runsOn = useNewTaskRunsOn(machines);

  const models = useMemo(
    () => modelsRunOn(agents.models, runsOn.device),
    [agents.models, runsOn.device],
  );

  const unpaid =
    models === undefined || choice === undefined ? undefined : unrunnableChoice(models, choice);

  const field = useMemo(
    (): RefObject<HTMLElement | null> => ({
      get current() {
        const card = body.current?.closest<HTMLElement>(CARD_SELECTOR) ?? null;

        return body.current?.querySelector<HTMLElement>(EDITOR_ROOT_SELECTOR) ?? card;
      },
    }),
    [],
  );

  const sent = useRef<HeldStart | undefined>(undefined);

  const send = () => {
    const prompt = held.text.trim();

    if (prompt === "" || unpaid !== undefined || starting.running) return;

    const start = managerAgentStart(
      sent.current,
      {
        workspaceId,
        managerAgentId: current.id,
        repository,
        agent: {
          prompt,
          ...(choice === undefined ? undefined : choiceRequest(choice)),
          runsOn: newTaskRunsOn(runsOn.device),
        },
      },
      () => crypto.randomUUID(),
    );

    sent.current = start.held;

    void starting.run(async () => {
      const answer = await sendTaskStart(start.request);

      if ("failure" in answer) {
        return {
          reason: FAILURE_REASON.OTHER,
          text: startFailureNote(answer.failure),
          cause: answer,
        };
      }

      const started = answer.agentStart;

      if (started !== undefined && "failure" in started) {
        sent.current = undefined;
        const deleted = await deleteTask(answer.taskId);

        const left = deleted.status === ACTION_RESULT_STATUS.ACCEPTED ? null : answer.taskId;

        return { ...startRefusalNote(started, left), cause: started };
      }

      sent.current = undefined;
      setHeld(EMPTY_HELD);
      onClose();

      return undefined;
    });
  };

  const labels = phone
    ? {
        size: DIALOG_SIZE.PAGE_SHEET,
        title: MANAGER_AGENT_WORDS.NEW(current.name),
        titleReplayMasked: true,
        closeLabel: MANAGER_AGENT_WORDS.CLOSE,
      }
    : { size: DIALOG_SIZE.COMPOSER, labelledBy: titleId };

  return (
    <Dialog
      open={open}
      {...labels}
      ref={dialog}
      busy={starting.running}
      initialFocus={field}
      onDismiss={() => {
        if (!starting.running) onClose();
      }}
      onExited={onExited}
    >
      <div className="new-task flex min-h-0 flex-col gap-block-gap" ref={body}>
        <div className="new-task-composer flex min-w-0 flex-col gap-control-gap">
          <div className="flex min-w-0 flex-wrap items-center gap-item-gap">
            {phone ? null : (
              <VisuallyHidden id={titleId}>
                <ReplayPrivate>{MANAGER_AGENT_WORDS.NEW(current.name)}</ReplayPrivate>
              </VisuallyHidden>
            )}
            <Picker
              label={MANAGER_WORDS}
              value={current.id}
              valueLabel={current.name}
              valueReplayMasked
              valueIcon={<ManagerMark face={current.face} />}
              rows={managerRows(choices)}
              placeholder={MANAGER_AGENT_WORDS.SEARCH}
              noMatch={MANAGER_AGENT_WORDS.NO_MATCH}
              align={POPOVER_ALIGN.START}
              width={CHIP_WIDTH.AUTO}
              look={CHIP_LOOK.FIELD}
              disabled={starting.running}
              onPick={(id) => {
                setManagerId(id);

                if (starting.refusal !== undefined) starting.clear();
              }}
            />
            <RepositoryChip
              key={workspaceId}
              place={CHIP_PLACE.FIELD}
              width={CHIP_WIDTH.AUTO}
              align={POPOVER_ALIGN.START}
              value={repository}
              chooser={chooser}
              onChoose={setChosen}
              onClear={() => setChosen(null)}
            />
          </div>
          {unpaid === undefined || models === undefined ? null : (
            <ConnectAgentBanner models={models} unpaid={unpaid} />
          )}
          <AgentComposer
            status={AGENT_STATUS.STARTING}
            composer={{
              held: { words, attachments: held.attachments },
              updateHeld: (next) => {
                setHeld((was) => next(was) ?? was);

                if (starting.refusal !== undefined) starting.clear();
              },
              sending: starting.running,
              note: starting.refusal,
              closed: undefined,
              send,
              retry: send,
              sent: [],
            }}
            sendable={unpaid === undefined}
            takesFiles={false}
            firstPlaceholder={MANAGER_AGENT_WORDS.PLACEHOLDER(current.name)}
            model={
              choice === undefined ? undefined : { choice, note: undefined, choose: setPicked }
            }
            models={models}
            modelsFailed={agents.modelsFailed}
            readModels={agents.readModels}
            usage={undefined}
            servers={undefined}
            skills={undefined}
            onStop={NOTHING_TO_STOP}
            followsUp={false}
            focusedByOwner
            onLeave={() => dialog.current?.dismiss()}
            listSide={MENTION_MENU_SIDE.ABOVE}
            tools={(narrow) => (
              <NewTaskRunsOnChip
                devices={machines}
                device={runsOn.device}
                disabled={starting.running}
                narrow={narrow}
                onChoose={runsOn.choose}
              />
            )}
          />
        </div>
      </div>
    </Dialog>
  );
}

export function ManagerAgentDialog({
  manager,
  name,
  agents,
  open,
  onClose,
}: {
  manager: ManagerOfAgent;
  name: string;
  agents: AgentsControl;
  open: boolean;
  onClose: () => void;
}): React.JSX.Element | null {
  const { drawn, onExited } = useDrawnThroughExit(open);

  if (!drawn) return null;

  return (
    <ManagerAgentCard
      manager={manager}
      name={name}
      agents={agents}
      open={open}
      onClose={onClose}
      onExited={onExited}
    />
  );
}
