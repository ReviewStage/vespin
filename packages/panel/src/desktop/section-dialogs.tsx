import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import {
  TASK_SECTION_BOUNDS,
  TASK_SECTION_WRITE,
  type TaskSection,
  type TaskSectionIcon,
  type TaskSections,
  type TaskSectionWrite,
} from "@repo/features/task-section-wire";
import {
  NEW_SECTION,
  placeMemberWrites,
  REMOVE_FROM_SECTION,
  restoreWrites,
  SECTION_DELETED,
  type SectionMember,
  sectionOfMember,
  sectionRows,
  undeleteWrites,
  unplaceWrite,
  workspaceSections,
} from "@repo/features/task-sections-model";
import { countWords, TERM } from "@repo/features/words";
import { ACT_KIND } from "@repo/host/acts";
import {
  BUTTON_VARIANT,
  DIALOG_TONE,
  Dialog,
  DialogActions,
  type DialogConfirm,
  FormField,
  GAP,
  Inline,
  nextRowOrHead,
  Stack,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
  TextField,
  useConfirmDialog,
} from "@repo/ui";
import { FolderPlusIcon, GLYPH } from "@repo/ui/icons";
import { ReplayMask } from "@repo/ui/session-replay-marks";
import { ACTION_RESULT_STATUS, type ActionResult } from "@repo/wire";
import { useMutation } from "@tanstack/react-query";
import { type ReactNode, useRef, useState } from "react";
import { commandHead, PANEL_COMMAND } from "../command-items.js";
import { sameAnswer, useConfirmAct } from "../confirm-act.js";
import { inviteFromDemo, useInDemo } from "../demo-invite.js";
import { confirmFailure } from "../failure-report.js";
import { useSectionWrites, useTaskSections } from "../tasks/use-pin-writes.js";
import type { TasksControl } from "../tasks/use-tasks-tab.js";
import { pressWrite, type RowDoors, type UndoWrite } from "../undo-stack.js";
import type { MenuAction, MenuEntry } from "./action-menu.js";
import { SectionIconWell, sectionGlyph } from "./section-icon-picker.js";
import { useFormDialog } from "./use-form-dialog.js";

const TITLE_ASKED = "Name the section.";

interface SectionAsk {
  readonly workspaceId: string;
  readonly after: ((sectionId: string) => readonly TaskSectionWrite[]) | undefined;
  readonly moving: ReactNode;
}

export interface SectionDialogs {
  askNew: (
    workspaceId: string,
    after?: (sectionId: string) => readonly TaskSectionWrite[],
    moving?: ReactNode,
  ) => void;
  askDelete: (section: TaskSection, from: HTMLElement | null) => void;
  move: (
    members: readonly SectionMember[],
    movedTo: string | null,
    writes: readonly TaskSectionWrite[],
  ) => void;
  sections: TaskSections;
  write: (writes: readonly TaskSectionWrite[]) => void;
  dialog: React.JSX.Element;
}

export function createWrite(workspaceId: string, title: string, icon: TaskSectionIcon | undefined) {
  return {
    kind: TASK_SECTION_WRITE.CREATE,
    id: crypto.randomUUID(),
    workspaceId,
    title,
    ...(icon === undefined ? undefined : { icon }),
  } satisfies TaskSectionWrite;
}

function answerWrites(ask: SectionAsk, title: string, icon: TaskSectionIcon | undefined) {
  const made = createWrite(ask.workspaceId, title, icon);

  return [made, ...(ask.after?.(made.id) ?? [])];
}

function movesInto(count: number, name?: string): ReactNode {
  if (count === 1 && name !== undefined) {
    return (
      <>
        “<ReplayMask>{name}</ReplayMask>” moves into it
      </>
    );
  }

  return `${count} tasks move into it`;
}

function movedNote(count: number, title: string | null): string {
  if (title === null) {
    return count === 1
      ? "Removed from its section"
      : `${countWords(count, TERM.TASK)} removed from their sections`;
  }

  return count === 1 ? `Moved to ${title}` : `${countWords(count, TERM.TASK)} moved to ${title}`;
}

type SectionsSend = RowDoors<TaskSections, typeof ACT_KIND.TASKS_WRITE_SECTION>["send"];

function sentWrites(send: SectionsSend, writes: readonly TaskSectionWrite[]): Promise<void> {
  const [first, ...rest] = writes;

  if (first === undefined) return Promise.resolve();

  return send({ writes: [first, ...rest] }).then(() => undefined);
}

interface SectionDeleted {
  readonly section: TaskSection;
  readonly before: TaskSections;
}

interface SectionMove {
  readonly members: readonly SectionMember[];
  readonly movedTo: string | null;
  readonly writes: readonly TaskSectionWrite[];
}

interface SectionMoved extends SectionMove {
  readonly before: TaskSections;
  readonly title: string | null;
}

function sectionStands(sections: TaskSections, sectionId: string): boolean {
  return sections.sections.some((section) => section.id === sectionId);
}

const SECTION_UNDO = {
  DELETE: {
    words: SECTION_DELETED,
    glyph: GLYPH.DELETE,
    unmasked: () => true,
    kind: ACT_KIND.TASKS_WRITE_SECTION,
    read: (before, section) => ({ section, before }),
    act: (send, { section }) =>
      sentWrites(send, [{ kind: TASK_SECTION_WRITE.DELETE, id: section.id }]),
    undo: (send, { section, before }, now) =>
      sentWrites(send, undeleteWrites(before, now, section, Date.now())),
    holds: (now, { section }) => !sectionStands(now, section.id),
    undone: (now, { section }) => sectionStands(now, section.id),
    refused: () => undefined,
    surface: FAILURE_SURFACE.SECTION_WRITE,
  } satisfies UndoWrite<
    TaskSections,
    TaskSection,
    SectionDeleted,
    typeof ACT_KIND.TASKS_WRITE_SECTION,
    void
  >,
  MOVE: {
    words: ({ members, title }) => movedNote(members.length, title),
    glyph: GLYPH.MOVE,
    unmasked: ({ title }) => title === null,
    kind: ACT_KIND.TASKS_WRITE_SECTION,
    read: (before, move) => {
      if (move.members.length === 0) return undefined;

      const title =
        move.movedTo === null
          ? null
          : (before.sections.find((section) => section.id === move.movedTo)?.title ?? "");

      return { ...move, before, title };
    },
    act: (send, { writes }) => sentWrites(send, writes),
    undo: (send, { before, members, movedTo }, now) =>
      sentWrites(send, restoreWrites(before, now, members, movedTo, Date.now())),
    holds: (now, { members, movedTo }) =>
      members.some((member) => (sectionOfMember(now, member) ?? null) === movedTo),
    undone: (now, { before, members }) =>
      members.every((member) => sectionOfMember(now, member) === sectionOfMember(before, member)),
    refused: () => undefined,
    surface: FAILURE_SURFACE.SECTION_WRITE,
  } satisfies UndoWrite<
    TaskSections,
    SectionMove,
    SectionMoved,
    typeof ACT_KIND.TASKS_WRITE_SECTION,
    void
  >,
} as const;

export function useSectionDialogs(
  tasks: Pick<TasksControl, "signedIn">,
  surfaceOpen: boolean,
): SectionDialogs {
  const taskSections = useTaskSections();
  const onWriteSections = useSectionWrites();
  const demo = useInDemo();
  const [ask, setAsk] = useState<SectionAsk | undefined>(undefined);
  const [title, setTitle] = useState("");
  const [icon, setIcon] = useState<TaskSectionIcon | undefined>(undefined);
  const [picking, setPicking] = useState(false);
  const field = useRef<HTMLInputElement | null>(null);
  const latest = useRef({ taskSections, onWriteSections });
  latest.current = { taskSections, onWriteSections };

  const doors: RowDoors<TaskSections, typeof ACT_KIND.TASKS_WRITE_SECTION> = {
    rows: () => latest.current.taskSections,
    send: ({ writes }) => {
      latest.current.onWriteSections(writes);

      return Promise.resolve(true);
    },
  };

  const writing = useMutation({
    mutationFn: (): Promise<ActionResult> => {
      const trimmed = title.trim();

      if (trimmed === "" || ask === undefined) {
        return Promise.resolve({ status: ACTION_RESULT_STATUS.REJECTED, reason: TITLE_ASKED });
      }

      onWriteSections(answerWrites(ask, trimmed, icon));

      return Promise.resolve({ status: ACTION_RESULT_STATUS.ACCEPTED });
    },
  });

  const confirmAct = useConfirmAct(writing, {
    send: () => writing.mutateAsync(),
    answered: sameAnswer,
  });

  const confirm: DialogConfirm = useConfirmDialog(
    { subject: tasks.signedIn, surfaceOpen },
    confirmAct,
    confirmFailure(FAILURE_SURFACE.SECTION_WRITE),
  );

  const blank = title.trim() === "";
  const form = useFormDialog(confirm, !blank);

  const dialog = (
    <Dialog
      open={form.open}
      title={NEW_SECTION}
      replayUnmasked
      busy={form.settling}
      refused={form.refusal !== undefined}
      initialFocus={field}
      onDismiss={form.dismiss}
      restoreTo={nextRowOrHead}
      actions={
        <DialogActions
          onCancel={form.dismiss}
          act={{
            verb: "Create section",
            tone: DIALOG_TONE.PRIMARY,
            running: "Creating section",
            ...form.act,
          }}
        />
      }
    >
      <Stack gap={GAP.TIGHT}>
        <FormField label="Name" error={form.refusal}>
          {(control) => (
            <Inline gap={GAP.CONTROL}>
              <SectionIconWell
                icon={icon}
                open={picking}
                onOpenChange={setPicking}
                onIcon={setIcon}
                variant={BUTTON_VARIANT.OUTLINE}
                disabled={form.settling}
              />
              <div className="section-dialog-name min-w-0 flex-auto">
                <TextField
                  ref={field}
                  field={control}
                  spellCheck={false}
                  placeholder="Launch week"
                  maxLength={TASK_SECTION_BOUNDS.MAX_TITLE_CHARS}
                  value={title}
                  disabled={form.settling}
                  onEnter={blank ? confirm.run : form.submit}
                  onChange={(next) => {
                    setTitle(next);

                    if (confirm.rejection !== undefined) confirm.ask();
                  }}
                />
              </div>
            </Inline>
          )}
        </FormField>
        {ask?.moving === undefined ? null : (
          <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
            {ask.moving}
          </Text>
        )}
      </Stack>
    </Dialog>
  );

  return {
    askNew: (workspaceId, after, moving) => {
      if (demo) {
        inviteFromDemo();

        return;
      }

      setAsk({ workspaceId, after, moving });
      setTitle("");
      setIcon(undefined);
      setPicking(false);
      confirm.ask();
    },
    askDelete: (section, from) => {
      if (from !== null) nextRowOrHead(from)()?.focus({ preventScroll: true });
      void pressWrite(SECTION_UNDO.DELETE, doors, section);
    },
    move: (members, movedTo, writes) => {
      void pressWrite(SECTION_UNDO.MOVE, doors, { members, movedTo, writes });
    },
    sections: taskSections,
    write: onWriteSections,
    dialog,
  };
}

function newSectionAction(onSelect: () => void): MenuAction {
  return { label: NEW_SECTION, icon: <FolderPlusIcon />, onSelect };
}

export const MOVE_TO = "Move to";

export function moveToSectionEntry(
  member: SectionMember,
  workspaceId: string,
  dialogs: Pick<SectionDialogs, "askNew" | "move" | "sections">,
  name: string,
): MenuEntry {
  const state = dialogs.sections;
  const standing = sectionOfMember(state, member);

  const put = (sectionId: string) =>
    placeMemberWrites(sectionRows(state, sectionId), member, sectionId, 0, Date.now());

  const sections = workspaceSections(state, workspaceId).map((section): MenuAction => {
    const glyph = sectionGlyph(section.icon);

    return {
      label: section.title,
      key: section.id,
      replayMasked: true,
      ...(glyph === undefined ? undefined : { icon: glyph }),
      checked: section.id === standing,
      onSelect: () => {
        if (section.id !== standing) dialogs.move([member], section.id, put(section.id));
      },
    };
  });

  const remove: MenuAction[] =
    standing === undefined
      ? []
      : [
          {
            label: REMOVE_FROM_SECTION,
            onSelect: () => dialogs.move([member], null, [unplaceWrite(member)]),
          },
        ];

  return {
    ...commandHead(PANEL_COMMAND.MOVE_TO_SECTION),
    items: [
      ...sections,
      newSectionAction(() => dialogs.askNew(workspaceId, put, movesInto(1, name))),
      ...remove,
    ],
  };
}
