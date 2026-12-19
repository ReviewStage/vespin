import { signedInAccountId } from "@repo/credentials/snapshot";
import {
  ALLOWED_COMMANDS_WRITE_FAILURE,
  type AllowedCommandsWriteAnswerView,
} from "@repo/features/agent-view";
import {
  allowedCommandWords,
  samePrefix,
  TYPED_COMMAND_REFUSAL,
  type TypedCommandRefusal,
  typedCommandPrefix,
} from "@repo/features/allowed-command-model";
import type { AllowedCommand } from "@repo/features/allowed-command-wire";
import { agentName } from "@repo/features/model-label";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { loadingWords, type Noun, noneYetWords, readFailedWords } from "@repo/features/words";
import { ACT_KIND } from "@repo/host/acts";
import type { AppSending } from "@repo/host/app-state";
import {
  BUTTON_VARIANT,
  Button,
  EditActions,
  PlusIcon,
  SETTINGS_ROW_CONTROLS,
  SETTINGS_ROW_STATE,
  SETTINGS_SKELETON_CONTROL,
  type SettingsRowSkeletonLayout,
  SettingsRowStateLine,
  SettingsRowsSkeleton,
  SettingsSection,
  TEXT_FIELD_SIZE,
  TEXT_FONT,
  TEXT_VARIANT,
  Text,
  TextField,
  TIME_LOOK,
  Time,
} from "@repo/ui";
import { ACTOR_KIND, ACTOR_STATE, type Actor } from "@repo/ui/actor-model";
import { GLYPH } from "@repo/ui/icons";
import { inputProblem, type ShownError } from "@repo/ui/reported-failure";
import { ReplayMask } from "@repo/ui/session-replay-marks";
import { useMutation, useQuery } from "@tanstack/react-query";
import { type Dispatch, type SetStateAction, useRef, useState } from "react";
import { actMutation } from "../act-mutations.js";
import { ActorLine, ActorRef } from "../actor-ref.js";
import { allowedCommandsQuery, allowedCommandsRetryMutation } from "../live-reads.js";
import { useTaskListCollections, useTaskListRow } from "../task-list-collections.js";
import { agentActor } from "../tasks/agent-model.js";
import { pressWrite, type RowDoors, type UndoWrite } from "../undo-stack.js";
import { selectAccount, useAppStateSlice } from "../use-app-state.js";
import { rejectedWith, useRefusalToast } from "./instant-writes.js";
import { ReadFailed } from "./marks.js";
import { MenuRow } from "./menu-row.js";
import { SECTION as SECTION_HEAD, settingsSectionHead } from "./settings-sections.js";

const COMMAND: Noun = { one: "command", many: "commands" };

const SECTION = {
  CAPTION: "Commands your Claude Code agents run without asking.",
  ADD: "Add command",
  EDIT: "Edit command",
  FIELD: "Command",
  NEW: "New command",
  PLACEHOLDER: "pnpm test",
  EMPTY: noneYetWords(COMMAND),
  READ_FAILED: readFailedWords("your always-allowed commands"),
  REMOVE: "Remove",
  CANCEL: "Cancel",
  ADDED: "Added",
  BY: "by",
  YOU: "you",
} as const;

const ADD_REFUSED = {
  [TYPED_COMMAND_REFUSAL.EMPTY]: "Type a command's first words, such as pnpm test.",
  [TYPED_COMMAND_REFUSAL.NOT_A_PREFIX]:
    "Type the start of one command: up to 8 plain words, with no quotes, pipes, globs, or other shell syntax.",
} as const satisfies Record<TypedCommandRefusal, string>;

const WRITE_FAILED = {
  FULL: "You allow as many commands as you can. Remove one to add another.",
  ADD: "Couldn't add the command. Try again.",
  EDIT: "Couldn't save the command. Try again.",
  CHANGE: "Couldn't change your always-allowed commands. Try again.",
} as const;

const COMMAND_ROW_SKELETON: SettingsRowSkeletonLayout = {
  described: true,
  controls: [],
  end: [SETTINGS_SKELETON_CONTROL.MORE],
};

interface Removed {
  readonly prefix: readonly string[];
  readonly words: string;
}

type CommandRows = readonly AppSending<AllowedCommand>[];

function holds(rows: CommandRows, prefix: readonly string[]): boolean {
  return rows.some((each) => samePrefix(each.prefix, prefix));
}

function writeRefusal(
  answer: AllowedCommandsWriteAnswerView,
  otherwise: string,
): string | undefined {
  if (!("failure" in answer)) return undefined;

  return answer.failure === ALLOWED_COMMANDS_WRITE_FAILURE.ALLOWED_COMMANDS_FULL
    ? WRITE_FAILED.FULL
    : otherwise;
}

const UNANSWERED: AllowedCommandsWriteAnswerView = {
  failure: ALLOWED_COMMANDS_WRITE_FAILURE.UNANSWERED,
};

const REMOVE_UNDO = {
  words: ({ words }) => `Removed ${words}`,
  glyph: GLYPH.DELETE,
  unmasked: () => false,
  kind: ACT_KIND.ALLOWED_COMMANDS_WRITE,
  read: (rows, command) =>
    holds(rows, command.prefix)
      ? { prefix: command.prefix, words: allowedCommandWords(command.prefix) }
      : undefined,
  act: (send, { prefix }) => send({ remove: [...prefix] }),
  undo: (send, { prefix }) => send({ add: [...prefix] }),
  holds: (rows, { prefix }) => !holds(rows, prefix),
  undone: (rows, { prefix }) => holds(rows, prefix),
  refused: (answer) => writeRefusal(answer, WRITE_FAILED.CHANGE),
  surface: FAILURE_SURFACE.ALLOWED_COMMANDS_WRITE,
} satisfies UndoWrite<
  CommandRows,
  AllowedCommand,
  Removed,
  typeof ACT_KIND.ALLOWED_COMMANDS_WRITE,
  AllowedCommandsWriteAnswerView
>;

function useAddedBy(agentId: string): Actor {
  const listed = useTaskListRow(useTaskListCollections().agents, agentId);

  if (listed === undefined) {
    return {
      kind: ACTOR_KIND.AGENT,
      name: "an agent",
      provider: undefined,
      state: ACTOR_STATE.REST,
    };
  }

  return { ...agentActor(listed, agentName(listed)), agentId };
}

function AddedLine({ command }: { command: AllowedCommand }): React.JSX.Element {
  const added = (
    <>
      {`${SECTION.ADDED} `}
      <Time at={command.addedAt} look={TIME_LOOK.AGO} />
      {` ${SECTION.BY} `}
    </>
  );

  return (
    <SettingsRowStateLine state={SETTINGS_ROW_STATE.PLAIN} block wrap>
      {command.agentId === null ? (
        <>
          {added}
          {SECTION.YOU}
        </>
      ) : (
        <AgentAddedLine added={added} agentId={command.agentId} />
      )}
    </SettingsRowStateLine>
  );
}

function AgentAddedLine({
  added,
  agentId,
}: {
  added: React.ReactNode;
  agentId: string;
}): React.JSX.Element {
  const actor = useAddedBy(agentId);

  return (
    <ActorLine>
      {added}
      <ActorRef actor={actor} />
    </ActorLine>
  );
}

function CommandWords({ children }: { children: React.ReactNode }): React.JSX.Element {
  return (
    <Text as="span" variant={TEXT_VARIANT.LABEL} font={TEXT_FONT.MONO}>
      {children}
    </Text>
  );
}

interface CommandEdit {
  readonly id: string | undefined;
  readonly typed: string;
  readonly accountId: string;
}

interface EditDoors {
  readonly typed: string;
  readonly error: ShownError | undefined;
  readonly canSave: boolean;
  readonly onType: (typed: string) => void;
  readonly onSave: () => void;
  readonly onCancel: () => void;
}

function CommandField({ doors, label }: { doors: EditDoors; label: string }): React.JSX.Element {
  return (
    <CommandWords>
      <ReplayMask>
        <TextField
          label={label}
          size={TEXT_FIELD_SIZE.INLINE}
          autoFocus
          autoCorrect={false}
          spellCheck={false}
          placeholder={SECTION.PLACEHOLDER}
          invalid={doors.error !== undefined}
          value={doors.typed}
          onChange={doors.onType}
          onEnter={doors.onSave}
          onEscape={doors.onCancel}
        />
      </ReplayMask>
    </CommandWords>
  );
}

function CommandEditActions({ doors }: { doors: EditDoors }): React.JSX.Element {
  return (
    <EditActions
      leave={SECTION.CANCEL}
      saving={false}
      canSave={doors.canSave}
      onLeave={doors.onCancel}
      onSave={doors.onSave}
    />
  );
}

function CommandRow({
  command,
  edit,
  landed,
  onEdit,
  onRemove,
}: {
  command: AppSending<AllowedCommand>;
  edit: EditDoors | undefined;
  landed: boolean;
  onEdit: () => void;
  onRemove: () => void;
}): React.JSX.Element {
  const words = allowedCommandWords(command.prefix);

  return (
    <MenuRow
      thing={words}
      actions={
        edit === undefined && command.sending !== true
          ? [
              { label: SECTION.EDIT, icon: <GLYPH.RENAME />, onSelect: onEdit },
              { label: SECTION.REMOVE, onSelect: onRemove },
            ]
          : []
      }
      row={{
        landed,
        editing: edit !== undefined,
        error: edit?.error,
        controls: SETTINGS_ROW_CONTROLS.BESIDE,
        label:
          edit === undefined ? (
            <CommandWords>{words}</CommandWords>
          ) : (
            <CommandField doors={edit} label={SECTION.FIELD} />
          ),
        description: <AddedLine command={command} />,
        control: edit === undefined ? undefined : <CommandEditActions doors={edit} />,
      }}
    />
  );
}

function NewCommandRow({ doors }: { doors: EditDoors }): React.JSX.Element {
  return (
    <MenuRow
      thing={SECTION.NEW}
      actions={[]}
      row={{
        editing: true,
        error: doors.error,
        controls: SETTINGS_ROW_CONTROLS.BESIDE,
        label: <CommandField doors={doors} label={SECTION.NEW} />,
        control: <CommandEditActions doors={doors} />,
      }}
    />
  );
}

function CommandRows({
  accountId,
  commands,
  removing,
  setRemoving,
  edit,
  onEdit,
}: {
  accountId: string | undefined;
  commands: CommandRows;
  removing: ReadonlySet<string>;
  setRemoving: Dispatch<SetStateAction<ReadonlySet<string>>>;
  edit: CommandEdit | undefined;
  onEdit: (edit: CommandEdit | undefined) => void;
}): React.JSX.Element {
  const { mutateAsync: send } = useMutation(actMutation(ACT_KIND.ALLOWED_COMMANDS_WRITE));
  const refusalToast = useRefusalToast(FAILURE_SURFACE.ALLOWED_COMMANDS_WRITE);
  const [problem, setProblem] = useState<ShownError | undefined>(undefined);
  const [landed, setLanded] = useState<readonly string[] | undefined>(undefined);
  const latest = useRef(commands);
  latest.current = commands;

  const doors: RowDoors<CommandRows, typeof ACT_KIND.ALLOWED_COMMANDS_WRITE> = {
    rows: () => latest.current,
    send: (write) => send(write).catch(() => UNANSWERED),
  };

  const editing = edit !== undefined && edit.accountId === accountId ? edit : undefined;

  const edited =
    editing?.id === undefined ? undefined : commands.find((each) => each.id === editing.id);

  const open = (command: AllowedCommand | undefined) => {
    if (accountId === undefined) return;
    setProblem(undefined);
    onEdit({ id: command?.id, typed: command?.prefix.join(" ") ?? "", accountId });
  };

  const cancel = () => {
    setProblem(undefined);
    onEdit(undefined);
  };

  const save = () => {
    if (editing === undefined) return;
    const typedPrefix = typedCommandPrefix(editing.typed);

    if ("refused" in typedPrefix) {
      setProblem(inputProblem(ADD_REFUSED[typedPrefix.refused]));

      return;
    }

    const { prefix } = typedPrefix;
    const otherwise = edited === undefined ? WRITE_FAILED.ADD : WRITE_FAILED.EDIT;

    const write =
      edited === undefined ? { add: [...prefix] } : { edit: [...edited.prefix], to: [...prefix] };

    setProblem(undefined);
    onEdit(undefined);
    setLanded(prefix);
    void doors.send(write).then((answer) => {
      const refusal = writeRefusal(answer, otherwise);

      if (refusal !== undefined) refusalToast(rejectedWith(refusal));
    });
  };

  const editDoors = (current: CommandEdit): EditDoors => ({
    typed: current.typed,
    error: problem,
    canSave: current.typed.trim() !== "",
    onType: (typed) => {
      setProblem(undefined);
      onEdit({ ...current, typed });
    },
    onSave: save,
    onCancel: cancel,
  });

  const remove = (command: AllowedCommand) => {
    if (editing?.id === command.id) onEdit(undefined);
    setRemoving((was) => new Set(was).add(command.id));
    void pressWrite(REMOVE_UNDO, doors, command).finally(() =>
      setRemoving((was) => {
        const left = new Set(was);
        left.delete(command.id);

        return left;
      }),
    );
  };

  const shown = commands.filter((command) => !removing.has(command.id)).reverse();
  const adding = editing !== undefined && edited === undefined;

  return (
    <>
      {adding ? <NewCommandRow doors={editDoors(editing)} /> : null}
      {shown.map((command) => (
        <CommandRow
          key={command.id}
          command={command}
          edit={editing?.id === command.id ? editDoors(editing) : undefined}
          landed={landed !== undefined && samePrefix(command.prefix, landed)}
          onEdit={() => open(command)}
          onRemove={() => remove(command)}
        />
      ))}
    </>
  );
}

export function AlwaysAllowedSection(): React.JSX.Element {
  const accountId = signedInAccountId(useAppStateSlice(selectAccount));
  const read = useQuery(allowedCommandsQuery(accountId));
  const retry = useMutation(allowedCommandsRetryMutation());
  const [edit, setEdit] = useState<CommandEdit | undefined>(undefined);
  const [removing, setRemoving] = useState<ReadonlySet<string>>(new Set());
  const commands = read.data?.commands;

  const empty =
    commands?.every((command) => removing.has(command.id)) === true &&
    edit?.accountId !== accountId;

  return (
    <SettingsSection
      {...settingsSectionHead(SECTION_HEAD.ALWAYS_ALLOWED)}
      caption={SECTION.CAPTION}
      empty={empty ? SECTION.EMPTY : undefined}
      action={
        <Button
          variant={BUTTON_VARIANT.OUTLINE}
          icon={<PlusIcon />}
          disabled={commands === undefined || accountId === undefined}
          onClick={() => {
            if (accountId !== undefined) setEdit({ id: undefined, typed: "", accountId });
          }}
        >
          {SECTION.ADD}
        </Button>
      }
    >
      {commands !== undefined ? (
        <CommandRows
          accountId={accountId}
          commands={commands}
          removing={removing}
          setRemoving={setRemoving}
          edit={edit}
          onEdit={setEdit}
        />
      ) : read.isError ? (
        <ReadFailed
          title={SECTION.READ_FAILED}
          surface={FAILURE_SURFACE.ALLOWED_COMMANDS_READ}
          error={read.error}
          onRetry={() => retry.mutate()}
        />
      ) : (
        <SettingsRowsSkeleton
          label={loadingWords("your always-allowed commands")}
          rows={[COMMAND_ROW_SKELETON]}
        />
      )}
    </SettingsSection>
  );
}
