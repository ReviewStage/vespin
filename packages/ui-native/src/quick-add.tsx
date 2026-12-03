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
  readonly words: string;
  readonly onWords: (words: string) => void;
  readonly onAdd: (name: string) => void;
  readonly onClose: () => void;
  readonly maxLength: number;
};

/**
 * The line's field: the system's one-line field, holding the keyboard as it
 * opens, its words kept by its holder so a group folded and opened again
 * keeps them. Note that the field stays drawn across a Return, since a list
 * that drops a row whose field holds focus has UIKit end the app
 * (`releaseFields`): Return empties it and gives it the keyboard back,
 * which SwiftUI lowers on submit, and the focus it lost meanwhile is not
 * taken as the line let go.
 */
function TitleField({ words, onWords, onAdd, onClose, maxLength }: TitleFieldProps) {
  const text = useNativeState(words);
  const field = useRef<TextFieldRef>(null);
  const [added, setAdded] = useState(0);
  const [refocusing, setRefocusing] = useState(false);

  // Note that a field that leaves the screen is forgotten, so a later close never lowers a handle no longer drawn.
  useEffect(() => {
    const drawn = field.current;

    return () => {
      if (drawn !== null) forgetField(drawn);
    };
  }, []);

  // Note that the keyboard is given back once each title is added, and the line is let go as usual again once it holds it, or once asking failed.
  useEffect(() => {
    if (added === 0) return;
    const drawn = field.current;

    if (drawn === null) return;
    void drawn.focus().finally(() => setRefocusing(false));
  }, [added]);

  const submit = () => {
    const name = words.trim();

    if (name === "") {
      onClose();

      return;
    }

    onAdd(name);
    onWords("");
    text.set("");
    setRefocusing(true);
    setAdded((was) => was + 1);
  };

  const onFocusChange = (holds: boolean) => {
    if (field.current !== null) noteFieldFocus(field.current, holds);

    if (holds) setRefocusing(false);
    else if (!refocusing && words.trim() === "") onClose();
  };

  return (
    <TextField
      ref={field}
      text={text}
      placeholder={QUICK_ADD_WORDS.PLACEHOLDER}
      maxLength={maxLength}
      autoFocus
      onTextChange={onWords}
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
  /** The words typed on the line, kept by its holder so they outlast the line's field, as while its group is folded. */
  readonly words: string;
  readonly onWords: (words: string) => void;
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
  words,
  onWords,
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

  const ring = <TaskStatusMark status={TASK_STATUS.TODO} size={head.mark} />;

  return (
    <>
      {drafting ? (
        <HStack spacing={SPACE.ROW} alignment="center" modifiers={placement}>
          <HStack modifiers={[frame({ width: leadWidth })]}>{ring}</HStack>
          <TitleField
            words={words}
            onWords={onWords}
            onAdd={onAdd}
            onClose={onClose}
            maxLength={maxLength}
          />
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
