// quick-add.tsx -- a group's quick add: a title line typed in place among a list's task rows, the titles being added under it, and what a refused add said.

import { HStack, TextField, type TextFieldRef, useNativeState } from "@expo/ui/swift-ui";
import {
  accessibilityIdentifier,
  accessibilityLabel,
  frame,
  onSubmit,
  submitLabel,
} from "@expo/ui/swift-ui/modifiers";
import { TASK_STATUS } from "@repo/features/task-wire";
import { useContext, useEffect, useRef, useState } from "react";
import { useScaledSize } from "./accessibility.js";
import { forgetField, noteFieldFocus } from "./field-focus.js";
import { font } from "./font.js";
import { useRowInset } from "./layout-margin.js";
import { ROW_HEAD_LOOK, RowHead, rowPlacement } from "./list-row.js";
import { TaskStatusMark } from "./marks.js";
import { ProblemLine } from "./problem-line.js";
import { RowSystemLookContext } from "./row-open.js";
import { LINK_ROW_LOOK, type LinkRowLook } from "./task-rows.js";
import { useColors } from "./tokens/colors.js";
import { SPACE } from "./tokens/space.js";
import { TYPE_ROLE } from "./tokens/type.js";

const QUICK_ADD_WORDS = {
  PLACEHOLDER: "Task title",
  LABEL: "New task title",
} as const;

/** The names the flows find a quick add's pieces by. */
const QUICK_ADD_TEST_ID = {
  FIELD: "quick-add-field",
  NOTE: "quick-add-note",
} as const;

/** The head each row look's lines stand in, as `LinkRow` reads it. */
const HEAD_LOOK = {
  [LINK_ROW_LOOK.LIST]: ROW_HEAD_LOOK.LIST,
  [LINK_ROW_LOOK.HOME]: ROW_HEAD_LOOK.HOME,
} as const;

/** A title being added, drawn faded under the line until the list carries its task. */
export interface QuickAddPending {
  readonly id: number;
  readonly name: string;
}

type TitleFieldProps = {
  readonly onAdd: (name: string) => void;
  readonly onClose: () => void;
  readonly maxLength: number;
};

/**
 * The line's field: the system's one-line field, holding the keyboard as it
 * opens. Note that SwiftUI lowers the keyboard on Return, so each title added
 * is followed by a field of its own (`QuickAddRows` keys it by how many were
 * added), which takes the keyboard back as it opens, and the field that added
 * goes still holding its words, so the focus it lost is not taken as the line
 * let go.
 */
function TitleField({ onAdd, onClose, maxLength }: TitleFieldProps) {
  const text = useNativeState("");
  const [words, setWords] = useState("");
  const field = useRef<TextFieldRef>(null);

  // Note that a field that leaves the screen is forgotten, so a later close never lowers a handle no longer drawn.
  useEffect(() => {
    const drawn = field.current;

    return () => {
      if (drawn !== null) forgetField(drawn);
    };
  }, []);

  const submit = () => {
    const name = words.trim();

    if (name === "") onClose();
    else onAdd(name);
  };

  const onFocusChange = (holds: boolean) => {
    if (field.current !== null) noteFieldFocus(field.current, holds);

    if (!holds && words.trim() === "") onClose();
  };

  return (
    <TextField
      ref={field}
      text={text}
      placeholder={QUICK_ADD_WORDS.PLACEHOLDER}
      maxLength={maxLength}
      autoFocus
      onTextChange={setWords}
      onFocusChange={onFocusChange}
      modifiers={[
        font({ textStyle: TYPE_ROLE.ROW_TITLE }),
        submitLabel("return"),
        onSubmit(submit),
        accessibilityLabel(QUICK_ADD_WORDS.LABEL),
        accessibilityIdentifier(QUICK_ADD_TEST_ID.FIELD),
      ]}
    />
  );
}

type QuickAddRowsProps = {
  /** Whether the title line stands, the keyboard on it. */
  readonly drafting: boolean;
  /** Called with the trimmed title on Return; the line stays, emptied, for the next. */
  readonly onAdd: (name: string) => void;
  /** Called once the line is let go with nothing typed, or Return is pressed on nothing. */
  readonly onClose: () => void;
  readonly pending: readonly QuickAddPending[];
  /** What the last refused add said; none where every add went. */
  readonly note?: string | undefined;
  /** The most characters a title holds. */
  readonly maxLength: number;
  /** The rows it stands among: a list's (a task page's sub-tasks), or Home's (the Tasks list's groups). */
  readonly look?: LinkRowLook | undefined;
};

/**
 * A group's quick add, as the panel's Tasks group + adds a task in place:
 * a line led by a new task's ring whose field takes the keyboard as it
 * opens, Return adding its title and leaving the line, emptied, for the
 * next, as Reminders' new line stands; the line let go with nothing typed
 * goes away. Each title being added stands faded under it until the list
 * carries its task, and a refused add says why in a `ProblemLine`.
 */
export function QuickAddRows({
  drafting,
  onAdd,
  onClose,
  pending,
  note,
  maxLength,
  look = LINK_ROW_LOOK.HOME,
}: QuickAddRowsProps) {
  const colors = useColors();
  const inset = useRowInset();
  const head = HEAD_LOOK[look];
  const dot = look === LINK_ROW_LOOK.LIST;
  const leadWidth = useScaledSize(head.column.width);
  // Note that in an iPad's sidebar the lines stand as the system's own rows, as the task rows beside them do.
  const system = useContext(RowSystemLookContext);

  const placement = rowPlacement(colors, inset, {
    dot,
    column: head.column,
    vertical: head.vertical,
    system,
  });

  const [added, setAdded] = useState(0);

  const add = (name: string) => {
    onAdd(name);
    setAdded((was) => was + 1);
  };

  const ring = <TaskStatusMark status={TASK_STATUS.TODO} size={head.mark} />;

  return (
    <>
      {drafting ? (
        <HStack spacing={SPACE.ROW} alignment="center" modifiers={placement}>
          <HStack modifiers={[frame({ width: leadWidth })]}>{ring}</HStack>
          <TitleField key={added} onAdd={add} onClose={onClose} maxLength={maxLength} />
        </HStack>
      ) : null}
      {pending.map((each) => (
        <HStack key={each.id} modifiers={placement}>
          <RowHead
            look={head}
            dot={dot}
            unread={false}
            faded
            lead={ring}
            title={each.name}
            ink={colors.TEXT_MUTED}
            end={null}
          />
        </HStack>
      ))}
      {note === undefined ? null : (
        <HStack modifiers={placement}>
          <ProblemLine text={note} id={QUICK_ADD_TEST_ID.NOTE} />
        </HStack>
      )}
    </>
  );
}
