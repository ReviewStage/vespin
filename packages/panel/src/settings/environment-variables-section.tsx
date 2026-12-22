import {
  SECRET_VARIABLE_WORDS,
  setByVespinNote,
  VARIABLE_WORDS,
  variableChanger,
  variableChangeWord,
  variableCreatedAt,
  variableDeleteTitle,
} from "@repo/features/cloud-environment-words";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { loadingWords } from "@repo/features/words";
import {
  WORKSPACE_ENVIRONMENT_BOUNDS,
  type WorkspaceEnvironmentAnswer,
  type WorkspaceVariable,
  workspaceVariableNameSchema,
} from "@repo/features/workspace-environment-wire";
import { managesWorkspace } from "@repo/features/workspace-role";
import type { Workspace } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import type { AppWorkspaceVariable } from "@repo/host/app-state";
import { HELD_STANDING } from "@repo/host/held-read";
import {
  ANNOUNCE,
  BUTTON_SIZE,
  BUTTON_VARIANT,
  Button,
  CHOICE_BAR_LOOK,
  ChoiceBar,
  CONFIRM_LOSS,
  COPY_CHIP_LOOK,
  COPY_LOOK,
  ConfirmDialog,
  CopyButton,
  CopyIcon,
  DIALOG_SIZE,
  DIALOG_TONE,
  Dialog,
  DialogActions,
  ErrorLine,
  FormField,
  GAP,
  IconButton,
  Inline,
  type NameValueRow,
  NameValueRows,
  PencilIcon,
  PlusIcon,
  SETTINGS_ROW_STATE,
  SETTINGS_SECTION_FRAME,
  SETTINGS_SKELETON_CONTROL,
  SearchField,
  SearchLine,
  SecretField,
  SettingsAttentionMark,
  type SettingsRowSkeletonLayout,
  SettingsRowStateLine,
  SettingsRowsSkeleton,
  SettingsRowValue,
  SettingsSection,
  STATUS_TONE,
  Stack,
  TEXT_FIELD_FONT,
  TEXT_FONT,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
  TextArea,
  TextField,
  TIME_LOOK,
  Time,
  Tooltip,
  TrashIcon,
  useConfirmDialog,
  useFilePicker,
  useMenu,
} from "@repo/ui";
import { ACTOR_KIND, type Actor, personActor } from "@repo/ui/actor-model";
import {
  ArrowDownAZIcon,
  CalendarPlusIcon,
  ClockIcon,
  CloudUploadIcon,
  GLYPH,
  SlidersHorizontalIcon,
} from "@repo/ui/icons";
import { ReplayMask, ReplayPrivate } from "@repo/ui/session-replay-marks";
import { ACTION_RESULT_STATUS, type ActionResult } from "@repo/wire";
import { useMutation } from "@tanstack/react-query";
import { Schema } from "effect";
import { useRef, useState } from "react";
import { actFailureWords } from "../act.js";
import { actMutation } from "../act-mutations.js";
import { ActorLine, ActorRef } from "../actor-ref.js";
import { sameAnswer, useConfirmAct } from "../confirm-act.js";
import { copyThroughShell } from "../copy-feedback.js";
import { ActionMenu, type MenuAction } from "../desktop/action-menu.js";
import { useFormDialog } from "../desktop/use-form-dialog.js";
import { confirmFailure } from "../failure-report.js";
import {
  useHeld,
  workspaceEnvironmentQuery,
  workspaceEnvironmentRetryMutation,
} from "../live-reads.js";
import { MemberDirectory, useMemberDirectory } from "../member-directory.js";
import { showToast } from "../toast.js";
import { parseDotenv } from "./dotenv.js";
import { DRAWN_AT_ONCE, rejectedWith, useRefusalToast } from "./instant-writes.js";
import { ReadFailed, replayMaskedError } from "./marks.js";
import { MenuRow } from "./menu-row.js";
import {
  type FiledUnder,
  FORMER_PEOPLE_KEY,
  filterPeople,
  PeopleFilter,
  PeopleFilterChips,
} from "./people-filter.js";
import { SECTION, settingsSectionHead } from "./settings-sections.js";

export const VARIABLE_ROW_SKELETON: SettingsRowSkeletonLayout = {
  described: true,
  controls: [],
  end: [SETTINGS_SKELETON_CONTROL.MORE],
};

const isVariableName = Schema.is(workspaceVariableNameSchema);

const ACCEPTED: ActionResult = { status: ACTION_RESULT_STATUS.ACCEPTED };

const WORDS = {
  NAMED_TWICE: "This name is used twice.",
  ADD: "Add variables",
  ADD_ANOTHER: "Add another",
  IMPORT: "Import .env",
  OR_PASTE: "or paste into Name",
  SEARCH: "Search variables",
  UPDATED_BY: "Updated by",
  VIEW_OPTIONS: "View options",
  ORDER_BY: "Order by",
  NONE: VARIABLE_WORDS.NONE,
  NO_MATCH: "No variables match",
  KIND: "Type",
  MAKE_SECRET: "Make secret",
  NAME_SPELLING: VARIABLE_WORDS.NAME_SPELLING,
  SEALS_CONFIG: "Choose Config to replace its value, or make it secret from its row.",
  MASKED: "••••••••",
  SAVING: VARIABLE_WORDS.SAVING,
} as const;

const SAVED_TOAST = "workspace-variables-saved";

export interface VariablesWords {
  readonly saved: string;
  readonly secretDetail: string;
  readonly configDetail: string;
  readonly sealBody: string;
}

const WORKSPACE_VARIABLES_WORDS: VariablesWords = {
  saved: "Saved. Agents pick it up from their next message.",
  secretDetail: SECRET_VARIABLE_WORDS.DETAIL,
  configDetail: "Its value stays visible to everyone in the workspace.",
  sealBody:
    "Its value will be hidden from everyone in the workspace, for good. Agents still get it.",
};

interface VariablesSaveRequest {
  readonly secret: boolean;
  readonly variables: readonly { readonly name: string; readonly value: string }[];
}

export interface VariablesSource {
  readonly variables: readonly AppWorkspaceVariable[] | undefined;
  readonly failure: { readonly error: unknown; readonly retry: () => void } | undefined;
  readonly manages: boolean;
  readonly words: VariablesWords;
  readonly save: (request: VariablesSaveRequest, landed: () => void) => Promise<ActionResult>;
  readonly remove: (name: string) => Promise<ActionResult>;
}

type VariablesWrites = Pick<VariablesSource, "save" | "remove" | "words">;

function showSaved(words: string): void {
  showToast({
    words,
    tone: STATUS_TONE.COMPLETE,
    subject: SAVED_TOAST,
    replayUnmasked: true,
  });
}

const KIND = { SECRET: "secret", CONFIG: "config" } as const;

type Kind = (typeof KIND)[keyof typeof KIND];

const KIND_SHOWN = {
  [KIND.SECRET]: { label: SECRET_VARIABLE_WORDS.LABEL, detail: "secretDetail" },
  [KIND.CONFIG]: { label: "Config", detail: "configDetail" },
} as const satisfies Record<Kind, { label: string; detail: keyof VariablesWords }>;

const ORDER = { NAME: "name", UPDATED: "updated", CREATED: "created" } as const;

type Order = (typeof ORDER)[keyof typeof ORDER];

const ORDER_SHOWN = {
  [ORDER.NAME]: { label: "Name", icon: <ArrowDownAZIcon /> },
  [ORDER.UPDATED]: { label: "Last updated", icon: <ClockIcon /> },
  [ORDER.CREATED]: { label: "Created", icon: <CalendarPlusIcon /> },
} as const satisfies Record<Order, { label: string; icon: React.JSX.Element }>;

const NOBODY_KEY = "nobody";

function rejected(cause: unknown): ActionResult {
  return { status: ACTION_RESULT_STATUS.REJECTED, reason: actFailureWords(cause) };
}

function useWorkspaceVariablesWrites(workspaceId: string): VariablesWrites {
  const savedRefusal = useRefusalToast(FAILURE_SURFACE.WORKSPACE_VARIABLE_SAVE);
  const deletedRefusal = useRefusalToast(FAILURE_SURFACE.WORKSPACE_VARIABLE_DELETE);

  const { mutateAsync: saveVariables } = useMutation(
    actMutation(ACT_KIND.WORKSPACE_ENVIRONMENT_SAVE),
  );

  const { mutateAsync: deleteVariable } = useMutation(
    actMutation(ACT_KIND.WORKSPACE_ENVIRONMENT_DELETE),
  );

  const written = (
    sent: () => Promise<WorkspaceEnvironmentAnswer>,
    landed: () => void,
    refusal: (result: ActionResult) => void,
  ): Promise<ActionResult> => {
    void sent().then(landed, (refused: Error) => refusal(rejectedWith(actFailureWords(refused))));

    return Promise.resolve(DRAWN_AT_ONCE);
  };

  return {
    words: WORKSPACE_VARIABLES_WORDS,
    save: (request, landed) =>
      written(() => saveVariables({ workspaceId, ...request }), landed, savedRefusal),
    remove: (name) =>
      written(
        () => deleteVariable({ workspaceId, name }),
        () => undefined,
        deletedRefusal,
      ),
  };
}

function nameProblem(name: string, others: readonly string[]): string | undefined {
  if (name === "") return undefined;

  if (!isVariableName(name)) return WORDS.NAME_SPELLING;

  if (others.includes(name)) return WORDS.NAMED_TWICE;

  return undefined;
}

function replacesNote(
  name: string,
  saved: WorkspaceVariable | undefined,
  secret: boolean,
): string | undefined {
  if (saved === undefined) return undefined;

  return !secret && saved.secret !== false
    ? `Replaces the saved ${name}, which stays a secret.`
    : `Replaces the saved ${name}.`;
}

function ordered(variables: readonly WorkspaceVariable[], order: Order): WorkspaceVariable[] {
  return [...variables].sort((one, other) => {
    if (order === ORDER.UPDATED) return other.updatedAt - one.updatedAt;

    if (order === ORDER.CREATED) return variableCreatedAt(other) - variableCreatedAt(one);

    return one.name.localeCompare(other.name);
  });
}

function useLanded() {
  const [landed, setLanded] = useState<ReadonlySet<string>>(new Set());

  return { landed, land: (names: readonly string[]) => setLanded(new Set(names)) };
}

function ChangeLine({
  variable,
  actor,
}: {
  variable: AppWorkspaceVariable;
  actor: Actor | undefined;
}): React.JSX.Element {
  if (variable.sending === true) {
    return (
      <SettingsRowStateLine state={SETTINGS_ROW_STATE.PLAIN} block wrap>
        {WORDS.SAVING}
      </SettingsRowStateLine>
    );
  }

  return (
    <SettingsRowStateLine state={SETTINGS_ROW_STATE.PLAIN} block wrap>
      <ActorLine>
        {`${variableChangeWord(variable)} `}
        <Time at={variable.updatedAt} look={TIME_LOOK.AGO} />
        {actor === undefined ? null : (
          <>
            {` ${VARIABLE_WORDS.BY} `}
            <ActorRef actor={actor} />
          </>
        )}
      </ActorLine>
    </SettingsRowStateLine>
  );
}

function ConfigValue({ name, value }: { name: string; value: string }): React.JSX.Element {
  const [shown, setShown] = useState(false);

  return (
    <SettingsRowValue>
      <Inline gap={GAP.ICON} wrap={false}>
        <ReplayPrivate>
          <Text as="span" font={TEXT_FONT.MONO} tone={shown ? TEXT_TONE.DEFAULT : TEXT_TONE.MUTED}>
            {shown ? value : WORDS.MASKED}
          </Text>
        </ReplayPrivate>
        <IconButton
          size={BUTTON_SIZE.COMPACT}
          icon={shown ? <GLYPH.HIDE /> : <GLYPH.SHOW />}
          label={`${shown ? "Hide" : "Show"} ${name}`}
          pressed={shown}
          onClick={() => setShown(!shown)}
        />
      </Inline>
    </SettingsRowValue>
  );
}

function useSameVariable(variable: WorkspaceVariable) {
  const [askedOf, setAskedOf] = useState<number | undefined>(undefined);

  return {
    asked: () => setAskedOf(variableCreatedAt(variable)),
    same: askedOf === undefined || askedOf === variableCreatedAt(variable),
  };
}

function VariableRow({
  writes,
  variable,
  actor,
  manages,
  landed,
  onWritten,
}: {
  writes: VariablesWrites;
  variable: AppWorkspaceVariable;
  actor: Actor | undefined;
  manages: boolean;
  landed: boolean;
  onWritten: (names: readonly string[]) => void;
}): React.JSX.Element {
  const { name, value } = variable;
  const awaitingValue = variable.secret === false && value === undefined;
  const edit = useEditDialog(writes, variable, onWritten);
  const asked = useSameVariable(variable);

  const deleting = useMutation({ mutationFn: () => writes.remove(name) });

  const deleteAct = useConfirmAct(deleting, {
    send: () => deleting.mutateAsync(),
    answered: sameAnswer,
    failed: rejected,
  });

  const deletion = useConfirmDialog(
    { subject: asked.same, surfaceOpen: true },
    deleteAct,
    confirmFailure(FAILURE_SURFACE.WORKSPACE_VARIABLE_DELETE),
  );

  const sealing = useMutation({
    mutationFn: () =>
      value === undefined
        ? Promise.resolve(ACCEPTED)
        : writes.save({ secret: true, variables: [{ name, value }] }, () => onWritten([name])),
  });

  const sealAct = useConfirmAct(sealing, {
    send: () => sealing.mutateAsync(),
    answered: sameAnswer,
    failed: rejected,
  });

  const seal = useConfirmDialog(
    { subject: asked.same && value !== undefined, surfaceOpen: true },
    sealAct,
    confirmFailure(FAILURE_SURFACE.WORKSPACE_VARIABLE_SAVE),
  );

  const copyName: MenuAction = {
    label: "Copy name",
    icon: <CopyIcon />,
    onSelect: () => void copyThroughShell(name),
  };

  const copies: readonly MenuAction[] =
    value === undefined
      ? [copyName]
      : [
          copyName,
          { label: "Copy value", icon: <CopyIcon />, onSelect: () => void copyThroughShell(value) },
        ];

  const editing: MenuAction = { label: "Edit", icon: <PencilIcon />, onSelect: edit.ask };

  const changes: readonly MenuAction[] =
    value === undefined
      ? [editing]
      : [
          editing,
          {
            label: WORDS.MAKE_SECRET,
            icon: <GLYPH.SECRET />,
            onSelect: () => {
              asked.asked();
              seal.ask();
            },
          },
        ];

  const removal: MenuAction = {
    label: "Delete",
    icon: <TrashIcon />,
    danger: true,
    onSelect: () => {
      asked.asked();
      deletion.ask();
    },
  };

  const actions: readonly (readonly MenuAction[])[] =
    variable.sending === true || !manages
      ? [copies]
      : awaitingValue
        ? [copies, [removal]]
        : [[...changes, ...copies], [removal]];

  const note = setByVespinNote(name);

  return (
    <>
      <MenuRow
        thing={name}
        actions={actions}
        row={{
          label: (
            <ReplayPrivate>
              <CopyButton
                look={COPY_LOOK.CHIP}
                face={COPY_CHIP_LOOK.TOOLBAR}
                flush
                lead={GLYPH.VARIABLE}
                text={name}
                what={`name ${name}`}
                copy={copyThroughShell}
              />
            </ReplayPrivate>
          ),
          adornment: note === undefined ? undefined : <SettingsAttentionMark note={note} />,
          description: <ChangeLine variable={variable} actor={actor} />,
          control: value === undefined ? undefined : <ConfigValue name={name} value={value} />,
          landed,
        }}
      />
      {manages ? (
        <>
          {edit.dialog}
          <ConfirmDialog
            open
            confirm={seal}
            question={{
              title: `Make ${name} secret?`,
              body: writes.words.sealBody,
              verb: WORDS.MAKE_SECRET,
              running: "Saving",
              loss: CONFIRM_LOSS.IRREVERSIBLE,
              replayUnmasked: true,
              titleReplayPrivate: true,
            }}
          />
          <ConfirmDialog
            open
            confirm={deletion}
            question={{
              title: variableDeleteTitle(name),
              verb: VARIABLE_WORDS.DELETE,
              running: "Deleting",
              loss: CONFIRM_LOSS.IRREVERSIBLE,
              replayUnmasked: true,
              titleReplayPrivate: true,
            }}
          />
        </>
      ) : null}
    </>
  );
}

function useEditDialog(
  writes: VariablesWrites,
  variable: WorkspaceVariable,
  onWritten: (names: readonly string[]) => void,
) {
  const wasSecret = variable.secret !== false;
  const [value, setValue] = useState(variable.value ?? "");
  const valueChanged = wasSecret ? value !== "" : value !== (variable.value ?? "");
  const multiline = (variable.value ?? "").includes("\n");
  const line = useRef<HTMLInputElement | null>(null);
  const lines = useRef<HTMLTextAreaElement | null>(null);

  const editing = useMutation({
    mutationFn: () =>
      writes.save({ secret: wasSecret, variables: [{ name: variable.name, value }] }, () => {
        onWritten([variable.name]);
        showSaved(writes.words.saved);
      }),
  });

  const act = useConfirmAct(editing, {
    send: () => editing.mutateAsync(),
    answered: sameAnswer,
    failed: rejected,
  });

  const confirm = useConfirmDialog(
    { subject: true, surfaceOpen: true },
    act,
    confirmFailure(FAILURE_SURFACE.WORKSPACE_VARIABLE_SAVE),
  );

  const form = useFormDialog(
    confirm,
    valueChanged && value.length <= WORKSPACE_ENVIRONMENT_BOUNDS.MAX_VALUE_CHARS,
  );

  const reset = () => setValue(variable.value ?? "");

  const dialog = (
    <Dialog
      open={form.open}
      size={DIALOG_SIZE.CONFIRM}
      title={`Edit ${variable.name}`}
      replayUnmasked
      titleReplayPrivate
      initialFocus={multiline ? lines : line}
      busy={form.settling}
      refused={form.refusal !== undefined}
      onDismiss={form.dismiss}
      onExited={reset}
      actions={
        <DialogActions
          onCancel={form.dismiss}
          act={{ verb: "Save", tone: DIALOG_TONE.PRIMARY, running: "Saving", ...form.act }}
        />
      }
    >
      <Stack>
        {wasSecret ? (
          <SecretField
            ref={line}
            label="Value"
            saved
            error={replayMaskedError(form.refusal)}
            disabled={form.settling}
            value={value}
            onChange={setValue}
            onEnter={form.submit}
          />
        ) : (
          <FormField label="Value" error={replayMaskedError(form.refusal)}>
            {(control) => (
              <ReplayMask>
                {multiline ? (
                  <TextArea
                    ref={lines}
                    field={control}
                    font={TEXT_FIELD_FONT.MONO}
                    rows={3}
                    grow
                    spellCheck={false}
                    disabled={form.settling}
                    value={value}
                    onChange={setValue}
                  />
                ) : (
                  <TextField
                    ref={line}
                    field={control}
                    font={TEXT_FIELD_FONT.MONO}
                    autoCorrect={false}
                    spellCheck={false}
                    disabled={form.settling}
                    value={value}
                    onChange={setValue}
                    onEnter={form.submit}
                  />
                )}
              </ReplayMask>
            )}
          </FormField>
        )}
      </Stack>
    </Dialog>
  );

  const ask = () => {
    reset();
    confirm.ask();
  };

  return { ask, dialog };
}

interface Draft {
  readonly key: string;
  readonly name: string;
  readonly value: string;
}

let draftCount = 0;
const blankDraft = (): Draft => ({ key: `draft-${draftCount++}`, name: "", value: "" });

function useAddDialog(
  writes: VariablesWrites,
  existing: readonly WorkspaceVariable[],
  onWritten: (names: readonly string[]) => void,
) {
  const [drafts, setDrafts] = useState<readonly Draft[]>(() => [blankDraft()]);
  const [kind, setKind] = useState<Kind>(KIND.SECRET);
  const firstName = useRef<HTMLInputElement | null>(null);
  const secret = kind === KIND.SECRET;
  const typedNames = drafts.map((draft) => draft.name.trim());
  const filled = drafts.filter((draft) => draft.name.trim() !== "");

  const rows: readonly NameValueRow[] = drafts.map((draft, at) => {
    const name = draft.name.trim();

    const problem = nameProblem(
      name,
      typedNames.filter((_, other) => other !== at),
    );

    const saved = problem === undefined ? existing.find((each) => each.name === name) : undefined;
    const savedConfig = saved !== undefined && saved.secret === false;

    const sealsConfig =
      secret && savedConfig ? `${name} is a config. ${WORDS.SEALS_CONFIG}` : undefined;

    return {
      key: draft.key,
      name: draft.name,
      value: draft.value,
      problem: problem ?? sealsConfig,
      note: setByVespinNote(name) ?? replacesNote(name, saved, secret),
    };
  });

  const ready =
    filled.length > 0 &&
    filled.length <= WORKSPACE_ENVIRONMENT_BOUNDS.MAX_SAVED &&
    rows.every((row) => row.problem === undefined) &&
    drafts.every((draft) => draft.name.trim() !== "" || draft.value === "") &&
    filled.every((draft) => draft.value.length <= WORKSPACE_ENVIRONMENT_BOUNDS.MAX_VALUE_CHARS);

  const saving = useMutation({
    mutationFn: () => {
      const names = filled.map((draft) => draft.name.trim());

      return writes.save(
        {
          secret,
          variables: filled.map((draft) => ({ name: draft.name.trim(), value: draft.value })),
        },
        () => {
          onWritten(names);
          showSaved(writes.words.saved);
        },
      );
    },
  });

  const act = useConfirmAct(saving, {
    send: () => saving.mutateAsync(),
    answered: sameAnswer,
    failed: rejected,
  });

  const confirm = useConfirmDialog(
    { subject: true, surfaceOpen: true },
    act,
    confirmFailure(FAILURE_SURFACE.WORKSPACE_VARIABLE_SAVE),
  );

  const form = useFormDialog(confirm, ready);

  const spread = (key: string | undefined, text: string): boolean => {
    const pairs = parseDotenv(text);

    if (pairs.length === 0 || (pairs.length === 1 && !text.includes("="))) return false;
    setDrafts((now) => [
      ...now.filter((draft) => draft.key !== key && (draft.name !== "" || draft.value !== "")),
      ...pairs.map((pair) => ({ ...blankDraft(), ...pair })),
    ]);

    return true;
  };

  const picker = useFilePicker({
    onFiles: (files) => void files[0]?.text().then((text) => spread(undefined, text)),
  });

  const patch = (key: string, change: Partial<Draft>) =>
    setDrafts((now) => now.map((draft) => (draft.key === key ? { ...draft, ...change } : draft)));

  const reset = () => {
    setDrafts([blankDraft()]);
    setKind(KIND.SECRET);
  };

  const count = filled.length;

  const dialog = (
    <Dialog
      open={form.open}
      size={DIALOG_SIZE.WIDE}
      title={WORDS.ADD}
      replayUnmasked
      initialFocus={firstName}
      busy={form.settling}
      refused={form.refusal !== undefined}
      onDismiss={form.dismiss}
      onExited={reset}
      actionsStart={
        <Inline gap={GAP.CONTROL} wrap={false}>
          <Button
            variant={BUTTON_VARIANT.OUTLINE}
            icon={<CloudUploadIcon />}
            disabled={form.settling}
            onClick={picker.open}
          >
            {WORDS.IMPORT}
          </Button>
          <Text as="span" tone={TEXT_TONE.MUTED}>
            {WORDS.OR_PASTE}
          </Text>
          {picker.input}
        </Inline>
      }
      actions={
        <DialogActions
          onCancel={form.dismiss}
          act={{
            verb: count > 1 ? `Save ${count} variables` : "Save",
            tone: DIALOG_TONE.PRIMARY,
            running: "Saving",
            ...form.act,
          }}
        />
      }
    >
      <Stack>
        <Stack gap={GAP.TIGHT}>
          <div>
            <ChoiceBar<Kind>
              label={WORDS.KIND}
              look={CHOICE_BAR_LOOK.SEGMENTED}
              value={kind}
              disabled={form.settling}
              onChange={setKind}
              items={Object.values(KIND).map((each) => ({
                value: each,
                label: KIND_SHOWN[each].label,
              }))}
            />
          </div>
          <Text as="span" variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
            {writes.words[KIND_SHOWN[kind].detail]}
          </Text>
        </Stack>
        <ReplayMask>
          <NameValueRows
            rows={rows}
            secret={secret}
            namePlaceholder="NAME"
            disabled={form.settling}
            firstName={firstName}
            onName={(key, name) => patch(key, { name })}
            onValue={(key, value) => patch(key, { value })}
            onRemove={(key) => setDrafts((now) => now.filter((draft) => draft.key !== key))}
            onPasteLines={spread}
          />
        </ReplayMask>
        <div>
          <Button
            variant={BUTTON_VARIANT.OUTLINE}
            icon={<PlusIcon />}
            disabled={form.settling}
            onClick={() => setDrafts((now) => [...now, blankDraft()])}
          >
            {WORDS.ADD_ANOTHER}
          </Button>
        </div>
        <ErrorLine level={ANNOUNCE.ALERT} error={replayMaskedError(form.refusal)} />
      </Stack>
    </Dialog>
  );

  return { ask: confirm.ask, dialog };
}

function ViewOptions({
  order,
  onOrder,
}: {
  order: Order;
  onOrder: (order: Order) => void;
}): React.JSX.Element {
  const menu = useMenu(true);

  const rows: MenuAction[] = Object.values(ORDER).map((each) => ({
    label: ORDER_SHOWN[each].label,
    icon: ORDER_SHOWN[each].icon,
    checked: each === order,
    onSelect: () => onOrder(each),
  }));

  return (
    <>
      <Tooltip label={WORDS.VIEW_OPTIONS} fixedCopy>
        <IconButton
          icon={<SlidersHorizontalIcon />}
          label={WORDS.VIEW_OPTIONS}
          {...menu.trigger()}
        />
      </Tooltip>
      {menu.drawn === undefined ? null : (
        <ActionMenu
          label={WORDS.VIEW_OPTIONS}
          menu={menu.drawn}
          heading={WORDS.ORDER_BY}
          groups={[rows]}
          replayUnmasked
          onClose={menu.close}
        />
      )}
    </>
  );
}

interface ShownVariable {
  readonly variable: AppWorkspaceVariable;
  readonly actor: Actor | undefined;
  readonly key: string;
}

function VariableList({
  writes,
  variables,
  manages,
  readerId,
  landed,
  onWritten,
}: {
  writes: VariablesWrites;
  variables: readonly AppWorkspaceVariable[];
  manages: boolean;
  readerId: string | undefined;
  landed: ReadonlySet<string>;
  onWritten: (names: readonly string[]) => void;
}): React.JSX.Element {
  const { members, former } = useMemberDirectory();
  const [query, setQuery] = useState("");
  const [kept, setKept] = useState<ReadonlySet<string>>(new Set());
  const [order, setOrder] = useState<Order>(ORDER.NAME);

  const shown = variables.map((variable): ShownVariable => {
    const changer = variableChanger(variable);

    if (changer === undefined) return { variable, actor: undefined, key: NOBODY_KEY };
    const actor = personActor(changer, members, readerId, former);

    const key = actor.kind === ACTOR_KIND.PERSON ? changer.userId : FORMER_PEOPLE_KEY;

    return { variable, actor, key };
  });

  const filed: FiledUnder[] = shown.flatMap(({ actor, key }) =>
    actor === undefined ? [] : [{ key, actor }],
  );

  const people = filterPeople(filed);
  const asked = query.trim().toLowerCase();

  const listed = shown.filter(
    (each) =>
      each.variable.name.toLowerCase().includes(asked) && (kept.size === 0 || kept.has(each.key)),
  );

  const byName = new Map(listed.map((each) => [each.variable.name, each]));

  return (
    <Stack gap={GAP.CONTROL}>
      <SearchLine>
        <SearchField
          label={WORDS.SEARCH}
          placeholder={WORDS.SEARCH}
          value={query}
          onChange={setQuery}
          onClear={() => setQuery("")}
          onEscape={() => setQuery("")}
        />
        <PeopleFilter field={WORDS.UPDATED_BY} people={people} kept={kept} onKept={setKept} />
        <ViewOptions order={order} onOrder={setOrder} />
      </SearchLine>
      <PeopleFilterChips field={WORDS.UPDATED_BY} people={people} kept={kept} onKept={setKept} />
      <SettingsSection empty={listed.length === 0 ? WORDS.NO_MATCH : undefined}>
        {ordered(
          listed.map((each) => each.variable),
          order,
        ).map((variable) => (
          <VariableRow
            key={variable.name}
            writes={writes}
            variable={variable}
            actor={byName.get(variable.name)?.actor}
            manages={manages}
            landed={landed.has(variable.name)}
            onWritten={onWritten}
          />
        ))}
      </SettingsSection>
    </Stack>
  );
}

type VariablesRead = Pick<VariablesSource, "variables" | "failure">;

function useFollowedVariables(workspaceId: string): VariablesRead {
  const read = useHeld(workspaceEnvironmentQuery(workspaceId));
  const { mutate: retry } = useMutation(workspaceEnvironmentRetryMutation());

  if (read.standing === HELD_STANDING.NEVER) return { variables: undefined, failure: undefined };

  if (read.standing === HELD_STANDING.NEVER_FAILED) {
    return {
      variables: undefined,
      failure: { error: read.cause, retry: () => retry({ workspaceId }) },
    };
  }

  return { variables: read.value, failure: undefined };
}

export function useVariablesSection(
  source: VariablesSource,
  workspace: Workspace | undefined,
  readerId: string | undefined,
) {
  const { variables, failure, manages } = source;
  const { landed, land } = useLanded();
  const add = useAddDialog(source, variables ?? [], land);

  const action = manages ? (
    <Button variant={BUTTON_VARIANT.OUTLINE} icon={<PlusIcon />} onClick={add.ask}>
      {WORDS.ADD}
    </Button>
  ) : undefined;

  const list =
    failure !== undefined ? (
      <SettingsSection>
        <ReadFailed
          line={VARIABLE_WORDS.READ_FAILED}
          surface={FAILURE_SURFACE.WORKSPACE_ENVIRONMENT_READ}
          error={failure.error}
          onRetry={failure.retry}
        />
      </SettingsSection>
    ) : variables === undefined || workspace === undefined ? (
      <SettingsRowsSkeleton label={loadingWords("the variables")} rows={[VARIABLE_ROW_SKELETON]} />
    ) : variables.length === 0 ? (
      <SettingsSection empty={WORDS.NONE} />
    ) : (
      <MemberDirectory workspace={workspace} readerId={readerId}>
        <VariableList
          writes={source}
          variables={variables}
          manages={manages}
          readerId={readerId}
          landed={landed}
          onWritten={land}
        />
      </MemberDirectory>
    );

  return { action, list, dialog: manages ? add.dialog : null };
}

export function EnvironmentVariablesSection({
  workspace,
  readerId,
}: {
  workspace: Workspace;
  readerId: string | undefined;
}): React.JSX.Element {
  const read = useFollowedVariables(workspace.id);
  const writes = useWorkspaceVariablesWrites(workspace.id);

  const section = useVariablesSection(
    { ...read, ...writes, manages: managesWorkspace(workspace) },
    workspace,
    readerId,
  );

  return (
    <>
      <SettingsSection
        {...settingsSectionHead(SECTION.ENVIRONMENT_VARIABLES)}
        frame={SETTINGS_SECTION_FRAME.NONE}
        action={section.action}
      >
        {section.list}
      </SettingsSection>
      {section.dialog}
    </>
  );
}
