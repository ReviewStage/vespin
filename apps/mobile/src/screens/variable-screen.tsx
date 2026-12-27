import {
  setByVespinNote,
  VARIABLE_KIND,
  VARIABLE_KIND_LABEL,
  VARIABLE_WORDS,
  type VariableKind,
  variableAddProblem,
  variableDeleteTitle,
  variableKind,
  variableSealTitle,
} from "@repo/features/cloud-environment-words";
import { loadingWords } from "@repo/features/words";
import { WORKSPACE_ENVIRONMENT_BOUNDS } from "@repo/features/workspace-environment-wire";
import type { AppWorkspaceVariable } from "@repo/host/app-state";
import {
  ActionRow,
  ConfirmAsk,
  GLYPH,
  ListSection,
  LoadingRow,
  MenuPickRow,
  ReadFailedSection,
  releaseFields,
  SCREEN_GROUND,
  Screen,
  ScriptRow,
  SettingsForm,
  ValueRow,
  WORDS_LOOK,
  WordsField,
} from "@repo/ui-native";
import { type ReactNode, useState } from "react";
import { useCloseSheet } from "../close-sheet.js";
import { copyWords } from "../copy-words.js";
import { DISCARD_CHANGES_WORDS, useKeptWords } from "../use-kept-words.js";
import type { VariablesRead, VariableWrites } from "../variables-section.js";
import { useBackWhenGone } from "../workspace-people.js";
import { PushedBar } from "./manager-sheets.js";

const NAME_FIELD_ID = "variable-name-field";

const VALUE_FIELD_ID = "variable-value-field";

const SAVED_MASK = "••••••••••••";

const COPY_FAILED = "The variable could not be copied.";

const KIND_OPTIONS = Object.values(VARIABLE_KIND).map((kind) => ({
  id: kind,
  label: VARIABLE_KIND_LABEL[kind],
}));

const ASKING = { SEAL: "seal", DELETE: "delete" } as const;

type Asking = (typeof ASKING)[keyof typeof ASKING];

interface VariableScreenProps {
  readonly read: VariablesRead;
  readonly name: string | undefined;
  readonly manages: boolean;
  readonly words: {
    readonly secretDetail: string;
    readonly configDetail: string;
    readonly sealBody: string;
  };
  readonly writes: VariableWrites;
}

export function VariableScreen({ read, name, ...rest }: VariableScreenProps) {
  const saved = read.data?.variables;
  const variable = saved?.find((each) => each.name === name);
  const gone = name !== undefined && saved !== undefined && variable === undefined;
  const leave = useBackWhenGone(gone);
  const [opened, setOpened] = useState(variable);

  if (opened === undefined && variable !== undefined) setOpened(variable);

  if (saved !== undefined && (name === undefined || opened !== undefined)) {
    return <VariableForm {...rest} saved={saved} held={variable ?? opened} leave={leave} />;
  }

  return (
    <VariablePage title={name ?? VARIABLE_WORDS.ADD}>
      {read.failed ? (
        <ReadFailedSection
          title={VARIABLE_WORDS.VALUE}
          words={VARIABLE_WORDS.READ_FAILED}
          onRetry={read.retry}
        />
      ) : (
        <ListSection>
          <LoadingRow words={loadingWords("the variables")} />
        </ListSection>
      )}
    </VariablePage>
  );
}

function VariablePage({
  title,
  act,
  children,
}: Pick<Parameters<typeof PushedBar>[0], "title" | "act"> & { readonly children: ReactNode }) {
  return (
    <>
      <PushedBar title={title} act={act} />
      <Screen ground={SCREEN_GROUND.GROUPED}>
        <SettingsForm privateContent>{children}</SettingsForm>
      </Screen>
    </>
  );
}

function VariableForm({
  saved,
  held,
  manages,
  words,
  writes,
  leave,
}: Pick<VariableScreenProps, "manages" | "words" | "writes"> & {
  readonly saved: readonly AppWorkspaceVariable[];
  readonly held: AppWorkspaceVariable | undefined;
  readonly leave: () => void;
}) {
  const close = useCloseSheet();
  const [sent, setSent] = useState(false);
  const [opened, setOpened] = useState(held);

  if (!sent && opened !== held) setOpened(held);

  const savedKind = opened === undefined ? undefined : variableKind(opened);
  const savedValue = opened?.value;
  const [typedName, setTypedName] = useState("");
  const [typedValue, setTypedValue] = useState<string | undefined>(undefined);
  const [pickedKind, setPickedKind] = useState<VariableKind | undefined>(undefined);
  const [asking, setAsking] = useState<Asking | undefined>(undefined);

  const value = typedValue ?? savedValue ?? "";

  const kind =
    savedKind === VARIABLE_KIND.SECRET
      ? VARIABLE_KIND.SECRET
      : (pickedKind ?? savedKind ?? VARIABLE_KIND.SECRET);

  const name = opened?.name ?? typedName.trim();

  const problem =
    opened !== undefined || name === "" || sent ? undefined : variableAddProblem(name, saved);

  const valueUnread = savedKind === VARIABLE_KIND.CONFIG && savedValue === undefined;
  const edits = manages && !valueUnread;
  const seals = savedKind === VARIABLE_KIND.CONFIG && kind === VARIABLE_KIND.SECRET;
  const changed = typedName !== "" || value !== (savedValue ?? "") || seals;

  const ready =
    changed &&
    !sent &&
    opened?.sending !== true &&
    name !== "" &&
    problem === undefined &&
    (opened !== undefined || kind === VARIABLE_KIND.CONFIG || value !== "") &&
    value.length <= WORKSPACE_ENVIRONMENT_BOUNDS.MAX_VALUE_CHARS;

  const kept = useKeptWords(changed);
  const dismiss = () => setAsking(undefined);

  const save = () => {
    if (!ready) return;
    setSent(true);
    kept.release();
    close();
    writes.save({ name, value, secret: kind === VARIABLE_KIND.SECRET });
  };

  const detail = kind === VARIABLE_KIND.SECRET ? words.secretDetail : words.configDetail;
  const note = setByVespinNote(name);
  const outgrowsSecureField = savedValue?.includes("\n") === true;
  const lineLook = kind === VARIABLE_KIND.SECRET ? WORDS_LOOK.SECRET : WORDS_LOOK.LINE;
  const valueLook = outgrowsSecureField ? WORDS_LOOK.ROW : lineLook;

  return (
    <>
      <VariablePage
        title={opened?.name ?? VARIABLE_WORDS.ADD}
        act={
          edits
            ? {
                words: VARIABLE_WORDS.SAVE,
                disabled: !ready,
                onPress: seals ? () => setAsking(ASKING.SEAL) : save,
              }
            : undefined
        }
      >
        {opened === undefined ? (
          <ListSection title={VARIABLE_WORDS.NAME} footer={problem}>
            <WordsField
              look={WORDS_LOOK.LINE}
              placeholder={VARIABLE_WORDS.NAME}
              label={VARIABLE_WORDS.NAME}
              onWords={setTypedName}
              verbatim
              autoFocus
              testId={NAME_FIELD_ID}
            />
          </ListSection>
        ) : null}
        <ListSection
          title={VARIABLE_WORDS.VALUE}
          footer={note === undefined ? detail : `${detail}\n${note}`}
        >
          {edits ? (
            <WordsField
              look={valueLook}
              placeholder={savedKind === VARIABLE_KIND.SECRET ? SAVED_MASK : VARIABLE_WORDS.VALUE}
              label={VARIABLE_WORDS.VALUE}
              words={typedValue === undefined ? savedValue : undefined}
              onWords={setTypedValue}
              verbatim
              testId={VALUE_FIELD_ID}
            />
          ) : savedValue === undefined ? null : (
            <ScriptRow script={savedValue} />
          )}
          {edits && savedKind !== VARIABLE_KIND.SECRET ? (
            <MenuPickRow
              label={VARIABLE_WORDS.KIND}
              options={KIND_OPTIONS}
              picked={kind}
              onPick={(id) =>
                void releaseFields().then(() =>
                  setPickedKind(
                    id === VARIABLE_KIND.CONFIG ? VARIABLE_KIND.CONFIG : VARIABLE_KIND.SECRET,
                  ),
                )
              }
            />
          ) : (
            <ValueRow label={VARIABLE_WORDS.KIND} value={VARIABLE_KIND_LABEL[kind]} />
          )}
        </ListSection>
        {opened === undefined ? null : (
          <ListSection>
            <ActionRow
              label={VARIABLE_WORDS.COPY_NAME}
              symbol={GLYPH.COPY}
              onPress={() => copyWords(opened.name, COPY_FAILED)}
            />
            {savedValue === undefined ? null : (
              <ActionRow
                label={VARIABLE_WORDS.COPY_VALUE}
                symbol={GLYPH.COPY}
                onPress={() => copyWords(savedValue, COPY_FAILED)}
              />
            )}
          </ListSection>
        )}
        {opened !== undefined && manages ? (
          <ListSection>
            <ActionRow
              label={VARIABLE_WORDS.DELETE}
              destructive
              onPress={() => setAsking(ASKING.DELETE)}
            />
          </ListSection>
        ) : null}
      </VariablePage>
      <ConfirmAsk
        title={DISCARD_CHANGES_WORDS.QUESTION}
        act={DISCARD_CHANGES_WORDS.DISCARD}
        destructive
        presented={kept.asking}
        onAct={kept.discard}
        onDismiss={kept.stay}
      />
      <ConfirmAsk
        title={variableSealTitle(name)}
        message={words.sealBody}
        act={VARIABLE_WORDS.MAKE_SECRET}
        presented={asking === ASKING.SEAL}
        onDismiss={dismiss}
        onAct={() => {
          dismiss();
          save();
        }}
      />
      <ConfirmAsk
        title={variableDeleteTitle(name)}
        act={VARIABLE_WORDS.DELETE}
        destructive
        presented={asking === ASKING.DELETE}
        onDismiss={dismiss}
        onAct={() => {
          dismiss();
          kept.release();
          writes.remove(name);
          leave();
        }}
      />
    </>
  );
}
