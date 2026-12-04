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

const QUICK_ADD_TEST_ID = {
  FIELD: "quick-add-field",
  NOTE: "quick-add-note",
} as const;

const HEAD_LOOK = {
  [LINK_ROW_LOOK.LIST]: ROW_HEAD_LOOK.LIST,
  [LINK_ROW_LOOK.HOME]: ROW_HEAD_LOOK.HOME,
} as const;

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

function TitleField({ words, onWords, onAdd, onClose, maxLength }: TitleFieldProps) {
  const text = useNativeState(words);
  const field = useRef<TextFieldRef>(null);
  const [added, setAdded] = useState(0);
  const [refocusing, setRefocusing] = useState(false);

  useEffect(() => {
    const drawn = field.current;

    return () => {
      if (drawn !== null) forgetField(drawn);
    };
  }, []);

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
  readonly drafting: boolean;
  readonly words: string;
  readonly onWords: (words: string) => void;
  readonly onAdd: (name: string) => void;
  readonly onClose: () => void;
  readonly pending: readonly QuickAddPending[];
  readonly note?: string | undefined;
  readonly maxLength: number;
  readonly look?: LinkRowLook | undefined;
};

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
