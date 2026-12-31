import { TASK_STATUS } from "@repo/features/task-wire";
import { Fragment, type ReactElement, type ReactNode, type RefObject, useState } from "react";
import { StyleSheet, TextInput, View } from "react-native";
import { useAnnounced, useScaledSize } from "./accessibility.js";
import { RowGround } from "./native-row-frame.js";
import { NativeRowHead } from "./native-row-head.js";
import { NativeProblemLine, NativeTaskStatusMark } from "./native-row-marks.js";
import type { QuickAddRowsProps } from "./quick-add.js";
import { ReplayPrivate } from "./replay-private.js";
import { ROW_HEAD_LOOK } from "./row-look.js";
import { LINK_ROW_LOOK, type LinkRowLook } from "./task-rows.js";
import { useColors } from "./tokens/colors.js";
import { LEAD_COLUMN } from "./tokens/space.js";
import { ROLE_SIZE, TEXT_FONT } from "./tokens/type.js";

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

const styles = StyleSheet.create({
  title: { flexGrow: 1, flexShrink: 1, flexBasis: 0 },
  field: { padding: 0, fontFamily: TEXT_FONT, fontSize: ROLE_SIZE.ROW_TITLE },
});

type FabricQuickAddRowsProps = Omit<QuickAddRowsProps, "words" | "onWords"> & {
  readonly draft: RefObject<string>;
};

function TitleField({
  draft,
  onAdd,
  onClose,
  maxLength,
}: Pick<FabricQuickAddRowsProps, "draft" | "onAdd" | "onClose" | "maxLength">) {
  const colors = useColors();
  const [words, setWords] = useState(() => draft.current);

  const write = (next: string) => {
    draft.current = next;
    setWords(next);
  };

  const submit = () => {
    const name = words.trim();

    if (name === "") {
      onClose();

      return;
    }

    onAdd(name);
    write("");
  };

  return (
    <View style={styles.title}>
      <TextInput
        value={words}
        onChangeText={write}
        placeholder={QUICK_ADD_WORDS.PLACEHOLDER}
        placeholderTextColor={colors.TEXT_MUTED}
        maxLength={maxLength}
        autoFocus
        returnKeyType="default"
        submitBehavior="submit"
        onSubmitEditing={submit}
        onBlur={() => {
          if (words.trim() === "") onClose();
        }}
        accessibilityLabel={QUICK_ADD_WORDS.LABEL}
        testID={QUICK_ADD_TEST_ID.FIELD}
        style={[styles.field, { color: colors.TEXT }]}
      />
    </View>
  );
}

function QuickAddLineRow({
  look,
  title = "",
  field,
  faded,
  ringed = true,
}: {
  readonly look: LinkRowLook;
  readonly title?: string | undefined;
  readonly field?: ReactNode;
  readonly faded: boolean;
  readonly ringed?: boolean | undefined;
}) {
  const colors = useColors();
  const head = HEAD_LOOK[look];
  const dot = look === LINK_ROW_LOOK.LIST;
  const lead = useScaledSize(head.column.width);

  return (
    <RowGround
      dot={dot}
      column={head.column}
      vertical={head.vertical}
      indent={dot ? 0 : head.column.gutter + lead - LEAD_COLUMN.ROW.span}
    >
      <ReplayPrivate>
        <NativeRowHead
          look={head}
          dot={dot}
          unread={false}
          faded={faded}
          lead={ringed ? <NativeTaskStatusMark status={TASK_STATUS.TODO} size={head.mark} /> : null}
          title={title}
          field={field}
          ink={colors.TEXT_MUTED}
        />
      </ReplayPrivate>
    </RowGround>
  );
}

function QuickAddNote({ note }: { readonly note: string }) {
  useAnnounced(note, true);

  return (
    <View testID={QUICK_ADD_TEST_ID.NOTE}>
      <NativeProblemLine text={note} />
    </View>
  );
}

export function fabricQuickAddRows({
  drafting,
  draft,
  onAdd,
  onClose,
  pending,
  note,
  maxLength,
  look = LINK_ROW_LOOK.HOME,
}: FabricQuickAddRowsProps): ReactElement {
  return (
    <Fragment key="quick-add">
      {drafting ? (
        <QuickAddLineRow
          key="draft"
          look={look}
          faded={false}
          field={<TitleField draft={draft} onAdd={onAdd} onClose={onClose} maxLength={maxLength} />}
        />
      ) : null}
      {pending.map((each) => (
        <QuickAddLineRow key={each.id} look={look} title={each.name} faded />
      ))}
      {note === undefined ? null : (
        <QuickAddLineRow
          key="note"
          look={look}
          faded={false}
          ringed={false}
          field={<QuickAddNote note={note} />}
        />
      )}
    </Fragment>
  );
}
