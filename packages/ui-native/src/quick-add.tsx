import { HStack, Overlay, TextField, type TextFieldRef, useNativeState } from "@expo/ui/swift-ui";
import {
  accessibilityHidden,
  accessibilityIdentifier,
  accessibilityLabel,
  frame,
  hidden,
  lineLimit,
  onSubmit,
  submitLabel,
  textFieldStyle,
} from "@expo/ui/swift-ui/modifiers";
import { TASK_STATUS } from "@repo/features/task-wire";
import { type Key, type ReactNode, useContext, useEffect, useRef, useState } from "react";
import { useScaledSize } from "./accessibility.js";
import { forgetField, noteFieldFocus } from "./field-focus.js";
import { font } from "./font.js";
import { useRowInset } from "./layout-margin.js";
import { ROW_HEAD_LOOK, RowHead, rowPlacement, StatusRing } from "./list-row.js";
import { ProblemLine } from "./problem-line.js";
import { replayPrivate } from "./replay-private.js";
import { RowSystemLookContext } from "./row-open.js";
import { LINK_ROW_LOOK, type LinkRowLook } from "./task-rows.js";
import { Text } from "./text.js";
import { useColors } from "./tokens/colors.js";
import { LEAD_COLUMN } from "./tokens/space.js";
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
    <Overlay alignment="leading">
      <Text
        modifiers={[
          font({ textStyle: TYPE_ROLE.ROW_TITLE }),
          lineLimit(1),
          hidden(),
          accessibilityHidden(true),
          frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" }),
        ]}
      >
        {QUICK_ADD_WORDS.PLACEHOLDER}
      </Text>
      <Overlay.Content>
        <TextField
          ref={field}
          text={text}
          placeholder={QUICK_ADD_WORDS.PLACEHOLDER}
          maxLength={maxLength}
          autoFocus
          onTextChange={onWords}
          onFocusChange={onFocusChange}
          modifiers={[
            replayPrivate(),
            font({ textStyle: TYPE_ROLE.ROW_TITLE }),
            textFieldStyle("plain"),
            submitLabel("return"),
            onSubmit(submit),
            accessibilityLabel(QUICK_ADD_WORDS.LABEL),
            accessibilityIdentifier(QUICK_ADD_TEST_ID.FIELD),
          ]}
        />
      </Overlay.Content>
    </Overlay>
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
  const lead = useScaledSize(head.column.width);
  const system = useContext(RowSystemLookContext);

  const indent = dot ? 0 : head.column.gutter + lead - LEAD_COLUMN.ROW.span;

  const placement = rowPlacement(colors, inset, {
    dot,
    column: head.column,
    vertical: head.vertical,
    indent,
    system,
  });

  const ring = (
    <StatusRing
      status={TASK_STATUS.TODO}
      menu={undefined}
      edge={inset.margin + head.column.gutter}
      look={head}
    />
  );

  const line = (key: Key, field: ReactNode, title = "") => (
    <HStack key={key} modifiers={placement}>
      <RowHead
        look={head}
        dot={dot}
        unread={false}
        faded={field === undefined}
        lead={ring}
        title={title}
        field={field}
        ink={colors.TEXT_MUTED}
        end={null}
      />
    </HStack>
  );

  return (
    <>
      {drafting
        ? line(
            "draft",
            <TitleField
              words={words}
              onWords={onWords}
              onAdd={onAdd}
              onClose={onClose}
              maxLength={maxLength}
            />,
          )
        : null}
      {pending.map((each) => line(each.id, undefined, each.name))}
      {note === undefined ? null : (
        <HStack modifiers={placement}>
          <RowHead
            look={head}
            dot={dot}
            unread={false}
            faded={false}
            lead={null}
            title=""
            field={<ProblemLine text={note} id={QUICK_ADD_TEST_ID.NOTE} />}
            ink={colors.TEXT_MUTED}
            end={null}
          />
        </HStack>
      )}
    </>
  );
}
