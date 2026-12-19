import {
  CLOUD_ENVIRONMENT_HEAD,
  CLOUD_SCRIPT_WORDS,
  scriptLastRunWords,
} from "@repo/features/cloud-environment-words";
import { LINK_DESTINATION } from "@repo/features/link-grammar";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { knownTaskSectionIcon, type TaskSectionIcon } from "@repo/features/task-section-wire";
import { momentText } from "@repo/features/time-format";
import { loadingWords, noneYetWords } from "@repo/features/words";
import { managesWorkspace } from "@repo/features/workspace-role";
import {
  type CloudSetupScriptRun,
  type RepositoryRunActions,
  RUN_ACTION_AVAILABILITY,
  type RunAction,
  type RunActionAvailability,
  runActionAvailability,
  WORKSPACE_SANDBOX_SETUP_BOUNDS,
  type WorkspaceSandboxSetupAnswer,
} from "@repo/features/workspace-sandbox-setup-wire";
import type { Workspace } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import {
  ArrowDownIcon,
  ArrowUpIcon,
  AVATAR_SIZE,
  Badge,
  BUTTON_SIZE,
  BUTTON_VARIANT,
  Button,
  type ButtonVariant,
  CONFIRM_LOSS,
  CodeEditor,
  CodePreview,
  ConfirmDialog,
  EditActions,
  ErrorLine,
  GAP,
  GlyphSlot,
  INLINE_REF_LOOK,
  Inline,
  InlineRef,
  JUSTIFY,
  OneLine,
  PlayIcon,
  PlusIcon,
  POPOVER_ALIGN,
  type PopoverAlign,
  RenamableName,
  RepositoryPicture,
  SETTINGS_ORDER_HANDLE,
  SETTINGS_ROW_CONTROLS,
  SETTINGS_SECTION_FRAME,
  SETTINGS_SKELETON_CONTROL,
  SettingsOrderedRows,
  SettingsRowControlHold,
  SettingsRowMark,
  type SettingsRowSkeletonLayout,
  SettingsRowsSkeleton,
  SettingsSection,
  Stack,
  TEXT_ELEMENT,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
  TIME_LOOK,
  Time,
  TrashIcon,
  useConfirmDialog,
} from "@repo/ui";
import { GLYPH, StarIcon, StarOffIcon } from "@repo/ui/icons";
import type { ShownError } from "@repo/ui/reported-failure";
import { ReplayMask } from "@repo/ui/session-replay-marks";
import { useInlineRename } from "@repo/ui/use-inline-rename";
import { ACTION_RESULT_STATUS, type ActionResult, sameRepository } from "@repo/wire";
import { useMutation } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { actFailureWords, sendAct } from "../act.js";
import { useTypedCodeColoring } from "../code-coloring.js";
import { useConfirmAct } from "../confirm-act.js";
import { SectionIconWell, sectionGlyph } from "../desktop/section-icon-picker.js";
import { useRowDrag } from "../desktop/use-row-drag.js";
import { confirmFailure, refusalShown } from "../failure-report.js";
import { sandboxSetupHeldQuery, sandboxSetupRetryMutation, useHeld } from "../live-reads.js";
import { renameWrite } from "../rename-write.js";
import { useRepositoryPictures } from "../repository-pictures.js";
import type { SettingsSearchInput } from "../settings-search.js";
import { useRepositoryMenu } from "../tasks/repository-chip.js";
import { useRepositoriesIn } from "../tasks/task-repository-menus.js";
import { useOpenPlace } from "../tasks/use-open-link.js";
import { CLOUD_SETUP_ASK, CLOUD_SETUP_ASK_WORDS, cloudSetupAskOf } from "./cloud-setup-brief.js";
import { ReadFailed, replayMaskedError } from "./marks.js";
import { MenuRow } from "./menu-row.js";
import { SECTION, settingsSectionDrawn, settingsSectionHead } from "./settings-sections.js";
import { useSetupAgentStart } from "./setup-agent-start.js";

const SCRIPT_ROW_SKELETON: SettingsRowSkeletonLayout = {
  described: false,
  controls: [],
  end: [SETTINGS_SKELETON_CONTROL.MORE],
};

const PLACEHOLDER = {
  INSTALL: "sudo apt-get install -y postgresql-client",
  SETUP: "pnpm install\ndocker compose pull",
} as const;

const MIN_SCRIPT_LINES = 3;

const SCRIPT_LANGUAGE = "bash";

const ACCEPTED: ActionResult = { status: ACTION_RESULT_STATUS.ACCEPTED };

function rejected(cause: unknown): ActionResult {
  return { status: ACTION_RESULT_STATUS.REJECTED, reason: actFailureWords(cause) };
}

function blank(script: string): boolean {
  return script.trim() === "";
}

function savable(script: string): boolean {
  return !blank(script) && script.length <= WORKSPACE_SANDBOX_SETUP_BOUNDS.MAX_SCRIPT_CHARS;
}

function saveRefusal(error: Error | null): ShownError | undefined {
  if (error === null) return undefined;

  return replayMaskedError(
    refusalShown(
      { words: actFailureWords(error), cause: error },
      FAILURE_SURFACE.WORKSPACE_SANDBOX_SETUP_SAVE,
    ),
  );
}

interface ScriptTarget {
  readonly repository?: string;
}

function useSaveScript(workspaceId: string) {
  return useMutation({
    mutationFn: ({ target, script }: { target: ScriptTarget; script: string }) =>
      target.repository === undefined
        ? sendAct(ACT_KIND.WORKSPACE_INSTALL_SCRIPT_PUT, { workspaceId, script })
        : sendAct(ACT_KIND.WORKSPACE_REPOSITORY_SETUP_PUT, {
            workspaceId,
            repository: target.repository,
            script,
          }),
  });
}

function ScriptEditor({
  label,
  value,
  onChange,
  placeholder,
  editable,
  busy = false,
  autoFocus,
  changed,
  onSave,
  onLeave,
}: {
  label: string;
  value: string;
  onChange: (script: string) => void;
  placeholder: string | undefined;
  editable: boolean;
  busy?: boolean;
  autoFocus?: boolean;
  changed: boolean;
  onSave: (() => void) | undefined;
  onLeave: (() => void) | undefined;
}): React.JSX.Element {
  const lines = useTypedCodeColoring(SCRIPT_LANGUAGE, value);

  return (
    <ReplayMask>
      <CodeEditor
        label={label}
        value={value}
        onChange={onChange}
        lines={lines}
        placeholder={placeholder}
        rows={MIN_SCRIPT_LINES}
        lineNumbers
        changed={changed}
        onSave={onSave}
        onEscape={onLeave}
        readOnly={!editable || busy}
        autoFocus={autoFocus}
      />
    </ReplayMask>
  );
}

type SavedScript = NonNullable<WorkspaceSandboxSetupAnswer["install"]>;

function LastRun({
  run,
  savedAt,
}: {
  run: CloudSetupScriptRun;
  savedAt: number;
}): React.JSX.Element {
  const openPlace = useOpenPlace();

  if (run.ranAt < savedAt) return <OneLine>{CLOUD_SCRIPT_WORDS.NOT_RUN_SINCE}</OneLine>;
  const { agent } = run;

  return (
    <OneLine words={scriptLastRunWords(run, savedAt, momentText(run.ranAt))}>
      <Text
        as={TEXT_ELEMENT.SPAN}
        variant={TEXT_VARIANT.INHERIT}
        tone={run.exitCode === 0 ? TEXT_TONE.MUTED : TEXT_TONE.DANGER}
      >
        Last ran <Time at={run.ranAt} look={TIME_LOOK.AGO} hint={false} />
        {" in "}
        <ReplayMask>
          <InlineRef
            look={INLINE_REF_LOOK.LINK}
            label={agent.name}
            hint={false}
            onPress={
              openPlace === undefined
                ? undefined
                : () =>
                    openPlace(
                      agent.taskId === null
                        ? { kind: LINK_DESTINATION.AGENT, agentId: agent.id }
                        : { kind: LINK_DESTINATION.AGENT, taskId: agent.taskId, agentId: agent.id },
                    )
            }
          />
        </ReplayMask>
        {`, exited ${run.exitCode}`}
      </Text>
    </OneLine>
  );
}

function useScriptEdit(
  workspaceId: string,
  target: ScriptTarget,
  script: string,
  added: { readonly onCancel: () => void } | undefined,
) {
  const [edited, setEdited] = useState<string | undefined>(undefined);
  const saving = useSaveScript(workspaceId);

  if (edited !== undefined && edited === script && !saving.isPending) setEdited(undefined);
  const shown = edited ?? script;
  const changed = edited !== undefined && edited !== script;

  const removeAct = useConfirmAct(
    saving,
    {
      send: () => {
        setEdited((now) => (now !== undefined && blank(now) ? "" : now));

        return saving.mutateAsync({ target, script: "" });
      },
      answered: () => ACCEPTED,
      failed: rejected,
    },
    { answered: () => ACCEPTED },
  );

  const removal = useConfirmDialog(
    { subject: true, surfaceOpen: true },
    removeAct,
    confirmFailure(FAILURE_SURFACE.WORKSPACE_SANDBOX_SETUP_SAVE),
  );

  const discard = () => {
    saving.reset();
    setEdited(undefined);
  };

  const emptied = script !== "" && changed && blank(shown);
  const save = emptied ? removal.ask : () => saving.mutate({ target, script: shown });
  const editing = changed || added !== undefined;
  const leave = added === undefined ? discard : added.onCancel;
  const saveKey = editing && (savable(shown) || emptied) ? save : undefined;

  return { saving, shown, setEdited, changed, emptied, save, editing, leave, saveKey, removal };
}

function InstallScriptSection({
  workspaceId,
  read,
  saved,
  manages,
}: {
  workspaceId: string;
  read: React.JSX.Element | undefined;
  saved: SavedScript | undefined;
  manages: boolean;
}): React.JSX.Element {
  const uninstalled = read === undefined && saved === undefined && !manages;

  if (read === undefined && !uninstalled) {
    return <InstallScriptEditor workspaceId={workspaceId} saved={saved} manages={manages} />;
  }

  return (
    <SettingsSection
      {...settingsSectionHead(SECTION.ENVIRONMENT_INSTALL)}
      caption={CLOUD_SCRIPT_WORDS.INSTALL_CAPTION}
      empty={uninstalled ? CLOUD_SCRIPT_WORDS.INSTALL_NONE : undefined}
    >
      {read}
    </SettingsSection>
  );
}

function InstallScriptEditor({
  workspaceId,
  saved,
  manages,
}: {
  workspaceId: string;
  saved: SavedScript | undefined;
  manages: boolean;
}): React.JSX.Element {
  const script = saved?.script ?? "";
  const edit = useScriptEdit(workspaceId, {}, script, undefined);

  return (
    <SettingsSection
      {...settingsSectionHead(SECTION.ENVIRONMENT_INSTALL)}
      caption={CLOUD_SCRIPT_WORDS.INSTALL_CAPTION}
      frame={SETTINGS_SECTION_FRAME.NONE}
      action={
        manages && script !== "" && !edit.editing ? (
          <Button variant={BUTTON_VARIANT.QUIET} icon={<TrashIcon />} onClick={edit.removal.ask}>
            Delete
          </Button>
        ) : undefined
      }
    >
      <Stack gap={GAP.CONTROL}>
        <ScriptEditor
          label={CLOUD_ENVIRONMENT_HEAD.INSTALL}
          value={edit.shown}
          onChange={edit.setEdited}
          placeholder={script !== "" ? undefined : PLACEHOLDER.INSTALL}
          editable={manages}
          changed={edit.changed}
          onSave={edit.saveKey}
          onLeave={edit.editing ? edit.leave : undefined}
        />
        <ErrorLine error={saveRefusal(edit.saving.error)} />
        {saved?.lastRun === undefined && !edit.editing ? null : (
          <Inline justify={saved?.lastRun === undefined ? JUSTIFY.END : JUSTIFY.BETWEEN}>
            {saved?.lastRun === undefined ? null : (
              <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
                <LastRun run={saved.lastRun} savedAt={saved.updatedAt} />
              </Text>
            )}
            {edit.editing ? (
              <EditActions
                leave="Discard"
                saving={false}
                canSave={savable(edit.shown)}
                onLeave={edit.leave}
                onSave={edit.save}
                deletes={edit.emptied ? "Delete script" : undefined}
              />
            ) : null}
          </Inline>
        )}
      </Stack>
      {manages ? (
        <ConfirmDialog
          open
          confirm={edit.removal}
          question={{
            title: "Delete the install script?",
            verb: "Delete script",
            running: "Deleting",
            loss: CONFIRM_LOSS.IRREVERSIBLE,
            replayUnmasked: true,
          }}
        />
      ) : null}
    </SettingsSection>
  );
}

function ScriptRow({
  workspaceId,
  name,
  target,
  script,
  manages,
  pictures,
  added,
  saved,
}: {
  workspaceId: string;
  name: string;
  target: ScriptTarget;
  script: string;
  saved: SavedScript | undefined;
  manages: boolean;
  pictures: boolean;
  added?: { readonly onCancel: () => void } | undefined;
}): React.JSX.Element {
  const { saving, shown, setEdited, changed, emptied, save, editing, leave, saveKey, removal } =
    useScriptEdit(workspaceId, target, script, added);

  const { repository } = target;

  const actions =
    manages && script !== ""
      ? [{ label: "Delete", icon: <TrashIcon />, danger: true, onSelect: removal.ask }]
      : [];

  return (
    <>
      <MenuRow
        thing={name}
        actions={actions}
        row={{
          label:
            repository === undefined ? (
              name
            ) : (
              <Inline gap={GAP.ICON} wrap={false}>
                <GlyphSlot line>
                  <RepositoryPicture
                    repository={repository}
                    pictures={pictures}
                    size={AVATAR_SIZE.GLYPH}
                  />
                </GlyphSlot>
                <ReplayMask>
                  <OneLine>{name}</OneLine>
                </ReplayMask>
              </Inline>
            ),
          description:
            saved?.lastRun === undefined ? undefined : (
              <LastRun run={saved.lastRun} savedAt={saved.updatedAt} />
            ),
          error: saveRefusal(saving.error),
          controls: SETTINGS_ROW_CONTROLS.BESIDE,
          control: editing ? (
            <EditActions
              leave={added === undefined ? "Discard" : "Cancel"}
              saving={false}
              canSave={savable(shown)}
              onLeave={leave}
              onSave={save}
              deletes={emptied ? "Delete script" : undefined}
            />
          ) : manages ? (
            <SettingsRowControlHold />
          ) : undefined,
          below: (
            <ScriptEditor
              label={name}
              value={shown}
              onChange={setEdited}
              placeholder={
                script !== ""
                  ? undefined
                  : target.repository === undefined
                    ? PLACEHOLDER.INSTALL
                    : PLACEHOLDER.SETUP
              }
              editable={manages}
              autoFocus={added !== undefined}
              changed={changed}
              onSave={saveKey}
              onLeave={editing ? leave : undefined}
            />
          ),
        }}
      />
      {manages ? (
        <ConfirmDialog
          open
          confirm={removal}
          question={{
            title:
              target.repository === undefined
                ? `Delete ${name}?`
                : `Delete ${name}'s setup script?`,
            verb: "Delete script",
            running: "Deleting",
            loss: CONFIRM_LOSS.IRREVERSIBLE,
            replayUnmasked: true,
            titleReplayMasked: repository !== undefined,
          }}
        />
      ) : null}
    </>
  );
}

function AddRepositoryButton({
  workspaceId,
  label,
  variant = BUTTON_VARIANT.OUTLINE,
  icon = <PlusIcon />,
  taken,
  disabled = false,
  align = POPOVER_ALIGN.END,
  onPick,
}: {
  workspaceId: string;
  label: string;
  variant?: ButtonVariant;
  icon?: React.JSX.Element | null;
  taken: readonly string[];
  disabled?: boolean;
  align?: PopoverAlign;
  onPick: (repository: string) => void;
}): React.JSX.Element {
  const chooser = useRepositoriesIn()(workspaceId);

  const menu = useRepositoryMenu({
    value: null,
    chooser,
    onChoose: onPick,
    omit: taken,
    align,
  });

  const toggleMenu = menu.press;

  return (
    <div className="relative inline-flex min-w-0" ref={menu.room}>
      <Button
        variant={variant}
        icon={icon ?? undefined}
        disabled={disabled}
        aria-haspopup="dialog"
        aria-expanded={menu.open}
        aria-controls={menu.open ? menu.menuId : undefined}
        onClick={(event) => toggleMenu(event.currentTarget)}
      >
        {label}
      </Button>
      {menu.menu}
    </div>
  );
}

function RepositoryScriptsSection({
  workspaceId,
  saved,
  read,
  manages,
  pictures,
}: {
  workspaceId: string;
  saved: WorkspaceSandboxSetupAnswer["setups"];
  read: React.JSX.Element | undefined;
  manages: boolean;
  pictures: boolean;
}): React.JSX.Element {
  const [added, setAdded] = useState<readonly string[]>([]);

  const unsaved = added.filter(
    (repository) => !saved.some((each) => sameRepository(each.repository, repository)),
  );

  if (unsaved.length !== added.length) setAdded(unsaved);

  const rows = [
    ...saved,
    ...(manages ? unsaved.map((repository) => ({ repository, script: "", added: true })) : []),
  ];

  const taken = rows.map((each) => each.repository);

  const add = (repository: string) =>
    setAdded((now) =>
      now.some((each) => sameRepository(each, repository)) ? now : [...now, repository],
    );

  const letGo = (repository: string) =>
    setAdded((now) => now.filter((each) => !sameRepository(each, repository)));

  return (
    <SettingsSection
      {...settingsSectionHead(SECTION.ENVIRONMENT_SETUP)}
      caption={CLOUD_SCRIPT_WORDS.SETUP_CAPTION}
      empty={read === undefined && rows.length === 0 ? CLOUD_SCRIPT_WORDS.SETUP_NONE : undefined}
      action={
        manages ? (
          <AddRepositoryButton
            workspaceId={workspaceId}
            label="Add script"
            taken={taken}
            onPick={add}
          />
        ) : undefined
      }
    >
      {read ??
        rows.map((each) => (
          <ScriptRow
            key={each.repository.toLowerCase()}
            workspaceId={workspaceId}
            name={each.repository}
            target={{ repository: each.repository }}
            script={each.script}
            manages={manages}
            pictures={pictures}
            added={"added" in each ? { onCancel: () => letGo(each.repository) } : undefined}
            saved={"added" in each ? undefined : each}
          />
        ))}
    </SettingsSection>
  );
}

const AVAILABILITY_WORDS = {
  [RUN_ACTION_AVAILABILITY.BOTH]: { item: "Cloud and local agents", badge: undefined },
  [RUN_ACTION_AVAILABILITY.CLOUD]: { item: "Cloud agents only", badge: "Cloud only" },
  [RUN_ACTION_AVAILABILITY.LOCAL]: { item: "Local agents only", badge: "Local only" },
} as const satisfies Record<
  RunActionAvailability,
  { readonly item: string; readonly badge: string | undefined }
>;

const AVAILABILITY_GLYPH = {
  [RUN_ACTION_AVAILABILITY.BOTH]: GLYPH.CLOUD_AND_LOCAL,
  [RUN_ACTION_AVAILABILITY.CLOUD]: GLYPH.CLOUD,
  [RUN_ACTION_AVAILABILITY.LOCAL]: GLYPH.DESKTOP,
} as const satisfies Record<RunActionAvailability, React.ComponentType>;

interface RunActionDraft {
  readonly label: string;
  readonly command: string;
  readonly icon: TaskSectionIcon | undefined;
}

const RUN_ACTIONS_LIST = "Run actions";

type RunActionLists = readonly RepositoryRunActions[];

interface RunActionWritten {
  readonly id: string | undefined;
  readonly label: string;
  readonly command: string;
  readonly icon: TaskSectionIcon | undefined;
  readonly isDefault: boolean;
  readonly availableIn: RunActionAvailability;
}

function writtenOf(action: RunAction): RunActionWritten {
  return {
    id: action.id,
    label: action.label,
    command: action.command,
    icon: action.icon === undefined ? undefined : knownTaskSectionIcon(action.icon),
    isDefault: action.isDefault === true,
    availableIn: runActionAvailability(action),
  };
}

function runActionSavable(draft: RunActionDraft): boolean {
  const name = draft.label.trim();

  return (
    name !== "" &&
    name.length <= WORKSPACE_SANDBOX_SETUP_BOUNDS.MAX_RUN_ACTION_LABEL_CHARS &&
    draft.command.trim() !== "" &&
    draft.command.length <= WORKSPACE_SANDBOX_SETUP_BOUNDS.MAX_RUN_ACTION_COMMAND_CHARS
  );
}

function useSaveRunActions(workspaceId: string) {
  const [out, setOut] = useState<readonly OutRunActions[]>([]);

  const mutation = useMutation({
    mutationFn: ({
      repository,
      actions,
    }: {
      repository: string;
      actions: readonly RunActionWritten[];
      renamed?: { readonly id: string; readonly name: string } | undefined;
    }) =>
      sendAct(ACT_KIND.WORKSPACE_RUN_ACTIONS_PUT, {
        workspaceId,
        repository,
        actions: actions.map(({ id, label, command, icon, isDefault, availableIn }) => ({
          ...(id === undefined ? undefined : { id }),
          label,
          command,
          ...(icon === undefined ? undefined : { icon }),
          ...(isDefault ? { isDefault: true } : undefined),
          ...(availableIn === RUN_ACTION_AVAILABILITY.BOTH ? undefined : { availableIn }),
        })),
      }),
    onMutate: ({ repository, actions }) =>
      setOut((before) => [
        ...before.filter((each) => !sameRepository(each.repository, repository)),
        {
          repository,
          actions,
          saves:
            (before.find((each) => sameRepository(each.repository, repository))?.saves ?? 0) + 1,
        },
      ]),
    onSettled: (_answer, _error, { repository }) =>
      setOut((before) =>
        before.flatMap((each) =>
          !sameRepository(each.repository, repository)
            ? [each]
            : each.saves > 1
              ? [{ ...each, saves: each.saves - 1 }]
              : [],
        ),
      ),
  });

  return { ...mutation, out };
}

interface OutRunActions {
  readonly repository: string;
  readonly actions: readonly RunActionWritten[];
  readonly saves: number;
}

type RunActionSave = ReturnType<typeof useSaveRunActions>;

function pendingRunActions(
  saving: RunActionSave,
  repository: string,
): readonly RunActionWritten[] | undefined {
  return saving.out.find((each) => sameRepository(each.repository, repository))?.actions;
}

function runActionsHeld(saving: RunActionSave, repository: string): boolean {
  const pending = pendingRunActions(saving, repository);

  return pending !== undefined && pending.some((each) => each.id === undefined);
}

function standingRunActions(
  saving: RunActionSave,
  repository: string,
  actions: readonly RunAction[],
): RunActionWritten[] {
  return actions.map((action) => drawnRunAction(saving, repository, action));
}

function drawnRunAction(
  saving: RunActionSave,
  repository: string,
  action: RunAction,
): RunActionWritten {
  const pending = pendingRunActions(saving, repository)?.find((each) => each.id === action.id);

  return pending ?? writtenOf(action);
}

type UseRunActionOrderResult = {
  ordered: readonly RunAction[];
  move: (from: number, to: number) => void;
};

function useRunActionOrder(
  saving: RunActionSave,
  repository: string,
  actions: readonly RunAction[],
): UseRunActionOrderResult {
  const sent = pendingRunActions(saving, repository)?.flatMap((each) =>
    each.id === undefined ? [] : [each.id],
  );

  const byId = new Map(actions.map((action) => [action.id, action]));

  const named = sent?.flatMap((id) => byId.get(id) ?? []) ?? [];

  const ordered =
    sent === undefined
      ? actions
      : actions.map((action) => (sent.includes(action.id) ? (named.shift() ?? action) : action));

  const move = (from: number, to: number) => {
    const moved = [...ordered];
    const [one] = moved.splice(from, 1);

    if (one === undefined || from === to) return;
    moved.splice(to, 0, one);
    saving.mutate({ repository, actions: standingRunActions(saving, repository, moved) });
  };

  return { ordered, move };
}

function RunActionRow({
  saving,
  repository,
  actions,
  action,
  manages,
  added,
  onMove,
}: {
  saving: RunActionSave;
  repository: string;
  actions: readonly RunAction[];
  action: RunAction | undefined;
  manages: boolean;
  added?: { readonly onCancel: () => void } | undefined;
  onMove?: ((by: -1 | 1) => void) | undefined;
}): React.JSX.Element {
  const busy = runActionsHeld(saving, repository);
  const savedLabel = action?.label ?? "";
  const savedCommand = action?.command ?? "";
  const drawn = action === undefined ? undefined : drawnRunAction(saving, repository, action);
  const [renaming, setRenaming] = useState(added !== undefined);

  const renames = renameWrite(saving, {
    ask: (id: string, name: string) => ({
      repository,
      actions: standingRunActions(saving, repository, actions).map((each) =>
        each.id === id ? { ...each, label: name } : each,
      ),
      renamed: { id, name },
    }),
    asked: ({ renamed }) => ({ subjectId: renamed?.id ?? "", name: renamed?.name ?? "" }),
    refused: () => false,
  });

  const rename = useInlineRename(action?.id, renames);
  const [picking, setPicking] = useState(false);
  const [newLabel, setNewLabel] = useState("");
  const [newIcon, setNewIcon] = useState<TaskSectionIcon | undefined>(undefined);

  const [newAvailability, setNewAvailability] = useState<RunActionAvailability>(
    RUN_ACTION_AVAILABILITY.BOTH,
  );

  const [edited, setEdited] = useState<string | undefined>(undefined);
  const label = action === undefined ? newLabel : savedLabel;
  const icon = drawn === undefined ? newIcon : drawn.icon;
  const availability = drawn === undefined ? newAvailability : drawn.availableIn;

  if (
    edited !== undefined &&
    action !== undefined &&
    edited === savedCommand &&
    !saving.isPending
  ) {
    setEdited(undefined);
  }

  const command = edited ?? savedCommand;
  const previewLines = useTypedCodeColoring(SCRIPT_LANGUAGE, savedCommand);
  const changed = action !== undefined && edited !== undefined && edited !== savedCommand;
  const editing = changed || added !== undefined;
  const standing = () => standingRunActions(saving, repository, actions);

  const saveChange = (change: Partial<RunActionWritten>) => {
    if (action === undefined) return;
    saving.mutate({
      repository,
      actions: standing().map((each) => (each.id === action.id ? { ...each, ...change } : each)),
    });
  };

  const canSave = editing && runActionSavable({ label, command, icon });

  const save = () => {
    const typed = { label: label.trim(), command, icon };

    const next =
      action === undefined
        ? [
            ...standing(),
            { id: undefined, isDefault: false, availableIn: newAvailability, ...typed },
          ]
        : standing().map((each) => (each.id === action.id ? { ...each, command } : each));

    saving.mutateAsync({ repository, actions: next }).then(
      () => added?.onCancel(),
      () => undefined,
    );
  };

  const discard = () => {
    saving.reset();

    if (added !== undefined) added.onCancel();
    else setEdited(undefined);
  };

  const saveKey = canSave && !busy ? save : undefined;

  const removeAct = useConfirmAct(
    saving,
    {
      send: () =>
        saving.mutateAsync({
          repository,
          actions: standing().filter((each) => each.id !== action?.id),
        }),
      answered: () => ACCEPTED,
      failed: rejected,
    },
    { answered: () => ACCEPTED },
  );

  const removal = useConfirmDialog(
    { subject: true, surfaceOpen: true },
    removeAct,
    confirmFailure(FAILURE_SURFACE.WORKSPACE_SANDBOX_SETUP_SAVE),
  );

  const isDefault = drawn?.isDefault === true;

  const setDefault = (on: boolean) =>
    saving.mutate({
      repository,
      actions: standing().map((each) => ({
        ...each,
        isDefault: on && each.id === action?.id,
      })),
    });

  const place = action === undefined ? -1 : actions.findIndex((each) => each.id === action.id);

  const pickAvailability = (next: RunActionAvailability) => {
    if (next === availability) return;

    if (action === undefined) setNewAvailability(next);
    else saveChange({ availableIn: next });
  };

  const availabilityItems = Object.values(RUN_ACTION_AVAILABILITY).map((each) => {
    const Glyph = AVAILABILITY_GLYPH[each];

    return {
      label: AVAILABILITY_WORDS[each].item,
      icon: <Glyph />,
      key: each,
      checked: each === availability,
      disabled: busy,
      onSelect: () => pickAvailability(each),
    };
  });

  const availabilityBadge = AVAILABILITY_WORDS[availability].badge;

  const menu = !manages
    ? []
    : action === undefined
      ? [
          [
            {
              label: "Rename",
              icon: <GLYPH.RENAME />,
              disabled: busy,
              onSelect: () => setRenaming(true),
            },
          ],
          availabilityItems,
        ]
      : [
          [
            {
              label: "Rename",
              icon: <GLYPH.RENAME />,
              disabled: busy,
              onSelect: rename.begin,
            },
          ],
          [
            {
              label: "Move up",
              icon: <ArrowUpIcon />,
              disabled: busy || place <= 0,
              onSelect: () => onMove?.(-1),
            },
            {
              label: "Move down",
              icon: <ArrowDownIcon />,
              disabled: busy || place === actions.length - 1,
              onSelect: () => onMove?.(1),
            },
            isDefault
              ? {
                  label: "Remove default",
                  icon: <StarOffIcon />,
                  disabled: busy,
                  onSelect: () => setDefault(false),
                }
              : {
                  label: "Make default",
                  icon: <StarIcon />,
                  disabled: busy,
                  onSelect: () => setDefault(true),
                },
          ],
          availabilityItems,
          [
            {
              label: "Delete",
              icon: <TrashIcon />,
              danger: true,
              disabled: busy,
              onSelect: removal.ask,
            },
          ],
        ];

  const endRename = (value: string | undefined) => {
    const named = value?.trim();
    const changed = named === undefined || named === "" || named === label ? undefined : named;

    if (action !== undefined) {
      rename.end(changed);

      return;
    }

    setRenaming(false);

    if (changed !== undefined) setNewLabel(changed);
  };

  const pickIcon = (next: TaskSectionIcon | undefined) => {
    if (action === undefined) setNewIcon(next);
    else saveChange({ icon: next });
  };

  return (
    <>
      <MenuRow
        thing={label === "" ? "New run action" : label}
        actions={menu}
        row={{
          leading: (
            <SettingsRowMark>
              {manages ? (
                <SectionIconWell
                  icon={icon}
                  title="Run action icon"
                  open={picking}
                  onOpenChange={(open) => setPicking(open)}
                  onIcon={pickIcon}
                  variant={BUTTON_VARIANT.QUIET}
                  size={BUTTON_SIZE.COMPACT}
                  disabled={busy}
                />
              ) : (
                (sectionGlyph(icon) ?? <PlayIcon />)
              )}
            </SettingsRowMark>
          ),
          label: (
            <ReplayMask>
              <RenamableName
                value={action === undefined ? label : (rename.asked ?? label)}
                label="Run action name"
                editing={action === undefined ? renaming : rename.editing}
                onBegin={
                  manages
                    ? () => {
                        if (busy) return;

                        if (action === undefined) setRenaming(true);
                        else rename.begin();
                      }
                    : undefined
                }
                onEnd={({ value }) => endRename(value)}
                placeholder="Dev server"
                maxLength={WORKSPACE_SANDBOX_SETUP_BOUNDS.MAX_RUN_ACTION_LABEL_CHARS}
              >
                {label === "" ? (
                  <Text
                    as={TEXT_ELEMENT.SPAN}
                    variant={TEXT_VARIANT.INHERIT}
                    tone={TEXT_TONE.MUTED}
                  >
                    Untitled action
                  </Text>
                ) : (
                  <OneLine>{label}</OneLine>
                )}
              </RenamableName>
            </ReplayMask>
          ),
          adornment:
            isDefault || availabilityBadge !== undefined ? (
              <>
                {isDefault ? <Badge>Default</Badge> : null}
                {availabilityBadge === undefined ? null : <Badge>{availabilityBadge}</Badge>}
              </>
            ) : undefined,
          description:
            savedCommand === "" ? undefined : (
              <ReplayMask>
                <CodePreview code={savedCommand} lines={previewLines} />
              </ReplayMask>
            ),
          controls: SETTINGS_ROW_CONTROLS.BESIDE,
          control: editing ? (
            <EditActions
              leave={added === undefined ? "Discard" : "Cancel"}
              saving={busy}
              canSave={canSave}
              onLeave={discard}
              onSave={save}
            />
          ) : undefined,
          fold: {
            label: label === "" ? "Command" : `${label}'s command`,
            defaultOpen: added !== undefined,
            body: (
              <ScriptEditor
                label="Command"
                value={command}
                onChange={setEdited}
                placeholder="pnpm dev"
                editable={manages}
                busy={busy}
                changed={changed}
                onSave={saveKey}
                onLeave={editing && !busy ? discard : undefined}
              />
            ),
          },
        }}
      />
      {manages && action !== undefined ? (
        <ConfirmDialog
          open
          confirm={removal}
          question={{
            title: `Delete ${action.label}?`,
            verb: "Delete run action",
            running: "Deleting",
            loss: CONFIRM_LOSS.IRREVERSIBLE,
            replayUnmasked: true,
            titleReplayMasked: true,
          }}
        />
      ) : null}
    </>
  );
}

interface AddedRunAction {
  readonly repository: string;
  readonly key: number;
}

function RunActionsSection({
  workspaceId,
  lists,
  read,
  manages,
  pictures,
}: {
  workspaceId: string;
  lists: RunActionLists;
  read: React.JSX.Element | undefined;
  manages: boolean;
  pictures: boolean;
}): React.JSX.Element {
  const saving = useSaveRunActions(workspaceId);
  const [added, setAdded] = useState<readonly AddedRunAction[]>([]);
  const nextKey = useRef(0);

  const addedTo = (repository: string) =>
    added.filter((each) => sameRepository(each.repository, repository));

  const countOf = (repository: string) =>
    runActionsOf(lists, repository).length + addedTo(repository).length;

  const add = (repository: string) => {
    if (countOf(repository) >= WORKSPACE_SANDBOX_SETUP_BOUNDS.MAX_RUN_ACTIONS) return;
    nextKey.current += 1;
    const key = nextKey.current;
    setAdded((now) => [...now, { repository, key }]);
  };

  const letGo = (key: number) => setAdded((now) => now.filter((each) => each.key !== key));

  const repositories = [
    ...lists.map((list) => list.repository),
    ...added
      .map((each) => each.repository)
      .filter(
        (repository, at, all) =>
          !lists.some((list) => sameRepository(list.repository, repository)) &&
          all.findIndex((other) => sameRepository(other, repository)) === at,
      ),
  ];

  return (
    <SettingsSection
      {...settingsSectionHead(SECTION.ENVIRONMENT_RUN_ACTIONS)}
      caption="Commands in each agent's Run menu, run where the agent runs."
      action={
        manages ? (
          <AddRepositoryButton
            workspaceId={workspaceId}
            label="Add repository"
            taken={repositories}
            onPick={add}
          />
        ) : undefined
      }
      frame={SETTINGS_SECTION_FRAME.NONE}
    >
      {read !== undefined || repositories.length === 0 ? (
        <SettingsSection
          empty={
            read === undefined
              ? noneYetWords({ one: "run action", many: "run actions" })
              : undefined
          }
        >
          {read}
        </SettingsSection>
      ) : (
        <Stack gap={GAP.SECTION}>
          {repositories.map((repository) => (
            <RunActionsOfRepository
              key={repository.toLowerCase()}
              saving={saving}
              repository={repository}
              actions={runActionsOf(lists, repository)}
              added={manages ? addedTo(repository) : []}
              manages={manages}
              pictures={pictures}
              full={countOf(repository) >= WORKSPACE_SANDBOX_SETUP_BOUNDS.MAX_RUN_ACTIONS}
              onAdd={() => add(repository)}
              onLetGo={letGo}
            />
          ))}
        </Stack>
      )}
    </SettingsSection>
  );
}

function runActionsOf(lists: RunActionLists, repository: string): readonly RunAction[] {
  return lists.find((each) => sameRepository(each.repository, repository))?.actions ?? [];
}

function RunActionsOfRepository({
  saving,
  repository,
  actions,
  added,
  manages,
  pictures,
  full,
  onAdd,
  onLetGo,
}: {
  saving: RunActionSave;
  repository: string;
  actions: readonly RunAction[];
  added: readonly AddedRunAction[];
  manages: boolean;
  pictures: boolean;
  full: boolean;
  onAdd: () => void;
  onLetGo: (key: number) => void;
}): React.JSX.Element {
  const order = useRunActionOrder(saving, repository, actions);

  const drag = useRowDrag(manages && !runActionsHeld(saving, repository) ? order.move : undefined, {
    handle: SETTINGS_ORDER_HANDLE,
  });

  const refused = saving.variables?.repository === repository ? saving.error : null;

  return (
    <SettingsSection>
      <MenuRow
        thing={repository}
        actions={[]}
        row={{
          leading: (
            <SettingsRowMark>
              <GlyphSlot>
                <RepositoryPicture
                  repository={repository}
                  pictures={pictures}
                  size={AVATAR_SIZE.GLYPH}
                />
              </GlyphSlot>
            </SettingsRowMark>
          ),
          label: <ReplayMask>{repository}</ReplayMask>,
          error: saveRefusal(refused),
          controls: SETTINGS_ROW_CONTROLS.BESIDE_UNTIL_NARROW,
          control: manages ? (
            <Button
              variant={BUTTON_VARIANT.OUTLINE}
              icon={<PlusIcon />}
              label={`Add action to ${repository}`}
              disabled={full}
              onClick={onAdd}
            >
              Add action
            </Button>
          ) : undefined,
        }}
      />
      {order.ordered.length === 0 ? null : (
        <SettingsOrderedRows
          label={RUN_ACTIONS_LIST}
          onPointerDown={drag}
          gutter={manages}
          rows={order.ordered.map((action, index) => ({
            key: action.id,
            row: (
              <RunActionRow
                saving={saving}
                repository={repository}
                actions={order.ordered}
                action={action}
                manages={manages}
                onMove={(by) => order.move(index, index + by)}
              />
            ),
          }))}
        />
      )}
      {added.length === 0 ? null : (
        <SettingsOrderedRows
          label={RUN_ACTIONS_LIST}
          gutter
          rows={added.map((each) => ({
            key: String(each.key),
            row: (
              <RunActionRow
                saving={saving}
                repository={repository}
                actions={order.ordered}
                action={undefined}
                manages={manages}
                added={{ onCancel: () => onLetGo(each.key) }}
              />
            ),
          }))}
        />
      )}
    </SettingsSection>
  );
}

interface SandboxSetupRead {
  readonly answer: WorkspaceSandboxSetupAnswer | undefined;
  readonly failed: boolean;
  readonly error: unknown;
  readonly retry: () => void;
}

function useSandboxSetup(workspaceId: string): SandboxSetupRead {
  const held = useHeld(sandboxSetupHeldQuery(workspaceId));
  const { mutate: retryHeld } = useMutation(sandboxSetupRetryMutation());

  return {
    answer: heldValue(held),
    failed: held.standing === HELD_STANDING.NEVER_FAILED,
    error: held,
    retry: () => retryHeld({ workspaceId }),
  };
}

function setupAskFor(setups: WorkspaceSandboxSetupAnswer["setups"], repository: string) {
  const saved = setups.find((each) => sameRepository(each.repository, repository));

  if (saved === undefined || blank(saved.script)) {
    return { ask: CLOUD_SETUP_ASK.SET_UP, exitCode: undefined };
  }

  const lastRun =
    saved.lastRun !== undefined && saved.lastRun.ranAt >= saved.updatedAt
      ? saved.lastRun
      : undefined;

  return { ask: cloudSetupAskOf(lastRun), exitCode: lastRun?.exitCode };
}

export function SetUpWithAgentButton({
  workspace,
}: {
  workspace: Workspace;
}): React.JSX.Element | null {
  const { answer } = useSandboxSetup(workspace.id);
  const agent = useSetupAgentStart(workspace.id);

  if (!managesWorkspace(workspace)) return null;

  return (
    <SettingsSection frame={SETTINGS_SECTION_FRAME.NONE}>
      <AddRepositoryButton
        workspaceId={workspace.id}
        label={CLOUD_SETUP_ASK_WORDS[CLOUD_SETUP_ASK.SET_UP]}
        variant={BUTTON_VARIANT.PRIMARY}
        icon={null}
        taken={[]}
        disabled={answer === undefined || agent.starting}
        align={POPOVER_ALIGN.START}
        onPick={(repository) =>
          agent.start({ repository, ...setupAskFor(answer?.setups ?? [], repository) })
        }
      />
    </SettingsSection>
  );
}

export function CloudSetupSections({
  workspace,
  view,
}: {
  workspace: Workspace;
  view: SettingsSearchInput | undefined;
}): React.JSX.Element {
  const manages = managesWorkspace(workspace);

  const runActionsOn =
    view !== undefined && settingsSectionDrawn(SECTION.ENVIRONMENT_RUN_ACTIONS, view);

  const pictures = useRepositoryPictures();
  const setup = useSandboxSetup(workspace.id);
  const { answer } = setup;

  const read = setup.failed ? (
    <ReadFailed
      line={CLOUD_SCRIPT_WORDS.READ_FAILED}
      surface={FAILURE_SURFACE.WORKSPACE_SANDBOX_SETUP_READ}
      error={setup.error}
      onRetry={setup.retry}
    />
  ) : answer === undefined ? (
    <SettingsRowsSkeleton label={loadingWords("the scripts")} rows={[SCRIPT_ROW_SKELETON]} />
  ) : undefined;

  return (
    <>
      <InstallScriptSection
        workspaceId={workspace.id}
        read={read}
        saved={answer?.install ?? undefined}
        manages={manages}
      />
      <RepositoryScriptsSection
        workspaceId={workspace.id}
        saved={answer?.setups ?? []}
        read={read}
        manages={manages}
        pictures={pictures}
      />
      {runActionsOn ? (
        <RunActionsSection
          workspaceId={workspace.id}
          lists={answer?.runActions ?? []}
          read={read}
          manages={manages}
          pictures={pictures}
        />
      ) : null}
    </>
  );
}
